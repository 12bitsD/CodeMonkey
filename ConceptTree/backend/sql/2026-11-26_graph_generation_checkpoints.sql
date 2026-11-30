CREATE TABLE IF NOT EXISTS graph_generation_checkpoints (
  run_id TEXT NOT NULL,
  stage TEXT NOT NULL,
  payload JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (run_id, stage)
);

CREATE TABLE IF NOT EXISTS graph_generation_events (
  run_id TEXT NOT NULL,
  event_key TEXT NOT NULL,
  type TEXT NOT NULL,
  payload JSONB NOT NULL,
  seq INTEGER NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (run_id, event_key),
  UNIQUE (run_id, seq)
);

CREATE INDEX IF NOT EXISTS idx_graph_generation_events_run_seq
ON graph_generation_events(run_id, seq);
