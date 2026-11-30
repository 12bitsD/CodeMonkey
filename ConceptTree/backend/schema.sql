CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS user_profiles (
  id TEXT PRIMARY KEY,
  user_id TEXT UNIQUE NOT NULL,
  occupation TEXT,
  education TEXT,
  programming_level TEXT DEFAULT '入门',
  math_level TEXT DEFAULT '入门',
  abilities JSONB DEFAULT '[]'::jsonb,
  mastered_knowledge JSONB DEFAULT '[]'::jsonb,
  updated_at TIMESTAMPTZ DEFAULT now(),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS plans (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  title TEXT NOT NULL,
  original_input TEXT,
  target_node_id TEXT,
  progress INTEGER DEFAULT 0,
  total INTEGER DEFAULT 0,
  status TEXT DEFAULT 'active',
  last_access_at TIMESTAMPTZ DEFAULT now(),
  created_at TIMESTAMPTZ DEFAULT now(),
  FOREIGN KEY (user_id) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS nodes (
  id TEXT PRIMARY KEY,
  plan_id TEXT NOT NULL,
  name TEXT NOT NULL,
  status TEXT DEFAULT 'unlearned',
  x DOUBLE PRECISION DEFAULT 0,
  y DOUBLE PRECISION DEFAULT 0,
  why TEXT,
  what JSONB DEFAULT '[]'::jsonb,
  mastery JSONB DEFAULT '[]'::jsonb,
  prompt TEXT,
  resources JSONB DEFAULT '[]'::jsonb,
  is_target BOOLEAN DEFAULT FALSE,
  domain TEXT,
  created_at TIMESTAMPTZ DEFAULT now(),
  FOREIGN KEY (plan_id) REFERENCES plans(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS edges (
  id TEXT PRIMARY KEY,
  plan_id TEXT NOT NULL,
  from_node_id TEXT NOT NULL,
  to_node_id TEXT NOT NULL,
  FOREIGN KEY (plan_id) REFERENCES plans(id) ON DELETE CASCADE,
  FOREIGN KEY (from_node_id) REFERENCES nodes(id) ON DELETE CASCADE,
  FOREIGN KEY (to_node_id) REFERENCES nodes(id) ON DELETE CASCADE,
  UNIQUE(plan_id, from_node_id, to_node_id)
);

CREATE TABLE IF NOT EXISTS learning_sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  plan_id TEXT NOT NULL,
  node_id TEXT NOT NULL,
  node_name TEXT,
  action TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT now(),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (plan_id) REFERENCES plans(id) ON DELETE CASCADE,
  FOREIGN KEY (node_id) REFERENCES nodes(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS deep_learn_sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  plan_id TEXT NOT NULL,
  node_id TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'INITIALIZING',
  current_concept_index INTEGER NOT NULL DEFAULT 0,
  difficulty_level INTEGER NOT NULL DEFAULT 3,
  wrong_count_current INTEGER NOT NULL DEFAULT 0,
  concepts_status JSONB NOT NULL DEFAULT '{}'::jsonb,
  weak_points JSONB NOT NULL DEFAULT '[]'::jsonb,
  recent_turns JSONB NOT NULL DEFAULT '[]'::jsonb,
  what_list JSONB NOT NULL DEFAULT '[]'::jsonb,
  conversation_summary TEXT,
  test_questions JSONB NOT NULL DEFAULT '[]'::jsonb,
  test_current_index INTEGER NOT NULL DEFAULT 0,
  test_results JSONB NOT NULL DEFAULT '[]'::jsonb,
  status TEXT NOT NULL DEFAULT 'in_progress',
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now(),
  ended_at TIMESTAMPTZ,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (plan_id) REFERENCES plans(id) ON DELETE CASCADE,
  FOREIGN KEY (node_id) REFERENCES nodes(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS notes (
  id TEXT PRIMARY KEY,
  plan_id TEXT NOT NULL,
  node_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  content TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now(),
  FOREIGN KEY (plan_id) REFERENCES plans(id) ON DELETE CASCADE,
  FOREIGN KEY (node_id) REFERENCES nodes(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS idempotency_keys (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  endpoint TEXT NOT NULL,
  response JSONB,
  created_at TIMESTAMPTZ DEFAULT now(),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS user_roles (
  user_id TEXT NOT NULL,
  role TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  granted_by TEXT,
  PRIMARY KEY (user_id, role),
  CONSTRAINT user_roles_role_check CHECK (role IN ('admin')),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (granted_by) REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS session_trace_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  request_id TEXT,
  event_type TEXT NOT NULL,
  event_name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'ok',
  started_at TIMESTAMPTZ,
  ended_at TIMESTAMPTZ,
  duration_ms DOUBLE PRECISION,
  provider TEXT,
  model TEXT,
  input_tokens INTEGER,
  output_tokens INTEGER,
  estimated_cost_usd NUMERIC(14, 6),
  retry_count INTEGER NOT NULL DEFAULT 0,
  error_code TEXT,
  attributes JSONB NOT NULL DEFAULT '{}'::jsonb,
  redacted_input TEXT,
  redacted_output TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY (session_id) REFERENCES deep_learn_sessions(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS admin_audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_user_id TEXT NOT NULL,
  action TEXT NOT NULL,
  resource_type TEXT NOT NULL,
  resource_id TEXT,
  request_id TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY (admin_user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_plans_user_status_access
ON plans(user_id, status, last_access_at DESC);

CREATE INDEX IF NOT EXISTS idx_nodes_plan_status
ON nodes(plan_id, status);

CREATE INDEX IF NOT EXISTS idx_edges_plan
ON edges(plan_id);

CREATE INDEX IF NOT EXISTS idx_notes_user_plan_created
ON notes(user_id, plan_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_learning_sessions_user_created
ON learning_sessions(user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_deep_learn_sessions_user_node_status
ON deep_learn_sessions(user_id, node_id, status);

CREATE INDEX IF NOT EXISTS idx_deep_learn_sessions_user_updated
ON deep_learn_sessions(user_id, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_idempotency_keys_user_created
ON idempotency_keys(user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_user_roles_role_user
ON user_roles(role, user_id);

CREATE INDEX IF NOT EXISTS idx_trace_events_session_created
ON session_trace_events(session_id, created_at, id);

CREATE INDEX IF NOT EXISTS idx_trace_events_user_created
ON session_trace_events(user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_trace_events_type_created
ON session_trace_events(event_type, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_admin_audit_actor_created
ON admin_audit_logs(admin_user_id, created_at DESC);

-- ─── Sprint 2 迁移：F1/F3 新增字段 ───────────────────────────────────────────
-- 学习目的（explore=了解领域 / apply=项目能用 / master=系统精通）
ALTER TABLE plans ADD COLUMN IF NOT EXISTS learning_purpose TEXT DEFAULT 'apply';
ALTER TABLE plans ADD COLUMN IF NOT EXISTS start_date TIMESTAMPTZ;
ALTER TABLE plans ADD COLUMN IF NOT EXISTS target_end_date TIMESTAMPTZ;
ALTER TABLE plans ADD COLUMN IF NOT EXISTS study_frequency TEXT DEFAULT 'flexible';
ALTER TABLE plans ADD COLUMN IF NOT EXISTS study_days_per_week INTEGER DEFAULT 3;
ALTER TABLE plans ADD COLUMN IF NOT EXISTS reminder_enabled BOOLEAN DEFAULT FALSE;
ALTER TABLE plans ADD COLUMN IF NOT EXISTS reminder_time TEXT;
ALTER TABLE plans ADD COLUMN IF NOT EXISTS reminder_timezone TEXT;
ALTER TABLE plans ADD COLUMN IF NOT EXISTS archived_reason TEXT;
ALTER TABLE plans DROP CONSTRAINT IF EXISTS plans_status_check;
ALTER TABLE plans
  ADD CONSTRAINT plans_status_check
  CHECK (status IN ('active', 'paused', 'archived'));

-- 节点阶段分组（地基/核心/应用等）
ALTER TABLE nodes ADD COLUMN IF NOT EXISTS phase TEXT;
ALTER TABLE nodes ADD COLUMN IF NOT EXISTS phase_order INTEGER DEFAULT 0;

-- 节点内容深度等级（1-4，由 learning_purpose 决定）
ALTER TABLE nodes ADD COLUMN IF NOT EXISTS depth_level INTEGER DEFAULT 2;

-- 各层内容缓存（避免重复调用 LLM），格式：{"1": "...", "2": "..."}
ALTER TABLE nodes ADD COLUMN IF NOT EXISTS content_cache JSONB DEFAULT '{}'::jsonb;

-- 节点扩展资源缓存（用于“搜索更多资源”持久化）
ALTER TABLE nodes ADD COLUMN IF NOT EXISTS resource_search_cache JSONB DEFAULT '{}'::jsonb;

-- 节点级目标完成日期，用于今日提醒和单节点节奏管理。
ALTER TABLE nodes ADD COLUMN IF NOT EXISTS target_end_date TIMESTAMPTZ;

-- Sprint DB Security: lock down public schema tables behind RLS.
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE nodes ENABLE ROW LEVEL SECURITY;
ALTER TABLE edges ENABLE ROW LEVEL SECURITY;
ALTER TABLE learning_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE deep_learn_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE idempotency_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE session_trace_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE admin_audit_logs ENABLE ROW LEVEL SECURITY;

ALTER TABLE users FORCE ROW LEVEL SECURITY;
ALTER TABLE user_profiles FORCE ROW LEVEL SECURITY;
ALTER TABLE plans FORCE ROW LEVEL SECURITY;
ALTER TABLE nodes FORCE ROW LEVEL SECURITY;
ALTER TABLE edges FORCE ROW LEVEL SECURITY;
ALTER TABLE learning_sessions FORCE ROW LEVEL SECURITY;
ALTER TABLE deep_learn_sessions FORCE ROW LEVEL SECURITY;
ALTER TABLE notes FORCE ROW LEVEL SECURITY;
ALTER TABLE idempotency_keys FORCE ROW LEVEL SECURITY;
ALTER TABLE user_roles FORCE ROW LEVEL SECURITY;
ALTER TABLE session_trace_events FORCE ROW LEVEL SECURITY;
ALTER TABLE admin_audit_logs FORCE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE users, user_profiles, plans, nodes, edges, learning_sessions, notes, idempotency_keys FROM PUBLIC;
REVOKE ALL PRIVILEGES ON TABLE deep_learn_sessions FROM PUBLIC;
REVOKE ALL PRIVILEGES ON TABLE user_roles, session_trace_events, admin_audit_logs FROM PUBLIC;

DO $$
BEGIN
  IF to_regrole('anon') IS NOT NULL THEN
    EXECUTE 'REVOKE ALL PRIVILEGES ON TABLE users, user_profiles, plans, nodes, edges, learning_sessions, notes, idempotency_keys FROM anon';
    EXECUTE 'REVOKE ALL PRIVILEGES ON TABLE deep_learn_sessions FROM anon';
    EXECUTE 'REVOKE ALL PRIVILEGES ON TABLE user_roles, session_trace_events, admin_audit_logs FROM anon';
  END IF;

  IF to_regrole('authenticated') IS NOT NULL THEN
    EXECUTE 'REVOKE ALL PRIVILEGES ON TABLE users, user_profiles, plans, nodes, edges, learning_sessions, notes, idempotency_keys FROM authenticated';
    EXECUTE 'REVOKE ALL PRIVILEGES ON TABLE deep_learn_sessions FROM authenticated';
    EXECUTE 'REVOKE ALL PRIVILEGES ON TABLE user_roles, session_trace_events, admin_audit_logs FROM authenticated';
  END IF;
END
$$;

CREATE TABLE IF NOT EXISTS auth_rate_limits (
  key TEXT PRIMARY KEY,
  failure_count INTEGER NOT NULL DEFAULT 0,
  window_started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  blocked_until TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_auth_rate_limits_blocked_until
ON auth_rate_limits(blocked_until);

CREATE TABLE IF NOT EXISTS password_reset_tokens (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT UNIQUE NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  requested_ip TEXT
);

CREATE INDEX IF NOT EXISTS idx_password_reset_tokens_user
ON password_reset_tokens(user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_password_reset_tokens_expiry
ON password_reset_tokens(expires_at);

ALTER TABLE users ADD COLUMN IF NOT EXISTS session_version INTEGER NOT NULL DEFAULT 0;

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

CREATE TABLE IF NOT EXISTS graph_generation_runs (
  run_id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_graph_generation_runs_user
ON graph_generation_runs(user_id, created_at DESC);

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
