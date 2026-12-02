---
name: concepttree
description: Plan dependency-aware learning paths and run a 12-state deep-learning tutor via the ConceptTree CLI or MCP server. Use when a user wants to learn a topic, needs a prerequisite knowledge graph, wants step-by-step concept teaching with comprehension checks and quizzes, or needs rendered PNG/HTML learning artifacts.
---

# ConceptTree Agent Harness

ConceptTree turns a learning goal into a dependency-aware knowledge graph (DAG) and coaches a learner through each node with adaptive teaching, probing questions, mastery checks, quizzes, notes, and visual artifacts.

All capabilities are **stateless nodes**: JSON in, JSON out. You (the Agent) hold the state (`session.json` or tool arguments) and decide how to present each step to the user.

## Setup

- **CLI**: `pip install "concepttree-harness[render]"` (or `uvx --from "concepttree-harness[render]" concepttree ...`)
  - Set `LLM_API_KEY` (plus optional `LLM_BASE_URL`, `LLM_MODEL`; defaults to Kimi `kimi-k3` at `https://api.moonshot.cn/v1`).
  - For PNG rendering, install Chromium once: `playwright install chromium`.
- **MCP**: `pip install "concepttree-harness[render,mcp]"`, then register `concepttree-mcp` (stdio). Tool names use hyphens (`plan-generate`, `session-decide`, `render-graph`, ...).

## Input / Output Contract

- CLI commands accept `--input '<json>'`, `--input payload.json`, or `--input -` (stdin).
- Success: `{"success": true, "data": {...}}` (plus `"artifacts": {"png": "...", "html": "..."}` when rendering).
- Failure: exit code `1` with `{"success": false, "error": {"code": "...", "message": "..."}}`.
- Inspect exact input/output JSON Schemas anytime:
  `concepttree schema plan-generate` / `concepttree schema session-decide`

## Workflow 1 — Plan a Learning Path

### Fast path (recommended default)
Run the full 3-phase pipeline (skeleton → 8-way concurrent node content → cross-node dedup):

```bash
concepttree plan generate --render --out-dir ./artifacts \
  --input '{"interpretation": "理解反向传播的计算过程", "original_input": "我想学反向传播，会 Python 但数学不太好", "learning_purpose": "apply", "language": "zh-CN"}'
```

- `--stream` emits NDJSON progress events (`skeleton`, `node_ready`, `integration_done`, `done`) instead of a single final JSON.
- `data.nodes` already has cross-node duplicate topics removed.

### Composable atomic nodes (when you want human-in-the-loop edits)
1. `concepttree parse-goal` — raw user text → `{title, interpretation, backgroundSummary, ...}`.
2. `concepttree plan skeleton` — `interpretation` → `{nodes: [{id, name, domain}], edges: [{from_node, to_node}], targetNodeId}`.
   - Pause here to let the user edit/reorder the skeleton before spending LLM calls on node content.
3. `concepttree plan node` — `{interpretation, node_id, skeleton}` → `{node_id, why, what, mastery, prompt, resources}`.
4. `concepttree plan integrate` — `{learning_goal, contents}` → `{revised_nodes}`.
5. `concepttree recommend-next` — `{graph, user_profile, learning_history, learning_goal}` → `{recommendedNodeId, reason}`.

## Workflow 2 — Deep-Learn Tutor Loop

Use `--state session.json` so every state-changing command reads and writes the session file automatically. `session init` and `session decide` **never call an LLM**.

1. **Initialize & start**
   ```bash
   concepttree session init --state session.json --input '{"node_id": "n2", "what_list": ["链式法则定义", "外层求导", "内层求导"]}'
   concepttree session decide --state session.json --input '{"event": {"kind": "command", "command": "continue"}}'
   ```
2. **Teach the current concept** (`mode`: `normal` | `expand` | `reteach` | `probe_stuck` | `review_weak`)
   ```bash
   concepttree teach --state session.json --render --out-dir ./artifacts --input '{"node_name": "链式法则", "mode": "normal"}'
   ```
   Present `data.teaching.content` and `data.teaching.questions` to the learner. Session is now `QUESTIONING`.
3. **Assess the learner's answer**
   ```bash
   concepttree assess-answer --state session.json --input '{"question": "...", "user_answer": "..."}'
   ```
   Read `data.decision` (computed by ConceptTree's pedagogical policy):
   - `action="teach"`, `teach_mode="probe_stuck"` → learner missed twice; call `teach` with `mode="probe_stuck"` (ask where they are stuck, do not give the answer away).
   - `action="show_commands"` → ask the learner: `continue` / `expand` / `skip` / `reteach`, then feed it to `session decide` (`{"event": {"kind": "command", "command": "continue"}}`).
   - `action="check_readiness"` → call `check-readiness`.
4. **Comprehensive quiz**
   - `check-readiness` → if ready, ask `session decide` with `confirm_test`, then `generate-quiz` (3 questions).
   - For each quiz answer: `assess-answer` with `"is_test": true`. When `decision.action == "final_judge"`, call `judge-quiz`.
   - If passed: `generate-note` → returns Markdown note and marks the session `COMPLETED`. Then `update-memory` to extract long-term learning patterns.
   - If failed: offer `not_ready` (targeted weak-point review) or `restart` via `session decide`.

## Rendering Artifacts

- `concepttree render graph --input plan.json --out-dir ./artifacts`
- `concepttree render diagram --input diagram.json --out-dir ./artifacts` (accepts a `DiagramSpec`)
- `concepttree render note --input '{"title": "...", "markdown": "..."}' --out-dir ./artifacts` (supports KaTeX)

Use the **PNG** when you want to inspect the diagram visually or attach an image for the user; share the **HTML** file when the user wants a standalone offline document.
