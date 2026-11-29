from __future__ import annotations

import json
import re
from typing import Any, Optional

ASSISTANT_ROLE = "assistant"
INTERNAL_ERROR = "INTERNAL_ERROR"
AI_ERROR = "AI_ERROR"
RECENT_TURNS_WINDOW = 8

_STREAM_CHUNK_SIZE = 48
_STREAM_MIN_SENTENCE_LEN = 12
_SENTENCE_BREAKS = frozenset("。！？；\n")
_DEFINITION_PATTERNS = re.compile(
    r"(是指|是一种|指的是|定义为|称为|即|就是说|也就是).{5,80}[。！；\n]",
    re.UNICODE,
)


def _sse(event_type: str, **data: Any) -> str:
    payload = {"type": event_type, **data}
    return f"data: {json.dumps(payload, ensure_ascii=False)}\n\n"


def _error_sse(code: str, error: Exception | str) -> str:
    return _sse("error", error={"code": code, "message": str(error)})


def _state_change_sse(from_state: str, to_state: str) -> str:
    return _sse("state_change", **{"from": from_state, "to": to_state})


def _split_text_for_streaming(
    text: str, chunk_size: int = _STREAM_CHUNK_SIZE
) -> list[str]:
    if not text:
        return []
    chunks: list[str] = []
    current: list[str] = []
    current_len = 0
    for char in text:
        current.append(char)
        current_len += 1
        if current_len >= chunk_size or (
            current_len >= _STREAM_MIN_SENTENCE_LEN and char in _SENTENCE_BREAKS
        ):
            chunks.append("".join(current))
            current = []
            current_len = 0
    if current:
        chunks.append("".join(current))
    return chunks


def _maybe_emit_note_suggestion(content: str) -> Optional[str]:
    """Extract a note-worthy snippet if content has a definition sentence."""
    match = _DEFINITION_PATTERNS.search(content)
    if not match:
        return None
    start = content.rfind("。", 0, match.start())
    start = start + 1 if start >= 0 else 0
    snippet = content[start : match.end()].strip()
    if len(snippet) > 120:
        snippet = snippet[:120] + "…"
    return snippet if len(snippet) >= 10 else None
