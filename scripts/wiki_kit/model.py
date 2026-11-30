"""Shared constants and immutable data structures for Human-in-Code Wiki."""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parents[2]
WIKI_DIR = REPO_ROOT / "docs" / "wiki"
DIST_DIR = WIKI_DIR / "dist"
MANIFEST_PATH = WIKI_DIR / "manifest.json"
FLOWS_PATH = WIKI_DIR / "flows.json"
ANNOTATIONS_PATH = WIKI_DIR / "annotations.json"
VIEWER_PATH = WIKI_DIR / "viewer.html"
DIST_HTML = DIST_DIR / "index.html"
DIST_DATA = DIST_DIR / "data.json"
DIST_MD = WIKI_DIR / "walkthrough.md"
DATA_PLACEHOLDER = "/*__WIKI_DATA__*/"
LEVEL_ORDER = ("root", "deeplearn", "answer-flow", "ai", "graph")
SYNC_HINT = "请运行 `python3 scripts/wiki_sync.py sync`。"
EDIT_HINT = "请更新 docs/wiki/{annotations,flows}.json 后运行 sync。"
AUTO_FIXABLE = ("WIKI_STALE", "WIKI_LINE_DRIFT")


class WikiError(Exception):
    """Structured protocol failure reported with a stable WIKI_* code."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(f"{code}: {message}")
        self.code = code


@dataclass(frozen=True)
class ResolvedSnippet:
    key: str
    path: str
    start: int
    end: int
    def_start: int
    text: str
    guard: str


@dataclass(frozen=True)
class WikiContext:
    manifest: dict[str, Any]
    flows: dict[str, Any]
    annotations: dict[str, Any]
    resolved: dict[str, ResolvedSnippet]
    previous: dict[str, Any]
