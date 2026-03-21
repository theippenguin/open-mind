import OpenAI from 'openai';
import type { Config } from '../config.js';
import { METADATA_EXTRACTION_PROMPT } from './prompts.js';

export interface ExtractedMetadata {
  type: string;
  topics: string[];
  people: string[];
  action_items: string[];
  dates: string[];
  sentiment: string;
  importance: string;
}

export class MetadataExtractor {
  constructor(private config: Config, private getAccessToken?: () => Promise<string | null>) {}

  async extract(content: string): Promise<ExtractedMetadata> {
    const prompt = METADATA_EXTRACTION_PROMPT.replace('{content}', content.replace(/"/g, '\\"'));

    try {
      const response = await this.callLLM(prompt);
      return this.parseResponse(response);
    } catch (err) {
      console.error('Metadata extraction failed:', err);
      // Return safe defaults on failure
      return {
        type: 'note',
        topics: [],
        people: [],
        action_items: [],
        dates: [],
        sentiment: 'neutral',
        importance: 'medium',
      };
    }
  }

  private async callLLM(prompt: string): Promise<string> {
    switch (this.config.metadataLlmProvider) {
      case 'ollama':
        return this.callOllama(prompt);
      case 'openai':
        return this.callOpenAI(prompt);
      case 'openrouter':
        return this.callOpenRouter(prompt);
      default:
        throw new Error(`Unknown metadata LLM provider: ${this.config.metadataLlmProvider}`);
    }
  }

  private async callOllama(prompt: string): Promise<string> {
    const response = await fetch(`${this.config.ollamaBaseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: this.config.metadataLlmModel,
        messages: [{ role: 'user', content: prompt }],
        stream: false,
        format: 'json',
      }),
    });

    if (!response.ok) {
      throw new Error(`Ollama LLM call failed (${response.status})`);
    }

    const data = await response.json() as { message: { content: string } };
    return data.message.content;
  }

  private async callOpenAI(prompt: string): Promise<string> {
    let apiKey = this.config.openaiApiKey;
    if (!apiKey && this.getAccessToken) {
      apiKey = await this.getAccessToken() ?? undefined;
    }
    if (!apiKey) throw new Error('No OpenAI credentials available');

    const client = new OpenAI({ apiKey });
    const response = await client.chat.completions.create({
      model: this.config.metadataLlmModel || 'gpt-4o-mini',
      messages: [{ role: 'user', content: prompt }],
      response_format: { type: 'json_object' },
    });

    return response.choices[0]?.message?.content ?? '{}';
  }

  private async callOpenRouter(prompt: string): Promise<string> {
    if (!this.config.openrouterApiKey) throw new Error('OPENROUTER_API_KEY required');

    const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${this.config.openrouterApiKey}`,
      },
      body: JSON.stringify({
        model: this.config.metadataLlmModel || 'gpt-4o-mini',
        messages: [{ role: 'user', content: prompt }],
      }),
    });

    if (!response.ok) throw new Error(`OpenRouter LLM call failed (${response.status})`);

    const data = await response.json() as { choices: Array<{ message: { content: string } }> };
    return data.choices[0]?.message?.content ?? '{}';
  }

  private parseResponse(response: string): ExtractedMetadata {
    // Strip markdown code fences if present
    let clean = response.trim();
    if (clean.startsWith('```')) {
      clean = clean.replace(/^```(?:json)?\n?/, '').replace(/\n?```$/, '');
    }

    const parsed = JSON.parse(clean);

    return {
      type: parsed.type ?? 'note',
      topics: Array.isArray(parsed.topics) ? parsed.topics : [],
      people: Array.isArray(parsed.people) ? parsed.people : [],
      action_items: Array.isArray(parsed.action_items) ? parsed.action_items : [],
      dates: Array.isArray(parsed.dates) ? parsed.dates : [],
      sentiment: parsed.sentiment ?? 'neutral',
      importance: parsed.importance ?? 'medium',
    };
  }
}
