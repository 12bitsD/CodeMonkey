from __future__ import annotations

import json
from pathlib import Path
import sys
from typing import Any, Optional

from pydantic import BaseModel

INVALID_INPUT = "INVALID_INPUT"
INPUT_OPTION = "--input"


class CliError(Exception):
    """Domain error rendered as a structured JSON error envelope."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message


def _read_raw_text(raw: Optional[str]) -> str:
    if raw is None or raw == "-":
        return sys.stdin.read()
    stripped = raw.lstrip()
    if stripped.startswith("{") or stripped.startswith("["):
        return raw
    path = Path(raw)
    if not path.is_file():
        raise CliError(INVALID_INPUT, f"input file not found: {raw}")
    return path.read_text(encoding="utf-8")


def read_json_input(raw: Optional[str]) -> dict[str, Any]:
    try:
        text = _read_raw_text(raw)
    except OSError as error:
        raise CliError(INVALID_INPUT, f"cannot read input: {error}") from error
    try:
        parsed = json.loads(text)
    except ValueError as error:
        raise CliError(INVALID_INPUT, f"invalid JSON input: {error}") from error
    if not isinstance(parsed, dict):
        raise CliError(INVALID_INPUT, "JSON input must be an object")
    return parsed


def write_json_input(path: Path, payload: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(
        json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8"
    )


def to_jsonable(value: Any) -> Any:
    if isinstance(value, BaseModel):
        return value.model_dump(mode="json")
    if isinstance(value, list):
        return [to_jsonable(item) for item in value]
    if isinstance(value, dict):
        return {key: to_jsonable(item) for key, item in value.items()}
    return value


def emit_json(payload: dict[str, Any]) -> None:
    sys.stdout.write(json.dumps(payload, ensure_ascii=False) + "\n")


def emit_success(
    data: Any, *, artifacts: Optional[dict[str, str]] = None
) -> None:
    envelope: dict[str, Any] = {"success": True, "data": to_jsonable(data)}
    if artifacts:
        envelope["artifacts"] = artifacts
    emit_json(envelope)


def emit_error(code: str, message: str) -> None:
    emit_json(
        {
            "success": False,
            "error": {"code": code, "message": message},
        }
    )
