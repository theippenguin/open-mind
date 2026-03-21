import OpenAI from 'openai';
import type { EmbeddingProvider, EmbeddingResult } from './index.js';

export class OpenAIEmbedding implements EmbeddingProvider {
  private model = 'text-embedding-3-small';

  constructor(
    private apiKey?: string,
    private getAccessToken?: () => Promise<string | null>,
  ) {}

  getDimension(): number {
    return 1536;
  }

  getModel(): string {
    return `openai/${this.model}`;
  }

  private async getClient(): Promise<OpenAI> {
    // Prefer OAuth token if available, fall back to API key
    if (this.getAccessToken) {
      const token = await this.getAccessToken();
      if (token) {
        return new OpenAI({ apiKey: token });
      }
    }
    if (this.apiKey) {
      return new OpenAI({ apiKey: this.apiKey });
    }
    throw new Error('No OpenAI credentials available. Set OPENAI_API_KEY or authenticate via OAuth at /auth/openai');
  }

  async embed(text: string): Promise<EmbeddingResult> {
    const client = await this.getClient();
    const response = await client.embeddings.create({
      model: this.model,
      input: text,
    });

    const embedding = response.data[0].embedding;

    return {
      embedding,
      dim: embedding.length,
      model: this.getModel(),
    };
  }
}
