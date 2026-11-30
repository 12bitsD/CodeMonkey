# nextloop 与 CodeMonkey 后端 Agent 架构对比及嵌入建议

日期：2026-11-24

## 结论

**不建议用 nextloop 整体替换后端。建议把它作为 Deep Learn 的执行与恢复内核，保留现有领域状态机、Prompt、模型客户端、PostgreSQL、FastAPI SSE 和课程图谱 Planner/Map/Reducer 流水线。**

nextloop 官方明确将其定位为“可嵌入的单 Agent 执行库”，不是 HTTP 服务或多 Agent 框架。因此，它最适合解决当前系统的执行事实、崩溃恢复、工具副作用和交付去重问题，而不是替代课程规划与教学决策。

## 调研依据

- nextloop README：模型、工具、存储与交付由应用提供；它是 library，不是 multi-agent framework。
  https://github.com/12bitsD/nextloop/blob/main/README.md
- nextloop ADR-0001：消费者拥有 multi-agent collaboration、产品行为、具体工具、Prompt 与部署。
  https://github.com/12bitsD/nextloop/blob/main/docs/adr/0001-embeddable-agent-loop.md
- 执行架构与不变量：EventStore 是事实源，Preview 不进入事实日志，Tool 在提交意图后才执行，Delivery 在最终事实提交后进行。
  https://github.com/12bitsD/nextloop/blob/main/docs/design/architecture.md
- 保证边界：不支持分布式 writer lease，也不承诺 exactly-once delivery/export。
  https://github.com/12bitsD/nextloop/blob/main/docs/design/guarantees.md
- Loop/Store/Provider/Tool/Delivery 接口与第三方 Store 一致性测试。
  https://github.com/12bitsD/nextloop/blob/main/docs/design/loop-interface.md
- Harness、预算、恢复、Outbox、Preview 与工具结果管理。
  https://github.com/12bitsD/nextloop/blob/main/docs/design/harness.md
- CodeMonkey 当前多 Agent 说明：`ConceptTree/MULTI_AGENT_ARCHITECTURE.md`。
- 当前实现：`backend/services/ai_service.py`、`backend/services/deep_learn/state_machine.py`、`backend/services/deep_learn/service.py`、`backend/services/llm/client.py`。

本次分析的 nextloop commit：`7210dc6f009d7c6d6629547e4b8ec2665f718519`，包版本 `1.1.0rc1`。

## 当前 CodeMonkey 实际包含两条 Agent 链路

### 图谱生成

`Curriculum Architect -> Content Generator x N -> Integration Agent`

- 自研 Planner/Map/Reducer。
- 节点内容由最多 8 个并发任务生成。
- `FIRST_COMPLETED` 驱动节点级 SSE。
- Pydantic 校验结构和内容。
- 单节点失败不阻塞其他节点，Integration 失败不阻塞最终图谱。

这是产品定制的多角色流水线，不是 nextloop 直接提供的功能。

### Deep Learn

- 自研教学状态机：TEACHING、QUESTIONING、EVALUATING、TESTING、GENERATING_NOTE 等。
- PostgreSQL 保存当前 Session 快照、当前概念、答题索引、弱点和最近对话。
- FastAPI SSE 输出教学、评估、图片和笔记事件。
- 领域服务负责教学、评估、测试、记忆与笔记生成。

它适合接入 nextloop 的 Turn/Event/Recovery，但教学状态转换仍应由 CodeMonkey 决定。

## 对比

| 维度 | 当前架构 | nextloop | 判断 |
| --- | --- | --- | --- |
| 多 Agent 角色编排 | 原生 Planner/Map/Reducer | 官方明确不提供 multi-agent framework | 图谱流水线保留 |
| 节点级并发 | 原生 Semaphore(8) + FIRST_COMPLETED | Tool 有并行批处理，但不等于多角色并行生成 | 现有实现更贴合首页体验 |
| 教学状态机 | 领域专用、可测试 | 通用 Turn/Step/Recovery | 保留领域状态机，接入通用执行层 |
| 执行事实 | 当前 Session 快照 + recent_turns | 有序 Event log 为事实源 | nextloop 明显更强 |
| 崩溃恢复 | 恢复快照，缺少不确定操作语义 | 恢复关闭中断事实，不自动重放已分派 Tool | 最值得引入 |
| 工具副作用 | 各服务自行处理，缺少统一 effect 模型 | READ_ONLY、IDEMPOTENT、NON_IDEMPOTENT、资源锁与审批 | 适合笔记、搜索、图片等能力 |
| 交付 | SSE 实时输出，缺少统一重放/去重 | 至少一次交付，稳定 final_message_id，由 owner 去重 | 值得接入，但前端也需支持 replay |
| 输入去重 | API 有局部幂等，学习 Turn 不统一 | input_id、Pending Input、冲突拒绝 | 值得用于回答和命令 |
| 预算控制 | LLM timeout/retry 为主 | step/model/tool/token/deadline 等 Turn 级预算 | 值得复用，避免定制更多规则 |
| 流式输出 | 业务 SSE 已定制 | Preview 与 committed Delivery 分离 | 可借鉴并做适配，不应直接替换前端协议 |
| 模型接入 | UnifiedLLMClient 已有 retry/backoff/fallback | OpenAI-compatible/Anthropic adapters + ModelProvider | 初期保留现有客户端并写适配器 |
| 存储 | PostgreSQL 业务数据 | 内置 Memory/SQLite；第三方 Store 需通过一致性测试 | 必须实现 PostgreSQL Store，避免双事实源 |
| 部署复杂度 | FastAPI + 当前容器 | Python 库、额外事件模型和适配器 | 小型接入可控，整体替换成本高 |
| 多实例协调 | 当前单容器较简单 | 内置 lease 只保证 same-host，不保证分布式 | 不能把它当水平扩展方案 |

## 优劣势

### nextloop 的优势

1. **把“发生过什么”变成可恢复事实**，而不只是保存当前状态。
2. **明确崩溃窗口**：Tool 已分派但结果未知时，不会盲目重试产生重复副作用。
3. **统一工具效果、资源锁、审批、预算、输入去重和 Trace**，减少各领域服务重复实现。
4. **Preview 与事实交付分离**，可保留流式体验，同时让恢复只处理已提交内容。
5. **有公开 Store 一致性测试与故障注入接口**，适合建立可验证的 PostgreSQL 适配器。

### nextloop 的劣势与接入成本

1. **不是多 Agent 课程编排器**，Planner/Map/Reducer 仍需我们实现。
2. **内置存储不是 PostgreSQL**，生产接入的主要工作是 Store 适配与迁移，不能简单 pip install 后替换。
3. **不承诺 exactly-once**，Delivery 与 Export 仍需幂等消费者。
4. **不解决分布式 writer 协调**，未来多实例仍需独立设计。
5. **当前为候选发布版本**，必须锁版本和 commit，并跑契约测试。
6. **Preview/SSE、现有 Session 快照和前端状态并不能自动兼容**，需要薄适配层。
7. 本地 Windows 全量测试暴露原生 worker/进程语义和计时相关失败，不能在未验证 Linux 部署的情况下直接迁移生产。

## 最值得嵌入的部分

### 1. Deep Learn 的 EventStore 与 Recovery（最高优先级）

将每次回答、命令、评估、测试推进和笔记生成映射为有序执行事实。现有 `deep_learn_sessions` 继续作为业务快照，nextloop Event log 作为执行历史，两者通过同一 `session_id` 关联并明确同步边界。

目标：后端崩溃后，可以知道某次评估或笔记保存是已完成、未开始还是结果未知，而不是只看到“最后状态”。

### 2. 工具副作用与幂等策略

优先接入这些具体能力：

- 保存用户笔记/完成笔记：按 `session_id + operation_id` 幂等。
- 联网搜索：READ_ONLY，可缓存和复用。
- 图片生成与上传：IDEMPOTENT，按稳定 operation_id 去重。
- 记忆更新：明确是否允许恢复重试，不能默认盲目重放。

nextloop 的 effect、resource lock、approval 和 operation_id 比各服务自行判断更统一。

### 3. Turn 预算、协议纠正和输入去重

复用 step/model/tool/token/deadline 预算，减少回答和工具调用的失控风险。使用稳定 input_id 处理用户重复点击、网络重试和恢复后的 Pending Input。

### 4. Trace Projection 与 Outbox

把 Model/Tool/Turn Trace 映射到 Admin 的用户、plan、node、session、turn 和 operation。Outbox 可用于可靠导出，但仍需接受至少一次语义并让消费者去重。

## 不建议现在嵌入的部分

- 不用 nextloop 替换 Curriculum Architect / Content Generator / Integration Agent 的角色分工。
- 不迁移到 SQLite 形成第二套业务事实源。
- 不首批引入 MCP、stdio worker 或跨语言工具运行时，当前业务没有足够收益，且增加运维和平台兼容成本。
- 不替换现有 UnifiedLLMClient、JSON Prompt Config、Pydantic 输出校验和前端 SSE 契约。
- 不将 nextloop lease 当成多实例分布式锁。
- 不在没有恢复场景测试的情况下直接替换整个 DeepLearnService。

## 推荐接入形态

```text
FastAPI / existing SSE
        |
        v
DeepLearnService（教学状态机与业务规则，保留）
        |
        v
NextloopDeepLearnAdapter（新薄层）
        |
        +-- ModelProvider adapter -> UnifiedLLMClient（保留）
        +-- ToolRuntime -> search / image / notes / memory（逐步接入）
        +-- PostgreSQL EventStore（新，必须通过 nextloop Store 一致性测试）
        +-- Delivery adapter -> 现有 SSE + stable event IDs
        |
        v
deep_learn_sessions 业务快照 + 用户学习数据（保留）
```

## 分阶段路径

### P0：隔离原型，不碰生产

- 优先使用 PyPI 稳定版 `1.1.0`；如需验证 `main` 的候选功能，再锁定具体 commit，不直接跟随主分支。
- 用 Fake Provider + SQLite 做笔记生成与恢复原型。
- 验证崩溃在“意图提交前、保存前、保存后、Delivery 前后”的行为。
- 输出是否值得继续投入 PostgreSQL Store 的结论。

### P1：Deep Learn 单垂直切片

- 实现 PostgreSQL EventStore 并通过 `nextloop.testing.check_event_store()`。
- 先接“完成笔记生成与保存”这一条链路，保持 API 和前端不变。
- 用真实 LLM/数据库做 Linux 容器验收，重点验证同一 operation 不重复写笔记。
- 保留回退到现有 DeepLearnService 的开关。

### P2：回答、评估、搜索与图片逐步接入

- 接入 input dedupe、Pending、预算和 Trace。
- 用稳定事件 ID 支持 SSE 重连与 Delivery 去重。
- 确认性能、运维和恢复收益后再扩大范围。

### P3：重新评估图谱生成

只有当多角色运行也需要统一恢复和副作用治理时，才增加外层 GraphGenerationSupervisor。不要为了一个通用库牺牲现有节点级并发和 SSE 体验。

## 验收门槛

- 所有现有 Deep Learn 与图谱生成回归测试通过。
- 崩溃恢复不会重复保存笔记、重复上传图片或重复执行非幂等记忆更新。
- 恢复后教学状态和 Pending Input 不丢失、不重复。
- PostgreSQL Store 通过 nextloop 官方一致性测试与自定义并发测试。
- SSE 事件结构保持兼容，重连不重复渲染。
- Linux 容器通过故障注入，TTFT 和完整生成时间没有不可接受的回退。
- 保留旧实现回退开关，再逐步扩大流量。

## 本地测试记录

- 核心定向测试：`23 passed`。
- 全量套件在本机结果：`396 passed, 24 failed, 1 skipped, 18 errors`。
- 失败/错误主要涉及缺失原生 worker 编译工具、Windows 子进程/进程清理与计时语义；这些结果不能证明 Linux 生产兼容，也不能简单忽略为全部无关。
- 因而建议先在 Linux 做 P0/P1，不以文档中的测试数量替代我们自己的验收。

认证与邮件找回功能继续暂停，状态另见 `docs/devlog/2026-11-24-auth-update-paused.md`。
