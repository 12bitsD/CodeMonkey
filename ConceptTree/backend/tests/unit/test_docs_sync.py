"""Machine-checked API contracts (replaces manual Markdown route tables)."""

from __future__ import annotations

import json
from pathlib import Path
import subprocess
import sys

import pytest

from concepttree.cli.catalog import get_catalog

pytestmark = pytest.mark.no_db  # bits:allow(BCS011): pytest 模块级标记

_BACKEND_DIR = Path(__file__).resolve().parents[2]
_HTTP_METHODS = frozenset({"get", "post", "put", "delete", "patch"})


def _api_json_operations() -> dict[str, dict]:
    from main import app

    schema = app.openapi()
    return {
        f"{method.upper()} {path}": operation
        for path, item in schema.get("paths", {}).items()
        if path.startswith("/api/")
        for method, operation in item.items()
        if method in _HTTP_METHODS
    }


def test_openapi_export_script_matches_live_app() -> None:
    result = subprocess.run(
        [sys.executable, str(_BACKEND_DIR / "scripts" / "export_openapi.py")],
        cwd=_BACKEND_DIR,
        capture_output=True,
        text=True,
        check=True,
    )
    exported = json.loads(result.stdout)
    from main import app

    live_paths = app.openapi()["paths"]
    assert exported["openapi"].startswith("3.")
    assert exported["paths"].items() <= live_paths.items()
    operations = _api_json_operations()
    assert len(operations) >= 50
    for route_key, operation in operations.items():
        assert "responses" in operation, f"{route_key} missing responses"


def test_every_cli_command_exports_typed_json_schemas() -> None:
    specs = get_catalog().all()
    assert len(specs) >= 18
    for spec in specs:
        input_schema = spec.input_model.model_json_schema()
        output_schema = spec.output_model.model_json_schema()
        assert input_schema.get("type") == "object", spec.key
        assert output_schema.get("type") == "object", spec.key
