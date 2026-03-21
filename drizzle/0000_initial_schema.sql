-- Open Mind: Core Schema
-- PostgreSQL + pgvector

CREATE EXTENSION IF NOT EXISTS "pgvector";
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- ============================================================
-- Users
-- ============================================================
CREATE TABLE users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  api_key TEXT UNIQUE NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_users_api_key ON users (api_key);

-- ============================================================
-- Provider tokens (for OpenAI OAuth, etc.)
-- ============================================================
CREATE TABLE provider_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider TEXT NOT NULL,              -- 'openai', 'openrouter', etc.
  access_token TEXT NOT NULL,
  refresh_token TEXT,
  token_type TEXT DEFAULT 'Bearer',
  expires_at TIMESTAMPTZ,
  scope TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(user_id, provider)
);

-- ============================================================
-- Core: Thoughts
-- ============================================================
CREATE TABLE thoughts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  content TEXT NOT NULL,
  embedding double precision[],
  embedding_dim INTEGER,
  embedding_model TEXT,
  source TEXT NOT NULL DEFAULT 'mcp',   -- mcp, slack, discord, api
  thought_type TEXT,                     -- note, idea, task, question, observation, reference
  metadata JSONB NOT NULL DEFAULT '{}',  -- topics, people, action_items, dates, sentiment, importance
  is_processed BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Partial HNSW indexes for each embedding dimension
CREATE INDEX idx_thoughts_embedding_768 ON thoughts
  USING hnsw ((embedding::vector(768)) vector_cosine_ops)
  WHERE embedding_dim = 768;

CREATE INDEX idx_thoughts_embedding_1536 ON thoughts
  USING hnsw ((embedding::vector(1536)) vector_cosine_ops)
  WHERE embedding_dim = 1536;

-- Metadata GIN index for JSONB filtering
CREATE INDEX idx_thoughts_metadata ON thoughts USING GIN (metadata);

-- Common query indexes
CREATE INDEX idx_thoughts_user_created ON thoughts (user_id, created_at DESC);
CREATE INDEX idx_thoughts_type ON thoughts (user_id, thought_type);
CREATE INDEX idx_thoughts_source ON thoughts (user_id, source);
CREATE INDEX idx_thoughts_unprocessed ON thoughts (is_processed) WHERE is_processed = false;

-- Auto-update updated_at
CREATE OR REPLACE FUNCTION update_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER thoughts_updated_at
  BEFORE UPDATE ON thoughts
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

CREATE TRIGGER provider_tokens_updated_at
  BEFORE UPDATE ON provider_tokens
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

-- ============================================================
-- Row-Level Security
-- ============================================================
ALTER TABLE thoughts ENABLE ROW LEVEL SECURITY;
ALTER TABLE provider_tokens ENABLE ROW LEVEL SECURITY;

CREATE POLICY thoughts_user_isolation ON thoughts
  USING (user_id = current_setting('app.current_user_id', true)::uuid)
  WITH CHECK (user_id = current_setting('app.current_user_id', true)::uuid);

CREATE POLICY provider_tokens_user_isolation ON provider_tokens
  USING (user_id = current_setting('app.current_user_id', true)::uuid)
  WITH CHECK (user_id = current_setting('app.current_user_id', true)::uuid);

-- ============================================================
-- Semantic search function
-- ============================================================
CREATE OR REPLACE FUNCTION match_thoughts(
  query_embedding double precision[],
  query_dim INTEGER,
  match_user_id UUID,
  similarity_threshold FLOAT DEFAULT 0.7,
  match_count INTEGER DEFAULT 10,
  metadata_filter JSONB DEFAULT NULL
)
RETURNS TABLE (
  id UUID,
  content TEXT,
  thought_type TEXT,
  source TEXT,
  metadata JSONB,
  similarity FLOAT,
  created_at TIMESTAMPTZ
)
LANGUAGE plpgsql
AS $$
BEGIN
  IF query_dim = 768 THEN
    RETURN QUERY
    SELECT
      t.id, t.content, t.thought_type, t.source, t.metadata,
      (1 - (t.embedding::vector(768) <=> query_embedding::vector(768)))::FLOAT AS similarity,
      t.created_at
    FROM thoughts t
    WHERE t.user_id = match_user_id
      AND t.embedding_dim = 768
      AND t.embedding IS NOT NULL
      AND (1 - (t.embedding::vector(768) <=> query_embedding::vector(768))) > similarity_threshold
      AND (metadata_filter IS NULL OR t.metadata @> metadata_filter)
    ORDER BY t.embedding::vector(768) <=> query_embedding::vector(768)
    LIMIT match_count;
  ELSIF query_dim = 1536 THEN
    RETURN QUERY
    SELECT
      t.id, t.content, t.thought_type, t.source, t.metadata,
      (1 - (t.embedding::vector(1536) <=> query_embedding::vector(1536)))::FLOAT AS similarity,
      t.created_at
    FROM thoughts t
    WHERE t.user_id = match_user_id
      AND t.embedding_dim = 1536
      AND t.embedding IS NOT NULL
      AND (1 - (t.embedding::vector(1536) <=> query_embedding::vector(1536))) > similarity_threshold
      AND (metadata_filter IS NULL OR t.metadata @> metadata_filter)
    ORDER BY t.embedding::vector(1536) <=> query_embedding::vector(1536)
    LIMIT match_count;
  ELSE
    RAISE EXCEPTION 'Unsupported embedding dimension: %', query_dim;
  END IF;
END;
$$;

-- ============================================================
-- Stats helper
-- ============================================================
CREATE OR REPLACE FUNCTION thought_stats(p_user_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
AS $$
DECLARE
  result JSONB;
BEGIN
  SELECT jsonb_build_object(
    'total_count', COUNT(*),
    'by_type', (
      SELECT jsonb_object_agg(COALESCE(thought_type, 'unclassified'), cnt)
      FROM (SELECT thought_type, COUNT(*) as cnt FROM thoughts WHERE user_id = p_user_id GROUP BY thought_type) sub
    ),
    'by_source', (
      SELECT jsonb_object_agg(source, cnt)
      FROM (SELECT source, COUNT(*) as cnt FROM thoughts WHERE user_id = p_user_id GROUP BY source) sub
    ),
    'embedded_count', COUNT(*) FILTER (WHERE embedding IS NOT NULL),
    'unprocessed_count', COUNT(*) FILTER (WHERE is_processed = false),
    'earliest', MIN(created_at),
    'latest', MAX(created_at),
    'top_topics', (
      SELECT jsonb_agg(topic ORDER BY cnt DESC)
      FROM (
        SELECT topic, COUNT(*) as cnt
        FROM thoughts, jsonb_array_elements_text(metadata->'topics') AS topic
        WHERE user_id = p_user_id
        GROUP BY topic
        ORDER BY cnt DESC
        LIMIT 10
      ) sub
    )
  ) INTO result
  FROM thoughts
  WHERE user_id = p_user_id;

  RETURN result;
END;
$$;

-- ============================================================
-- Seed: default user (for single-user setup)
-- ============================================================
-- Generate a default user on first run. Replace the API key in .env.
INSERT INTO users (name, api_key)
VALUES ('default', 'changeme-generate-with-openssl-rand-hex-32')
ON CONFLICT DO NOTHING;
