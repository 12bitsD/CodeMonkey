# nextloop P0 隔离多 Agent 原型验证

日期：2026-11-25

## 分支与范围

- 分支：`feature/nextloop-agent-runtime-poc`
- 使用依赖：`nextloop==1.1.0`
- 未修改既有分支，未推送 GitHub，未接生产路由或线上数据库。

本阶段只验证“CodeMonkey 外层多 Agent 调度 + nextloop 单 Agent 执行内核”的组合。

## 新增原型

- `backend/services/agent_runtime/engine.py`
  - `execute`：通过 nextloop AgentLoop 执行独立 Session。
  - `recover`：关闭被中断的 Turn。
  - `cancel`：保留协作式取消入口。
- `backend/services/graph_generation/orchestrator.py`
  - Planner → 三个独立 Content Generator → Integration。
  - 每个节点使用独立 Session。
  - 保留节点级并发和 FIRST_COMPLETED。
  - 使用业务 checkpoint 跳过已完成阶段。
  - 恢复前先调用 nextloop Recovery。
- `backend/services/graph_generation/checkpoint_store.py`
  - 使用独立 SQLite 原型库保存业务 checkpoint 与去重后的 SSE。
- `backend/services/graph_generation/plan_repository.py`
  - 使用 run_id 保证 Plan 只创建一次。
- `backend/tests/unit/test_agent_runtime_poc.py`
  - 公开行为测试，不依赖生产数据库。

生产 `ai_service.py`、前端 SSE 和现有业务数据均未改动。

## 已验证行为

### 主链路

事件顺序：

```text
skeleton
node_ready × 3
integration_done
done
```

- 三个节点分别生成，Plan 创建次数为 1。
- Plan ID 为 `plan-run-1`。

### Integration 前崩溃恢复

- 第一次 Integration 执行前注入进程崩溃。
- 恢复时先关闭中断 Turn，再读取 checkpoint。
- 已完成的 skeleton 和三个节点不重复执行。
- 只补发 `integration_done` 和 `done`，此前 SSE 不重复。
- Plan 仍只创建一次。
- 再次恢复没有新增事件。

## 测试结果

```text
python -m pytest -q tests/unit/test_agent_runtime_poc.py tests/unit/test_deep_learn_streaming.py tests/unit/test_deep_learn_state_machine.py
35 passed in 15.57s
```

另外完成：

- `python -m compileall -q services/agent_runtime services/graph_generation`
- `git diff --check`
- nextloop 版本固定为 `1.1.0`。

## 已明确的下一步

P1 才能开始生产适配：

1. 保留现有 `UnifiedLLMClient`，明确唯一重试所有者，避免嵌套重试。
2. 实现 PostgreSQL EventStore 并通过 nextloop 官方一致性测试。
3. 保持 `generate_graph_v2_stream` 的薄 facade 和现有 SSE 合约。
4. 使用 `AGENT_RUNTIME=legacy|nextloop` 回退开关。
5. 在 Linux 容器验证真实进程强杀、并发、恢复和 SSE 重连。

P0 只证明原型可行，不代表生产迁移、PostgreSQL 适配或线上恢复已经完成。
