CREATE TABLE IF NOT EXISTS graph_generation_runs (
  run_id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_graph_generation_runs_user
ON graph_generation_runs(user_id, created_at DESC);
