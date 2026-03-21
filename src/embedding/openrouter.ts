import type { EmbeddingProvider, EmbeddingResult } from './index.js';

export class OpenRouterEmbedding implements EmbeddingProvider {
  private model = 'openai/text-embedding-3-small';

  constructor(private apiKey: string) {}

  getDimension(): number {
    return 1536;
  }

  getModel(): string {
    return `openrouter/${this.model}`;
  }

  async embed(text: string): Promise<EmbeddingResult> {
    const response = await fetch('https://openrouter.ai/api/v1/embeddings', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify({
        model: this.model,
        input: text,
      }),
    });

    if (!response.ok) {
      const body = await response.text();
      throw new Error(`OpenRouter embedding failed (${response.status}): ${body}`);
    }

    const data = await response.json() as { data: Array<{ embedding: number[] }> };
    const embedding = data.data[0].embedding;

    return {
      embedding,
      dim: embedding.length,
      model: this.getModel(),
    };
  }
}
