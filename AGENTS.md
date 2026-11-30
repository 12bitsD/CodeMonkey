# AGENTS.md — AI Session 入口与 Bits’s Coding Style

## 业务契约入口

开始任何业务开发前，先阅读 `docs/spec/CLAUDE.md`（项目布局、技术栈、API 响应格式、数据库占位符、前端 `services/api.js` 唯一入口等硬性契约）。

- 后端契约：`docs/spec/后端-通用规范.md`
- 前端架构：`docs/spec/前端-架构总览.md`
- 进度与日志：`docs/spec/进度总览.md`、`docs/devlog/DEVLOG.md`

## Bits’s Coding Style

Version: v0.7.1 (`min_version = "0.7.1"` in `bits.toml`).

Canonical documents: `STYLE.md` and `PROTOCOL.md` from https://github.com/12bitsD/bits-style.

所有 `bits` 命令统一在**仓库根目录**执行，确保 `.` 扫描、`--diff` 与配置中的 `[[layers]]` 路径前缀一致。

### Workflow

1. Run `bits style check --diff --commit origin/main --config bits.toml --format compact` (add `--violations-only` when warnings are noisy) or `bits style report . --config bits.toml --json` for full triage.
2. Fix high-confidence violations first: dependency cycles, unreachable code, unused imports, empty or bare-return catch-all (`except Exception: return`), `nonlocal` cross-closure mutation, parameter reassignment, nested ternaries (including parenthesized), unbraced JS control blocks, 80-column lines (outside strings/templates/URLs), real nesting (>3) / cyclomatic complexity (>10), shared mutable class attributes (`BCS018`), and `[[layers]]` / `bits:spec(pure)` boundaries (`BCS017`).
3. Follow `hotspots` (exact high-weight lines) and `prescription` (target structural fix) on diagnostics instead of guessing or gaming counters.
4. Run the project’s formatter, lint, and real tests after every batch of fixes:
   - Backend (`ConceptTree/backend`): `venv/bin/black .`, `venv/bin/flake8`, `venv/bin/python -m pytest -q`
   - Frontend (`ConceptTree/frontend`): `npm run lint`, `npm run test:unit`, `npm run build`
5. Use `bits style fix --diff --commit origin/main` for deterministic whitespace fixes, and `bits style report --diff --commit origin/main --format markdown` for PR review summaries.

### Guardrails

- Do not perform mechanical rewrites or game metrics to reach zero violations.
- Do not change external JSON, Pydantic, FFI, ABI, or framework callback contracts (including `{success, data/error}` envelopes, DB `?` placeholders, and `services/api.js` signatures) to satisfy a rule.
- Keep line width (<=80), function size (<=48 lines), and local variables (<=10) tight through genuine simplification and clean decomposition — never by cramming unreadable nested ternaries, packing unrelated values into anonymous tuples, or manufacturing single-caller thin wrappers.
- Act on design-mechanics prescriptions: return structured results instead of mutating multiple out-param containers; group repeated data clumps into value objects; eliminate tramp-data forwarding; use keyword-only `*` / typed options for adjacent same-type primitive params; consolidate repeated string `if/elif` dispatch; delete dead private helpers/constants.
- Practice honest class-oriented design (`BCS018`): plain data uses `@dataclass(frozen=True)` / plain objects; stateful classes own their invariants behind domain methods (Tell, Don't Ask); constructors stay inert; move methods that never touch `self`/`this` to module-level pure functions.
- Keep constants and default config values at a single source of truth (`BCS019`): extract repeated domain literals (env var names, status/error tokens, paths, protocol events, `timeout=...`) into named `UPPER_SNAKE_CASE` / `const` constants; never alias inline JSON/dict field names (`row["todo_id"]`) into noisy `FIELD_TODO_ID` constants.
- `bits:allow(rule): reason` is only for external hard contracts (e.g. FastAPI module-level `app`/`router` registries). `bits:prove(rule[, test=name]): minimal reason; concrete risk` is for warnings only, max 1 new per diff, and requires independent Critic/human approval. Unused `allow`/`prove` annotations are hard errors (`BCS015`).
- Keep `pure = true` `[[layers]]` modules (`frontend/src/utils/**`, `deep_learn/state_machine.py`, `deep_learn/legacy_mermaid.py`) free of direct or transitive IO (`BCS017`), and respect `forbid_imports` layer contracts in `bits.toml`.
- `unsupported` files (`.sh`, `.ps1`) are skipped in directory/`--diff` scans but never count as covered. Compile errors, formatter errors, and real test failures remain hard failures.

## Human-in-Code Wiki

**Wiki 同步**：修改 `docs/wiki/manifest.json` 追踪的后端符号，或 CI 报 `WIKI_*` 错误时，先读 `docs/wiki/README.md`。协议与 CLI 由独立仓库 [`12bitsD/human-in-code-wiki`](https://github.com/12bitsD/human-in-code-wiki)（`v0.1.0`）提供。

1. 按代码 diff 更新 `docs/wiki/annotations.json`（导读与逐行注释）和 `docs/wiki/flows.json`（四要素、数据变化、连线契约）；符号重命名/拆分时同步修改 `manifest.json` 锚点。
2. 运行 `wiki-sync sync`（本地开发 venv 安装：`ConceptTree/backend/venv/bin/pip install "git+https://github.com/12bitsD/human-in-code-wiki@v0.1.0"`）重新锚定行号与哈希，并重新生成 `docs/wiki/dist/` 与 `walkthrough.md`（生成产物不手改）。
3. 完成标准：`wiki-sync check` 通过（退出码 0），且 `docs/wiki/` 变更与源码改动在同一提交中。
