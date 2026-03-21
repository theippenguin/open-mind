import express from 'express';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { loadConfig } from './config.js';
import { createMcpServer } from './mcp/server.js';
import { createEmbeddingProvider } from './embedding/index.js';
import { MetadataExtractor } from './metadata/extractor.js';
import { createAuthMiddleware, type AuthenticatedRequest } from './auth/middleware.js';
import { createOpenAIOAuthRouter } from './auth/openai-oauth.js';
import { TokenStore } from './auth/token-store.js';
import { getPool, closePool } from './db/client.js';

const config = loadConfig();
const app = express();

app.use(express.json());

// Token store for OAuth tokens
const tokenStore = new TokenStore(config.databaseUrl);

// Helper to get OpenAI access token (for embedding/metadata providers)
const getOpenAIToken = async (): Promise<string | null> => {
  const pool = getPool(config.databaseUrl);
  const result = await pool.query('SELECT id FROM users LIMIT 1');
  if (result.rows.length === 0) return null;
  return tokenStore.getValidAccessToken(result.rows[0].id, 'openai');
};

// Create providers
const embeddingProvider = createEmbeddingProvider(config, getOpenAIToken);
const metadataExtractor = new MetadataExtractor(config, getOpenAIToken);

// Auth middleware
const authMiddleware = createAuthMiddleware(config.databaseUrl, config.apiKey);

// ============================================================
// OAuth routes (no auth required)
// ============================================================
app.use('/auth', createOpenAIOAuthRouter(config, tokenStore));

// ============================================================
// Health check
// ============================================================
app.get('/health', async (_req, res) => {
  try {
    const pool = getPool(config.databaseUrl);
    await pool.query('SELECT 1');
    res.json({ status: 'ok', provider: config.embeddingProvider });
  } catch {
    res.status(503).json({ status: 'unhealthy' });
  }
});

// ============================================================
// MCP endpoint — Streamable HTTP transport
// ============================================================

// Per-session transport map for stateful sessions
const transports = new Map<string, StreamableHTTPServerTransport>();

app.all('/mcp', authMiddleware, async (req: AuthenticatedRequest, res) => {
  const userId = req.userId!;

  // Create a user-scoped MCP server for this request
  const getUserId = () => userId;
  const mcpServer = createMcpServer(
    config.databaseUrl,
    embeddingProvider,
    metadataExtractor,
    getUserId,
    config.enabledExtensions,
  );

  try {
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined, // Stateless mode
    });

    await mcpServer.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (err) {
    console.error('MCP request error:', err);
    if (!res.headersSent) {
      res.status(500).json({ error: 'Internal server error' });
    }
  }
});

// ============================================================
// Direct capture API (for webhooks)
// ============================================================
app.post('/api/capture', authMiddleware, async (req: AuthenticatedRequest, res) => {
  const { content, source, thought_type, agent_name } = req.body;
  if (!content) {
    res.status(400).json({ error: 'content is required' });
    return;
  }

  const userId = req.userId!;

  try {
    let embeddingData: { embedding: number[]; dim: number; model: string } | null = null;
    try {
      embeddingData = await embeddingProvider.embed(content);
    } catch (err) {
      console.error('Embedding failed:', err);
    }

    const pool = getPool(config.databaseUrl);
    const result = await pool.query(
      `INSERT INTO thoughts (user_id, content, embedding, embedding_dim, embedding_model, source, thought_type, agent_name, is_processed)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, false)
       RETURNING id`,
      [userId, content, embeddingData ? `{${embeddingData.embedding.join(',')}}` : null,
       embeddingData?.dim, embeddingData?.model, source ?? 'api', thought_type ?? null, agent_name ?? 'jarvis']
    );

    const thoughtId = result.rows[0].id;

    // Async metadata extraction
    metadataExtractor.extract(content).then(async (metadata) => {
      await pool.query(
        `UPDATE thoughts SET metadata = $1, thought_type = COALESCE($2, $3), is_processed = true WHERE id = $4`,
        [JSON.stringify(metadata), thought_type, metadata.type, thoughtId]
      );
    }).catch(err => console.error('Metadata extraction failed:', err));

    res.json({ id: thoughtId, status: 'captured' });
  } catch (err) {
    console.error('Capture error:', err);
    res.status(500).json({ error: 'Failed to capture thought' });
  }
});

// ============================================================
// Background: Process unprocessed thoughts
// ============================================================
setInterval(async () => {
  try {
    const pool = getPool(config.databaseUrl);
    const result = await pool.query(
      `SELECT id, user_id, content, thought_type FROM thoughts
       WHERE is_processed = false AND embedding IS NOT NULL
       LIMIT 10`
    );

    for (const row of result.rows) {
      try {
        const metadata = await metadataExtractor.extract(row.content);
        await pool.query(
          `UPDATE thoughts SET metadata = $1, thought_type = COALESCE($2, $3), is_processed = true WHERE id = $4`,
          [JSON.stringify(metadata), row.thought_type, metadata.type, row.id]
        );
      } catch (err) {
        console.error(`Failed to process thought ${row.id}:`, err);
      }
    }
  } catch {
    // Silently fail on background processing errors
  }
}, 30_000); // Every 30 seconds

// ============================================================
// Start server
// ============================================================
const server = app.listen(config.port, '0.0.0.0', () => {
  console.log(`Open Mind MCP server running on port ${config.port}`);
  console.log(`MCP endpoint: http://0.0.0.0:${config.port}/mcp`);
  console.log(`Embedding provider: ${config.embeddingProvider}`);
  console.log(`Metadata LLM: ${config.metadataLlmProvider}/${config.metadataLlmModel}`);
  console.log(`Extensions: ${config.enabledExtensions.join(', ') || 'none'}`);
});

// Graceful shutdown
process.on('SIGTERM', async () => {
  console.log('Shutting down...');
  server.close();
  await closePool();
  process.exit(0);
});

process.on('SIGINT', async () => {
  console.log('Shutting down...');
  server.close();
  await closePool();
  process.exit(0);
});
