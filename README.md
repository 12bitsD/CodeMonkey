<p align="center">
  <img src="https://img.shields.io/badge/由-100%25%20AI%20构建-blueviolet?style=for-the-badge" alt="由 AI 构建">
  <img src="https://img.shields.io/badge/由-AI%20智能体维护-success?style=for-the-badge" alt="由 AI 维护">
  <img src="https://img.shields.io/badge/人类代码-0%25-lightgrey?style=for-the-badge" alt="人类代码 0%">
</p>

<h1 align="center">
  <br>
  <img src="https://api.iconify.design/fluent-emoji:brain.svg" width="80" alt="ConceptTree Logo">
  <br>
  ConceptTree
  <br>
</h1>

<h4 align="center">
  🧠 AI 驱动的学习路径生成器 — 由 AI 构建与维护
</h4>

<p align="center">
  <em>输入你想学的内容，获得知识依赖图谱，一个节点一个节点地掌握任何知识。</em>
</p>

---

## 🤖 这个项目不一样

**没有人类写过这些代码。**

这个项目的全部内容——从架构设计到具体实现——都由 AI 智能体创建和维护。代码结构、命名规范、文档，甚至这份 README，都是为 AI 理解和修改而优化的。

> "当 AI 为 AI 构建时，一切都变成了规范。"

---

## 🎯 ConceptTree 是什么？

ConceptTree 是一个**学习路径生成器**，能将任何学习目标转化为带有清晰依赖关系的可视化知识图谱。

**输入：** `"我想理解深度学习中的反向传播，我会 Python 但数学不太好"`

**输出：** 一张漂亮的交互式知识图谱，清晰展示你需要学什么、按什么顺序学、配套资源和检验标准。

<p align="center">
  <img src="https://api.iconify.design/fluent-emoji:world-map.svg" width="60">
</p>

### 核心功能

| 功能                 | 描述                                                         |
| -------------------- | ------------------------------------------------------------ |
| **智能目标解析**     | AI 分析你的输入，提取学习目标和已有知识背景                  |
| **知识图谱生成**     | 创建精确到公式级别的依赖感知学习路径                         |
| **深入学习工作台**   | 围绕单个知识点完成讲解、追问、掌握度判断、测验和学习总结     |
| **交互式教学架构图** | 使用类型化 HTML/SVG 图展示知识关系，支持节点详情、缩放和拖拽 |
| **按需视觉演示**     | 仅在内容确实需要且学习者确认后调用图像模型，控制延迟与成本   |
| **自适应学习**       | 根据你的背景、回答和学习记录调整讲解与后续路径               |
| **进度追踪**         | 每个节点的可视化进度：`未学习 → 已学习 → 已掌握`             |
| **个人笔记**         | 保存节点笔记，并可将深入学习助手问答一键总结进笔记页         |
| **资源推荐**         | 为每个概念精选学习材料                                       |

### 深入学习中的教学可视化

- 新生成的关系图使用受约束的 `DiagramSpec` 数据结构，由前端渲染为 HTML 节点和 SVG 连线，不执行 AI 生成的 HTML、JavaScript 或 Mermaid 源码。
- 支持流程、层级、放射、对比和循环 5 种布局，以及前置、顺序、因果、包含、对比、支持、反馈和相关 8 种关系。
- 点击知识节点可以查看学习重点、示例和常见误区；画布支持局部缩放、拖拽、双指缩放、适应窗口和重置。
- 图表钉到侧栏后会切换为窄栏专用布局，并可放大查看；连线没有自定义标签时会显示本地化的关系名称。
- 历史 Mermaid 消息只转换受支持的安全子集，无法安全转换的旧图会明确提示，不再加载 Mermaid 运行时。
- 当概念必须依靠具体外观、实验装置或空间现象说明时，系统只展示“生成演示图”选项；学习者点击确认后才调用 OpenRouter 图像模型，每个深入学习会话最多生成一张。

---

## 🏗️ 架构哲学

这个代码库遵循一个原则：**AI 优先的可维护性**。

## 📚 文档入口

| 文档 | 说明 |
|------|------|
| **[后端架构交互拆解 Wiki](https://12bitsd.github.io/CodeMonkey/)** | **在线 2D 逐层下钻架构图、主链路滑步演示与逐行代码讲解** |
| **[CLAUDE.md](./docs/spec/CLAUDE.md)** | **AI session 入口 — 每次先读这个** |
| [进度总览.md](./docs/spec/进度总览.md) | MVP 完成状态一览 |
| [后端-通用规范.md](./docs/spec/后端-通用规范.md) | 后端契约与通用约定 |
| [前端-架构总览.md](./docs/spec/前端-架构总览.md) | 前端架构与 API 策略 |
| [变更日志.md](./docs/architecture/变更日志.md) | Spec 变更历史 |
| [学习路径规划器 - MVP PRD（最终版）.md](./docs/architecture/学习路径规划器%20-%20MVP%20PRD（最终版）.md) | 需求文档（PRD） |
| **[部署方案.md](./docs/architecture/部署方案.md)** | **Vercel + Supabase + Docker 部署指南** |

```
📁 ConceptTree/
├── 📁 backend/                ← FastAPI 应用 + concepttree Harness 包
│   ├── concepttree/           ← 无状态核心 core / CLI / Playwright 渲染桥 / MCP 服务
│   ├── routers/               ← API 端点
│   ├── services/deep_learn/   ← 深入学习编排、可视化决策与图片存储
│   ├── services/llm/          ← LLM 与图像模型客户端
│   ├── utils/                 ← 通用能力
│   └── tests/                 ← 测试
└── 📁 frontend/               ← React + Vite 应用
    ├── src/pages/             ← 路由组件
    ├── src/components/        ← 可复用 UI（含 deep-learn 教学图）
    ├── src/services/          ← API 客户端（api.js 唯一入口）
    ├── src/contexts/          ← 状态管理与中英文文案
    └── tests/                 ← Playwright E2E 测试
📁 docs/
├── 📁 spec/                   ← AI 必读合同（session 开始先读）
│   ├── CLAUDE.md              ← AI 入口：stack/约束/patterns
│   ├── 进度总览.md             ← MVP 完成状态（唯一状态真相）
│   ├── 后端-通用规范.md         ← 后端契约
│   ├── 前端-架构总览.md         ← 前端架构
│   └── archive/               ← 已完成模块归档（*-done.md）
├── 📁 architecture/           ← 人类读，AI 按需注入
│   ├── ConceptTree-Architecture.md
│   ├── AI服务Mermaid图解.md
│   ├── 变更日志.md
│   └── 学习路径规划器 - MVP PRD（最终版）.md
├── 📁 wiki/                   ← Human-in-Code Wiki（与源码哈希绑定）
│   ├── manifest.json          ← 17 个后端符号锚点
│   ├── flows.json             ← L1–L3 架构图与主链路步骤
│   ├── annotations.json       ← 模块导读与逐行代码讲解
│   └── dist/index.html        ← 离线交互页（自动发布至 GitHub Pages）
└── 📁 devlog/                 ← Session 日志（时效性内容）
    ├── DEVLOG.md              ← 滚动日志（最新在最上）
    └── archive/               ← 历史 session 详细报告
```

### 为什么这样设计？

1. **规范先于代码** — 每个功能在实现前都会先写入 `/spec`。AI 先读规范，再写测试，最后写代码。

2. **扁平且明确** — 没有深层嵌套的文件夹。每个文件都有清晰、单一的职责。

3. **约定优于配置** — 命名模式严格且可预测。AI 可以从名称推断文件位置。

4. **测试驱动** — 测试即可执行的文档。AI 用测试验证自己的工作。

---

## 🚀 快速开始

### 1. 配置 LLM API Key

本项目默认使用 Kimi K3 作为 AI 服务的大脑。请在 `ConceptTree/backend` 目录下创建 `.env` 文件：

```bash
cd ConceptTree/backend
cp .env.example .env
```

并在 `.env` 中填入你的 API Key：
```env
LLM_PROVIDER=kimi
LLM_API_KEY=your-moonshot-api-key
LLM_BASE_URL=https://api.moonshot.cn/v1
LLM_MODEL=kimi-k3
LLM_REASONING_EFFORT=low
```

如果需要深入学习中的按需视觉演示，再配置 OpenRouter 图像模型：

```env
IMAGE_PROVIDER=openrouter
IMAGE_API_KEY=your-openrouter-api-key
IMAGE_BASE_URL=https://openrouter.ai/api/v1
IMAGE_MODEL=openai/gpt-5.4-image-2
IMAGE_TIMEOUT=300
```

图像配置不是普通教学流程的前置条件。系统会优先使用轻量的交互式教学图，只有学习者点击“生成演示图”后才会调用图像 API。

### 2. 作为 Agent Harness 使用（CLI / MCP / 渲染图片）

ConceptTree 的两条核心工作流（三阶段图谱生成 + 12 状态深入学习）已封装为无状态能力节点，可被 Claude Code、Kimi Code 等外部 Agent 直接调用（自带 `LLM_API_KEY`，无需数据库账号）：

```bash
cd ConceptTree/backend
pip install -e ".[render,mcp]"
playwright install chromium   # 仅首次渲染 PNG 需要

# 一条命令生成学习图谱 + PNG 图片 + 独立 HTML
concepttree plan generate --render --out-dir ./out \
  --input '{"interpretation": "理解反向传播的计算过程", "language": "zh-CN"}'

# 零成本教学规则决策（不调 LLM），配合 teach / assess-answer 驱动深入学习
concepttree session init --state session.json --input '{"node_id": "n1", "what_list": ["链式法则"]}'
concepttree session decide --state session.json --input '{"event": {"kind": "command", "command": "continue"}}'

# 查看任意节点的输入输出 Schema / 启动 MCP 服务
concepttree schema plan-generate
concepttree-mcp
```

面向外部 Agent 的完整编排指南见 [`skills/concepttree/SKILL.md`](./skills/concepttree/SKILL.md)。前端静态视图变更后，在 `ConceptTree/frontend` 执行 `npm run build:render` 重新生成渲染资源包。

### 3. 启动 Web 服务

回到仓库根目录后运行：

```bash
# 一条命令启动前后端
cd ../..
bash ConceptTree/start-dev.sh
```

**就这样。** 前端运行在 `http://localhost:3000`，后端在 `http://localhost:8000`。

<details>
<summary>手动启动（如果你非要的话）</summary>

**后端：**

```bash
cd ConceptTree/backend
source venv/bin/activate
uvicorn main:app --reload --port 8000
```

**前端：**

```bash
cd ConceptTree/frontend
npm install && npm run dev
```

</details>

---

## 🚀 部署上线

仓库提供完整的 `ConceptTree/docker-compose.yml`，可以在同一个 Compose 项目中运行前端、后端和 PostgreSQL：

```bash
cd ConceptTree
cp .env.example .env
docker compose --env-file .env up -d --build
```

生产环境请先配置强随机 JWT 密钥、数据库连接、Kimi Key 和可选的 OpenRouter Key。前端与后端端口默认只绑定到 `127.0.0.1`，适合由 Nginx 或其他反向代理统一提供 HTTPS。

更多方案详见 [部署方案.md](./docs/architecture/部署方案.md)，包括：

- **Docker Compose**：前端 Nginx + FastAPI + PostgreSQL
- **托管前端**：Vercel 静态部署
- **托管后端**：Render / Railway / Zeabur
- **云数据库**：Supabase PostgreSQL

---

## 🛠️ 技术栈

| 层级        | 技术                                                |
| ----------- | --------------------------------------------------- |
| **前端**    | React 18 + Vite + Tailwind CSS                      |
| **后端**    | FastAPI + Pydantic                                  |
| **数据库**  | PostgreSQL / Supabase PostgreSQL                    |
| **AI 集成** | Kimi K3 文本推理 + OpenRouter 按需生图              |
| **教学图**  | React HTML 节点 + SVG 连线（类型化 `DiagramSpec`）  |

---

## 📜 开发规则

AI 智能体在修改代码库时遵循这些规则：

1. **写代码前先读 `docs/spec/CLAUDE.md`**
2. **先更新规范，再写测试，最后实现**
3. **测试不通过不提交**
4. **在规范中标记实现状态** (`✅` / `❌`)
5. **保持真理之源同步**

这些规则定义在 [CLAUDE.md](./docs/spec/CLAUDE.md) 的"AI 工作流程"部分，由 AI 开发工作流强制执行。

## ✅ 文档同步机制（防止再次脱节）

- 后端接口变更后，必须同步更新 [后端-通用规范.md](./docs/spec/后端-通用规范.md) 的“接口完整清单”表格
- 通过自动化校验确认 spec 与 OpenAPI 一致（无需数据库即可跑）：

```bash
cd ConceptTree/backend
python -m pytest -q test_docs_sync.py
```

---

## 🔮 路线图

- [ ] 完善认证机制（刷新/吊销/黑名单）
- [ ] 学习进度云同步
- [ ] 导出学习路径为可分享链接
- [ ] 移动端响应式图谱可视化
- [ ] 为每个知识节点集成 AI 导师

---

## 📝 更新日志

### 2026-09-21

- 深入学习右侧 AI 学习助手增加“总结并保存到笔记”，复用统一的笔记持久化与去重流程。
- 完成整组深入学习后，学习总结支持导出为独立 HTML 文件；导出过程会移除脚本、事件属性和危险链接。
- 图像生成失败会返回认证、余额、限流、超时、存储或无效响应等可行动提示，同时避免暴露上游响应与密钥。
- 新增全量 Supabase RLS 加固迁移，覆盖完成笔记、学习画像、学习记录和教学模式等后续新增表。

### 2026-09-15

- 深入学习的架构图从 Mermaid 运行时迁移为类型化 HTML/SVG 交互图，支持 5 种布局、8 种关系、节点详情弹窗、局部缩放、拖拽和双指缩放。
- 增加旧 Mermaid 消息的安全兼容层；只转换受支持的基础图形语法，拒绝不安全或无法确定含义的内容。
- 优化连线标签和知识点弹窗：关系信息不再被节点遮挡，弹窗可以稳定关闭，无自定义标签时自动显示中英文关系名称。
- 重做钉图区窄栏适配，使用可读的纵向紧凑布局，并增加独立的放大查看入口。
- 将昂贵的图像生成移出教学关键路径：普通关系优先渲染交互图，仅在确实需要视觉演示且用户主动确认后调用 OpenRouter 图像模型，每个会话最多生成一张。
- 完成本轮回归验证：195 项前端单元测试、10 项 Playwright 浏览器流程、前端 lint 与生产构建通过。

### 2026-04-18

- AI 学习助手接入联网搜索增强：对话支持站内联网搜索、来源展示与更平滑的流式输出顺序，优先展示正文，再补充参考资料。
- 节点“推荐资源”区升级为站内扩展搜索：点击“搜索更多资源”会调用后端搜索与 AI 摘要链路，补充结果会写入 `resource_search_cache`，刷新或重新进入页面后仍会保留。
- 修复“搜索更多资源”在 Supabase 连接短暂中断时的失败问题：资源搜索接口改为读写分离的独立数据库连接，并增加缓存写回重试，降低 `SSL SYSCALL EOF` 导致的 500 错误。
- 笔记体验继续完善：笔记内容统一支持 Markdown 渲染，图谱页节点笔记支持点击编辑，AI 对话总结也改为更紧凑的“用户关注 + 关键结论”格式，避免把长篇资源列表原样写入笔记。

### 2026-04-17

- AI 学习助手升级为支持 Markdown 渲染，回复中的标题、列表、强调、代码块和链接都能更清晰地展示。
- 图谱页的 AI 助手小窗支持拖拽拉伸，笔记内容也统一接入 Markdown 渲染，阅读和整理体验更完整。
- 新增“总结并保存到笔记”与“核心内容一键保存到笔记”，把 AI 对话和解释内容更自然地沉淀为学习笔记。
- 首页加载体验升级，补上了“目标分析阶段”和“正式生成图谱阶段”的分层加载动画，等待过程更有反馈。

### 2026-04-16

- 修复图谱页刷新后 AI 解释箭头消失的问题：后端返回节点 `contentCache`，前端会在加载图谱时恢复解释缓存状态。
- 优化图谱连线与拖拽交互，减少节点移动时的“塑料感”和连线跟手延迟，让画布运动更自然。
- 为 AI 聊天流补上 fallback 机制，并修复代理环境导致的连接失败场景，降低“回复失败，请重试”的概率。

### 2026-04-15

- 完成 Sprint 4 基础设施加固，包括容器非 root 用户运行、安全响应头、前后端上下文拆分与相关测试。
- 增加数据库安全基线与 RLS 修复脚本，补上数据库安全回归测试和一键测试脚本。
- 补充多组前端与后端回归测试，覆盖加载流程、聊天 fallback、笔记保存与 Markdown 渲染等关键路径。

### 2026-04-14

- 基于 Harness Plan 完成 Sprint 0-3 的首轮落地，补上从开发守门到核心学习体验的基础骨架。
- Sprint 0 聚焦紧急安全修复：统一 `.env.example` 和忽略策略，收拢 JWT 与配置读取方式，并清理高风险凭据与 SQL 拼接隐患。
- Sprint 1 完成后端安全加固：收紧 CORS、增强认证与密码规则、补充 Notes 校验、统一错误响应，并为鉴权链路补上更稳定的测试与防护。
- Sprint 2 升级图谱生成主流程：引入学习目的澄清、阶段分组与节点层级字段，打通图谱生成与前端渐进式加载体验。
- Sprint 3 上线 AI 深度内容能力：新增节点解释生成、内容缓存、悬浮聊天助手、聊天转笔记与解释转笔记，形成图谱内的学习闭环。

---

## 📊 项目状态

**MVP 进行中（最后更新：2026-09-21）**

| 组件               | 状态      | 备注                                                     |
| ------------------ | --------- | -------------------------------------------------------- |
| 核心图谱引擎       | ✅ 已完成 | 节点/边/状态/位置全持久化                               |
| 目标解析 AI        | ✅ 已完成 | Kimi K3，Prompt JSON 配置化                              |
| 个性化图谱         | ✅ 已完成 | user_background 全链路打通                              |
| 用户认证           | ✅ 已完成 | JWT + 注册/登录/登出                                    |
| 前端 UI            | ✅ 已完成 | 首页/图谱/我的学习，全局 Toast                          |
| 目标调整 (clarify) | ✅ 已完成 | clarify-goal 携带节点上下文，AI 返回精确 diff           |
| apply-changes      | ✅ 已完成 | 小幅调整直接修改图谱；大幅变化引导新建                  |
| AI 学习调度        | ✅ 已完成 | recommend-next：学习历史+画像+LLM；规则引擎兜底         |
| 深入学习工作台     | ✅ 已完成 | 分概念讲解、追问、测验、完成笔记与学习记忆             |
| 交互式教学图       | ✅ 已完成 | HTML/SVG 渲染、节点弹窗、关系标签、缩放和钉图区适配     |
| 按需视觉演示       | ✅ 已完成 | 用户确认后调用 OpenRouter；每个深入学习会话最多一张     |
| 节点详情展示       | ✅ 已完成 | mastery checklist + resources 卡片 + 搜索更多资源按钮  |
| 笔记体验           | ✅ 已完成 | 计划筛选/分组/精准跳转节点/删除按钮                    |
| 进度实时同步       | ✅ 已完成 | 标记节点后首页进度即时更新（AppContext 同步）          |
| 测试覆盖           | ✅ 已完成 | Vitest 195 + Playwright 10 + 后端单元/存储测试          |
| 图谱交互补全       | ✅ 已完成   | 双击切换/用于链接/"保存计划"状态机/离开弹窗/完成庆祝  |
| 云数据库           | ✅ 已支持 | PostgreSQL，可连接 Supabase                             |
| 移动端支持         | 🔄 进行中 | 教学图已支持窄栏和触屏，完整移动端体验继续优化          |

---

## 🤝 贡献指南

**想要贡献？** 有点不一样——你可以：

1. **提交规范** — 按 `/spec` 格式写功能规范，AI 会来实现
2. **直接写代码** — 传统 PR 欢迎，但请同步更新规范

记住：在这个仓库里，文档就是源代码。

---

## 📄 许可证

MIT 许可证 — 随便用，随便改，让你的 AI 在此基础上继续构建。

---

<p align="center">
  <sub>
    由 🤖 AI 构建，为想学任何东西的人类服务。
  </sub>
</p>
