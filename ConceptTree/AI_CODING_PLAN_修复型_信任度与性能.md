# AI Coding Plan: 深度学习信任度与性能修复

**Source PRD:** 本会话内 v1.0 修复型 PRD
**Repo root:** `c:\Users\Victor\Desktop\CodeMonkey666\CodeMonkey\ConceptTree`
**Tech stack:** Backend FastAPI + Python（pytest）/ Frontend Vite + React（vitest）
**Run shell:** PowerShell 5.1 on Windows

## 0. 全局约定（每个任务开始前都要遵守）

- 工作目录始终在 `c:\Users\Victor\Desktop\CodeMonkey666\CodeMonkey\ConceptTree`。
- **只改本 plan 明确列出的文件**。如发现需要改其他文件，停下来标注，不要自由发挥。
- 改动后必须运行该任务的 `Verify` 命令并确认通过，再进入下一个任务。
- 每个任务结束输出一段"Diff Summary"，列出新增/删除/修改的文件名及核心改动一句话。
- 禁止 `git add -A` 或 `git commit`。本 plan 只产出代码改动，提交由人类完成。
- 禁止格式化无关文件、禁止重排 import 顺序、禁止 prettier 整文件。

## 1. 执行顺序（依赖关系）

```
T0 ──> T1 (Fix 3) ──┐
   ──> T2 (Fix 4)   │
   ──> T3 (Fix 2)   ├──> T6 (Smoke)
   ──> T4 (Fix 1)   │
   ──> T7 (Fix 5)   │
   ──> T5 (Cleanup) ┘
```

T1–T5、T7 **互不依赖**，可任何顺序执行；T0 是 baseline，T6 是收尾。建议按 `T0 → T1 → T2 → T3 → T4 → T7 → T5 → T6` 串行，便于隔离回归。

---

## T0 · Baseline 校验

**目的：** 在改动前确认现有测试可绿。

**Steps:**
1. 进入 `backend`，运行 `pytest -q tests/unit/test_deep_learn_state_machine.py tests/unit/test_deep_learn_streaming.py`。
2. 进入 `frontend`，运行 `npm run test -- --run`（vitest 单跑模式）。

**Verify:**
- 两个测试套件全绿。
- 若有失败，**不要继续**，先报告失败的测试名给用户。

**DoD:** 输出两个套件的 pass 数到回复中。

---

## T1 · Fix 3 — LLM 快失败 + Fallback + 埋点

### T1.1 调参 `.env`

**File:** `backend/.env`

**改动：**

替换 line 33–34：
```env
LLM_TIMEOUT=120
LLM_MAX_RETRIES=3
```
为：
```env
LLM_TIMEOUT=45
LLM_MAX_RETRIES=2
```

替换 line 45–49：
```env
LLM_FALLBACK_ENABLED=false
LLM_FALLBACK_PROVIDER=openai
LLM_FALLBACK_API_KEY=
LLM_FALLBACK_BASE_URL=
LLM_FALLBACK_MODEL=gpt-4o-mini
```
为：
```env
LLM_FALLBACK_ENABLED=true
LLM_FALLBACK_PROVIDER=openrouter
LLM_FALLBACK_API_KEY=<<PLACEHOLDER_FALLBACK_KEY>>
LLM_FALLBACK_BASE_URL=https://openrouter.ai/api/v1
LLM_FALLBACK_MODEL=anthropic/claude-haiku-4.5
```

> **注：** `<<PLACEHOLDER_FALLBACK_KEY>>` 留给用户手填，**不要**从代码库其他地方猜测复用 `IMAGE_API_KEY`。改完后在 Diff Summary 中提醒用户必须填这个值，否则 fallback 不会生效（client 自身已有 `if not settings.LLM_FALLBACK_API_KEY` 的保护）。

### T1.2 退避封顶

**File:** `backend/services/llm/client.py`

**改动：** 把 line 142 的：
```python
wait_time = 2**attempt
```
改为：
```python
wait_time = min(2**attempt, 3)
```

### T1.3 LLM 调用耗时埋点

**File:** `backend/services/llm/client.py`

**改动：** 在 `chat` 方法（line 89 起）的 `for attempt in range(self.max_retries):` 循环里包裹耗时记录。

精确替换 line 126–144 这段：
```python
        for attempt in range(self.max_retries):
            try:
                response = await provider.chat(
                    messages=messages,
                    temperature=temp,
                    response_format=response_format,
                    max_tokens=max_tokens,
                    model=model,
                )
                return response

            except (LLMTimeoutError, LLMProviderError) as e:
                last_error = e
                if _is_non_retryable_provider_error(e):
                    break
                if attempt < self.max_retries - 1:
                    wait_time = 2**attempt
                    await asyncio.sleep(wait_time)
                continue
```
为：
```python
        provider_label = "fallback" if provider is self.fallback else "primary"
        for attempt in range(self.max_retries):
            start = time.monotonic()
            try:
                response = await provider.chat(
                    messages=messages,
                    temperature=temp,
                    response_format=response_format,
                    max_tokens=max_tokens,
                    model=model,
                )
                duration_ms = int((time.monotonic() - start) * 1000)
                logger.info(
                    "llm_call provider=%s model=%s attempt=%d duration_ms=%d status=ok",
                    provider_label, model or settings.LLM_MODEL, attempt, duration_ms,
                )
                return response

            except (LLMTimeoutError, LLMProviderError) as e:
                duration_ms = int((time.monotonic() - start) * 1000)
                logger.warning(
                    "llm_call provider=%s model=%s attempt=%d duration_ms=%d status=error error=%s",
                    provider_label, model or settings.LLM_MODEL, attempt, duration_ms, e,
                )
                last_error = e
                if _is_non_retryable_provider_error(e):
                    break
                if attempt < self.max_retries - 1:
                    wait_time = min(2**attempt, 3)
                    await asyncio.sleep(wait_time)
                continue
```

并在文件顶部 imports 区域（line 1–6 之后）**确认** `import time` 存在；不存在则在 `import logging` 后新增 `import time`。

### T1.4 新增 latency 诊断脚本

**新建文件：** `backend/scripts/measure_llm_latency.py`

**内容：**
```python
"""One-shot LLM latency probe. Run from server: `python -m scripts.measure_llm_latency`."""
from __future__ import annotations

import asyncio
import statistics
import time

from services.llm.client import get_llm_client


async def probe(n: int = 20) -> None:
    client = get_llm_client()
    durations: list[float] = []
    failures = 0
    for i in range(n):
        start = time.monotonic()
        try:
            await client.chat_json("你是测试助手。仅回 JSON。", "请返回 {\"ok\": true}", max_tokens=32)
            durations.append(time.monotonic() - start)
        except Exception as e:
            failures += 1
            print(f"[{i+1}/{n}] FAIL: {e}")
            continue
        print(f"[{i+1}/{n}] ok {durations[-1]*1000:.0f} ms")

    if durations:
        p50 = statistics.median(durations) * 1000
        p95 = statistics.quantiles(durations, n=20)[18] * 1000 if len(durations) >= 20 else max(durations) * 1000
        print(f"\np50={p50:.0f}ms p95={p95:.0f}ms max={max(durations)*1000:.0f}ms fails={failures}/{n}")
    else:
        print(f"\nAll {n} calls failed")


if __name__ == "__main__":
    asyncio.run(probe())
```

### T1 Verify
```powershell
cd backend; pytest -q tests/unit/test_llm_fast_fail.py
```

- 期待：测试仍然全绿（若有失败，检查 `wait_time` 改动是否破坏了 mock 期望值；若是，**只**调整该单测的 sleep 期望，不改业务逻辑）。

### T1 DoD
- `.env` 三项配置已改；`<<PLACEHOLDER_FALLBACK_KEY>>` 保留并在 Diff Summary 标出。
- `client.py` 退避封顶 + 埋点 + provider_label 完成。
- `scripts/measure_llm_latency.py` 文件已新建。
- 上述 verify 命令通过。

---

## T2 · Fix 4 — 移除图谱分层渲染与 prompt 字段

### T2.1 前端 GraphPage 清理

**File:** `frontend/src/pages/GraphPage.jsx`

**改动 a — 删除常量与归一化函数：** 删除 line 65–103 完整块（`PHASE_ALIASES`、`PHASE_STYLE`、`normalizePhase`）。

**改动 b — 删除 phaseRegions 计算：** 删除 line 592–619 完整块（`const phaseRegions = useMemo(...)`）。

**改动 c — 删除 region 渲染：** 删除 line 1548–1570 块（`{/* F3: Phase background regions */}` 注释及整个 `phaseRegions.map(...)` JSX）。

**改动 d — 残留引用扫描：** 完成 a/b/c 后，对该文件运行 grep `phase`，**仅当**剩余匹配位于：
- 字符串字面量（`"phase"` 作为 key 读取节点字段）
- 注释

时可保留；若有其他用 `phase` 的代码路径，**停下来**报告给用户。

### T2.2 LLM Prompt 清理

**File:** `backend/services/llm/configs/generate_graph.json`

**改动 a — 删除 phase 强制规则：** 删除 line 38 和 line 39 两条字符串（含 "Phase Assignment" 和 "phase_order"）。

**改动 b — 示例输出清理：** line 25–26 的 `"phase": "地基"` 和 `"phase_order": 1,` 两行删除，并修正前一行的尾部逗号格式（确保 JSON 仍合法）。

**改动 c — examples 中 phase 标注：** 在所有 `output` 字段中，把 `(地基,p1,d3)`、`(核心,p2,d3)`、`(应用,p3,d3)` 等形如 `(<阶段>,p<n>,d<n>)` 的 phase 标注删除，保留 `d<n>` 即可。例如 line 48 的：
```
导数基础(地基,p1,d3), 偏导数(地基,p1,d3), 链式法则(核心,p2,d3), 梯度下降(核心,p2,d3), 反向传播(核心,p2,d3,isTarget), ...
```
改为：
```
导数基础(d3), 偏导数(d3), 链式法则(d3), 梯度下降(d3), 反向传播(d3,isTarget), ...
```

**改动 d — system message 顶部说明：** 通读 system message（line 6 那条长字符串），若含 "phase" 描述，连带删除。

### T2.3 后端模型保留

**File:** `backend/models.py`

**改动：** **不要动**。`phase` / `phase_order` 字段已是 `Optional`，留作历史数据兼容。

### T2 Verify
```powershell
cd frontend; npm run test -- --run src/pages
cd ..\backend; python -c "import json; json.load(open('services/llm/configs/generate_graph.json', encoding='utf-8')); print('JSON ok')"
cd ..\backend; pytest -q tests/unit/test_generate_graph_interpretation_api.py
```
期待：前端测试全绿；JSON 合法；后端生成图谱测试全绿。

### T2 DoD
- `GraphPage.jsx` 中无 `PHASE_ALIASES` / `PHASE_STYLE` / `normalizePhase` / `phaseRegions` 任何引用。
- `generate_graph.json` 合法且不再强制 phase 字段。
- `models.py` 未变更。
- Verify 通过。

---

## T3 · Fix 2 — 最后概念答对直接进入综合测试

### T3.1 后端 service.py 改造

**File:** `backend/services/deep_learn/service.py`

**Context:** 当前 line 528–553（QUESTIONING + is_correct 分支）末尾无条件 `yield show_commands`。需要在末位概念时跳过命令展示，直接进入 readiness 检查。

**精确替换：** 找到 line 550–553：
```python
                yield _sse("concept_update", index=idx, status="done")
                yield _sse("state_change", **{"from": "EVALUATING", "to": "AWAITING_COMMAND"})
                session.state = "AWAITING_COMMAND"
                yield _sse("show_commands", commands=["continue", "expand", "skip", "reteach"])
```

替换为：
```python
                yield _sse("concept_update", index=idx, status="done")

                is_last_concept = idx == len(concepts) - 1
                if is_last_concept and self._all_concepts_done_or_skipped(session):
                    async for event in self._run_readiness(
                        session, node_meta, background_tasks=background_tasks,
                    ):
                        yield event
                else:
                    with get_db_context() as db:
                        update_session(db, session.id, state="AWAITING_COMMAND")
                    yield _sse("state_change", **{"from": "EVALUATING", "to": "AWAITING_COMMAND"})
                    session.state = "AWAITING_COMMAND"
                    yield _sse("show_commands", commands=["continue", "expand", "skip", "reteach"])
```

> **注：** 之前 `update_session(state="AWAITING_COMMAND")` 在 line 540–546 已写过一次，但那次也持久化了其他字段；末位分支不能复用那次落盘的 state（因为我们要把 state 改成 `AI_ASSESSING_READINESS`，由 `_run_readiness` 内部负责）。所以**保留** line 540–546 的原写入；本次新增 else 块里再次 `update_session(state="AWAITING_COMMAND")` 是为了保持显式性。如发现 `_run_readiness` 内部已经处理 state 持久化，可省略 else 分支的二次写入——但**先不省略**，保持改动最小。

### T3.2 前端清理无消费者的 showCompletion 字段

**File:** `frontend/src/hooks/useDeepLearnSession.js`

**改动 a — initial state：** line 30–35：
```javascript
  const [uiFlags, setUiFlags] = useState({
    showCommands: false,
    showTestConfirm: null,
    showFailOptions: null,
    showCompletion: false,
  });
```
改为：
```javascript
  const [uiFlags, setUiFlags] = useState({
    showCommands: false,
    showTestConfirm: null,
    showFailOptions: null,
  });
```

**改动 b — deriveUiFlags：** line 53–58：
```javascript
  const deriveUiFlags = useCallback((state) => {
    if (state === 'AWAITING_COMMAND') {
      return { showCommands: true, showTestConfirm: null, showFailOptions: null, showCompletion: false };
    }
    return { showCommands: false, showTestConfirm: null, showFailOptions: null, showCompletion: false };
  }, []);
```
改为：
```javascript
  const deriveUiFlags = useCallback((state) => {
    if (state === 'AWAITING_COMMAND') {
      return { showCommands: true, showTestConfirm: null, showFailOptions: null };
    }
    return { showCommands: false, showTestConfirm: null, showFailOptions: null };
  }, []);
```

**改动 c — node_completed 事件：** line 122–124：
```javascript
      case 'node_completed':
        setUiFlags({ showCommands: false, showTestConfirm: null, showFailOptions: null, showCompletion: true });
        break;
```
改为：
```javascript
      case 'node_completed':
        setUiFlags({ showCommands: false, showTestConfirm: null, showFailOptions: null });
        break;
```

**改动 d — 全文 grep：** 改完后对该文件 grep `showCompletion`，必须 0 匹配。若有遗漏，删除。

### T3.3 新增单元测试

**File:** `backend/tests/unit/test_deep_learn_state_machine.py`

**改动：** 在文件末尾追加一个测试函数，验证状态机本身仍然正确（核心修复逻辑在 service 层，但断言保持机器侧契约）。已有测试不动。

> **AI agent 注意：** 修复 2 的核心逻辑改动在 `service.py`，状态机文件本身不需要改。为该 service 层分支补集成测试需要 mock LLM，成本较高。本任务 **不**要求加 service 层集成测试，**仅要求**人工跑手动验证（见 T6）。

### T3 Verify
```powershell
cd backend; pytest -q tests/unit/test_deep_learn_state_machine.py tests/unit/test_deep_learn_streaming.py tests/unit/test_deep_learn_teaching_agent.py
cd frontend; npm run test -- --run src/hooks
```
期待：全绿。若 `useDeepLearnSession.test.jsx` 里硬编码了 `showCompletion`，**只调整测试断言**移除该字段，不要恢复 hook 里的字段。

### T3 DoD
- `service.py` 末位概念分支已加 `is_last_concept` 判断并调用 `_run_readiness`。
- `useDeepLearnSession.js` 中 `showCompletion` 已彻底移除（grep 0 匹配）。
- Verify 通过。

---

## T4 · Fix 1 — GraphGenerationLoader 重写为阶段化

### T4.1 完整重写

**File:** `frontend/src/components/loaders/GraphGenerationLoader.jsx`

**改动：** 整文件替换为以下内容：

```jsx
import { useEffect, useState } from "react";
import { CheckCircle2 } from "lucide-react";

const STAGES = [
  { key: "parse", label: "解析学习目标", startSec: 0 },
  { key: "recall", label: "召回学科核心概念", startSec: 3 },
  { key: "graph", label: "构建知识依赖关系", startSec: 10 },
  { key: "verify", label: "校验图谱结构", startSec: 20 },
];

const OVERTIME_THRESHOLD_SEC = 30;

function pickActiveStageIndex(elapsedSec) {
  let active = 0;
  for (let i = 0; i < STAGES.length; i += 1) {
    if (elapsedSec >= STAGES[i].startSec) active = i;
  }
  return active;
}

export default function GraphGenerationLoader({
  readyCount = 0,
  totalCount = 0,
}) {
  const [elapsedSec, setElapsedSec] = useState(0);

  useEffect(() => {
    const startedAt = Date.now();
    const interval = setInterval(() => {
      setElapsedSec(Math.floor((Date.now() - startedAt) / 1000));
    }, 500);
    return () => clearInterval(interval);
  }, []);

  const activeIndex = pickActiveStageIndex(elapsedSec);
  const isOvertime = elapsedSec >= OVERTIME_THRESHOLD_SEC;
  const progress = totalCount > 0 ? Math.max(4, (readyCount / totalCount) * 100) : null;

  const subtitle = isOvertime
    ? "正在为更复杂的主题做更深推理..."
    : `已用 ${elapsedSec} 秒，通常需要 15–30 秒`;

  return (
    <div className="absolute inset-0 z-10 flex flex-col items-center justify-center overflow-hidden rounded-[28px] bg-[radial-gradient(circle_at_top,rgba(59,130,246,0.08),transparent_36%),linear-gradient(180deg,rgba(255,255,255,0.98),rgba(244,247,250,0.99))] px-8 text-center">
      <span className="mb-4 rounded-full border border-blue-200 bg-white/90 px-4 py-1 text-[10px] font-semibold uppercase tracking-[0.28em] text-blue-600">
        Graph Generation
      </span>

      <h3 className="mb-2 text-2xl font-semibold tracking-tight text-zinc-900">
        正在为你生成学习图谱
      </h3>
      <p className="mb-8 text-sm text-zinc-500">{subtitle}</p>

      <ol className="mb-8 w-full max-w-sm space-y-3 text-left">
        {STAGES.map((stage, index) => {
          const done = index < activeIndex;
          const active = index === activeIndex;
          return (
            <li key={stage.key} className="flex items-center gap-3">
              {done ? (
                <CheckCircle2 size={18} className="text-teal-500" />
              ) : active ? (
                <span className="relative flex h-[18px] w-[18px] items-center justify-center">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-blue-400 opacity-40" />
                  <span className="relative inline-flex h-2 w-2 rounded-full bg-blue-500" />
                </span>
              ) : (
                <span className="inline-flex h-[18px] w-[18px] items-center justify-center rounded-full border border-zinc-200 bg-white" />
              )}
              <span
                className={
                  done
                    ? "text-sm text-zinc-500"
                    : active
                      ? "text-sm font-semibold text-zinc-900"
                      : "text-sm text-zinc-300"
                }
              >
                {stage.label}
              </span>
            </li>
          );
        })}
      </ol>

      <div className="h-2 w-full max-w-md overflow-hidden rounded-full bg-zinc-100">
        {progress !== null ? (
          <div
            className="h-full rounded-full bg-gradient-to-r from-teal-400 via-blue-500 to-cyan-400 transition-all duration-500"
            style={{ width: `${progress}%` }}
          />
        ) : (
          <div className="h-full w-1/3 animate-pulse rounded-full bg-gradient-to-r from-teal-400 via-blue-500 to-cyan-400" />
        )}
      </div>

      {totalCount > 0 && (
        <p className="mt-3 text-xs text-zinc-400">
          {readyCount} / {totalCount} 个节点已完成
        </p>
      )}
    </div>
  );
}
```

### T4.2 调用点确认

**File:** `frontend/src/pages/HomePage.jsx` line 423

**改动：** **无需修改**。Props 签名（`readyCount`, `totalCount`）未变。

### T4.3 测试断言同步

**File:** `frontend/src/pages/HomePage.loading.test.jsx`

**改动：** 通读该文件，若有断言依赖于旧 loader 中的"5 个 dot"、"animate-pulse"特定结构、或具体文案（除"正在为你生成学习图谱"标题外），**只调整失败的断言**，不改业务逻辑。改不动的，标出来交回用户。

### T4 Verify
```powershell
cd frontend; npm run test -- --run src/pages/HomePage.loading
cd frontend; npm run build
```
期待：测试全绿；build 成功无 TS/ESLint 错误。

### T4 DoD
- `GraphGenerationLoader.jsx` 完整替换为新阶段化版本。
- 不引入 `lucide-react` 之外新依赖（项目已用）。
- Verify 通过。

---

## T7 · Fix 5 — 图谱布局质量（Style 3 反向右扩展 + β1 蛇形换行）

> **本任务取代之前 PRD 的 α+β+γ+δ 方案**。之前 T7 实施后出现"9 节点挤一行"问题（LINEAR_SPACING 误用主轴 + 长链未换行）。新方案完全替换 layoutEngine 与边渲染逻辑。
>
> **设计目标：**
> 1. **Style 3（反向右扩展）：** target 在右侧，先修概念向左展开。深度越深 = X 越大；同一深度的兄弟节点按 barycenter 垂直分布。
> 2. **β1（蛇形换行）：** 当节点 > 5 且每层只有 1 个节点（纯线性链）时，自动换行成多行 Z 字形，每行最多 5 个，相邻行方向相反。
> 3. **正交折线边 + 箭头：** 边方向**完全从 from/to 的相对位置推断**，不再有"全局方向"概念。
>
> **执行前必读 — 硬约束：**
> - layoutEngine 的新策略**只在首次生成时跑**（`hasCenteredRef.current === false` 路径）。
> - 不要在 [GraphPage.jsx:1265](CodeMonkey/ConceptTree/frontend/src/pages/GraphPage.jsx#L1265) 那个手动 `calculateLayout` 调用上加自动触发逻辑。
> - 不要修改任何节点的 className、border-radius、padding、size、颜色。
> - 不要改变拖拽相关的 `draggingPosRef` / `pendingNodePositionsRef` / `updateNodePositions` 任何逻辑。
> - 不要引入 d3-force / elkjs / dagre / reactflow 等任何布局库。
> - `calculateLayout` 函数签名（参数、返回值结构）保持不变。

### T7.1 layoutEngine.js 完整重写

**File:** `frontend/src/utils/layoutEngine.js`

**改动：** 整文件替换为以下内容。**不要**保留任何先前 T7 实施版本的代码片段（LINEAR_SPACING、direction 分支等都要删干净）。

```javascript
/**
 * calculateLayout - dependency graph layout.
 *
 * Edges mean "from is prerequisite of to". Always rendered as a reverse
 * right-expand tree (Style 3): foundations on the LEFT, target on the RIGHT.
 *
 * For PURE LINEAR CHAINS (every depth has exactly 1 node) with > 5 nodes,
 * the layout snake-wraps into multiple rows of <= 5 nodes each, with
 * alternating direction (β1).
 *
 * @param {Array<{id: string, name: string, domain?: string}>} nodes
 * @param {Array<{from_node?: string, to_node?: string, from?: string, to?: string}>} edges
 * @param {string} targetNodeId
 * @returns {{ [nodeId: string]: { x: number, y: number } }}
 */

const X_STEP = 280;          // depth-to-depth horizontal spacing
const Y_STEP = 130;          // sibling vertical spacing within a depth
const ROW_HEIGHT = 220;      // vertical spacing between snake-wrap rows
const MAX_NODES_PER_ROW = 5; // snake-wrap threshold

export function calculateLayout(nodes, edges, targetNodeId) {
  if (!Array.isArray(nodes) || nodes.length === 0) return {};

  const nodeIds = new Set(nodes.map((node) => node.id));
  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  const normalizedEdges = (edges || [])
    .map((edge) => ({
      from: edge.from_node || edge.from,
      to: edge.to_node || edge.to,
    }))
    .filter((edge) => nodeIds.has(edge.from) && nodeIds.has(edge.to));

  const parents = new Map(nodes.map((node) => [node.id, []]));
  const children = new Map(nodes.map((node) => [node.id, []]));
  const indegree = new Map(nodes.map((node) => [node.id, 0]));

  normalizedEdges.forEach(({ from, to }) => {
    parents.get(to).push(from);
    children.get(from).push(to);
    indegree.set(to, indegree.get(to) + 1);
  });

  const byName = (a, b) => {
    const nodeA = nodeById.get(a);
    const nodeB = nodeById.get(b);
    return (
      (nodeA?.domain || "").localeCompare(nodeB?.domain || "") ||
      (nodeA?.name || "").localeCompare(nodeB?.name || "") ||
      a.localeCompare(b, undefined, { numeric: true })
    );
  };

  // Topological depth assignment.
  const depth = new Map(nodes.map((node) => [node.id, 0]));
  const queue = nodes
    .filter((node) => indegree.get(node.id) === 0)
    .map((node) => node.id)
    .sort(byName);
  const visited = new Set();

  const indegreeWork = new Map(indegree);
  while (queue.length > 0) {
    const current = queue.shift();
    visited.add(current);
    children.get(current).sort(byName).forEach((childId) => {
      depth.set(childId, Math.max(depth.get(childId), depth.get(current) + 1));
      indegreeWork.set(childId, indegreeWork.get(childId) - 1);
      if (indegreeWork.get(childId) === 0) queue.push(childId);
    });
    queue.sort(byName);
  }
  nodes.forEach((node) => {
    if (visited.has(node.id)) return;
    const parentDepths = parents.get(node.id).map((id) => depth.get(id) ?? 0);
    depth.set(node.id, parentDepths.length ? Math.max(...parentDepths) + 1 : 0);
  });

  // Group by depth.
  const levels = new Map();
  nodes.forEach((node) => {
    const d = depth.get(node.id) ?? 0;
    if (!levels.has(d)) levels.set(d, []);
    levels.get(d).push(node.id);
  });
  const orderedLevels = [...levels.keys()].sort((a, b) => a - b);

  // ── β1: snake-wrap for pure linear chains > 5 nodes ──────────────────
  const isPureLinear =
    nodes.length > MAX_NODES_PER_ROW &&
    orderedLevels.every((d) => levels.get(d).length === 1);

  if (isPureLinear) {
    const linearOrder = orderedLevels.map((d) => levels.get(d)[0]);
    const total = linearOrder.length;
    const numRows = Math.ceil(total / MAX_NODES_PER_ROW);
    const perRow = Math.ceil(total / numRows);

    const positions = {};
    linearOrder.forEach((id, i) => {
      const row = Math.floor(i / perRow);
      const colInRow = i % perRow;
      const ltr = row % 2 === 0;
      const x = ltr ? colInRow * X_STEP : (perRow - 1 - colInRow) * X_STEP;
      const y = row * ROW_HEIGHT;
      positions[id] = { x: Math.round(x), y: Math.round(y) };
    });
    return positions;
  }

  // ── Style 3: reverse right-expand tree (LR, target on the right) ─────
  // Barycentric pass to align siblings under/over their parents.
  const indexById = new Map();
  orderedLevels.forEach((d) => {
    levels.get(d).sort(byName);
    levels.get(d).forEach((id, index) => indexById.set(id, index));
  });
  const averageIndex = (ids) => {
    const known = ids
      .map((id) => indexById.get(id))
      .filter((v) => Number.isFinite(v));
    if (known.length === 0) return Number.POSITIVE_INFINITY;
    return known.reduce((sum, v) => sum + v, 0) / known.length;
  };
  orderedLevels.forEach((d) => {
    const ids = levels.get(d);
    ids.sort(
      (a, b) =>
        averageIndex(parents.get(a)) - averageIndex(parents.get(b)) ||
        byName(a, b),
    );
    ids.forEach((id, index) => indexById.set(id, index));
  });
  [...orderedLevels].reverse().forEach((d) => {
    const ids = levels.get(d);
    ids.sort(
      (a, b) =>
        averageIndex(children.get(a)) - averageIndex(children.get(b)) ||
        byName(a, b),
    );
    ids.forEach((id, index) => indexById.set(id, index));
  });

  const positions = {};
  orderedLevels.forEach((d) => {
    const ids = levels.get(d);
    // Center target within its level so it stays visually anchored.
    const tIdx = ids.indexOf(targetNodeId);
    if (tIdx > -1) {
      ids.splice(tIdx, 1);
      ids.splice(Math.floor(ids.length / 2), 0, targetNodeId);
    }
    const totalCross = (ids.length - 1) * Y_STEP;
    const startY = -totalCross / 2;
    ids.forEach((id, index) => {
      positions[id] = {
        x: Math.round(d * X_STEP),
        y: Math.round(startY + index * Y_STEP),
      };
    });
  });

  return positions;
}
```

> **关键设计澄清：**
> - **只有一个布局函数**——根据数据形状自动分支（线性 → 蛇形 / 其他 → Style 3 树）。
> - **函数签名和返回值结构不变**。调用方（HomePage / GraphPage）零改动。
> - **没有 direction 参数返回值**——边渲染函数自己从相对位置推断方向（T7.2）。

### T7.2 GraphPage.jsx 边渲染重写

**File:** `frontend/src/pages/GraphPage.jsx`

**改动 a — 删除旧函数：** 删除 line 154–172 的 `buildCurvedEdgePath` 函数。**同时删除**先前 T7 可能引入的：
- `NODE_HALF_W` / `NODE_HALF_H` 常量
- `inferLayoutDirection` 函数
- `buildOrthogonalEdgePath(from, to, direction)`（带 direction 参数的旧版本）
- 任何 `layoutDirection` useMemo / state

**改动 b — 新增正交折线函数（无 direction 参数）：** 在原 `buildCurvedEdgePath` 位置插入：

```javascript
const NODE_HALF_W = 90;  // 节点半宽（用于边端点贴边）
const NODE_HALF_H = 22;  // 节点半高

/**
 * Orthogonal elbow edge path. Direction is inferred from the relative
 * positions of `from` and `to`:
 *   - Horizontal-dominant (|dx| >= |dy|): exit from left/right of `from`,
 *     enter the opposite side of `to`. The elbow lies on the X midpoint.
 *   - Vertical-dominant: exit top/bottom, enter the opposite. Elbow on Y midpoint.
 *
 * This handles both the LR tree case AND the snake-wrap row transitions
 * (where the wrap edge is purely vertical between two nodes at the same X).
 */
function buildOrthogonalEdgePath(from, to) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const horizontalDominant = Math.abs(dx) >= Math.abs(dy);

  if (horizontalDominant) {
    const exitX = dx >= 0 ? from.x + NODE_HALF_W : from.x - NODE_HALF_W;
    const enterX = dx >= 0 ? to.x - NODE_HALF_W : to.x + NODE_HALF_W;
    const midX = (exitX + enterX) / 2;
    return `M ${exitX} ${from.y} L ${midX} ${from.y} L ${midX} ${to.y} L ${enterX} ${to.y}`;
  }
  const exitY = dy >= 0 ? from.y + NODE_HALF_H : from.y - NODE_HALF_H;
  const enterY = dy >= 0 ? to.y - NODE_HALF_H : to.y + NODE_HALF_H;
  const midY = (exitY + enterY) / 2;
  return `M ${from.x} ${exitY} L ${from.x} ${midY} L ${to.x} ${midY} L ${to.x} ${enterY}`;
}
```

> **节点尺寸常量调整：** 90/22 是基于截图估值。运行后若发现箭头穿过节点身体或离节点过远，先用 DevTools 量出实际 `[role="node"]` 宽高的一半，再调常量。**禁止**用 ref 测真实 DOM。

**改动 c — 修改 `edgeGeometries` 调用：** 找到当前对 `buildOrthogonalEdgePath` 或 `buildCurvedEdgePath` 的调用（line 621–637 范围内），改为：
```javascript
            path: buildOrthogonalEdgePath(from, to),
```
**useMemo 的 deps 数组**：移除任何 `layoutDirection` 引用；保留原有 `[edges, nodeMap]` 等。

**改动 d — SVG 箭头 marker（如果先前 T7 已经加了，跳过此步）：** 在主图 `<svg>` 顶部插入 `<defs>` 块（在第一个 `<g>` 之前）：

```jsx
            <defs>
              <marker
                id="graph-arrow"
                viewBox="0 0 10 10"
                refX="9"
                refY="5"
                markerWidth="6"
                markerHeight="6"
                orient="auto-start-reverse"
              >
                <path d="M 0 0 L 10 5 L 0 10 z" fill="rgba(113,113,122,0.45)" />
              </marker>
              <marker
                id="graph-arrow-traversed"
                viewBox="0 0 10 10"
                refX="9"
                refY="5"
                markerWidth="6"
                markerHeight="6"
                orient="auto-start-reverse"
              >
                <path d="M 0 0 L 10 5 L 0 10 z" fill="rgba(13,148,136,0.55)" />
              </marker>
            </defs>
```

**改动 e — `<path>` 上挂 markerEnd（如果先前 T7 已经挂了，跳过此步）：** 在 `<path d={edge.path} fill="none" stroke=...>` 上加属性：
```jsx
markerEnd={edge.isTraversed ? "url(#graph-arrow-traversed)" : "url(#graph-arrow)"}
```
保留原有 stroke / opacity / isSkipped 逻辑。skipped 状态用普通 `graph-arrow` 即可。

### T7.3 generate_graph.json δ 软提示（保留 / 微调）

**File:** `backend/services/llm/configs/generate_graph.json`

**改动：** 如果先前 T7 已追加 "Branching reflection" 规则，**保留**；否则在 system rules 数组里追加：

```json
"Branching reflection (do this BEFORE finalizing): pause and ask — are there genuinely independent prerequisite skills that should be parallel nodes at the same depth? If yes, include them. If a long linear chain (>5 nodes deep without branching) emerges, that is usually a sign that you missed parallel prerequisites — reconsider. Do NOT fabricate parallel nodes for visual balance — quality of dependency truth over visual aesthetics."
```

> 与前一版相比，只多了"长线性链 > 5 节点通常是漏掉了并行先修"这一句提示，强化引导但不强制。

### T7.4 HomePage.jsx 调用点确认

**File:** `frontend/src/pages/HomePage.jsx`

**改动：** **不需要改动**。`calculateLayout(nodes, edges, targetNodeId)` 函数签名和返回值类型 (`{ [id]: {x, y} }`) 完全不变。

### T7 Verify

```powershell
cd frontend; npm run test -- --run src/utils
cd frontend; npm run test -- --run src/pages
cd frontend; npm run build
cd ..\backend; python -c "import json; json.load(open('services/llm/configs/generate_graph.json', encoding='utf-8')); print('JSON ok')"
```

**人工冒烟（必须全部通过）：**

1. **短分叉树**（节点 4–6，有分叉）：target 在最右，先修概念向左扇出。每层垂直排列、节点不重叠。
2. **长线性链**（9 节点 A→B→C→...→I）：
   - 节点排成 **2 行**（5 + 4）
   - 第 1 行从左到右
   - 第 2 行从右到左
   - 行间转折边为 **纯竖直直角**
   - 行内边为 **水平 + 末端箭头**
3. **中等分叉**（7–10 节点，有分叉）：Style 3 树形展开，无换行；节点不重叠，依赖箭头方向清晰。
4. **拖动测试**：拖动任意节点 → 刷新页面位置保留；老 plan 位置不被任何自动布局覆盖。
5. **极短 plan**（2–3 节点）：简单 LR 横向排列。

### T7 DoD
- [layoutEngine.js](CodeMonkey/ConceptTree/frontend/src/utils/layoutEngine.js) **整文件已重写**，旧版 LR/TB 分支、LINEAR_SPACING 全部删除。
- [GraphPage.jsx](CodeMonkey/ConceptTree/frontend/src/pages/GraphPage.jsx) `buildOrthogonalEdgePath` 改为**单参数版本**（无 direction），`inferLayoutDirection` / `layoutDirection` 已删除。
- 长线性链能自动蛇形换行（人工冒烟 #2 通过）。
- 节点样式、尺寸、可拖动性 100% 不变。
- 上述 verify + 人工冒烟全部通过。

---

## T5 · 残留 sweep + 文档

### T5.1 全仓 grep 终检

运行以下命令并把结果贴回给用户（仅报告，不擅自删除）：
```powershell
cd c:\Users\Victor\Desktop\CodeMonkey666\CodeMonkey\ConceptTree
```
然后用 Grep 工具搜（不要用 PowerShell `Select-String`）：
- `showCompletion` 在 frontend/src 下应 **0 匹配**。
- `phaseRegions` 在 frontend/src 下应 **0 匹配**。
- `PHASE_STYLE` 在 frontend/src 下应 **0 匹配**。
- `Phase Assignment` 在 backend 下应 **0 匹配**。
- `buildCurvedEdgePath` 在 frontend/src 下应 **0 匹配**（已被 `buildOrthogonalEdgePath` 替换）。

### T5.2 不写新 README / 不写 PR 描述

本任务**不**生成 `CHANGES.md`、`CHANGELOG`、PR 描述文本。这些由人类提交时处理。

### T5 DoD
- 4 个 grep 结果输出贴出。
- 任一 grep 不为 0 时停下来报告。

---

## T6 · Smoke 与最终输出

### T6.1 后端整套测试

```powershell
cd backend; pytest -q
```
期待：套件全绿（pre-existing 失败需明确标出，不算回归）。

### T6.2 前端整套测试 + Build

```powershell
cd frontend; npm run test -- --run
cd frontend; npm run build
```

### T6.3 人工验证清单（输出给用户照做，不是 agent 自己做）

输出以下手动验证清单：

```
[ ] 1. 启动 backend + frontend，新建一个 plan，触发图谱生成 → 看到 4 阶段时间轴和 ✓ 推进
[ ] 2. 等待超 30 秒（用 throttle 或大主题模拟）→ 看到"为更复杂的主题做更深推理"
[ ] 3. 打开任意已生成图谱 → 不再出现"核心 / 应用 / 地基 / 进阶"背景框
[ ] 4. 进入一个 deep-learn 节点，把所有概念依次答对 → 最后一个概念答对后不再弹"继续/扩展/跳过/重学"，而是直接弹"是否进入综合测试"
[ ] 5. 综合测试 3 题答完 → 看到 note_ready / node_completed，结算正常
[ ] 6. 检查后端日志，找到 `llm_call provider=primary` 结构化行，确认 duration_ms 有值
[ ] 7. 在服务器跑 `python -m scripts.measure_llm_latency`，得到 p50 / p95 / max 数据
[ ] 8. 临时把主 key 改错，验证 fallback 是否被触发（observe `provider=fallback` 日志）
[ ] 9. 新建短分叉计划（4–6 节点，含分叉）→ Style 3 树形，target 在右，先修向左扇出，节点不重叠
[ ] 10. 新建长线性链计划（9+ 节点）→ 自动蛇形换行成 2 行（5+4），第 2 行从右到左，行间转折是纯竖直角
[ ] 11. 新建中等分叉计划（7–10 节点）→ Style 3 不换行，节点垂直分布合理
[ ] 12. 拖动任意节点 → 刷新页面位置保留，不被自动布局覆盖
```

### T6.4 最终输出

在 agent 最终一条消息里输出：
1. T1–T5 的 Diff Summary 汇总（按任务列）。
2. 所有 verify 命令的运行结果（pass / fail / skipped）。
3. **未触碰但 PRD 里提及的项目**清单（例如 `models.py` 的 `phase` 字段——故意保留）。
4. **需要人工补完**的项目清单（例如 `<<PLACEHOLDER_FALLBACK_KEY>>` 填值）。

---

## 防呆 / 反模式禁区

执行此 plan 的 AI agent **禁止**做以下事情，否则任务失败：

1. ❌ 不要"顺便"重构 `useDeepLearnSession.js` 的事件处理结构。只做指定字段移除。
2. ❌ 不要给 `GraphGenerationLoader.jsx` 加 framer-motion 或新动画库。
3. ❌ 不要修改 `models.py` 或 `schema.sql` 来删 `phase` 列。
4. ❌ 不要把 `LLM_TIMEOUT` 改到比 45 更激进的值（如 15）。MiMo 偶发慢调用 30s+ 是正常的，过激会误杀。
5. ❌ 不要在 `service.py` 末位概念分支里"顺手"加 memory event 触发——`generate_note` 分支已经会处理。
6. ❌ 不要 `git commit`、不要 `git add -A`、不要 `git push`。
7. ❌ 不要为节省 token 删除原有注释（除非该注释指向已删除的代码块，如 `{/* F3: Phase background regions */}`）。
8. ❌ T7 中**不要**引入 d3-force、elkjs、reactflow、dagre 等任何布局/图库依赖。只用纯 JS + SVG。
9. ❌ T7 中**不要**修改任何节点的 className / size / border-radius / 颜色 / 状态图标。
10. ❌ T7 中**不要**让自动布局覆盖用户已拖动的位置——`calculateLayout` 只在原有触发路径上跑，不要新增触发点。
11. ❌ T7 中**不要**用 ref 测量节点真实 DOM 尺寸来算 edge 端点。用常量 `NODE_HALF_W` / `NODE_HALF_H`。

---

## 回滚指引（每个任务独立可回滚）

- **T1：** 还原 `.env` 三行 + `client.py` 退避行 + 删除 `scripts/measure_llm_latency.py`。
- **T2：** Git revert 即可——纯删除型改动无副作用。历史 `phase` 数据未动。
- **T3：** 还原 `service.py` line 550–553 + 还原 `useDeepLearnSession.js` 三处字段。
- **T4：** 还原 `GraphGenerationLoader.jsx` 单文件。
- **T7：** 还原 `layoutEngine.js` / `GraphPage.jsx` 两文件，删除 `generate_graph.json` 中追加的 branching reflection 规则。已生成图谱的 node 位置不受影响（存量数据未动）。注意此 T7 是**第二版**（Style 3 + β1），如需回到 T7 第一版（LR/TB 双模），请从 git 历史检出旧文件。
