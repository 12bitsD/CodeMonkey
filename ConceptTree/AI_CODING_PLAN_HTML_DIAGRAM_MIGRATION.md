# AI Coding Plan：用交互式 HTML 架构图替换 Mermaid，并收紧 GPT Image 触发

> 执行对象：AI coding agent
> 目标仓库：`ConceptTree`
> 计划性质：渐进式迁移；每个提交必须可独立测试、可独立回滚。
> 当前基线：`main@817216178a9b7a26faa6f0d51ba00143a7ba0b29`

## 1. 最终目标

1. 新生成的知识架构图全部由 React 渲染，使用 HTML 节点和 SVG 关联线，不再让模型输出 Mermaid 或任意 HTML。
2. 图中知识点可点击，打开轻量详情浮层，展示重点、示例和误区。
3. 图内支持缩放、拖动、重置和适应窗口；变换只能作用于图的 viewport，不能改变页面缩放或布局。
4. 支持流程、层级、辐射、对比、循环五种布局，以及多种语义关联线。
5. GPT Image 只负责无法由结构图表达的视觉演示；默认先展示“生成演示图”按钮，用户确认后才产生费用。
6. 普通文字教学路径不得增加额外 LLM 请求；恢复会话时不得把完整 DiagramSpec 重复送入教学模型。
7. 迁移结束后，前端生产依赖、运行时代码和新数据中不得再包含 Mermaid。

## 2. 不可违反的约束

- 禁止让 LLM 输出原始 HTML、CSS、SVG 或 JavaScript。
- 禁止使用 `dangerouslySetInnerHTML` 渲染模型内容。
- 不引入 React Flow、D3、Cytoscape、Dagre 等重量级图形依赖；第一版使用现有 React、CSS 与原生 SVG。
- 单图最多 8 个节点、12 条边，序列化后最大 8 KiB。
- 节点 ID 只能匹配 `^[a-zA-Z][a-zA-Z0-9_-]{0,31}$`。
- 所有边必须引用已存在节点；不允许重复节点 ID。
- 图的语言必须跟随请求中的 `language`，不能根据学习地图原始语言自行判断。
- 图生成失败时继续显示文字和问题；禁止回退成“概念 → 机制 → 结果”通用占位图。
- 图片生成失败时显示可重试状态；禁止用 HTML 图冒充生成图片。
- 不修改数据库表结构、宿主机 Nginx、Docker daemon、Postgres 或服务器上的其他项目。
- 不运行 `docker compose down`；部署时只重建和重启 `frontend`、`backend` 两个服务。

## 3. 当前代码事实

Mermaid 目前跨越以下位置，不能只删除前端文件：

- `backend/models_memory.py`：`ImageTriggerOutput.image_type` 只接受 `mermaid | dalle`。
- `backend/services/llm/configs/deep_learn_image_trigger.json`：要求 LLM 生成 Mermaid 代码。
- `backend/services/deep_learn/agents/image_trigger.py`：解析 `mermaid_code`。
- `backend/services/deep_learn/service.py`：发出 `image_mermaid`，并把 `kind=mermaid` 写入 `recent_turns`。
- `backend/services/deep_learn/agents/teaching.py`：会把 `recent_turns` 内容原样重新放入教学 prompt。
- `backend/services/deep_learn/agents/note_generator.py`：显式跳过 Mermaid 图片消息。
- `frontend/src/hooks/useDeepLearnSession.js`：消费 `image_mermaid`，恢复 `kind=mermaid`。
- `frontend/src/components/deep-learn/DeepLearnChat.jsx`：渲染并固定 Mermaid 图。
- `frontend/src/components/deep-learn/PinnedImages.jsx`：使用 `mermaid:` 字符串前缀区分固定图。
- `frontend/src/components/deep-learn/MermaidDiagram.jsx`：Mermaid 运行时和 `innerHTML` 注入位置。
- `frontend/package.json`、`package-lock.json`：Mermaid 生产依赖。

## 4. 新的稳定数据接口

在 `backend/models_memory.py` 定义严格的 Pydantic 模型。不要用无约束的 `dict` 作为模块接口。

```python
DiagramLayout = Literal["flow", "hierarchy", "radial", "comparison", "cycle"]
DiagramRelation = Literal[
    "prerequisite", "sequence", "causes", "contains",
    "contrasts", "supports", "feedback", "related",
]

class DiagramDetails(BaseModel):
    key_points: list[str] = Field(default_factory=list, max_length=4)
    example: Optional[str] = Field(default=None, max_length=180)
    misconception: Optional[str] = Field(default=None, max_length=180)

class DiagramNode(BaseModel):
    id: str
    title: str = Field(min_length=1, max_length=32)
    summary: str = Field(min_length=1, max_length=96)
    role: Literal["core", "support", "example", "warning"] = "support"
    details: DiagramDetails

class DiagramEdge(BaseModel):
    source: str
    target: str
    relation: DiagramRelation
    label: Optional[str] = Field(default=None, max_length=32)

class DiagramSpec(BaseModel):
    version: Literal[1] = 1
    title: str = Field(min_length=1, max_length=64)
    layout: DiagramLayout
    nodes: list[DiagramNode] = Field(min_length=2, max_length=8)
    edges: list[DiagramEdge] = Field(min_length=1, max_length=12)
```

添加 model validator，统一验证 ID 格式、ID 唯一性、边引用以及 8 KiB 上限。

用一个非冗余的视觉决策接口替换 `needs_image + image_type` 双状态：

```python
class VisualDecision(BaseModel):
    visual_type: Literal["none", "diagram", "illustration"]
    diagram: Optional[DiagramSpec] = None
    illustration_prompt: Optional[str] = Field(default=None, max_length=600)
    caption: Optional[str] = Field(default=None, max_length=120)
    reason: str = Field(max_length=240)
```

不变量：

- `none`：`diagram` 和 `illustration_prompt` 必须为空。
- `diagram`：必须有 `diagram`，不能有 `illustration_prompt`。
- `illustration`：必须有 `illustration_prompt`，不能有 `diagram`。

## 5. 视觉决策规则

普通教学输出增加一个极小字段：

```json
{"visual_hint":"none|relationship|illustration"}
```

它只用于跳过不必要的第二次 LLM 调用：

- `none`：不调用视觉决策 Agent。
- `relationship`：调用视觉决策 Agent，输出 `DiagramSpec`。
- `illustration`：调用视觉决策 Agent，输出演示图 prompt 和说明，但不调用 GPT Image。

判断标准：

- 流程、依赖、层级、因果、对比、反馈关系 → `diagram`。
- 数学公式本身 → `none`，继续由 KaTeX 展示。
- 具体外观、真实场景、实验装置、空间/三维现象、必须“看图观察”的内容 → `illustration`。
- 纯定义、简单例子、无需视觉辅助 → `none`。

图片成本保护：

- 自动 GPT Image 次数默认是 0。
- `illustration` 只产生 `illustration_offer`，用户点击后才请求生成。
- 每个 session 最多成功生成 1 张演示图；同一 concept + prompt hash 不得重复生成。
- 图像请求走独立接口和独立前端 loading 状态，不能阻塞教学文字、问题卡或命令栏。
- 后端必须重新检查 session 所有权、限额和 prompt hash，不能信任客户端传入 prompt。

## 6. SSE 与前端消息格式

新增事件：

```json
{
  "type": "visual_diagram",
  "id": "uuid",
  "spec": {"version": 1, "title": "...", "layout": "flow", "nodes": [], "edges": []},
  "reason": "..."
}
```

```json
{
  "type": "illustration_offer",
  "id": "uuid",
  "caption": "生成一张实验装置演示图",
  "reason": "需要观察装置之间的空间位置"
}
```

前端消息统一为：

```js
{ id, role: 'assistant', kind: 'diagram', content: diagramSpec, reason }
{ id, role: 'assistant', kind: 'illustration_offer', content: { caption }, reason }
{ id, role: 'assistant', kind: 'dalle_pending', content: null, reason }
{ id, role: 'assistant', kind: 'dalle_image', content: url, reason }
```

固定内容不得再把类型编码进 URL。使用：

```js
{ id, kind: 'diagram', content: diagramSpec, caption }
{ id, kind: 'image', content: url, caption }
```

## 7. 前端深模块

新建：

```text
frontend/src/components/deep-learn/TeachingDiagram.jsx
frontend/src/components/deep-learn/diagram/DiagramViewport.jsx
frontend/src/components/deep-learn/diagram/DiagramNode.jsx
frontend/src/components/deep-learn/diagram/DiagramEdges.jsx
frontend/src/components/deep-learn/diagram/DiagramDetailsPopover.jsx
frontend/src/components/deep-learn/diagram/layoutDiagram.js
frontend/src/components/deep-learn/diagram/normalizeDiagramSpec.js
```

外部只暴露一个小接口：

```jsx
<TeachingDiagram spec={spec} compact={false} />
```

模块内部负责：

- 预设布局与节点坐标。
- `ResizeObserver` 后测量 HTML 节点锚点。
- SVG 关联线、箭头和标签。
- 节点选择、详情浮层、Escape 关闭和焦点恢复。
- 图内 pan/zoom。
- 紧凑固定区和聊天主区两种尺寸。
- 非法 spec 的本地错误状态。

关系线映射固定在前端，模型不得指定颜色和 CSS：

| relation | 表现 |
|---|---|
| prerequisite | 实线单向箭头 |
| sequence | 实线单向箭头 + 序号 |
| causes | 曲线箭头 |
| contains | 分组/树形连接 |
| contrasts | 双向虚线 |
| supports | 细实线 |
| feedback | 回环箭头 |
| related | 灰色虚线 |

缩放约束：

- scale 限制为 `0.6–1.8`。
- 工具栏提供放大、缩小、重置、适应窗口。
- 拖拽只更新内部 canvas 的 translate。
- Ctrl/Cmd + wheel 仅当指针位于 viewport 内时缩放；普通滚轮继续滚动聊天页面，避免困住用户。
- 触摸屏支持双指缩放；所有 pointer listener 必须在卸载时清理。
- viewport 使用 `overflow-hidden`；不要修改 `document.body` 的 transform、zoom 或 overflow。

详情浮层：

- 桌面端显示在被选节点附近；空间不足时自动翻转。
- 移动端显示为图内底部卡片。
- 同时只打开一个节点。
- 标题按钮可键盘聚焦，Enter/Space 打开，Escape 关闭。
- 弹层内容只使用 React 文本节点渲染。

## 8. 分提交执行顺序

### Commit 1 — `test: lock visual migration baseline`

1. 记录现有前后端测试和 frontend build 结果。
2. 给现有 Mermaid SSE、恢复会话、固定图行为补足 characterization tests。
3. 给 `_format_recent_turns` 增加测试，先证明当前会把 Mermaid 内容放回 prompt。

验收：只增加测试，不改变行为；现有测试全部通过。

### Commit 2 — `feat: add validated teaching diagram contract`

1. 在 `models_memory.py` 加入 `DiagramSpec`、子模型和 `VisualDecision`。
2. 新建 validator 测试：节点上限、边上限、重复 ID、悬空边、字符串长度、语言文本。
3. 保留旧 `ImageTriggerOutput`，此时不删除旧字段。

验收：合法 fixture 可 round-trip；所有非法 fixture 被稳定拒绝。

### Commit 3 — `feat: render interactive html teaching diagrams`

1. 实现 `TeachingDiagram` 深模块及内部文件。
2. 第一版只使用 React + CSS + SVG，不安装图形库。
3. 添加节点详情浮层、五种布局、八种关系线、图内 pan/zoom。
4. 为布局函数使用纯函数测试；为交互使用 Testing Library 测试。
5. 添加 Story/demo fixture，覆盖中文、英文、长标题、8 节点和 12 边。

验收：组件不接触 Mermaid，不使用 `innerHTML`；缩放不会改变页面根节点样式。

### Commit 4 — `feat: deliver diagram specs with legacy read compatibility`

1. 将 `ImageTriggerAgent` 重构为 `VisualDecisionAgent`；把复杂性收进该模块，不把 prompt 解析散落到 `service.py`。
2. 新建 `deep_learn_visual_decision.json`，要求输出严格 JSON 和当前请求语言。
3. `service.py` 增加 `visual_diagram` 事件和 `kind=diagram` 持久化。
4. `useDeepLearnSession.js` 消费并恢复 `diagram`。
5. `DeepLearnChat.jsx`、`PinnedImages.jsx` 支持新的 typed visual 结构。
6. 仍然保留 `image_mermaid`、`kind=mermaid` 和 `MermaidDiagram` 的只读兼容。

验收：新旧事件都能显示；新 diagram 可恢复、固定、取消固定；旧会话不回归。

### Commit 5 — `perf: keep diagram payloads out of teaching prompts`

1. 修改 `teaching.py::_format_recent_turns`：
   - `diagram` 只输出 `[知识关系图：标题，N 个节点]`。
   - `mermaid` 只输出 `[旧版知识关系图]`。
   - 图片只输出 `[演示图]`。
2. 修改 `note_generator.py`，跳过 `diagram`、`illustration_offer`、`dalle_pending`、`dalle_image`。
3. 普通教学 `visual_hint=none` 时不得调用 `VisualDecisionAgent`。
4. 在 service 中先发出问题卡和状态变更，再进行可选视觉决策；不得让视觉决策延迟文字首屏。

验收：普通路径 LLM 调用次数不增加；完整 DiagramSpec 不出现在后续教学 prompt 中。

### Commit 6 — `feat: require explicit approval for generated illustrations`

1. `visual_type=illustration` 只发 `illustration_offer`，不调用 `generate_image`。
2. 在 `routers/deep_learn.py` 增加 session-scoped 生成接口；请求只接收 `offer_id`。
3. 后端从已持久化 offer 获取 prompt，检查用户、限额、去重后再调用 GPT Image。
4. 使用独立的前端请求状态；教学 SSE 不等待图片生成。
5. 生成成功后原子追加 `dalle_image` turn，避免覆盖并发产生的新对话。
6. 失败只返回可重试错误，不产生 diagram fallback。

验收：没有用户点击时 `generate_image` 调用次数严格为 0；同 session 第二次成功生成被拒绝或复用已有结果。

### Commit 7 — `chore: stop writing mermaid visuals`

1. 视觉 prompt 删除 Mermaid 输出要求，只允许 `none | diagram | illustration`。
2. 后端停止发 `image_mermaid`，停止写 `kind=mermaid`。
3. 添加 telemetry/log：按 `none/diagram/illustration_offer/illustration_generated/failed` 统计，但不得记录 API key 或完整图片 prompt。
4. 保留旧 Mermaid 的读兼容一个发布周期。

验收：全仓运行新会话时无 Mermaid 数据产生；旧会话仍可显示。

### Commit 8 — `migrate: normalize legacy mermaid session visuals`

1. 实现一个受限 legacy adapter，只解析历史 prompt 曾允许的 `graph LR`、`graph TD`、简单节点和 `A-->B` 关系。
2. 在恢复 session 时把可解析的旧 Mermaid turn 转成 `DiagramSpec`；转换失败时显示“旧版图表无法恢复”，不得显示通用占位图。
3. 本地 `pinnedImages` 加版本化迁移：把可解析的 `mermaid:` 项转成 `{kind:'diagram'}`；失败项安全丢弃并记录一次非阻塞提示。
4. adapter 必须有固定 fixture 测试，禁止试图实现完整 Mermaid 语法。

验收：典型历史 LR/TD 图转换成功；复杂或恶意输入不会执行、不会注入 DOM、不会使页面崩溃。

### Commit 9 — `chore: remove mermaid runtime`

1. 删除 `MermaidDiagram.jsx` 及其专属测试。
2. 从聊天、固定图、语言文案中删除 Mermaid 分支。
3. `npm uninstall mermaid`，更新 `package.json` 和 `package-lock.json`。
4. 删除后端旧输出模型字段、旧 prompt 配置和新写路径中的 Mermaid 分支。
5. 更新旧 PRD/AI coding plan 中仍被当作当前实现的说明；历史文档可加“已废弃”标记，不篡改历史记录。

验收：

```powershell
rg -n --glob '!node_modules/**' --glob '!AI_CODING_PLAN_深入学习Phase*.md' "MermaidDiagram|image_mermaid|mermaid_code|kind.?=.?mermaid" ConceptTree
```

运行时代码结果必须为空；`npm ls mermaid` 不得显示生产依赖。

### Commit 10 — `test: cover visual policy and diagram user journeys`

补齐 E2E：

1. 中文课程生成中文 DiagramSpec，英文课程仍生成英文。
2. 点击节点显示重点、示例和误区；键盘操作可用。
3. 缩放和拖动只改变图内 canvas。
4. 刷新后恢复 diagram，固定区可以预览。
5. 普通教学不触发视觉 Agent。
6. 关系教学触发 diagram，不调用 GPT Image。
7. 演示场景只显示 offer；点击后才调用 GPT Image。
8. 图像失败时不出现虚假架构图。

## 9. 必跑验证

后端：

```powershell
cd ConceptTree/backend
pytest tests/unit/test_deep_learn_streaming.py -q
pytest tests/unit -q
pytest tests/test_image_storage.py -q
```

前端：

```powershell
cd ConceptTree/frontend
npm run test:unit
npm run lint
npm run build
npm run test:e2e
```

静态检查：

```powershell
rg -n "dangerouslySetInnerHTML" ConceptTree/frontend/src/components/deep-learn
rg -n "image_mermaid|mermaid_code|MermaidDiagram" ConceptTree/backend ConceptTree/frontend/src
npm ls mermaid
```

性能检查：

- `visual_hint=none`：不得新增 LLM 调用。
- DiagramSpec：小于等于 8 KiB。
- 8 节点/12 边 fixture 首次渲染目标小于 100 ms（本地 Chromium 中位数，不作为不稳定 CI 硬门槛）。
- 删除 Mermaid 后记录 frontend gzip bundle 变化，体积不得增加。

## 10. 发布顺序（不影响服务器其他项目）

### Release A：双读单写准备

部署 Commit 1–6。新前端能读 Mermaid 和 DiagramSpec；新后端开始写 DiagramSpec，GPT Image 改为用户确认后生成。

服务器操作必须限定在 `/root/CodeMonkey/ConceptTree`：

1. 备份 `.env`，记录当前 Git commit 和两个运行镜像 ID。
2. 构建新 backend/frontend 镜像，不重启 Postgres。
3. 先更新 frontend，使其具备新旧事件双读能力。
4. 健康检查前端和 `/health`、`/health/db`。
5. 再更新 backend。
6. 跑中文、英文 diagram smoke test 和 illustration-offer smoke test。

禁止执行 `docker compose down`，禁止编辑宿主机 Nginx。

### Release B：停止 Mermaid 写入

部署 Commit 7–8。观察一个发布周期：

- `image_mermaid` 新事件数必须为 0。
- diagram validation failure 率可接受。
- GPT Image 必须只有用户点击后的调用记录。
- 没有旧会话恢复错误集中出现。

### Release C：删除 Mermaid 运行时

部署 Commit 9–10。构建并更新 frontend/backend，继续不重启 Postgres。确认 `npm ls mermaid` 为空且生产日志没有旧事件后完成迁移。

## 11. 回滚

- 每个 Release 前给 frontend/backend 当前镜像打独立 rollback tag。
- Release A/B 出现问题时，先回滚 backend；此时双读前端仍能显示旧 `image_mermaid`。
- Release C 必须同时保留 Release B 的 frontend/backend 镜像；若回滚旧 backend，也必须一起回滚兼容旧事件的 frontend。
- `.env` 只允许增加 ConceptTree 自身配置，不得覆盖服务器其他项目变量。
- 不需要数据库 schema rollback，因为本计划不增加或删除数据库列。

## 12. 完成定义

只有同时满足以下条件才算完成：

- 新知识关系图为可交互 HTML/SVG 图，节点详情和局部缩放可用。
- 新会话不再产生 Mermaid 代码。
- Mermaid 前端生产依赖已经删除。
- 普通教学不多一次视觉 LLM 调用。
- GPT Image 在用户未点击演示图按钮时调用次数为 0。
- 中英文图表语言分别正确。
- 旧会话和旧固定图有明确、受限且安全的迁移路径。
- 前后端测试、lint、build、E2E 全部通过。
- 部署只触碰 ConceptTree 的 frontend/backend 容器，没有更改服务器全局设置或其他网站。
