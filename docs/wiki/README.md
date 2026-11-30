# Human-in-Code Wiki 协议（v1）

## 目标

让架构图、主链路流程和逐行代码讲解始终与当前源码一致。**源码是唯一事实来源**：脚本（`scripts/wiki_sync.py`）负责用 AST 锚定行号与哈希，人或模型负责维护语义讲解，CI 拒绝“代码已改、Wiki 未更新”的提交。

## 文件职责

| 文件 | 角色 | 维护方式 |
| --- | --- | --- |
| `manifest.json` | 代码锚点清单：`path` + `symbol` / `symbols` / `offsets`，以及缓存的 `lines`、`sha256`、`guard_sha256` | 新增追踪符号或重命名时手动改锚点；行号与哈希由 `sync` 写入 |
| `flows.json` | 各层级（L1 全局、L2 子系统、L3 运行流）的节点、连线契约、滑步序列与读写变化 | 人或模型按代码行为手动维护 |
| `annotations.json` | 每个代码片段的模块导读 `summary` 与逐行 `# ▶` 讲解（键为真实行号） | 人或模型按代码 diff 手动维护 |
| `viewer.html` | 交互阅读器模板（含 `/*__WIKI_DATA__*/` 占位符） | 修改交互或样式时编辑 |
| `dist/index.html`、`dist/data.json`、`walkthrough.md` | 生成产物：离线单文件网页、结构化数据、Markdown 文档 | 仅由 `wiki_sync.py sync` 生成，不手改 |

### 锚点规则

- `symbol: "Class.method"`：锚定整个函数/方法/类（含装饰器），`guard_sha256` 等于该符号全文哈希。
- `symbols: ["first_fn", "last_fn"]`：锚定相邻多个符号的连续区间。
- `symbol` + `offsets: [start, end]`（相对 `def`/`class` 行的偏移）：用于展示函数内关键节选；此时 `guard_sha256` 覆盖**整个外层函数**，外层任何一行改动都会触发 Wiki 复核。

## 工具结构

入口 `python3 scripts/wiki_sync.py <sync|check|export-md>` 仅依赖 Python 3.9+ 标准库，内部拆分为 `scripts/wiki_kit/`：

- `model.py`：路径常量、错误码异常与 frozen dataclass（`ResolvedSnippet`、`WikiContext`）。
- `anchors.py`：Python AST 符号索引、节选切片与 SHA-256 计算。
- `remap.py`：基于 `difflib` 的旧片段 → 新片段行号映射，以及 `WIKI_STALE` 的统一 diff 预览。
- `validate.py`：全部 `WIKI_*` 门禁规则（含纯行号偏移下的注释/高亮错位检测）。
- `render.py` / `cli.py`：HTML、JSON、Markdown 渲染与命令分发。

## CI 门禁（`.github/workflows/bits.yml`）

CI 在 checkout 后**最先**运行 `python3 scripts/wiki_sync.py check`（约 2 秒，无需等待 Rust 编译 Bits），失败即快速阻断；通过后再执行 Bits 报告与检查。出现以下任一情况即以退出码 `1` 失败：

| 错误码 | 含义 |
| --- | --- |
| `WIKI_STALE` | 被追踪符号（或节选所在外层函数）的源码哈希已变化 |
| `WIKI_LINE_DRIFT` | 源码内容未变，但行号因上方代码增删而偏移 |
| `WIKI_SYMBOL_MISSING` / `WIKI_PATH_MISSING` | 符号被重命名/删除，或文件被移动，Wiki 锚点失效 |
| `WIKI_ANNOTATION_MISSING` / `WIKI_ANNOTATION_ORPHAN` | 缺少模块导读，或注释行号超出当前片段范围 |
| `WIKI_FLOW_REF` | 流程节点/步骤引用了不存在的代码片段，或高亮行越界 |
| `WIKI_OUT_OF_DATE` | `dist/` 或 `walkthrough.md` 未随最新源码与讲解重新生成 |

## 模型 / 开发者自修复闭环

1. **定位**：运行 `python3 scripts/wiki_sync.py check`，读取报错中的 `snippetKey`、文件路径与符号名。
2. **对齐语义**：阅读该符号的代码 diff，更新 `annotations.json`（导读与逐行注释）和 `flows.json`（四要素、数据变化、连线契约）；若符号被重命名或拆分，同步修改 `manifest.json` 的锚点。
3. **重建**：运行 `python3 scripts/wiki_sync.py sync`，自动重算行号与哈希，按 `difflib` 对齐结果迁移 `annotations.json` 注释行号、`flows.json` 的 `hl` 高亮行与同文件 `loc` 行号，并重新生成 `dist/index.html`、`dist/data.json`、`walkthrough.md`。
   - 若只是在文件上方插入/删除了代码（符号内容未变），`check` 会报 `WIKI_LINE_DRIFT`，直接运行 `sync` 即可完成全部行号迁移。
   - 若符号内容发生变化，`check` 会报 `WIKI_STALE` 并打印该片段的 before/after diff；先人工/模型核对讲解是否仍成立，再运行 `sync`。
4. **完成标准**：`python3 scripts/wiki_sync.py check` 输出 `OK`（退出码 0），且 `docs/wiki/` 下的变更与源码改动在同一个提交中。

## 讲解写作规范

- 每个模块只写四件事：**收到什么、做什么、交给谁、代码位置（`path:line`）**。
- 每句话提供至少一个新事实（职责、调用关系、数据变化、边界条件）；技术术语首次出现时用一句日常中文解释它在本项目的作用。
- 写正向、具体的行为（如“先提交数据库再更新内存对象”），不写目的陈述、历史背景或总结套话。
