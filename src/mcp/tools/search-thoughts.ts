import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { EmbeddingProvider } from '../../embedding/index.js';
import { withUserContext } from '../../db/client.js';

export function registerSearchThoughts(
  server: McpServer,
  databaseUrl: string,
  embeddingProvider: EmbeddingProvider,
  getUserId: () => string,
) {
  server.tool(
    'search_thoughts',
    'Semantic search across your knowledge base. Finds thoughts by meaning, not just keywords. Use this to recall information, find related ideas, or search for topics.',
    {
      query: z.string().describe('What you want to search for (natural language)'),
      limit: z.number().min(1).max(50).optional().describe('Max results (default 10)'),
      threshold: z.number().min(0).max(1).optional().describe('Similarity threshold 0-1 (default 0.7)'),
      thought_type: z.string().optional().describe('Filter by type: note, idea, task, question, observation, reference'),
      topic: z.string().optional().describe('Filter by topic keyword'),
      agent_name: z.string().optional().describe('Filter by agent name. Use "all" to search all agents. Omit to search only your own memories.'),
    },
    async ({ query, limit, threshold, thought_type, topic, agent_name }) => {
      const userId = getUserId();

      // Generate query embedding
      const queryEmbedding = await embeddingProvider.embed(query);

      // Build metadata filter
      let metadataFilter: Record<string, unknown> | null = null;
      if (topic) {
        metadataFilter = { topics: [topic] };
      }

      // Resolve agent filter: undefined = no filter (caller's skill should set default), "all" = no filter, otherwise filter by name
      const agentFilter = agent_name === 'all' ? null : (agent_name ?? null);

      // Search
      const results = await withUserContext(databaseUrl, userId, async (client) => {
        const result = await client.query(
          `SELECT * FROM match_thoughts($1, $2, $3, $4, $5, $6, $7)`,
          [
            `{${queryEmbedding.embedding.join(',')}}`,
            queryEmbedding.dim,
            userId,
            threshold ?? 0.7,
            limit ?? 10,
            metadataFilter ? JSON.stringify(metadataFilter) : null,
            agentFilter,
          ]
        );
        return result.rows;
      });

      // Apply thought_type filter (post-query since match_thoughts doesn't have it)
      const filtered = thought_type
        ? results.filter((r: any) => r.thought_type === thought_type)
        : results;

      if (filtered.length === 0) {
        return {
          content: [{ type: 'text' as const, text: `No thoughts found matching "${query}" (threshold: ${threshold ?? 0.7})` }],
        };
      }

      const formatted = filtered.map((r: any, i: number) => {
        const meta = typeof r.metadata === 'string' ? JSON.parse(r.metadata) : r.metadata;
        const topics = meta?.topics?.length ? ` [${meta.topics.join(', ')}]` : '';
        const sim = (r.similarity * 100).toFixed(1);
        const agent = r.agent_name ? ` | Agent: ${r.agent_name}` : '';
        return `${i + 1}. [${sim}% match] ${r.content}\n   Type: ${r.thought_type ?? 'unknown'} | Source: ${r.source}${agent} | ${new Date(r.created_at).toLocaleDateString()}${topics}`;
      }).join('\n\n');

      return {
        content: [{ type: 'text' as const, text: `Found ${filtered.length} thought(s):\n\n${formatted}` }],
      };
    }
  );
}
