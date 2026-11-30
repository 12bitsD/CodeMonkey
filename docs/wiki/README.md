# ConceptTree 后端架构 Wiki

本目录是 ConceptTree 的 **Human-in-Code Wiki 业务数据**，遵循独立仓库 [`12bitsD/human-in-code-wiki`](https://github.com/12bitsD/human-in-code-wiki)（当前锁定 `v0.1.0`）定义的协议。

- **在线阅读（GitHub Pages）**：<https://12bitsd.github.io/CodeMonkey/>
- 通用协议规范（锚点语义、图形类型、错误码、行号迁移算法）：[`PROTOCOL.md`](https://github.com/12bitsD/human-in-code-wiki/blob/v0.1.0/PROTOCOL.md)
- 离线阅读：直接用浏览器打开本目录下的 `dist/index.html`（单文件，无需起服务）。

## 本仓库的覆盖范围

- **主业务链路**：`POST /api/deep-learn/sessions/{session_id}/message`（深学提交作答 → 判题 → 更新五维状态 → 连错 2 次自动重讲 → SSE 返回）。
- **层级**（定义于 `wiki.config.json`）：
  - `root`（L1 全局后端架构，6 步）
  - `deeplearn`（L2 深入学习子系统，7 步）
  - `answer-flow`（L3 深学作答判题流程，7 步）
  - `ai`（L2 AI 生成与对话，5 步）
  - `graph`（L2 图谱节点状态事务，5 步）
- **源码锚点**：`manifest.json` 追踪 17 个后端关键符号（路由入口、会话归属校验、深学协调者、纯函数状态机、评估/教学执行流、状态合并、LLM 客户端、数据库连接池等）。

## 文件职责

| 文件 | 角色 | 维护方式 |
| --- | --- | --- |
| `wiki.config.json` | 页面标题、主链路说明、入口层与层级顺序 | 手动维护 |
| `manifest.json` | 代码锚点清单（`path` + `symbol` / `symbols` / `offsets`）与哈希快照 | 新增/重命名符号时手动改锚点；行号与哈希由 `wiki-sync sync` 写入 |
| `flows.json` | 各层级节点、连线契约、滑步序列与读写变化 | 人或模型按代码行为维护 |
| `annotations.json` | 每个代码片段的模块导读 `summary` 与逐行 `# ▶` 讲解 | 人或模型按代码 diff 维护 |
| `dist/index.html`、`dist/data.json`、`walkthrough.md` | 生成产物（使用上游内置阅读器模板） | 仅由 `wiki-sync sync` 生成，不手改 |

## CI 门禁

`.github/workflows/bits.yml` 在 checkout 后最先执行：

```yaml
- name: Check Human-in-Code Wiki freshness
  uses: 12bitsD/human-in-code-wiki@v0.1.0
```

修改了被追踪的源码而未更新 Wiki 时，CI 约 1 秒快速失败（`WIKI_STALE` / `WIKI_LINE_DRIFT` / `WIKI_SYMBOL_MISSING` / `WIKI_OUT_OF_DATE` 等）。

## 自动发布到 GitHub Pages

`.github/workflows/wiki-pages.yml` 在 `main` 分支的 `docs/wiki/**` 变更时触发：

1. **先校验**：运行 `12bitsD/human-in-code-wiki@v0.1.0` 确认 Wiki 与源码一致；不一致则拒绝发布。
2. **再部署**：将 `docs/wiki/dist/` 发布到 GitHub Pages（<https://12bitsd.github.io/CodeMonkey/>）。

因此提交到 `main` 的 Wiki 改动会自动上线，无需手动维护静态站点分支。

## 本地同步与模型自修复

首次在本地开发环境安装 CLI（不进入生产镜像依赖）：

```bash
ConceptTree/backend/venv/bin/pip install "git+https://github.com/12bitsD/human-in-code-wiki@v0.1.0"
```

在仓库根目录执行：

```bash
ConceptTree/backend/venv/bin/wiki-sync check   # 检查新鲜度
ConceptTree/backend/venv/bin/wiki-sync sync    # 重锚定行号/哈希并重建产物
```

1. 若报 `WIKI_STALE`：阅读输出的符号 diff，更新 `annotations.json` 与 `flows.json` 后再运行 `sync`。
2. 若报 `WIKI_LINE_DRIFT`：只是行号偏移，直接运行 `sync` 即可自动迁移注释、`hl` 与 `loc`。
3. 完成标准：`wiki-sync check` 退出码为 0，且 `docs/wiki/` 变更与源码改动在同一提交中。
