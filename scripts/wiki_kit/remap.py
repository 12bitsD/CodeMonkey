"""Line-number remapping and stale-snippet diffs (difflib, stdlib only)."""

from __future__ import annotations

import difflib
import re
from typing import Any

from .anchors import sha256_text
from .model import ResolvedSnippet, WikiContext

LineMap = dict[int, int]


def parse_numbered(code: str) -> list[tuple[int, str]]:
    rows: list[tuple[int, str]] = []
    for raw in code.split("\n"):
        if len(raw) >= 6 and raw[:4].strip().isdigit():
            rows.append((int(raw[:4]), raw[6:]))
    return rows


class _LineMapper:
    def __init__(
        self, old_rows: list[tuple[int, str]], snip: ResolvedSnippet
    ) -> None:
        self.old_nums = [n for n, _ in old_rows]
        self.new_start = snip.start
        self.mapping: LineMap = {}

    def apply(self, opcode: tuple[str, int, int, int, int]) -> None:
        tag, i1, i2, j1, j2 = opcode
        if tag == "equal" or (tag == "replace" and (i2 - i1) == (j2 - j1)):
            for off in range(i2 - i1):
                self.mapping[self.old_nums[i1 + off]] = (
                    self.new_start + j1 + off
                )
        elif tag == "replace" and j2 > j1:
            for off in range(i2 - i1):
                target = min(j1 + off, j2 - 1)
                self.mapping[self.old_nums[i1 + off]] = self.new_start + target


def build_line_map(
    old_rows: list[tuple[int, str]], snip: ResolvedSnippet
) -> LineMap:
    if not old_rows:
        return {}
    old_texts = [t for _, t in old_rows]
    matcher = difflib.SequenceMatcher(
        None, old_texts, snip.text.split("\n"), autojunk=False
    )
    mapper = _LineMapper(old_rows, snip)
    for opcode in matcher.get_opcodes():
        mapper.apply(opcode)
    return mapper.mapping


def build_all_line_maps(ctx: WikiContext) -> dict[str, LineMap]:
    prev_snippets = ctx.previous.get("snippets", {})
    maps: dict[str, LineMap] = {}
    for key, snip in ctx.resolved.items():
        old = prev_snippets.get(key)
        old_rows = parse_numbered(old["code"]) if old else []
        line_map = build_line_map(old_rows, snip)
        if old and "def_start" in old:
            line_map[int(old["def_start"])] = snip.def_start
        maps[key] = line_map
    return maps


def owner_code_keys(
    level: dict[str, Any], owner: dict[str, Any], *, is_step: bool
) -> list[str]:
    if not is_step or "code" in owner:
        return owner.get("code", [])
    nodes = {n["id"]: n for n in level.get("nodes", [])}
    target = nodes.get(owner.get("node"), {})
    return target.get("code", [])


def remap_line(
    ln: int, code_keys: list[str], ctx: WikiContext, maps: dict[str, LineMap]
) -> int:
    prev_snippets = ctx.previous.get("snippets", {})
    for ck in code_keys:
        old = prev_snippets.get(ck)
        if old and old["start"] <= ln <= old["end"]:
            return maps[ck].get(ln, ln)
        if old and ln == old.get("def_start"):
            return ctx.resolved[ck].def_start
    return ln


def _remap_loc(
    loc: str, code_keys: list[str], ctx: WikiContext, maps: dict[str, LineMap]
) -> str:
    def replace(match: re.Match[str]) -> str:
        fname, raw_ln = match.group(1), int(match.group(2))
        for ck in code_keys:
            snip = ctx.resolved[ck]
            if snip.path.endswith(fname):
                return f"{fname}:{remap_line(raw_ln, [ck], ctx, maps)}"
        return match.group(0)

    return re.sub(r"([\w./-]+\.py):(\d+)", replace, loc)


def _remap_owner(
    level: dict[str, Any],
    owner: dict[str, Any],
    ctx: WikiContext,
    maps: dict[str, LineMap],
    *,
    is_step: bool,
) -> bool:
    changed = False
    keys = owner_code_keys(level, owner, is_step=is_step)
    if owner.get("hl"):
        new_hl = [remap_line(ln, keys, ctx, maps) for ln in owner["hl"]]
        if new_hl != owner["hl"]:
            owner["hl"] = new_hl
            changed = True
    if not is_step and owner.get("loc") and keys:
        new_loc = _remap_loc(owner["loc"], keys, ctx, maps)
        if new_loc != owner["loc"]:
            owner["loc"] = new_loc
            changed = True
    return changed


def remap_flows(ctx: WikiContext, maps: dict[str, LineMap]) -> bool:
    changed = False
    for level in ctx.flows.get("levels", {}).values():
        for node in level.get("nodes", []):
            changed |= _remap_owner(level, node, ctx, maps, is_step=False)
        for step in level.get("flow", []):
            changed |= _remap_owner(level, step, ctx, maps, is_step=True)
    return changed


def remap_annotations(ctx: WikiContext, maps: dict[str, LineMap]) -> bool:
    changed = False
    for key, ann in ctx.annotations.get("annotations", {}).items():
        line_map = maps.get(key) or {}
        if not line_map:
            continue
        remapped: dict[str, str] = {}
        for raw_ln, note in ann.get("lines", {}).items():
            new_ln = str(line_map.get(int(raw_ln), int(raw_ln)))
            remapped[new_ln] = (
                f"{remapped[new_ln]}；{note}" if new_ln in remapped else note
            )
            changed |= new_ln != raw_ln
        ann["lines"] = dict(sorted(remapped.items(), key=lambda kv: int(kv[0])))
    return changed


def snippet_diff(ctx: WikiContext, key: str) -> list[str]:
    old = ctx.previous.get("snippets", {}).get(key)
    if not old:
        return []
    old_lines = [t for _, t in parse_numbered(old["code"])]
    new_lines = ctx.resolved[key].text.split("\n")
    diff = difflib.unified_diff(
        old_lines,
        new_lines,
        fromfile=f"wiki:{key}",
        tofile=f"HEAD:{key}",
        n=2,
        lineterm="",
    )
    return list(diff)[:32]


def is_pure_shift(ctx: WikiContext, key: str) -> bool:
    entry = ctx.manifest["snippets"][key]
    return sha256_text(ctx.resolved[key].guard) == entry.get("guard_sha256")
