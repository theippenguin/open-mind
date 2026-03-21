import { z } from 'zod';

const configSchema = z.object({
  port: z.coerce.number().default(3100),
  databaseUrl: z.string().url(),
  apiKey: z.string().min(1),

  embeddingProvider: z.enum(['ollama', 'openai', 'openrouter']).default('ollama'),

  // Ollama
  ollamaBaseUrl: z.string().default('http://localhost:11434'),
  ollamaEmbeddingModel: z.string().default('nomic-embed-text'),

  // OpenAI
  openaiApiKey: z.string().optional(),
  openaiClientId: z.string().optional(),
  openaiClientSecret: z.string().optional(),
  openaiRedirectUri: z.string().default('http://localhost:3100/auth/openai/callback'),

  // OpenRouter
  openrouterApiKey: z.string().optional(),

  // Metadata extraction
  metadataLlmProvider: z.enum(['ollama', 'openai', 'openrouter']).default('ollama'),
  metadataLlmModel: z.string().default('llama3.2'),

  // Extensions
  enabledExtensions: z.string().default('').transform(s => s ? s.split(',').map(e => e.trim()) : []),
});

export type Config = z.infer<typeof configSchema>;

export function loadConfig(): Config {
  return configSchema.parse({
    port: process.env.PORT,
    databaseUrl: process.env.DATABASE_URL,
    apiKey: process.env.API_KEY,
    embeddingProvider: process.env.EMBEDDING_PROVIDER,
    ollamaBaseUrl: process.env.OLLAMA_BASE_URL,
    ollamaEmbeddingModel: process.env.OLLAMA_EMBEDDING_MODEL,
    openaiApiKey: process.env.OPENAI_API_KEY,
    openaiClientId: process.env.OPENAI_CLIENT_ID,
    openaiClientSecret: process.env.OPENAI_CLIENT_SECRET,
    openaiRedirectUri: process.env.OPENAI_REDIRECT_URI,
    openrouterApiKey: process.env.OPENROUTER_API_KEY,
    metadataLlmProvider: process.env.METADATA_LLM_PROVIDER,
    metadataLlmModel: process.env.METADATA_LLM_MODEL,
    enabledExtensions: process.env.ENABLED_EXTENSIONS,
  });
}
