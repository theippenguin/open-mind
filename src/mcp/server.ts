import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { EmbeddingProvider } from '../embedding/index.js';
import type { MetadataExtractor } from '../metadata/extractor.js';
import { registerCaptureThought } from './tools/capture-thought.js';
import { registerSearchThoughts } from './tools/search-thoughts.js';
import { registerListThoughts } from './tools/list-thoughts.js';
import { registerThoughtStats } from './tools/thought-stats.js';
import { registerListAgents } from './tools/list-agents.js';

export function createMcpServer(
  databaseUrl: string,
  embeddingProvider: EmbeddingProvider,
  metadataExtractor: MetadataExtractor,
  getUserId: () => string,
  enabledExtensions: string[],
): McpServer {
  const server = new McpServer({
    name: 'open-mind',
    version: '1.0.0',
  });

  // Register core tools
  registerCaptureThought(server, databaseUrl, embeddingProvider, metadataExtractor, getUserId);
  registerSearchThoughts(server, databaseUrl, embeddingProvider, getUserId);
  registerListThoughts(server, databaseUrl, getUserId);
  registerThoughtStats(server, databaseUrl, getUserId);
  registerListAgents(server, databaseUrl, getUserId);

  // Register extension tools
  for (const ext of enabledExtensions) {
    registerExtension(server, ext, databaseUrl, getUserId);
  }

  return server;
}

async function registerExtension(server: McpServer, name: string, databaseUrl: string, getUserId: () => string) {
  try {
    const mod = await import(`../extensions/${name}/tools.js`);
    if (typeof mod.registerTools === 'function') {
      mod.registerTools(server, databaseUrl, getUserId);
      console.log(`Extension loaded: ${name}`);
    }
  } catch (err) {
    console.warn(`Failed to load extension "${name}":`, err);
  }
}
