import { Router } from 'express';
import { getPool } from '../db/client.js';
import type { EmbeddingProvider } from '../embedding/index.js';
import type { MetadataExtractor } from '../metadata/extractor.js';

interface BatchCaptureRequest {
  thoughts: Array<{
    content: string;
    source?: string;
    thought_type?: string;
  }>;
}

export function createRouter(
  databaseUrl: string,
  embeddingProvider: EmbeddingProvider,
  metadataExtractor: MetadataExtractor,
): Router {
  const router = Router();

  /**
   * POST /api/capture/batch
   * Batch capture multiple thoughts at once.
   * Body: { thoughts: [{ content, source?, thought_type? }] }
   * Response: { captured: number, ids: string[] }
   */
  router.post('/api/capture/batch', async (req, res) => {
    const { thoughts } = req.body as BatchCaptureRequest;

    if (!Array.isArray(thoughts) || thoughts.length === 0) {
      res.status(400).json({ error: 'thoughts array is required and must not be empty' });
      return;
    }

    // Validate each thought has content
    for (let i = 0; i < thoughts.length; i++) {
      if (!thoughts[i].content) {
        res.status(400).json({ error: `thoughts[${i}].content is required` });
        return;
      }
    }

    const pool = getPool(databaseUrl);
    const ids: string[] = [];

    try {
      for (const thought of thoughts) {
        // Generate embedding (non-blocking failure)
        let embeddingData: { embedding: number[]; dim: number; model: string } | null = null;
        try {
          embeddingData = await embeddingProvider.embed(thought.content);
        } catch (err) {
          console.error('Embedding failed for batch item:', err);
        }

        // Insert thought
        const result = await pool.query(
          `INSERT INTO thoughts (content, embedding, embedding_dim, embedding_model, source, thought_type, is_processed)
           VALUES ($1, $2, $3, $4, $5, $6, false)
           RETURNING id`,
          [
            thought.content,
            embeddingData ? `[${embeddingData.embedding.join(',')}]` : null,
            embeddingData?.dim ?? null,
            embeddingData?.model ?? null,
            thought.source ?? 'api',
            thought.thought_type ?? null,
          ],
        );

        const thoughtId = result.rows[0].id as string;
        ids.push(thoughtId);

        // Async metadata extraction (fire-and-forget)
        metadataExtractor
          .extract(thought.content)
          .then(async (metadata) => {
            await pool.query(
              `UPDATE thoughts SET metadata = $1, thought_type = COALESCE($2, $3), is_processed = true WHERE id = $4`,
              [JSON.stringify(metadata), thought.thought_type, metadata.type, thoughtId],
            );
          })
          .catch((err) => console.error(`Metadata extraction failed for thought ${thoughtId}:`, err));
      }

      res.json({ captured: ids.length, ids });
    } catch (err) {
      console.error('Batch capture error:', err);
      res.status(500).json({ error: 'Failed to capture thoughts', captured: ids.length, ids });
    }
  });

  return router;
}
