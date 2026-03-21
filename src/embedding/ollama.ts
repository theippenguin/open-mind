import type { EmbeddingProvider, EmbeddingResult } from './index.js';

export class OllamaEmbedding implements EmbeddingProvider {
  constructor(
    private baseUrl: string,
    private model: string,
  ) {}

  getDimension(): number {
    // nomic-embed-text = 768, mxbai-embed-large = 1024, all-minilm = 384
    const dimMap: Record<string, number> = {
      'nomic-embed-text': 768,
      'mxbai-embed-large': 1024,
      'all-minilm': 384,
      'snowflake-arctic-embed': 1024,
    };
    return dimMap[this.model] ?? 768;
  }

  getModel(): string {
    return `ollama/${this.model}`;
  }

  async embed(text: string): Promise<EmbeddingResult> {
    const response = await fetch(`${this.baseUrl}/api/embed`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: this.model, input: text }),
    });

    if (!response.ok) {
      const body = await response.text();
      throw new Error(`Ollama embedding failed (${response.status}): ${body}`);
    }

    const data = await response.json() as { embeddings: number[][] };
    const embedding = data.embeddings[0];

    return {
      embedding,
      dim: embedding.length,
      model: this.getModel(),
    };
  }
}
