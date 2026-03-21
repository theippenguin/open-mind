import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { EmbeddingProvider } from '../../embedding/index.js';
import type { MetadataExtractor } from '../../metadata/extractor.js';
import { withUserContext } from '../../db/client.js';

export function registerCaptureThought(
  server: McpServer,
  databaseUrl: string,
  embeddingProvider: EmbeddingProvider,
  metadataExtractor: MetadataExtractor,
  getUserId: () => string,
) {
  server.tool(
    'capture_thought',
    'Save a thought, idea, or piece of information to your personal knowledge base. Automatically generates embeddings for semantic search and extracts metadata (topics, people, action items).',
    {
      content: z.string().describe('The thought content to capture'),
      source: z.string().optional().describe('Where this thought came from (mcp, slack, discord, api)'),
      thought_type: z.enum(['note', 'idea', 'task', 'question', 'observation', 'reference']).optional().describe('Type classification'),
      agent_name: z.string().optional().describe('Name of the agent storing this thought (e.g. "jarvis", "research-bot"). Defaults to "jarvis".'),
    },
    async ({ content, source, thought_type, agent_name }) => {
      const userId = getUserId();

      // Step 1: Generate embedding
      let embeddingData: { embedding: number[]; dim: number; model: string } | null = null;
      try {
        embeddingData = await embeddingProvider.embed(content);
      } catch (err) {
        console.error('Embedding generation failed, saving without embedding:', err);
      }

      // Step 2: Insert thought
      const thoughtId = await withUserContext(databaseUrl, userId, async (client) => {
        const result = await client.query(
          `INSERT INTO thoughts (user_id, content, embedding, embedding_dim, embedding_model, source, thought_type, agent_name, is_processed)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, false)
           RETURNING id`,
          [
            userId,
            content,
            embeddingData ? `{${embeddingData.embedding.join(',')}}` : null,
            embeddingData?.dim ?? null,
            embeddingData?.model ?? null,
            source ?? 'mcp',
            thought_type ?? null,
            agent_name ?? 'jarvis',
          ]
        );
        return result.rows[0].id as string;
      });

      // Step 3: Extract metadata asynchronously (don't block the response)
      processMetadata(databaseUrl, userId, thoughtId, content, thought_type, metadataExtractor).catch(err => {
        console.error(`Metadata extraction failed for thought ${thoughtId}:`, err);
      });

      return {
        content: [{
          type: 'text' as const,
          text: `Captured thought ${thoughtId}${embeddingData ? ' with embedding' : ' (embedding pending)'}. Metadata extraction in progress.`,
        }],
      };
    }
  );
}

async function processMetadata(
  databaseUrl: string,
  userId: string,
  thoughtId: string,
  content: string,
  explicitType: string | undefined,
  extractor: MetadataExtractor,
): Promise<void> {
  const metadata = await extractor.extract(content);

  await withUserContext(databaseUrl, userId, async (client) => {
    await client.query(
      `UPDATE thoughts
       SET metadata = $1, thought_type = COALESCE($2, $3), is_processed = true
       WHERE id = $4 AND user_id = $5`,
      [
        JSON.stringify(metadata),
        explicitType,         // user-specified type takes priority
        metadata.type,        // LLM-extracted type as fallback
        thoughtId,
        userId,
      ]
    );
  });
}
