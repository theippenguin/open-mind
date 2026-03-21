import type { Config } from '../config.js';
import { OllamaEmbedding } from './ollama.js';
import { OpenAIEmbedding } from './openai.js';
import { OpenRouterEmbedding } from './openrouter.js';

export interface EmbeddingResult {
  embedding: number[];
  dim: number;
  model: string;
}

export interface EmbeddingProvider {
  embed(text: string): Promise<EmbeddingResult>;
  getDimension(): number;
  getModel(): string;
}

export function createEmbeddingProvider(config: Config, getAccessToken?: () => Promise<string | null>): EmbeddingProvider {
  switch (config.embeddingProvider) {
    case 'ollama':
      return new OllamaEmbedding(config.ollamaBaseUrl, config.ollamaEmbeddingModel);
    case 'openai':
      return new OpenAIEmbedding(config.openaiApiKey, getAccessToken);
    case 'openrouter':
      if (!config.openrouterApiKey) throw new Error('OPENROUTER_API_KEY is required when EMBEDDING_PROVIDER=openrouter');
      return new OpenRouterEmbedding(config.openrouterApiKey);
    default:
      throw new Error(`Unknown embedding provider: ${config.embeddingProvider}`);
  }
}
