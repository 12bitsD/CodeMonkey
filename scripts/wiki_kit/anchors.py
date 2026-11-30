"""AST symbol anchoring and JSON IO for Human-in-Code Wiki."""

from __future__ import annotations

import ast
import hashlib
import json
from pathlib import Path
from typing import Any

from .model import (
    ANNOTATIONS_PATH,
    DIST_DATA,
    FLOWS_PATH,
    MANIFEST_PATH,
    REPO_ROOT,
    ResolvedSnippet,
    WikiContext,
    WikiError,
)

SymbolSpan = tuple[int, int, int]


def sha256_text(text: str) -> str:
    normalized = text.replace("\r\n", "\n").strip()
    return hashlib.sha256(normalized.encode("utf-8")).hexdigest()


def load_json(path: Path) -> dict[str, Any]:
    return json.loads(path.read_text(encoding="utf-8"))


def dump_json(data: dict[str, Any]) -> str:
    return json.dumps(data, ensure_ascii=False, indent=2) + "\n"


def write_text_if_changed(path: Path, content: str) -> bool:
    if path.exists() and path.read_text(encoding="utf-8") == content:
        return False
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(content, encoding="utf-8")
    return True


def index_symbols(tree: ast.AST) -> dict[str, SymbolSpan]:
    """Map dotted symbol -> (decorator_start, def_start, end_lineno)."""
    symbols: dict[str, SymbolSpan] = {}
    symbol_types = (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)

    def visit(node: ast.AST, prefix: str = "") -> None:
        for child in ast.iter_child_nodes(node):
            if isinstance(child, symbol_types):
                name = f"{prefix}{child.name}"
                dec_start = min(
                    [d.lineno for d in child.decorator_list] + [child.lineno]
                )
                symbols[name] = (dec_start, child.lineno, child.end_lineno)
                visit(child, f"{name}.")

    visit(tree)
    return symbols


def _resolve_multi(
    key: str,
    entry: dict[str, Any],
    lines: list[str],
    symbols: dict[str, SymbolSpan],
) -> ResolvedSnippet:
    names = entry["symbols"]
    missing = [n for n in names if n not in symbols]
    if missing:
        raise WikiError(
            "WIKI_SYMBOL_MISSING",
            f"[{key}] {entry['path']} 找不到符号: {missing}",
        )
    start, def_start, _ = symbols[names[0]]
    end = symbols[names[-1]][2]
    snippet = "\n".join(lines[start - 1 : end])
    return ResolvedSnippet(
        key, entry["path"], start, end, def_start, snippet, snippet
    )


def _slice_offsets(
    key: str,
    entry: dict[str, Any],
    span: SymbolSpan,
) -> tuple[int, int]:
    dec_start, def_start, def_end = span
    if "offsets" not in entry:
        return dec_start, def_end
    o_start, o_end = entry["offsets"]
    start, end = def_start + o_start, def_start + o_end
    if start < dec_start or end > def_end or start > end:
        raise WikiError(
            "WIKI_OFFSET_RANGE",
            f"[{key}] offsets={entry['offsets']} 超出 {entry['symbol']} 范围",
        )
    return start, end


def resolve_entry(key: str, entry: dict[str, Any]) -> ResolvedSnippet:
    rel_path = entry["path"]
    src_path = REPO_ROOT / rel_path
    if not src_path.exists():
        raise WikiError(
            "WIKI_PATH_MISSING", f"[{key}] 源码文件不存在: {rel_path}"
        )
    lines = src_path.read_text(encoding="utf-8").splitlines()
    symbols = index_symbols(ast.parse("\n".join(lines)))
    if "symbols" in entry:
        return _resolve_multi(key, entry, lines, symbols)
    symbol = entry["symbol"]
    if symbol not in symbols:
        raise WikiError(
            "WIKI_SYMBOL_MISSING", f"[{key}] {rel_path} 找不到符号: {symbol}"
        )
    span = symbols[symbol]
    start, end = _slice_offsets(key, entry, span)
    guard = "\n".join(lines[span[0] - 1 : span[2]])
    snippet = "\n".join(lines[start - 1 : end])
    return ResolvedSnippet(key, rel_path, start, end, span[1], snippet, guard)


def load_context() -> WikiContext:
    manifest = load_json(MANIFEST_PATH)
    resolved = {
        key: resolve_entry(key, entry)
        for key, entry in manifest["snippets"].items()
    }
    previous = load_json(DIST_DATA) if DIST_DATA.exists() else {}
    return WikiContext(
        manifest=manifest,
        flows=load_json(FLOWS_PATH),
        annotations=load_json(ANNOTATIONS_PATH),
        resolved=resolved,
        previous=previous,
    )
