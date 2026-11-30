# DEVLOG — ConceptTree 开发日志

> 最新在最上方。每个 session 提炼关键决策，不复制粘贴实现细节。
> 完整 session 文件 → `archive/`

---

## 2026-11-30 接入 Bits’s Coding Style v0.7.1 与全仓逐条重构

### 改了什么
- **接入守门**：新增根目录 `bits.toml`（`min_version = "0.7.1"`、IO 源、`[[layers]]` 纯度与依赖方向契约）、`.github/workflows/bits.yml`（固定 v0.7.1 增量检查）、根目录 `AGENTS.md`，以及后端 `pyproject.toml`（Black 80 列）与 `.flake8`（E501 交由 Bits 按 CJK 宽度判定）。
- **后端重构（140 个 Python 文件）**：消除可变全局（`_ConnectionPoolRegistry`、`LazySchemaGuard` 替代 `global _READY`）、抽出 `utils/sse.py`、`services/recommender.py`、`services/fallback_graph.py`，冻结状态机 `Decision` 并拆分大服务，所有路由保持 `{success, data/error}` 与 `?` 占位符契约。
- **前端基础层**：新增 `services/sseClient.js`（统一 5 处重复 SSE 分帧）、`services/authToken.js`（解除 `sseClient ↔ api` 循环依赖）、`services/localCache.js`（替代空 catch），并把 `downloadHtml` 副作用移出纯 `utils/`。
- **前端页面拆分**：
  - `GraphPage.jsx`（2617 行、主组件复杂度 85 / 234 个局部变量）拆为约 110 行组合根 + `pages/graph/` 16 个 hooks/展示模块；删除 `{false && ...}` 死代码。
  - `HomePage.jsx`（949 行、复杂度 39）拆为约 60 行组合根 + `pages/home/` 8 个模块。
  - `MyLearningPage`、`DeepLearnPage` 拆为独立 Tab/分栏/笔记 hooks 与子组件；`pages/admin/**` 抽出 `useAdminData` / `usePagedAdminList` 与 `SessionTraceDrawer`。
- **测试与配置**：清理全部测试与配置文件硬违规，未引入任何 baseline 或未审查的 `bits:prove`。

### 第二轮：warnings 与五维设计复盘（常量 / 全局 / Structure / OO / 重复检查）
- **常量**：`state_machine.py` 导出全部 `DeepLearnState`、`SETTLED_CONCEPT_STATUSES`、`DEFAULT_TEST_TOTAL`、`PROBE_STUCK_WRONG_COUNT`；资源搜索错误码收敛为常量；前端新增 `config/locales.js` 统一 `zh-CN`/`en-US`（消除 12 个文件重复硬编码）。
- **Structure**：LLM 层引入冻结 `ChatRequest`/`ImageRequest`；Tracing 引入 `TraceIdentity`/`TraceEventInput`；`AIService` 引入 `GraphGenSpec`/`ChatSession`（含 `continuation()`）；`DeepLearnService` 引入 `_LessonContext`/`_AssessmentUpdate`/`_ConceptOutcome`；`routers/graph.py` 引入 `_ResourceCacheUpdate`；`TeachingDiagram` 引入 `nodeSize` 几何对象。
- **OO 与纯函数**：`DeepLearnService` 4 个伪 OO 方法移出类外，`_persist_session` 统一 DB 与内存同步；`MemoryContextBuilder` 从“无状态类壳子 + 双层防护”改为纯函数 `build_memory_context`；前端 `AiRequestRegistry` 改为私有字段封装类；`useDeepLearnSession` 拆出 `usePinnedVisuals` 与 `useIllustrationOffers`，新增 `utils/planDisplay.js` 共享计划展示逻辑。
- **去重复检查**：删除 `service.py` 对 `wrong_count >= 2` 的二次判断（直接消费 `decision.teach_mode`）；消除 `Repository → MemoryContextBuilder → DeepLearnService` 三层重复 try/except（仅保留存储边界容错）；`deepLearnApi` 流式接口统一 `res.ok` 检查；`parse_goal`/`clarify_goal`/`recommend_next` 共用 `_translate_ai_errors` 边界装饰器。
- **保留的外部契约**：FastAPI 路由签名（框架按名注入）、`services/api.js` 公开签名、`createContext()` 单例命名、SSE/事务/SDK 边界的异常翻译，以及测试中模拟进程启动的环境变量 patch。

### 第三轮：巨型文件拆分与代码瘦身（保持原 Feature 不变）
- **后端服务**：`deep_learn/service.py`（1366 → 469 行）按职责拆为 `stream_events` / `localization` / `visuals` / `lesson_context` / `teaching_flow` / `assessment_flow` / `test_flow`，用 Mediator（流程类持有 `service`）替代 5 组 `@property` 转发样板；`ai_service.py`（794 → 294 行）拆为 `ai_prompts` / `ai_graph_pipeline` / `ai_chat`，`_graph`/`_chat` 为惰性缓存属性，流式方法保留在 `AIService` 上。
- **后端路由瘦身**：`routers/graph.py`（713 → 556 行）将日期校验/序列化/资源合并/进度更新下沉至 `services/graph_nodes.py`；`routers/ai.py`（550 → 475 行）推荐上下文装配下沉至 `services/recommender.py`。
- **前端基础与字典**：`LanguageContext.jsx`（1045 → 65 行）文案迁至 `src/i18n/{en,zhCN,messages,translate}.js`；`services/api.js`（677 → 19 行）改为统一 re-export 门面，拆分 `apiCore.js` / `plansApi.js` / `graphApi.js` / `aiApi.js`，所有调用方与 `vi.mock("../services/api")` 零改动。
- **前端组件与 hooks**：`TeachingDiagram.jsx`（728 → 210 行）拆出 `diagram/` 下几何/布局/双指缩放 hook/元素渲染；`utils/markdown.jsx`（570 → 299 行）拆出纯函数 `markdownLatex.js` / `markdownBlocks.js`；`NodeDetailDrawer.jsx`（568 → 330 行）拆出截止日编辑器与知识点讲解区块；`useDeepLearnSession.js`（~500 → 262 行）拆出消息转换纯函数与 `useSessionEventHandlers`。
- **测试兼容约束**：`deep_learn/service.py` 的 `get_db_context`/`update_session`、`routers/graph.py` 的 DB/搜索/AI 依赖保留在原模块以兼容 `monkeypatch`/`patch`。

### 第四轮：测试梳理与死代码清理
- **删除冗余/失效测试**：移除逐字重复的 `test_ai_recommend_next.py`（保留 `tests/unit/test_ai_service_recommend_next.py`）、完全被覆盖的 `test_notes_stats.py`、无业务引用的假测试 `pages/notes.test.js`、无断言手工脚本 `tests/manual/test_api_manual.py` 与 `api.test.mjs`、未 mock 直连真实 LLM 的 `test_ai.py`/`test_ai_integration.py`、硬编码文案的 Prompt 测试及 `test_sprint2_features.py` 中 3 条过时 `phase` 断言（共 8 条）、8 个 Windows `.ps1` 包装脚本。
- **合并与激活有效测试**：`archive_restore` 两文件合一并用 `plan_id` fixture 消除重复样板；纯静态校验 `test_llm_config_files.py` 与 `test_docs_sync.py`（修正为 `docs/spec` 路径）迁入 `tests/unit/` 并标 `no_db`，从永久跳过变为真实执行；前端 Sprint 命名测试改为领域命名（`AppContext.test.jsx`、`api.generate-stream.test.js`、`api.ai-stream.test.js`），`npm test` 对齐 `vitest run`。
- **死代码与惰性初始化**：删除后端 14 个零引用模型/函数（`LearningPurpose`、`UserProfile`、`GraphNodeV2`、`init_database`、`upsert_long_term_style`、`get_completion_note_by_session` 等）；删除前端 `constants/index.js` 与 `types/index.js` 中未用的 `createEmptyNode`/`createEmptyPlan`，收窄 7 个仅内部使用的导出；`routers/deep_learn.py` 与 `OpenAICompatibleProvider.client` 改为惰性加载，消除 import/构造副作用。
- **文档对齐**：补齐 `docs/spec/后端-通用规范.md` 漏记的 26 个接口（共 52 个），清理失效 `file:///` 链接，`test_docs_sync.py` 恢复常绿。
- **验证**：裸跑 `pytest` 无需任何环境变量/ignore 即 `214 passed, 241 skipped, 0 failed`；前端 Vitest `204/204`、ESLint `0`、Playwright `10/10`、build 通过；Bits 全仓 340 文件 `violations=0`。

### 第五轮：遗漏死代码与调用链重复校验收敛
- **统一归属校验**：`get_owned_plan` 下沉至 `services/graph_nodes.py`，`graph.py` / `plans.py` / `notes.py` 共用；`update_plan` 与 `_update_plan_status` 在已验归属并执行 `WHERE user_id=?` 更新后，改为直接 `_fetch_plan_row`，去掉同请求内第二次 404/403 复查；`deep_learn.py` 删除 SQL `WHERE id=? AND user_id=?` 之后永不可达的 `!= user_id` 分支。
- **删除模型层后的镜像校验**：`graph.py` 删除 Pydantic `NodeStatus` 枚举与非空 `float` 后的不可达 `INVALID_STATUS` / `INVALID_POSITION` 手写分支，统一 `model_dump(mode="json")` 处理枚举；`plans.py` 删除 `hasattr(node.status, "value")` 兜底。
- **合并重复校验器与查询**：`ai.py` 的 `GoalText`（`AfterValidator`）替代两个重复长度校验器；`notes.py` 的 `NonEmptyContent` 替代两个重复非空校验器，`_resolve_node_id` 两次串行查询合并为一次 `IN (?, ?)`（保持原 ID 优先）。
- **深学流去重**：`TeachingFlow` 异常分支不再重复发送 `done`（由 `service.py` 外层 `finally` 统一收尾）；`stream_message` 仅在状态合法（`assess_per_question`）时才持久化用户消息，避免非法状态请求污染对话记录。
- **前端收敛**：`api.js` 补齐 `deepLearnApi` 导出，`deepLearnApi.js` 改为从 `./plansApi` 导入 `notesApi` 以解除与门面的循环依赖；`deepLearnApi` 统一复用 `requireOk`/`readJsonOk` 并新增 `getCompletionNote`，`CompletionNotePage` 移除手写鉴权 fetch；`AuthPage` 注册密码校验与后端对齐（≥8 位+字母数字，登录仅查非空与邮箱格式，避免锁定旧账号）。

### 验证结果
- Bits：全仓 350 个文件 `violations=0`（warnings 从 342 降至 295，`BCS018`/`BCS019` 清零，剩余主要为测试/复杂 UI 长度与 FastAPI 签名软提示），增量 `--diff origin/main` `violations=0`，`bits style fix` 连续两次幂等。
- 后端：Black / Flake8 通过；pytest `220 passed, 253 skipped, 3 failed`（与改造前基线完全一致，3 个既有失败均为 `TestGenerateGraphConfig` 对旧 `phase`/`phase_order` prompt 字段的断言）。
- 前端：Vitest `209/209` 通过，ESLint `0` 错误/告警，Playwright e2e `10/10` 通过，`vite build` 通过。

### 下次 session 需要知道的事
- 所有 `bits` 命令在仓库根目录运行并带 `--config bits.toml`。
- 注意 `tests/test_image_storage.py` 直接按文本断言 `vite.config.js` 中的单引号 key `'/static':`，修改该文件时不要改动此写法。
- 新页面级状态优先放对应 `pages/<feature>/use*.js` hook，纯计算放 `utils/` 或页面目录的纯工具模块。

---

## 2026-03-18 文档整理与目录重组

### 改了什么
- 将 `docs/` 按读者身份重新分层：`spec/`（AI必读合同）/ `architecture/`（人类读设计文档）/ `devlog/`（session 日志）
- 新建 `docs/spec/CLAUDE.md`：提炼 AI session 需要的全部边界信息（stack、约束、patterns）
- 将 8 个 `*-done.md` 移到 `spec/archive/`；状态统一在 `进度总览.md` 模块状态表维护
- 将架构文档（PRD、Architecture.md、AI服务Mermaid图、变更日志）移到 `architecture/`
- 将日期命名的 session 报告和 superpowers 文件移到 `devlog/archive/`
- 重写 `进度总览.md`：顶部加模块状态表，删除正文中零散状态描述

### 为什么
- 文档越来越多，AI 每次 session 无法判断哪些需要读
- 文件名承载状态（`-done.md` 后缀）导致 spec/ 文件增殖，实际上只需要在表格里维护状态
- PRD、架构图等叙述性文档不应该每次喂给 AI，按需注入更省 context

### 技术债
- `后端-通用规范.md` 中的代码引用链接使用了 `file://` 绝对路径，跨机器会失效，改为相对路径更好
- spec/ 中仍有少量过时描述（如"待完善功能"表的历史划线记录），下一次整理可清除

### 下次 session 需要知道的事
- spec/ 只有 4 个文件：`CLAUDE.md`（入口）、`进度总览.md`、`后端-通用规范.md`、`前端-架构总览.md`
- 新增功能时先更新 `进度总览.md` 模块状态表，完成后把对应 spec 文件移到 `archive/`
- architecture/ 里有 PRD，需要对齐需求时去那里找

---

## 2026-03-18 项目代码审查 + 文件整理

### 改了什么
- 全面审查前端/后端/AI服务代码，对照 PRD 核查完成度
- 清理根目录垃圾文件：删除 `.DS_Store`（16个）、`test_ai.db`、`test_simple.db`、`.pytest_cache`、`.ruff_cache`、`.sisyphus`、根目录误放的 `node_modules/package.json`
- 删除 `.node_runtime/`、`.trae/documents/`（AI 工作临时文档）
- 将 `test_api_manual.py` 移至 `backend/tests/manual/`
- 将 `ConceptTree/spec/*` 所有文件移至 `docs/spec/`（统一归档）
- 更新 `docs/spec/进度总览.md` 和 `docs/spec/前端-架构总览.md`，Phase 11 标记为已完成

### 为什么
- Phase 11（图谱交互补全）实际代码已全部实现，但文档仍标记为 ⏳ 未实现，造成误判
- spec/ 文件原在 `ConceptTree/spec/`，不是文档目录，归并到 `docs/spec/` 更清晰

### 关键发现
- GraphPage.jsx 中 Phase 11 全部已实现：双击(189行)、用于链接(500行)、保存按钮(194行)、离开弹窗(209行)、完成庆祝(397行)
- AI 服务代码质量高：4个核心功能完整，LLM 降级/重试机制完整，Prompt JSON 配置化
- 后端 26 个 API 全部实现，无遗漏

### 技术债
- `routers/user.py` 和 `tests/unit/test_ai_service_recommend_next.py` 有 LSP 类型错误（pyright 静态分析问题，运行时无影响）

---

## 2026-03-18 Phase 6–11 完成

### 改了什么
- **Phase 6**: 新增 `learning_history.py` + `/api/ai/recommend-next` 端点；前端接入 AI 推荐
- **Phase 7**: 修复 clarify-goal 不传节点上下文的 bug；新增 `POST /api/plans/{id}/apply-changes`；前端小幅调整走 apply-changes，大幅变化引导新建
- **Phase 8**: MasteryChecklist.jsx + ResourceList.jsx；搜索更多资源按钮；前端组件测试（jsdom）
- **Phase 9**: 笔记 Tab 计划筛选/分组/精准跳转（`?node=` URL参数）/删除；GraphPage ?node= 自动高亮
- **Phase 10**: `calculateProgress()` 工具函数；节点标记后首页进度即时刷新（AppContext 同步）；画像编程/数学基础下拉
- **Phase 11**: 双击切换节点状态；"用于"链接跳转；保存计划按钮+状态机；离开未保存弹窗；推荐浮层完成态

### 为什么
- Phase 7 关键修复：clarify-goal 之前不传节点 ID，导致 AI 无法产出有意义的 keep/remove diff（返回名字匹配而非精确 ID）
- Phase 9 精准跳转：URL 参数 `?node=` 解决了笔记页点击后图谱页无法定位节点的问题

### 技术债
- unit tests 中有几个 Pylance 类型警告（`.data` 访问 `Optional` 字段未判 None），运行时正常但静态分析报错

---

## 2026-03-17 Phase 1–5 完成

### 改了什么
- **Phase 1**: LLM Prompt 从 `.txt` 迁移到 `services/llm/configs/*.json`，支持非代码调参
- **Phase 2**: Vitest + Playwright 测试基础设施；共 6 个单元测试 + 5 个 E2E 测试
- **Phase 3**: GraphPage 节点状态/位置变更调用后端 API 持久化
- **Phase 4**: ToastContext + useToast；替换全部 `alert()` 和沉默 `console.error`
- **Phase 5**:
  - Chunk 1: 全局 Toast 系统
  - Chunk 2: user_background 全链路（前端 → 后端 → AI Service → Prompt {{background}}）
  - Chunk 3: clarify-goal 后端端点（`/api/ai/clarify-goal`）+ 前端 Modal UI

### 为什么
- Prompt JSON 化：LLM 调参频繁，代码分离后无需 redeploy 就能修改 Prompt
- user_background 全链路：PRD 要求图谱生成时根据用户背景自适应节点粒度，此前一直是 None

### 下次 session 需要知道的事（当时）
- Phase 6 起点：recommend-next 需要学习历史 → 需要先建 `learning_sessions` 查询服务

---

## 2026-01-27 后端对齐 Supabase

### 改了什么
- 数据库从本地 SQLite 迁移至 Supabase（PostgreSQL）
- 统一 `?` 占位符（`database.py` 自动转 `%s`）
- 执行 `supabase/migrations/initial_schema.sql`

### 为什么
- SQLite 不支持多用户并发，需要迁移到云端 DB 才能正式上线

### 技术债（已解决）
- `database.py` 的 `_convert_placeholders` 方案虽然 hack，但已稳定运行

---

## 2026-01-26 初始对齐

### 改了什么
- 创建 `docs/spec/` 目录，建立后端/前端各模块 Spec 文件
- 核对鉴权状态：plans/graph/notes/stats/ai 全部接入 JWT 鉴权和多用户隔离

### 技术债（已解决）
- 部分接口 edges 字段映射缺口 → Phase 2 解决（前端 api.js 双向映射）
