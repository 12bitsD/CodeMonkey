"""Freshness and structural validation rules for Human-in-Code Wiki."""

from __future__ import annotations

from typing import Any, Iterator

from .anchors import sha256_text
from .model import EDIT_HINT, SYNC_HINT, ResolvedSnippet, WikiContext
from .remap import (
    build_all_line_maps,
    is_pure_shift,
    owner_code_keys,
    remap_line,
    snippet_diff,
)

FlowRef = tuple[str, str, list[str], list[int], list[str]]


def iter_flow_refs(levels: dict[str, Any]) -> Iterator[FlowRef]:
    for level_key, lv in levels.items():
        for node in lv.get("nodes", []):
            keys = owner_code_keys(lv, node, is_step=False)
            yield level_key, node["id"], node.get("code", []), node.get(
                "hl", []
            ), keys
        for idx, step in enumerate(lv.get("flow", []), start=1):
            keys = owner_code_keys(lv, step, is_step=True)
            if "code" in step or "hl" in step:
                owner = f"step[{idx}]"
                yield level_key, owner, step.get("code", []), step.get(
                    "hl", []
                ), keys


def check_anchor(ctx: WikiContext, snip: ResolvedSnippet) -> list[str]:
    entry = ctx.manifest["snippets"][snip.key]
    target = entry.get("symbol") or entry.get("symbols")
    label = f"[{snip.key}] {snip.path}::{target}"
    if sha256_text(snip.guard) != entry.get("guard_sha256"):
        old = entry["lines"]
        errors = [
            f"WIKI_STALE {label} 源码已变更"
            f"（当前 L{snip.start}-L{snip.end}，Wiki 记录 L{old[0]}-L{old[1]}）。"
            f"{EDIT_HINT}"
        ]
        return errors + [f"    {row}" for row in snippet_diff(ctx, snip.key)]
    if entry.get("lines") != [snip.start, snip.end]:
        return [
            f"WIKI_LINE_DRIFT {label} 行号偏移至 "
            f"L{snip.start}-L{snip.end}。{SYNC_HINT}"
        ]
    return []


def check_annotation(
    snip: ResolvedSnippet, ann: dict[str, Any] | None
) -> list[str]:
    if not ann or not ann.get("summary", "").strip():
        return [f"WIKI_ANNOTATION_MISSING [{snip.key}] 缺少模块导读 summary"]
    errors = []
    for raw_ln in ann.get("lines", {}):
        ln = int(raw_ln)
        if ln < snip.start or ln > snip.end:
            errors.append(
                f"WIKI_ANNOTATION_ORPHAN [{snip.key}] 注释行 L{ln} "
                f"不在片段 L{snip.start}-L{snip.end} 内"
            )
    return errors


def check_flow_ref(
    *,
    level_key: str,
    owner: str,
    code_keys: list[str],
    hl: list[int],
    resolved: dict[str, ResolvedSnippet],
) -> list[str]:
    errors = []
    known = [ck for ck in code_keys if ck in resolved]
    for ck in code_keys:
        if ck not in resolved:
            errors.append(f"WIKI_FLOW_REF {level_key}/{owner} 未知片段: {ck}")
    for ln in hl:
        in_range = any(
            resolved[ck].start <= ln <= resolved[ck].end for ck in known
        )
        if code_keys and not in_range:
            errors.append(
                f"WIKI_FLOW_REF {level_key}/{owner} 高亮行 L{ln} 越界"
            )
    return errors


def _check_shifted_annotations(
    ctx: WikiContext, maps: dict[str, Any]
) -> list[str]:
    errors: list[str] = []
    ann_map = ctx.annotations.get("annotations", {})
    for key, ann in ann_map.items():
        if key not in ctx.resolved or not is_pure_shift(ctx, key):
            continue
        for raw_ln in ann.get("lines", {}):
            ln = int(raw_ln)
            moved = maps[key].get(ln, ln)
            if moved != ln:
                errors.append(
                    f"WIKI_LINE_DRIFT [{key}] 注释行号 L{ln} "
                    f"应迁移至 L{moved}。{SYNC_HINT}"
                )
    return errors


def _check_shifted_hl(ctx: WikiContext, maps: dict[str, Any]) -> list[str]:
    errors: list[str] = []
    levels = ctx.flows.get("levels", {})
    for lk, owner, _, hl, keys in iter_flow_refs(levels):
        tracked = [k for k in keys if k in maps]
        if not tracked or not all(is_pure_shift(ctx, k) for k in tracked):
            continue
        for ln in hl:
            moved = remap_line(ln, keys, ctx, maps)
            if moved != ln:
                errors.append(
                    f"WIKI_LINE_DRIFT {lk}/{owner} 高亮行 L{ln} "
                    f"应迁移至 L{moved}。{SYNC_HINT}"
                )
    return errors


def check_shifted_lines(ctx: WikiContext) -> list[str]:
    if not ctx.previous.get("snippets"):
        return []
    maps = build_all_line_maps(ctx)
    return _check_shifted_annotations(ctx, maps) + _check_shifted_hl(ctx, maps)


def validate_wiki(ctx: WikiContext) -> list[str]:
    errors: list[str] = []
    levels = ctx.flows.get("levels", {})
    ann_map = ctx.annotations.get("annotations", {})
    for key, snip in ctx.resolved.items():
        errors.extend(check_anchor(ctx, snip))
        errors.extend(check_annotation(snip, ann_map.get(key)))
    for key in ann_map:
        if key not in ctx.manifest["snippets"]:
            errors.append(f"WIKI_ANNOTATION_ORPHAN 未知代码片段 key: {key}")
    for level_key, owner, code_keys, hl, _ in iter_flow_refs(levels):
        errors.extend(
            check_flow_ref(
                level_key=level_key,
                owner=owner,
                code_keys=code_keys,
                hl=hl,
                resolved=ctx.resolved,
            )
        )
    errors.extend(check_shifted_lines(ctx))
    return errors
