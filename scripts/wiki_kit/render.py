"""HTML, JSON and Markdown renderers for Human-in-Code Wiki."""

from __future__ import annotations

import json
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from .anchors import dump_json
from .model import (
    DATA_PLACEHOLDER,
    DIST_DATA,
    DIST_HTML,
    DIST_MD,
    LEVEL_ORDER,
    VIEWER_PATH,
    WikiContext,
    WikiError,
)


@dataclass(frozen=True)
class RenderContext:
    snippets: dict[str, Any]
    ann_map: dict[str, Any]


def build_snippets_payload(ctx: WikiContext) -> dict[str, Any]:
    ann_map = ctx.annotations.get("annotations", {})
    payload: dict[str, Any] = {}
    for key, snip in ctx.resolved.items():
        lines_map = ann_map.get(key, {}).get("lines", {})
        default_hl = sorted(int(ln) for ln in lines_map)
        numbered = (
            f"{snip.start + i:4d}  {line}"
            for i, line in enumerate(snip.text.split("\n"))
        )
        payload[key] = {
            "path": snip.path,
            "start": snip.start,
            "end": snip.end,
            "def_start": snip.def_start,
            "hl": default_hl,
            "code": "\n".join(numbered),
        }
    return payload


def build_payload(ctx: WikiContext) -> dict[str, Any]:
    return {
        "protocol_version": ctx.manifest.get("version", 1),
        "generated_at": datetime.now(timezone.utc).strftime("%Y-%m-%d"),
        "snippets": build_snippets_payload(ctx),
        "annotations": ctx.annotations.get("annotations", {}),
        "levels": ctx.flows.get("levels", {}),
    }


def render_html(payload: dict[str, Any]) -> str:
    template = VIEWER_PATH.read_text(encoding="utf-8")
    if DATA_PLACEHOLDER not in template:
        raise WikiError("WIKI_TEMPLATE", "viewer.html 缺少数据占位符")
    data_js = (
        json.dumps(payload, ensure_ascii=False)
        .replace("<", "\\u003c")
        .replace(">", "\\u003e")
        .replace("&", "\\u0026")
    )
    return template.replace(DATA_PLACEHOLDER, data_js)


def annotated_python_block(
    snip: dict[str, Any], notes: dict[str, str]
) -> list[str]:
    rows: list[str] = []
    for raw in snip["code"].split("\n"):
        num = str(int(raw[:4]))
        txt = raw[6:]
        rows.append(txt)
        if num in notes:
            indent = txt[: len(txt) - len(txt.lstrip())]
            rows.append(f"{indent}# ▶ {notes[num]}")
    return ["", "```python", "\n".join(rows), "```"]


def render_step_md(
    rc: RenderContext, idx: int, *, step: dict[str, Any], node: dict[str, Any]
) -> list[str]:
    title = node["title"].replace("\n", " ")
    lines = [
        f"### 第 {idx} 步 · {step['label']} — {title}",
        "",
        f"- **收到什么**：{node.get('recv', '—')}",
        f"- **做什么**：{node.get('act', '—')}",
        f"- **交给谁**：{node.get('next', '—')}",
        f"- **代码位置**：`{node.get('loc', '—')}`",
    ]
    if node.get("term"):
        lines.append(f"- **术语白话**：{node['term']}")
    if node.get("diffs"):
        diffs = "；".join(f"`{d}`" for d in node["diffs"])
        lines.append(f"- **数据变化**：{diffs}")
    for ck in step.get("code", node.get("code", [])):
        snip = rc.snippets.get(ck)
        if snip:
            notes = rc.ann_map.get(ck, {}).get("lines", {})
            lines.extend(annotated_python_block(snip, notes))
    lines.append("")
    return lines


def render_edges_md(edges: list[dict[str, Any]]) -> list[str]:
    if not edges:
        return []
    lines = [
        "#### 连线数据契约",
        "",
        "| 连线 | 传递内容与代码位置 |",
        "| --- | --- |",
    ]
    for edge in edges:
        contract = "<br>".join(edge.get("contract", []))
        label = edge.get("label") or edge["id"]
        lines.append(f"| {label} | {contract} |")
    lines.append("")
    return lines


def render_markdown(payload: dict[str, Any]) -> str:
    rc = RenderContext(payload["snippets"], payload["annotations"])
    levels = payload["levels"]
    out = [
        "# ConceptTree 后端架构拆解（Human-in-Code Wiki）",
        "",
        "> 主业务链路：`POST /api/deep-learn/sessions/{session_id}/message`",
        "> 由 `wiki_sync.py sync` 生成，与当前源码哈希绑定。",
        "",
    ]
    for lk in LEVEL_ORDER:
        lv = levels[lk]
        out.extend([f"\n## {lv['title']}", "", lv.get("sub", ""), ""])
        nodes = {n["id"]: n for n in lv.get("nodes", [])}
        for idx, step in enumerate(lv.get("flow", []), start=1):
            node = nodes.get(step["node"])
            if node:
                out.extend(render_step_md(rc, idx, step=step, node=node))
        out.extend(render_edges_md(lv.get("edges", [])))
    return "\n".join(out)


def render_outputs(payload: dict[str, Any]) -> dict[Path, str]:
    return {
        DIST_HTML: render_html(payload),
        DIST_DATA: dump_json(payload),
        DIST_MD: render_markdown(payload),
    }
