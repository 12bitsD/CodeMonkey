"""Safe adapter for the small flowchart subset produced by older sessions."""

from __future__ import annotations

import re
from typing import Optional

from pydantic import ValidationError

from models_memory import DiagramSpec

_MAX_MERMAID_BYTES = 8 * 1024
_HEADER = re.compile(r"^(?:graph|flowchart)\s+(LR|RL|TD|TB|BT)$", re.IGNORECASE)
_TOKEN = (
    r"([A-Za-z][A-Za-z0-9_-]{0,31})"
    r"(?:\[([^\]\n]{1,64})\]|\(([^)\n]{1,64})\)|\{([^}\n]{1,64})\})?"
)
_EDGE = re.compile(rf"^\s*{_TOKEN}\s*(-->|---|-\.->|<-->)\s*{_TOKEN}\s*$")
_RELATION_BY_ARROW = {
    "-->": "sequence",
    "---": "related",
    "-.->": "related",
    "<-->": "contrasts",
}


def _label(node_id: str, *labels: Optional[str]) -> str:
    return next(
        (value.strip() for value in labels if value and value.strip()),
        node_id,
    )


def _parse_mermaid_edges(
    lines: list[str],
) -> Optional[tuple[dict[str, str], list[dict]]]:
    node_labels: dict[str, str] = {}
    edges: list[dict] = []
    for line in lines:
        match = _EDGE.fullmatch(line)
        if not match:
            return None
        source, src_sq, src_rd, src_br, arrow = match.groups()[:5]
        target, tgt_sq, tgt_rd, tgt_br = match.groups()[5:]
        src_label = _label(source, src_sq, src_rd, src_br)
        tgt_label = _label(target, tgt_sq, tgt_rd, tgt_br)
        node_labels.setdefault(source, src_label)
        if target not in node_labels or tgt_label != target:
            node_labels[target] = tgt_label
        edges.append(
            {
                "source": source,
                "target": target,
                "relation": _RELATION_BY_ARROW[arrow],
            }
        )
    return node_labels, edges


def _build_diagram_spec(
    direction: str,
    node_labels: dict[str, str],
    edges: list[dict],
) -> Optional[dict]:
    nodes = [
        {
            "id": node_id,
            "title": title[:32],
            "summary": title[:96],
            "role": "core" if index == 0 else "support",
            "details": {"key_points": []},
        }
        for index, (node_id, title) in enumerate(node_labels.items())
    ]
    layout = "flow" if direction.upper() in ("LR", "RL") else "hierarchy"
    try:
        spec = DiagramSpec(
            version=1,
            title="旧版知识关系图",
            layout=layout,
            nodes=nodes,
            edges=edges,
        )
    except ValidationError:
        return None
    return spec.model_dump(mode="json", exclude_none=True)


def convert_legacy_mermaid(code: object) -> Optional[dict]:
    if (
        not isinstance(code, str)
        or len(code.encode("utf-8")) > _MAX_MERMAID_BYTES
    ):
        return None
    lines = [line.strip() for line in code.splitlines() if line.strip()]
    if len(lines) < 2:
        return None
    header = _HEADER.fullmatch(lines[0])
    if not header:
        return None
    parsed = _parse_mermaid_edges(lines[1:])
    if parsed is None:
        return None
    node_labels, edges = parsed
    return _build_diagram_spec(header.group(1), node_labels, edges)


def _normalize_visual_turn(turn: dict) -> dict:
    kind = turn.get("kind")
    if kind == "illustration_offer":
        content = turn.get("content")
        caption = (
            content.get("caption", "") if isinstance(content, dict) else ""
        )
        return {**turn, "content": {"caption": caption}}
    if kind != "mermaid":
        return turn
    spec = convert_legacy_mermaid(turn.get("content"))
    if spec:
        return {**turn, "kind": "diagram", "content": spec}
    return {
        "id": turn.get("id"),
        "role": turn.get("role", "assistant"),
        "kind": "legacy_diagram_unavailable",
        "content": None,
    }


def normalize_legacy_visual_turns(turns: list[dict]) -> list[dict]:
    return [_normalize_visual_turn(turn) for turn in turns]
