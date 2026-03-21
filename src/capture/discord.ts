import { Router, type Request, type Response } from 'express';
import { getPool } from '../db/client.js';
import type { EmbeddingProvider } from '../embedding/index.js';
import type { MetadataExtractor } from '../metadata/extractor.js';

interface DiscordWebhookPayload {
  content?: string;
  author?: {
    id?: string;
    username?: string;
    discriminator?: string;
  };
  guild_name?: string;
  channel_name?: string;
  channel_id?: string;
  guild_id?: string;
  id?: string;
  timestamp?: string;
}

export function createRouter(
  databaseUrl: string,
  embeddingProvider: EmbeddingProvider,
  metadataExtractor: MetadataExtractor,
): Router {
  const router = Router();

  /**
   * POST /api/discord/webhook
   * Handles Discord webhook events.
   * Captures message content as thoughts with source='discord'.
   * Attaches metadata: server_name, channel_name, author.
   */
  router.post('/api/discord/webhook', async (req: Request, res: Response) => {
    const body = req.body as DiscordWebhookPayload;

    if (!body.content) {
      res.status(400).json({ error: 'content is required' });
      return;
    }

    const content = body.content;
    const pool = getPool(databaseUrl);

    const discordMeta = {
      server_name: body.guild_name ?? null,
      channel_name: body.channel_name ?? null,
      channel_id: body.channel_id ?? null,
      guild_id: body.guild_id ?? null,
      author: body.author?.username ?? null,
      author_id: body.author?.id ?? null,
      message_id: body.id ?? null,
      timestamp: body.timestamp ?? null,
    };

    try {
      // Generate embedding
      let embeddingData: { embedding: number[]; dim: number; model: string } | null = null;
      try {
        embeddingData = await embeddingProvider.embed(content);
      } catch (err) {
        console.error('Embedding failed for Discord message:', err);
      }

      // Insert thought
      const result = await pool.query(
        `INSERT INTO thoughts (content, embedding, embedding_dim, embedding_model, source, thought_type, is_processed, metadata)
         VALUES ($1, $2, $3, $4, 'discord', NULL, false, $5)
         RETURNING id`,
        [
          content,
          embeddingData ? `[${embeddingData.embedding.join(',')}]` : null,
          embeddingData?.dim ?? null,
          embeddingData?.model ?? null,
          JSON.stringify(discordMeta),
        ],
      );

      const thoughtId = result.rows[0].id as string;

      // Async metadata extraction
      metadataExtractor
        .extract(content)
        .then(async (metadata) => {
          // Merge LLM-extracted metadata with Discord-specific metadata
          const mergedMeta = { ...metadata, ...discordMeta };
          await pool.query(
            `UPDATE thoughts SET metadata = $1, thought_type = COALESCE(thought_type, $2), is_processed = true WHERE id = $3`,
            [JSON.stringify(mergedMeta), metadata.type, thoughtId],
          );
        })
        .catch((err) => console.error(`Metadata extraction failed for Discord thought ${thoughtId}:`, err));

      res.json({ id: thoughtId, status: 'captured', source: 'discord' });
    } catch (err) {
      console.error('Failed to capture Discord message:', err);
      res.status(500).json({ error: 'Failed to capture Discord message' });
    }
  });

  return router;
}
