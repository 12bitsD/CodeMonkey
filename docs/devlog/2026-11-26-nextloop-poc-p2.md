# nextloop P2 checkpoint、幂等与 SSE 恢复

日期：2026-11-26

## 分支与范围

- 分支：`feature/nextloop-agent-runtime-poc`
- 未推送 GitHub，未部署到线上。
- 默认 `AGENT_RUNTIME=legacy`，只有显式配置为 `nextloop` 才启用新路径。

## 已完成实现

### PostgreSQL graph checkpoint

- 新增 `graph_generation_checkpoints` 与 `graph_generation_events`。
- `PostgresCheckpointStore` 支持业务 checkpoint、事件去重和稳定 `run_id/seq`。
- SQLite 原型与 PostgreSQL 实现输出一致的事件结构。
- 恢复时跳过已完成节点，Integration 与 Plan 不重复执行。

### Plan 创建幂等

- `POST /api/plans` 支持 `Idempotency-Key`。
- 同一 key 重试返回相同 Plan，不重复插入 plans/nodes/edges。
- 前端 `plansApi.create` 支持传递 `idempotencyKey`。
- HomePage 一次生成操作在重试间复用同一个 `operationId`，成功后才清空。

### SSE 与恢复

- 后端 SSE 统一包含 `run_id` 和 `seq`。
- `X-Run-ID` 用于运行对账，`Last-Event-ID` 用于恢复。
- nextloop 通过 `orchestrator.resume()` 从 checkpoint 恢复并只补发 after 之后的事件。
- legacy 请求恢复返回 409，不伪造断点续跑或重复执行。
- `GraphGenerationFacade` 支持 `resume`。
- `runtime_factory` 接入 PostgreSQL EventStore、PostgreSQL checkpoint 和 UnifiedModelProvider。
- 前端 `aiApi.generateV2` 支持 `operationId`、`lastEventId` 并返回 `runId`。

### nextloop 配置

- `AGENT_RUNTIME=legacy|nextloop` 可配置，默认 legacy。
- `GRAPH_RUNTIME_STATE_DIR` 可配置。
- `AIService` 只有显式配置 nextloop 才创建新 facade。

## 测试结果

后端最终全量相关回归：

```text
58 passed in 184.52s
```

覆盖：

- nextloop 官方 EventStore 契约与并发 writer。
- 三节点主链路与 Integration 前崩溃恢复。
- PostgreSQL checkpoint 顺序事件与恢复去重。
- SSE run_id/seq、Last-Event-ID 和 legacy 409。
- Plan 创建幂等与既有 Plan 管理。
- 图谱 fallback、prompt config、repair、timeout、Deep Learn 状态与流式行为。

前端最终全量回归：

```text
45 test files, 198 tests passed
2 Playwright tests passed
lint passed
build passed
```

另外完成：

- Python compileall
- `git diff --check`
- 调试日志清理检查

## 测试隔离问题及修复

全量回归中曾出现同一恢复测试单独通过、连跑失败。根因是 `tests/unit/conftest.py` 用同名 `reset_database` 覆盖根 fixture 但不清理数据库，导致前一测试的 checkpoint 残留。

已在 `test_graph_generation_postgres.py` 内显式清空 graph 表，修复后全量通过。没有通过放宽断言或删除恢复测试来规避。

## Linux 容器验证

随后启动 Docker Desktop，使用 `docker compose run --rm --no-deps` 和只读测试目录挂载，在 Python 3.11 Linux 容器中执行同一组 58 项回归：

```text
58 passed, 1 warning in 269.48s
```

覆盖 PostgreSQL EventStore、崩溃恢复、Plan 幂等、SSE 恢复、Graph 与 Deep Learn。未启动 postgres 或其他应用容器。

Windows 与 Linux 均有通过结果。该结果仍不代表线上已经切换，真实 LLM 性能与生产 Prompt 映射仍需单独验收。

## 上线前仍需完成

1. 执行 `2026-11-25_agent_event_store.sql` 和 `2026-11-26_graph_generation_checkpoints.sql`。
2. Linux 容器故障恢复与 SSE 重连已完成，无需重复执行。
3. 验证真实 Prompt 输出映射、性能基线与 Plan 创建响应一致性。
4. 保留 `AGENT_RUNTIME=legacy`，分批验收后再考虑启用 nextloop。
