"""Shared JSON column parsing helper."""

from __future__ import annotations

import json
from typing import Any


def parse_json_field(field_value: Any, default: Any = None) -> Any:
    fallback = [] if default is None else default
    if not field_value:
        return fallback
    if isinstance(field_value, (list, dict)):
        return field_value
    try:
        return json.loads(field_value)
    except (json.JSONDecodeError, TypeError):
        return fallback
