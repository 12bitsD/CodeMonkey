# CodeMonkey 以 nextloop 为核心的多 Agent 优化方案

日期：2026-11-25

## 目标与顺序

核心目标是先用 nextloop 改造单 Agent 执行内核，再用 agent4novel 的产物版本、写前 CAS、人工关卡和配置快照完善多 Agent 工作流。

不做整体替换，不引入 Node.js 服务，不改变现有前端 SSE 合约。

顺序：

1. nextloop 执行内核。
2. GraphGenerationOrchestrator 多 Agent 调度。
3. Deep Learn 垂直链路。
4. agent4novel 式产物与配置治理。

## 目标架构

```text
FastAPI / 现有前端 SSE
          |
          v
GraphGenerationOrchestrator
  角色、依赖、节点级并发、业务 checkpoint、部分失败策略
          |
          v
AgentExecutionEngine（深层执行模块）
  隐藏 nextloop AgentLoop/Harness、预算、恢复、工具和 Delivery
          |
          +-- ModelProvider Adapter -> UnifiedLLMClient（保留）
          +-- PostgreSQL EventStore Adapter
          +-- ToolRuntime -> search / image / notes / memory
          +-- Delivery Adapter -> 现有 SSE + stable event IDs
          |
          v
PostgreSQL 业务快照、产物版本、执行事实与 Trace
```

核心原则：

- CodeMonkey Orchestrator 负责“多个 Agent 如何协作”。
- nextloop 负责“每个 Agent 如何可靠执行”。
- 每个节点 Agent 使用独立 nextloop Session，不能把全部节点塞进一个 Session。
- 外层没有业务 checkpoint，就不能只包装 `chat_json()` 声称完成优化。

## 模块设计

### 1. AgentExecutionEngine（核心深层模块）

建议位置：`backend/services/agent_runtime/engine.py`

外部 Interface 只保留三个动作：

```python
execute(request) -> AgentExecutionResult
recover(session_id) -> AgentRecoveryResult
cancel(session_id, cause="user_stop") -> bool
```

`AgentExecutionRequest` 包含：

- `session_id`
- `operation_id`
- `agent_role`
- `input`
- `config`
- 可选 tools
- 可选 preview sink

模块内部负责：

- nextloop AgentLoop/Harness 生命周期；
- Provider、Store、Tool、Delivery 适配；
- 输入去重、预算、取消和恢复；
- Tool effect 与资源锁；
- committed result 与 preview 的区分；
- 错误分类与恢复状态。

这样 GraphGenerationOrchestrator 不需要理解 nextloop 的所有接口和不变量，后续 Deep Learn 也能复用同一个执行模块。

### 2. ModelProvider Adapter

建议位置：`backend/services/agent_runtime/model_provider.py`

保留 `UnifiedLLMClient` 的：

- OpenAI-compatible 配置；
- Provider fallback；
- 超时与错误分类；
- 现有模型配置。

必须明确唯一重试所有者：

- nextloop 控制 Step/Attempt 节奏；
- 每次 nextloop Attempt 内，现有客户端只做一次主 Provider 调用和必要的 fallback，不再叠加指数 retry；
- 禁止形成 nextloop retry × UnifiedLLMClient retry 的重试风暴。

### 3. PostgreSQL EventStore Adapter

建议位置：`backend/services/agent_runtime/postgres_store.py`

- 满足 nextloop EventStore Protocol。
- 必须通过 `nextloop.testing.check_event_store()`。
- 实现原子 append、writer fencing、Surface/Recovery read、Session 删除与必要 lease。
- 不把 SQLite 作为生产第二事实源。
- 与现有业务快照分开建模，但明确事务和一致性边界。

### 4. GraphGenerationOrchestrator

建议位置：`backend/services/graph_generation/orchestrator.py`

负责：

- Curriculum Architect / Content Generator / Integration Agent 的角色映射；
- 节点与依赖校验；
- 节点级并发（继续 `Semaphore(8)` 和 `FIRST_COMPLETED`）；
- 节点状态与业务 checkpoint；
- 节点失败的非致命策略与 Integration 降级；
- 现有 `skeleton/node_ready/node_error/integration_done/done` SSE；
- 重连时按稳定事件序号补发，不重复渲染。

Session 建议：

```text
graph:{run_id}:planner
graph:{run_id}:node:{node_id}
graph:{run_id}:integration
```

## nextloop 核心改造阶段

### P0：隔离多 Agent 原型

- 优先 PyPI 稳定版 `1.1.0`，不跟随 main。
- Fake Provider + SQLite + 3 个内容节点，完全不接生产。
- 验证外层调度与 nextloop 的组合，而不是只调用一次 chat_json。
- 在 Planner 返回、Skeleton 保存、节点保存、Integration、Plan 创建和 Delivery 前后强杀进程。
- 验证恢复只补缺失节点，不重复创建 Plan，不重复渲染事件。

通过条件：原型证明多 Agent 调度可保留，且恢复确实有收益，才进入 PostgreSQL 适配。

### P1：核心适配层与旁路实现

完成四个模块：

- AgentExecutionEngine
- ModelProvider Adapter
- PostgreSQL EventStore Adapter
- GraphGenerationOrchestrator

要求：

- 现有 `generate_graph_v2_stream` 只保留薄 facade，业务调用方不改。
- 使用 `AGENT_RUNTIME=legacy|nextloop` 开关支持即时回退。
- 用录制响应和故障注入做对比，不通过双倍真实 LLM 调用做 shadow。
- 保留现有 Pydantic、Prompt 配置和部分失败策略。

### P2：图谱生成恢复与去重

- 为 graph run/node/artifact/delivery 建立业务 checkpoint。
- 支持按 run_id 查询与恢复。
- SSE 断线后从稳定序号补发；关闭 subscription 与取消 Turn 分开处理。
- Plan 创建使用稳定 operation_id，恢复不会重复创建。
- Linux 容器完成真实故障注入后才切换默认实现。

### P3：Deep Learn 接入同一执行内核

- DeepLearnService 继续决定教学状态转换。
- 回答、评估、图片、记忆和笔记按操作映射到 nextloop。
- 笔记保存、图片上传使用稳定 operation_id 与幂等策略。
- 只有真正需要多 Step、工具调用、预算或恢复的部分接入，不把每次普通文本调用都包装成复杂 Turn。

## agent4novel 的进一步优化

### 1. 声明式业务工作流

在 Orchestrator 中声明：

- stepId
- outputKind
- consumes
- gateBefore / gateAfter（仅业务需要处使用）

启动时检查重复步骤、非法依赖、缺失实现和地址错误。Deep Learn 仍保留教学状态机，不强套固定 DAG。

### 2. Artifact 与输入版本

为 skeleton、node content、integration、评估、图片和笔记记录：

- artifact ID 与 version；
- 实际输入的 `kind/id/version`；
- agent role 和 config hash；
- pending/approved 或对应的业务状态。

恢复时只读取精确的上游版本，不静默使用最新内容替代。

### 3. 写前 CAS 与配置冻结

- 模型调用前保存输入引用、Session revision 和 config hash。
- 模型调用在事务外执行。
- 写入前重新检查基线；旧 revision 返回冲突，不自动用最新状态重放副作用。
- 同一次操作使用同一配置快照，下一次操作重新读取配置。

### 4. 人工关卡与失败作用域

- 只在笔记定稿、综合测试通过等业务需要处设置 Gate。
- 不给所有教学步骤增加审批。
- 错误绑定当前 run/step/config，成功推进或配置变化后清除。
- 失败记录有界，避免跨步骤残留。

### 5. 独立 Prompt Lab

- 同一输入可重复执行，保存实际 Prompt、配置、输出和 Schema。
- Fake 与真实 Step 使用同一契约。
- 不写学习进度，用于比较 Prompt 和输出质量，避免与架构迁移混杂。

## 验收场景

### 多 Agent 行为

- Planner/Map/Reducer 角色和输出结构不变。
- 节点级并发和 FIRST_COMPLETED 顺序体验不回退。
- 单节点失败不阻塞其他节点，Integration 失败仍安全降级。
- 不共享 Session writer，不出现跨节点状态污染。

### 故障与恢复

分别注入：

- Planner 返回前后；
- Skeleton 保存前后；
- 节点模型返回前后；
- 节点 artifact 保存前后；
- Integration 前后；
- Plan 创建前后；
- Delivery 前后。

每次都要验证：

- 只补缺失或失败节点；
- 不重复创建 Plan；
- 不重复保存笔记或上传图片；
- 不自动重放未知非幂等副作用；
- 不重复渲染 SSE；
- Pending Input 不丢失、不重复。

### 性能与兼容

- 全部现有 Deep Learn、Graph 和 API 回归测试通过。
- 现有 SSE 事件结构不变。
- TTFT 和完整生成时间以当前实现为基线，目标回退不超过 10%；超出则先优化适配层而不是扩大迁移。
- Linux 容器通过真实进程强杀、PostgreSQL 并发和 SSE 重连测试。
- 用户的 run/recover/history 必须绑定当前用户，不能跨用户恢复。

## 不建议事项

- 不整体替换 Planner/Map/Reducer。
- 不引入 Node.js 侧车服务。
- 不使用 SQLite 作为生产第二事实源。
- 不首批引入 MCP、stdio worker 或跨语言运行时。
- 不把 nextloop lease 当作多实例分布式锁。
- 不让 nextloop 与现有客户端同时控制重试。
- 不为每个普通文本响应都建立复杂 Turn。

## 最终落地原则

先做一个小型多 Agent 原型证明“外层调度 + nextloop 执行”可行，再投入 PostgreSQL Store 和生产适配。先用执行可靠性收益验证内核，再用 agent4novel 的产物和配置治理增强可追溯性，避免一次性大重写。


## 实施状态与灰度条件（2026-12-01）

### 已完成代码范围

- P0–P2：nextloop 执行内核、PostgreSQL EventStore、Graph 三阶段编排、业务 checkpoint、稳定 `run_id/seq`、历史事件重放、前端 v2 图谱组装与断线恢复。
- 首页使用 `/api/ai/generate-graph-v2`；legacy 与 nextloop 共用同一 SSE 契约。legacy 重连不支持 checkpoint 时，前端重新生成，但 Plan 继续使用同一幂等键。
- Graph run 在 SSE 响应前绑定用户；跨用户接管或恢复返回 403，未知恢复返回 404。
- 单节点失败发送含 `node_id` 的 `node_error`，其余节点和 Integration 继续；Planner 失败发送 `PHASE1_FAILED`。
- P3：Deep Learn 保留教学状态机和逐 token 教学流；结构化评估与完成笔记可选择 nextloop 执行。普通聊天、题目讲解与图片触发的流式链路不强行包装成复杂 Turn。
- 完成笔记、用户笔记和图片上传使用稳定 operation/确定性 ID，避免重试产生重复记录或对象。
- 产物治理：nextloop 执行记录 `input_refs`、请求快照、配置哈希和 pending/complete 状态；输入或配置变化以及过期完成写入会返回冲突。
- Graph 使用声明式步骤定义，启动时校验重复步骤、依赖顺序和 Prompt factory，执行时校验 Agent 角色地址。
- 管理员 Prompt Lab 支持重复执行同一 Prompt 配置，保存实际 Prompt、参数、Schema 和输出，不创建 Plan、学习 Session 或笔记。
- 生产 Graph 编排器不创建内存假 Plan；真实 Plan 由 `/api/plans` 的幂等接口创建。

### 新增数据库 migration

按顺序执行：

1. `2026-11-25_agent_event_store.sql`
2. `2026-11-26_graph_generation_checkpoints.sql`
3. `2026-12-01_graph_generation_run_owners.sql`
4. `2026-12-01_agent_artifacts.sql`

这些 migration 只新增表和索引，不需要删除或重建现有业务表。

### 灰度步骤

1. 部署代码时保持 `AGENT_RUNTIME=legacy`，先验收首页 v2 的现有三阶段生成、Deep Learn 和 Plan 创建。
2. 仅对内部验收环境设置 `AGENT_RUNTIME=nextloop`，验证真实整图、断线重连、单节点失败、综合评估和完成笔记。
3. 检查 `graph_generation_runs`、`graph_generation_events` 与 `agent_artifacts`，确认用户归属、连续序号、配置快照和产物状态正确。
4. 对比首事件时间与完整生成时间。以同环境多次测量为准，若稳定回退超过 10%，暂停扩大流量并先优化适配层。
5. 确认无重复 Plan、笔记、图片，无跨用户恢复后，再扩大内部验收范围。

### 回滚

将 `AGENT_RUNTIME` 改回 `legacy` 并重启后端即可回退执行内核。新增表可保留，前端 v2 在 legacy 下仍受支持；不需要执行破坏性数据库回滚，也不影响服务器上的其他网站或服务。


### 实测验收记录

- 真实整图：legacy 与 nextloop 均生成 6/6 节点，无错误。此次 legacy 首事件 5.713 秒、总耗时 50.928 秒；nextloop 首事件 6.024 秒、总耗时 38.275 秒。单次结果只作为基线，不作为稳定性能结论。
- 真实 Deep Learn：完成笔记首次生成 18.555 秒；相同 operation 重放 0.001 秒、内容一致且未增加模型调用。真实结构化评估通过 Pydantic 契约。
- 前端：45 个 Vitest 文件共 200 项通过，10 个 Playwright 场景通过，lint 与生产构建通过。
- Linux：关键执行、故障、恢复、PostgreSQL、Deep Learn 组 83 项通过；ID 兼容、Plan 过滤与 Prompt Lab 追加组 27 项通过。
- 全量数据库测试使用独立临时 PostgreSQL，避免共享 Supabase session pool 的连接上限影响测试结果。
- Windows 后端自动化全集：507 项通过、1 个环境相关跳过、0 失败（共 508 项；`tests/manual` 为需要手动服务的外部脚本，不纳入自动化全集）。
