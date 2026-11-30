CREATE TABLE IF NOT EXISTS agent_event_writers (
  session_id TEXT PRIMARY KEY,
  writer_epoch INTEGER NOT NULL,
  last_seq INTEGER NOT NULL,
  last_turn INTEGER NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS agent_events (
  session_id TEXT NOT NULL,
  seq INTEGER NOT NULL,
  event_id TEXT UNIQUE NOT NULL,
  event_type TEXT NOT NULL,
  surface_op TEXT NOT NULL,
  turn INTEGER NOT NULL,
  step INTEGER NOT NULL,
  attempt INTEGER NOT NULL,
  writer_epoch INTEGER NOT NULL,
  payload JSONB NOT NULL,
  occurred_at TEXT NOT NULL,
  schema_version TEXT NOT NULL,
  PRIMARY KEY (session_id, seq)
);

CREATE INDEX IF NOT EXISTS idx_agent_events_type_surface
ON agent_events(session_id, event_type, surface_op, seq);

CREATE TABLE IF NOT EXISTS agent_event_tombstones (
  session_id TEXT PRIMARY KEY,
  deleted_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
