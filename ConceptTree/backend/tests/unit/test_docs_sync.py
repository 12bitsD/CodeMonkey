from __future__ import annotations

import re
from pathlib import Path

import pytest

pytestmark = pytest.mark.no_db  # bits:allow(BCS011): pytest 模块级标记

_HTTP_METHODS = frozenset({"GET", "POST", "PUT", "DELETE"})


def _load_backend_spec_text() -> str:
    repo_root = Path(__file__).resolve().parents[4]
    spec_path = repo_root / "docs" / "spec" / "后端-通用规范.md"
    return spec_path.read_text(encoding="utf-8")


def _is_skippable_row(line: str) -> bool:
    if not line.startswith("|"):
        return True
    if line.startswith("| ----"):
        return True
    return "方法" in line and "路由" in line and "状态" in line


def _parse_route_row(line: str) -> tuple[str, str] | None:
    if _is_skippable_row(line):
        return None
    cells = [cell.strip() for cell in line.strip("|").split("|")]
    if len(cells) < 6:
        return None
    method = cells[0].upper()
    if method not in _HTTP_METHODS or cells[5] == "❌":
        return None
    match = re.search(r"`([^`]+)`", cells[1])
    if not match:
        return None
    return method, match.group(1).strip()


def _extract_documented_api_routes(spec_text: str) -> set[tuple[str, str]]:
    routes: set[tuple[str, str]] = set()
    in_api_tables = False

    for raw_line in spec_text.splitlines():
        line = raw_line.strip()
        if line.startswith("## 接口完整清单"):
            in_api_tables = True
            continue
        if in_api_tables and line.startswith("## "):
            break
        if not in_api_tables:
            continue
        parsed = _parse_route_row(line)
        if parsed is not None:
            routes.add(parsed)

    return routes


def _extract_openapi_routes() -> set[tuple[str, str]]:
    from main import app

    openapi = app.openapi()
    paths = openapi.get("paths", {})
    return {
        (method.upper(), path)
        for path, operations in paths.items()
        for method in operations.keys()
        if method.upper() in _HTTP_METHODS
    }


def _only_api_prefix(routes: set[tuple[str, str]]) -> set[tuple[str, str]]:
    return {route for route in routes if route[1].startswith("/api/")}


def test_backend_spec_routes_cover_openapi_api_prefix():
    spec_routes = _only_api_prefix(
        _extract_documented_api_routes(_load_backend_spec_text())
    )
    openapi_routes = _only_api_prefix(_extract_openapi_routes())

    missing_in_spec = sorted(openapi_routes - spec_routes)
    message = "OpenAPI 路由未在 spec 接口清单出现: " + str(missing_in_spec)
    assert not missing_in_spec, message


def test_openapi_contains_all_implemented_spec_routes():
    spec_routes = _only_api_prefix(
        _extract_documented_api_routes(_load_backend_spec_text())
    )
    openapi_routes = _only_api_prefix(_extract_openapi_routes())

    missing_in_openapi = sorted(spec_routes - openapi_routes)
    message = "Spec 标记为已实现(非❌)但 OpenAPI 不存在: " + str(
        missing_in_openapi
    )
    assert not missing_in_openapi, message
