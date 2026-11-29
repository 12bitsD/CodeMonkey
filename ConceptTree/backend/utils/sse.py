"""Shared Server-Sent Events constants."""

from __future__ import annotations

from types import MappingProxyType
from typing import Mapping

SSE_MEDIA_TYPE = "text/event-stream"
SSE_HEADERS: Mapping[str, str] = MappingProxyType(
    {"Cache-Control": "no-cache", "X-Accel-Buffering": "no"}
)
