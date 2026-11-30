CREATE TABLE IF NOT EXISTS agent_artifacts (
  operation_id TEXT PRIMARY KEY,
  artifact_kind TEXT NOT NULL,
  input_hash TEXT NOT NULL,
  config_hash TEXT NOT NULL,
  input_refs JSONB NOT NULL DEFAULT '{}'::jsonb,
  request_snapshot JSONB NOT NULL,
  response TEXT,
  status TEXT NOT NULL CHECK (status IN ('pending', 'complete')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_agent_artifacts_kind_status
ON agent_artifacts(artifact_kind, status, created_at);
