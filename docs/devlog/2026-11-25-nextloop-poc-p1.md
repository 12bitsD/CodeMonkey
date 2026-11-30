# nextloop P1 核心适配验证

日期：2026-11-25

## 分支与范围

- 分支：`feature/nextloop-agent-runtime-poc`
- 未推送 GitHub，未接线上部署。
- 默认 `AIService` 仍走 legacy，只有显式注入 nextloop facade 才使用新路径。

## 已完成

### ModelProvider

`backend/services/agent_runtime/model_provider.py`

- 将 nextloop CandidateRequest 转换为现有 `LLMMessage`。
- 每次 nextloop Attempt 仅调用一次现有 `UnifiedLLMClient`，设置 `max_retries=1`，避免嵌套重试。
- 保留输入/输出 token usage。
- 测试通过。

### PostgreSQL EventStore

`backend/services/agent_runtime/postgres_store.py`

实现：

- Session 枚举与 tombstone 删除；
- writer attach/check/renew/has_writer；
- 原子事件追加与连续 seq；
- 相同事件重试幂等返回；
- Event ID 内容冲突拒绝；
- 失败批次回滚；
- Surface 与 Recovery 读取；
- 未知 Schema 失败关闭。

新增迁移：

- `backend/sql/2026-11-25_agent_event_store.sql`
- `backend/schema.sql` 同步新增 `agent_event_writers`、`agent_events`、`agent_event_tombstones`。

验证：

- `nextloop.testing.check_event_store()` 官方契约通过。
- 同一 Session 四次并发 attach 得到 writer_epoch 1/2/3/4。

### 可回退 facade

`backend/services/graph_generation/facade.py`

- `runtime=legacy` 保留原 SSE。
- `runtime=nextloop` 将新编排器事件序列化为相同 SSE 格式。
- 未配置 nextloop factory 时明确失败，不静默回退。

`AIService` 新增可选 `graph_facade` 注入点：

- 默认 `None` 时仍调用原 `_generate_graph_v2_stream_legacy`。
- 注入后由 facade 决定运行路径。
- 每次新图生成独立 `graph-{uuid}` run_id。

## 验证结果

```text
python -m pytest -q tests/unit/test_graph_generation_facade.py tests/unit/test_agent_runtime_poc.py tests/unit/test_agent_runtime_model_provider.py tests/unit/test_postgres_event_store.py tests/unit/test_generate_graph_fallback.py tests/unit/test_generate_graph_prompt_config.py tests/unit/test_ai_graph_repair.py tests/unit/test_graph_generation_timeout_budget.py
14 passed in 44.63s
```

P0 与 Deep Learn 相关回归累计 35 项通过，P1 与图谱/Store/facade 回归 14 项通过。

同时完成：

- `python -m compileall -q services/agent_runtime services/graph_generation services/ai_service.py`
- `git diff --check`

## 尚未完成

- 生产 graph artifact、run/node/delivery checkpoint 与恢复 API。
- 生产 Prompt 到 nextloop 的完整输出映射。
- SSE 断线重连和后台 run worker。
- Plan 创建的稳定 operation_id 与恢复去重。
- Linux 容器故障注入、真实 LLM 验收和性能基线比较。
- `legacy|nextloop` 的部署配置与默认切换。

P1 只证明核心适配可行，不代表生产迁移已完成。
