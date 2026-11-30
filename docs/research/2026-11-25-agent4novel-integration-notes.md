# agent4novel 对 CodeMonkey 后端 AI 架构的补充评估

日期：2026-11-25

## 结论

agent4novel 最值得借鉴的不是 npm 包或 Vercel AI SDK，而是**薄工作流、产物版本、上游精确引用、人工关卡和写前 CAS**。这些模式可以直接用 Python/Pydantic/PostgreSQL 实现，不需要增加 Node.js 服务。

结合 nextloop 的结论，推荐采用：

> **保留 CodeMonkey 的领域编排，先引入 agent4novel 式工作流/产物治理，再在需要崩溃恢复与副作用安全的垂直链路中嵌入 nextloop。**

## 调研对象与证据

- agent4novel commit：`b482d629fb470023241a7f3b450e50de8619ce29`
- 官方 README：产品输入、创作步骤、人工审阅、产物版本和本地保存。
  https://github.com/12bitsD/agent4novel/blob/main/README.md
- ADR-0001：Vercel AI SDK + 薄 DIY workflow，每步纯函数、产物落库、应用层人工关卡，不采用重型编排框架。
  https://github.com/12bitsD/agent4novel/blob/main/docs/adr/0001-orchestration-ai-sdk-thin-workflow.md
- ADR-0002：产物存数据库，Prompt/Skill 使用文件。
  https://github.com/12bitsD/agent4novel/blob/main/docs/adr/0002-storage-sqlite-skills-as-files.md
- Pipeline：`apps/server/src/pipeline/pipeline.ts`
- Artifact/版本/上游/CAS：`docs/schema.md`、`apps/server/src/store/work-store.ts`
- 恢复与快照：`docs/wiki/069-pipeline-recovery-snapshots.md`
- 取消状态：`docs/wiki/073-model-cancellation.md` 当前明确为未实施，不能把它当成成熟能力参考。
- GitHub Actions：最近多次 CI run 成功，包括 `44154793023`、`44140425284`、`44024613087`。
- 本机未复跑 agent4novel 测试：当前只有 Node 22，项目要求 Node 24.19.0/pnpm 12.5.1，环境未安装 pnpm。

## agent4novel 的核心结构

### 1. 声明式薄工作流

`PipelineDefinitionEntry` 明确声明：

- `stepId`
- `outputKind`
- `consumes`
- `gateBefore`
- `gateAfter`

启动时检查步骤是否存在、步骤和产物是否重复、上游是否位于当前步骤之前、章节和关卡地址是否合法。

这比把阶段调用完全散落在服务方法里更容易审计，但它不是通用 DAG 框架，也不需要引入一个。

### 2. Artifact 与精确上游引用

每个产物都有：

- 稳定 ID 和版本；
- `humanStatus = pending | approved`；
- `inputs`，记录实际消费的 `kind/chapter/artifactId/version`；
- 当前 head 与不可变历史版本。

这使生成结果可以追溯到“用了哪一份上游内容”，而不是只知道最终文本。

### 3. 人工关卡

- `gateAfter` 的产出进入 pending。
- `gateBefore` 要求目标产物已 approved。
- `consumes` 只接受符合状态和 schema 的上游。
- 下游续写还检查前一章、前置章纲和具体版本。

这适合 CodeMonkey 的“笔记完成、节点掌握、综合测试通过”等业务边界，但不应把每一步都变成人工审批，影响学习节奏。

### 4. 写前 CAS 与事务外模型调用

- 模型调用在数据库事务外执行。
- 调用前记录输入引用和前置条件。
- 写入时重新检查上游 head、产物状态和版本。
- 条件变化时整个写入失败，不追加版本、不部分通过。
- 配置在操作期间冻结，避免同一次生成混用多个配置版本。

这是当前 Deep Learn 后台评估、图片、记忆更新和笔记生成最值得补的一致性设计。

### 5. 失败与快照边界

- 失败绑定当前步骤，配置变化或成功推进后失效。
- 失败集合有界，避免无限增长。
- advance 内复用配置/输入快照，执行后重新读取状态。
- 配置文件按 resolve 复用，下一次 resolve 重新检测篡改。

这能避免旧错误长期显示、过期配置污染新任务，以及无意义的重复读取。

## 与 CodeMonkey 的对应关系

| agent4novel 模式 | CodeMonkey 当前情况 | 建议 |
| --- | --- | --- |
| `PipelineDefinitionEntry` | 图谱三阶段散落在 `ai_service.py`；Deep Learn 另有显式状态机 | 图谱阶段声明化；Deep Learn 保留领域状态机，不强套通用 DAG |
| `Artifact.inputs` | `recent_turns` 保存对话，但缺少统一的上游 ID/version 引用 | 为节点内容、评估、图片、笔记增加精确输入引用 |
| `pending/approved` | 有 done/failed/skipped、测试通过与笔记完成 | 区分机器评估通过与人工/业务定稿，不混用状态 |
| 写前 CAS | 已有请求锁和 Session 更新，但后台产物仍可能基于旧状态提交 | 增加 session revision 和输入前置条件，提交前复核 |
| 不可变版本 | 当前 Session 快照更新，笔记可编辑 | 保留业务当前 head，同时保存生成历史与输入版本 |
| 配置冻结/hash | JSON Prompt Config 已独立，但 Trace 缺少统一 revision/hash | 为每次生成记录配置版本与内容 hash |
| 失败按步骤失效 | 前端错误和后台失败可能脱离当前阶段 | 错误绑定 run/step/config，成功或配置变化后清除 |
| 模型在事务外 | 当前多数 LLM 调用在事务外，但提交检查不统一 | 保留调用方式，补齐写前条件复核 |

## 优劣势

### 优势

- 与现有 Python/Pydantic/PostgreSQL 思路兼容，概念可直接移植。
- 比引入完整 Agent 框架更轻，能先解决审计、陈旧写入和版本追溯。
- 人工关卡与 Deep Learn 的“通过测试/完成节点”天然匹配。
- 配置即文件与当前 JSON Prompt Config 一致，可补充 revision/hash 而不改工作方式。
- 强调失败与恢复边界，能帮助处理当前状态更新和错误显示问题。

### 劣势与不可照搬之处

- 代码为 TypeScript/Node.js，直接嵌入需要第二套运行时，不建议。
- 其本地单用户 SQLite 设计不适合直接替换当前多用户 PostgreSQL。
- 它主要面向固定创作流水线，不能替代 CodeMonkey 的 Deep Learn 教学状态机。
- Artifact 整个 JSON 内容落库的设计需要按我们的查询和数据大小重新设计，不能机械照表。
- 其模型取消传播在调研时仍明确未实施，不能当成现成取消方案。
- 测试和 CI 成功不代表与 CodeMonkey 集成有效，仍需独立验证。

## 与 nextloop 的分工

| 需求 | 更适合参考 |
| --- | --- |
| 声明业务步骤、产物版本、上游引用、人工关卡 | agent4novel |
| 防止陈旧 LLM 输出覆盖新状态 | agent4novel 的 CAS + 配置冻结 |
| 工具副作用、资源锁、未知结果、崩溃恢复 | nextloop |
| Turn 预算、Pending Input、工具审批、Delivery/Outbox | nextloop |
| 多角色节点级并行生成与业务 SSE | 保留 CodeMonkey 自研编排 |
| PostgreSQL 多用户生产部署 | 保留当前数据库；自定义所需 Store/事务 |

## 推荐的实施优先级

### 第一批：轻量、无新依赖，直接借鉴 agent4novel

1. 为生成任务增加 `run_id/step_id/revision`。
2. 为节点内容、评估、图片和笔记增加 `inputs`：上游 ID/version/config hash。
3. 在写入前重新检查 Session revision 和输入基线，拒绝陈旧提交。
4. 将失败绑定当前 step/config，成功推进或配置变化后清除。
5. 把图谱三阶段提取成声明式定义，保持现有并发和 SSE 合约不变。

### 第二批：nextloop 垂直切片

- 选择笔记保存或图片生成上传这一类明确有副作用的操作。
- 验证 Tool effect、未知结果、恢复时不重放以及 Delivery 去重。
- 生产仍使用 PostgreSQL，不能用 SQLite 形成第二事实源。

### 第三批：再决定是否扩大框架使用

只有第二批证明恢复收益大于适配成本，才考虑把回答、评估和更多工具接入 nextloop。三阶段图谱生成继续由外层 CodeMonkey 编排。

## 补充验证场景

- **独立 Prompt Lab**：同一输入可重复运行，保存实际 Prompt、配置、模型输出和 Schema；Fake 与真实 Step 使用同一契约，不写学习进度。先用它比较 Prompt 和输出质量，避免把架构迁移与质量变化混在一起。
- **图谱 checkpoint 原型**：分别保存 skeleton、node content 和 integration artifact；节点完成后强杀进程，重启只补缺失或失败节点，不重复创建 Plan，继续保留 `Semaphore(8)` 与 `FIRST_COMPLETED` SSE。

## 最终建议

- **先做 agent4novel 式的版本与 CAS 治理**，这是当前投入最小、最贴合现有问题的优化。
- **再用 nextloop 解决真正需要恢复与工具副作用安全的点**，不做整体替换。
- **不把 agent4novel 的 Node.js、SQLite、固定创作领域模型搬进来**，只借鉴其工作流和一致性设计。

nextloop 的完整对比见 `docs/research/2026-11-24-nextloop-integration-comparison.md`。认证功能仍暂停，见 `docs/devlog/2026-11-24-auth-update-paused.md`。
