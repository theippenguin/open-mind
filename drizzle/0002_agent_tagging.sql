-- Open Mind: Agent Tagging
-- Adds agent_name column for multi-agent memory scoping

ALTER TABLE thoughts ADD COLUMN IF NOT EXISTS agent_name TEXT DEFAULT 'jarvis';

CREATE INDEX IF NOT EXISTS idx_thoughts_agent_name ON thoughts (user_id, agent_name, created_at DESC);

-- Drop the old 6-parameter overload from 0000_initial_schema.sql.
-- CREATE OR REPLACE only replaces functions with the exact same signature;
-- adding the 7th parameter (filter_agent_name) created a second overload
-- instead of replacing the original, causing PG ambiguity errors when
-- node-postgres passes untyped parameters.
DROP FUNCTION IF EXISTS match_thoughts(double precision[], INTEGER, UUID, FLOAT, INTEGER, JSONB);

-- Update match_thoughts to return agent_name (7-parameter version)
CREATE OR REPLACE FUNCTION match_thoughts(
  query_embedding double precision[],
  query_dim INTEGER,
  match_user_id UUID,
  similarity_threshold FLOAT DEFAULT 0.7,
  match_count INTEGER DEFAULT 10,
  metadata_filter JSONB DEFAULT NULL,
  filter_agent_name TEXT DEFAULT NULL
)
RETURNS TABLE (
  id UUID,
  content TEXT,
  thought_type TEXT,
  source TEXT,
  metadata JSONB,
  similarity FLOAT,
  created_at TIMESTAMPTZ,
  agent_name TEXT
)
LANGUAGE plpgsql
AS $$
BEGIN
  IF query_dim = 768 THEN
    RETURN QUERY
    SELECT
      t.id, t.content, t.thought_type, t.source, t.metadata,
      (1 - (t.embedding::vector(768) <=> query_embedding::vector(768)))::FLOAT AS similarity,
      t.created_at,
      t.agent_name
    FROM thoughts t
    WHERE t.user_id = match_user_id
      AND t.embedding_dim = 768
      AND t.embedding IS NOT NULL
      AND (1 - (t.embedding::vector(768) <=> query_embedding::vector(768))) > similarity_threshold
      AND (metadata_filter IS NULL OR t.metadata @> metadata_filter)
      AND (filter_agent_name IS NULL OR t.agent_name = filter_agent_name)
    ORDER BY t.embedding::vector(768) <=> query_embedding::vector(768)
    LIMIT match_count;
  ELSIF query_dim = 1536 THEN
    RETURN QUERY
    SELECT
      t.id, t.content, t.thought_type, t.source, t.metadata,
      (1 - (t.embedding::vector(1536) <=> query_embedding::vector(1536)))::FLOAT AS similarity,
      t.created_at,
      t.agent_name
    FROM thoughts t
    WHERE t.user_id = match_user_id
      AND t.embedding_dim = 1536
      AND t.embedding IS NOT NULL
      AND (1 - (t.embedding::vector(1536) <=> query_embedding::vector(1536))) > similarity_threshold
      AND (metadata_filter IS NULL OR t.metadata @> metadata_filter)
      AND (filter_agent_name IS NULL OR t.agent_name = filter_agent_name)
    ORDER BY t.embedding::vector(1536) <=> query_embedding::vector(1536)
    LIMIT match_count;
  ELSE
    RAISE EXCEPTION 'Unsupported embedding dimension: %', query_dim;
  END IF;
END;
$$;

-- Update thought_stats to include per-agent breakdown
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
    'by_agent', (
      SELECT jsonb_object_agg(COALESCE(agent_name, 'unknown'), cnt)
      FROM (SELECT agent_name, COUNT(*) as cnt FROM thoughts WHERE user_id = p_user_id GROUP BY agent_name) sub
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
