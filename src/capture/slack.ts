import { Router, type Request, type Response } from 'express';
import crypto from 'crypto';
import { getPool } from '../db/client.js';
import type { EmbeddingProvider } from '../embedding/index.js';
import type { MetadataExtractor } from '../metadata/extractor.js';

interface SlackEvent {
  type: string;
  challenge?: string;
  token?: string;
  event?: {
    type: string;
    text?: string;
    user?: string;
    channel?: string;
    ts?: string;
    thread_ts?: string;
    bot_id?: string;
  };
}

/**
 * Verify that the request came from Slack using the signing secret.
 * See: https://api.slack.com/authentication/verifying-requests-from-slack
 */
function verifySlackSignature(req: Request, signingSecret: string): boolean {
  const timestamp = req.headers['x-slack-request-timestamp'] as string;
  const slackSignature = req.headers['x-slack-signature'] as string;

  if (!timestamp || !slackSignature) {
    return false;
  }

  // Reject requests older than 5 minutes to prevent replay attacks
  const now = Math.floor(Date.now() / 1000);
  if (Math.abs(now - parseInt(timestamp, 10)) > 300) {
    return false;
  }

  const sigBasestring = `v0:${timestamp}:${JSON.stringify(req.body)}`;
  const mySignature = 'v0=' + crypto.createHmac('sha256', signingSecret).update(sigBasestring).digest('hex');

  return crypto.timingSafeEqual(Buffer.from(mySignature), Buffer.from(slackSignature));
}

/**
 * Post a thread reply in Slack confirming the capture.
 */
async function postSlackReply(channel: string, threadTs: string, text: string): Promise<void> {
  const botToken = process.env.SLACK_BOT_TOKEN;
  if (!botToken) return;

  await fetch('https://slack.com/api/chat.postMessage', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${botToken}`,
    },
    body: JSON.stringify({
      channel,
      thread_ts: threadTs,
      text,
    }),
  });
}

export function createRouter(
  databaseUrl: string,
  embeddingProvider: EmbeddingProvider,
  metadataExtractor: MetadataExtractor,
): Router {
  const router = Router();

  /**
   * POST /api/slack/events
   * Handles the Slack Events API webhook.
   * - Responds to url_verification challenges
   * - Captures message events as thoughts with source='slack'
   * - Optionally replies in-thread confirming capture (SLACK_REPLY_ENABLED)
   */
  router.post('/api/slack/events', async (req: Request, res: Response) => {
    const signingSecret = process.env.SLACK_SIGNING_SECRET;
    if (!signingSecret) {
      console.error('SLACK_SIGNING_SECRET is not configured');
      res.status(500).json({ error: 'Slack integration not configured' });
      return;
    }

    const body = req.body as SlackEvent;

    // Handle Slack URL verification challenge
    if (body.type === 'url_verification') {
      res.json({ challenge: body.challenge });
      return;
    }

    // Verify request signature
    if (!verifySlackSignature(req, signingSecret)) {
      res.status(401).json({ error: 'Invalid signature' });
      return;
    }

    // Respond immediately to Slack (they expect a 200 within 3 seconds)
    res.status(200).json({ ok: true });

    // Process message events
    const event = body.event;
    if (!event || event.type !== 'message' || !event.text) {
      return;
    }

    // Ignore bot messages to prevent loops
    if (event.bot_id) {
      return;
    }

    const content = event.text;
    const pool = getPool(databaseUrl);

    try {
      // Generate embedding
      let embeddingData: { embedding: number[]; dim: number; model: string } | null = null;
      try {
        embeddingData = await embeddingProvider.embed(content);
      } catch (err) {
        console.error('Embedding failed for Slack message:', err);
      }

      // Insert thought
      const result = await pool.query(
        `INSERT INTO thoughts (content, embedding, embedding_dim, embedding_model, source, thought_type, is_processed, metadata)
         VALUES ($1, $2, $3, $4, 'slack', NULL, false, $5)
         RETURNING id`,
        [
          content,
          embeddingData ? `[${embeddingData.embedding.join(',')}]` : null,
          embeddingData?.dim ?? null,
          embeddingData?.model ?? null,
          JSON.stringify({
            slack_user: event.user,
            slack_channel: event.channel,
            slack_ts: event.ts,
          }),
        ],
      );

      const thoughtId = result.rows[0].id as string;

      // Async metadata extraction
      metadataExtractor
        .extract(content)
        .then(async (metadata) => {
          await pool.query(
            `UPDATE thoughts SET metadata = $1, thought_type = COALESCE(thought_type, $2), is_processed = true WHERE id = $3`,
            [JSON.stringify({ ...metadata, slack_user: event.user, slack_channel: event.channel, slack_ts: event.ts }), metadata.type, thoughtId],
          );
        })
        .catch((err) => console.error(`Metadata extraction failed for Slack thought ${thoughtId}:`, err));

      // Optionally reply in thread
      const replyEnabled = process.env.SLACK_REPLY_ENABLED === 'true';
      if (replyEnabled && event.channel && event.ts) {
        await postSlackReply(event.channel, event.ts, `Captured as thought ${thoughtId}.`);
      }
    } catch (err) {
      console.error('Failed to capture Slack message:', err);
    }
  });

  return router;
}
