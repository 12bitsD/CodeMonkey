"""Executable replacements for prose architecture and security rules."""

from __future__ import annotations

import ast
import os
import re
from pathlib import Path
from typing import Any, Iterator

import pytest
from fastapi.routing import APIRoute

from utils.errors import ErrorCode

pytestmark = pytest.mark.no_db  # bits:allow(BCS011): pytest 模块级标记

_BACKEND_DIR = Path(__file__).resolve().parents[2]
_SCAN_DIRS = ("routers", "services", "utils")
_PUBLIC_ROUTES = frozenset(
    {
        ("POST", "/api/auth/register"),
        ("POST", "/api/auth/login"),
    }
)
_AUTH_DEPENDENCIES = frozenset({"get_current_user_id", "require_admin"})
_HTTP_METHODS = frozenset({"get", "post", "put", "delete", "patch"})
_SNAKE_CODE_RE = re.compile(r"^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)*$")
_CONST_NAME_RE = re.compile(r"^_?[A-Z][A-Z0-9_]*$")


def _iter_backend_files() -> Iterator[Path]:
    for folder in _SCAN_DIRS:
        yield from sorted((_BACKEND_DIR / folder).rglob("*.py"))


def _is_route_decorator(dec: ast.AST) -> bool:
    if not isinstance(dec, ast.Call) or not isinstance(dec.func, ast.Attribute):
        return False
    receiver = dec.func.value
    return (
        isinstance(receiver, ast.Name)
        and receiver.id in {"router", "app"}
        and dec.func.attr in _HTTP_METHODS
    )


def _route_functions(
    tree: ast.AST,
) -> Iterator[ast.FunctionDef | ast.AsyncFunctionDef]:
    for node in ast.walk(tree):
        is_fn = isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef))
        if is_fn and any(_is_route_decorator(d) for d in node.decorator_list):
            yield node


def _paired_args(
    fn: ast.FunctionDef | ast.AsyncFunctionDef,
) -> list[tuple[ast.arg, ast.AST | None]]:
    positional = [*fn.args.posonlyargs, *fn.args.args]
    padding = [None] * (len(positional) - len(fn.args.defaults))
    defaults = [*padding, *fn.args.defaults, *fn.args.kw_defaults]
    return list(zip([*positional, *fn.args.kwonlyargs], defaults))


def _is_depends_call(node: ast.AST | None) -> bool:
    return (
        isinstance(node, ast.Call)
        and isinstance(node.func, ast.Name)
        and node.func.id == "Depends"
    )


def _dependency_names(dependant: Any) -> set[str]:
    names: set[str] = set()
    stack = [dependant]
    while stack:
        current = stack.pop()
        call = getattr(current, "call", None)
        if callable(call):
            names.add(getattr(call, "__name__", ""))
        stack.extend(getattr(current, "dependencies", []))
    return names


def _record_assignment(
    fragments: dict[str, list[ast.AST]], node: ast.AST
) -> bool:
    if isinstance(node, ast.Assign) and len(node.targets) == 1:
        target = node.targets[0]
        if isinstance(target, ast.Name):
            fragments.setdefault(target.id, []).append(node.value)
        return True
    if isinstance(node, ast.AugAssign) and isinstance(node.target, ast.Name):
        if isinstance(node.op, ast.Add):
            fragments.setdefault(node.target.id, []).append(node.value)
        return True
    return False


def _record_fragment(
    fragments: dict[str, list[ast.AST]], node: ast.AST
) -> None:
    if _record_assignment(fragments, node):
        return
    if not (
        isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute)
    ):
        return
    receiver = node.func.value
    if (
        node.func.attr == "append"
        and isinstance(receiver, ast.Name)
        and len(node.args) == 1
    ):
        fragments.setdefault(receiver.id, []).append(node.args[0])


def _collect_fragments(tree: ast.AST) -> dict[str, list[ast.AST]]:
    fragments: dict[str, list[ast.AST]] = {}
    nodes = tree.body if isinstance(tree, ast.Module) else ast.walk(tree)
    for node in nodes:
        _record_fragment(fragments, node)
    return fragments


def _enclosing_function(
    tree: ast.AST, target: ast.AST
) -> ast.FunctionDef | ast.AsyncFunctionDef | None:
    matches = [
        fn
        for fn in ast.walk(tree)
        if isinstance(fn, (ast.FunctionDef, ast.AsyncFunctionDef))
        and any(child is target for child in ast.walk(fn))
    ]
    return matches[-1] if matches else None


def _resolve_sql_parts(
    node: ast.AST, fragments: dict[str, list[ast.AST]]
) -> list[ast.AST]:
    if isinstance(node, ast.Name):
        parts: list[ast.AST] = []
        for value in fragments.get(node.id, []):
            parts.extend(_resolve_sql_parts(value, fragments))
        return parts
    if isinstance(node, ast.BinOp) and isinstance(node.op, ast.Add):
        left = _resolve_sql_parts(node.left, fragments)
        return [*left, *_resolve_sql_parts(node.right, fragments)]
    return [node]


def _has_percent_placeholder(node: ast.AST) -> bool:
    return any(
        isinstance(child, ast.Constant)
        and isinstance(child.value, str)
        and "%s" in child.value
        for child in ast.walk(node)
    )


def _is_const_name(name: str) -> bool:
    return bool(_CONST_NAME_RE.match(name))


def _is_whitelist_call(node: ast.AST) -> bool:
    if not isinstance(node, ast.Call) or not isinstance(
        node.func, ast.Attribute
    ):
        return False
    receiver = node.func.value
    if node.func.attr == "get" and isinstance(receiver, ast.Name):
        return _is_const_name(receiver.id)
    if node.func.attr == "join" and isinstance(receiver, ast.Constant):
        return isinstance(receiver.value, str)
    return False


def _has_whitelist_guard(node: ast.AST) -> bool:
    for child in ast.walk(node):
        if _is_whitelist_call(child):
            return True
        if not isinstance(child, ast.Compare):
            continue
        if not any(isinstance(op, (ast.In, ast.NotIn)) for op in child.ops):
            continue
        if any(
            isinstance(c, ast.Name) and _is_const_name(c.id)
            for c in child.comparators
        ):
            return True
    return False


def _is_safe_name(
    name: str,
    fragments: dict[str, list[ast.AST]],
    tainted: set[str],
    seen: frozenset[str],
) -> bool:
    if name in tainted or name in seen:
        return False
    if _is_const_name(name):
        return True
    sources = fragments.get(name, [])
    next_seen = seen | {name}
    return bool(sources) and all(
        _is_safe_fragment(src, fragments, tainted, next_seen) for src in sources
    )


def _is_safe_comprehension(
    node: ast.ListComp | ast.SetComp | ast.GeneratorExp | ast.DictComp,
    fragments: dict[str, list[ast.AST]],
    tainted: set[str],
    seen: frozenset[str],
) -> bool:
    if _has_whitelist_guard(node):
        return True
    return all(
        _is_safe_fragment(gen.iter, fragments, tainted, seen)
        for gen in node.generators
    )


def _is_safe_composite(
    node: ast.AST,
    fragments: dict[str, list[ast.AST]],
    tainted: set[str],
    seen: frozenset[str],
) -> bool:
    if isinstance(node, (ast.List, ast.Tuple)):
        return all(
            _is_safe_fragment(elt, fragments, tainted, seen)
            for elt in node.elts
        )
    if isinstance(
        node, (ast.ListComp, ast.SetComp, ast.GeneratorExp, ast.DictComp)
    ):
        return _is_safe_comprehension(node, fragments, tainted, seen)
    if _is_whitelist_call(node) and isinstance(node, ast.Call):
        return all(
            _is_safe_fragment(arg, fragments, tainted, seen)
            for arg in node.args
        )
    return False


def _is_safe_fragment(
    node: ast.AST,
    fragments: dict[str, list[ast.AST]],
    tainted: set[str],
    seen: frozenset[str] = frozenset(),
) -> bool:
    if isinstance(node, ast.Constant):
        return isinstance(node.value, str)
    if isinstance(node, ast.Name):
        if node.id not in tainted and not fragments.get(node.id):
            return True
        return _is_safe_name(node.id, fragments, tainted, seen)
    if isinstance(node, ast.JoinedStr):
        return all(
            _is_safe_fragment(v.value, fragments, tainted, seen)
            for v in node.values
            if isinstance(v, ast.FormattedValue)
        )
    if isinstance(node, ast.BinOp) and isinstance(node.op, ast.Add):
        return _is_safe_fragment(
            node.left, fragments, tainted, seen
        ) and _is_safe_fragment(node.right, fragments, tainted, seen)
    return _is_safe_composite(node, fragments, tainted, seen)


def _enclosing_tainted_params(
    fn: ast.FunctionDef | ast.AsyncFunctionDef | None,
) -> set[str]:
    if fn is None:
        return set()
    return {
        arg.arg
        for arg, default in _paired_args(fn)
        if not isinstance(default, ast.Constant)
        and arg.arg not in {"self", "cls", "db", "conn", "cur"}
    }


def _scoped_fragments(
    tree: ast.AST, fn: ast.FunctionDef | ast.AsyncFunctionDef | None
) -> dict[str, list[ast.AST]]:
    fragments = _collect_fragments(tree)
    if fn is not None:
        for node in ast.walk(fn):
            _record_fragment(fragments, node)
    return fragments


def _format_offenders(node: ast.AST) -> str:
    names = [
        ast.unparse(v.value)
        for child in ast.walk(node)
        if isinstance(child, ast.JoinedStr)
        for v in child.values
        if isinstance(v, ast.FormattedValue)
    ]
    if any(
        isinstance(c, ast.BinOp) and isinstance(c.op, ast.Mod)
        for c in ast.walk(node)
    ):
        names.append("<percent-format>")
    return ", ".join(names)


def _check_execute_call(
    node: ast.Call,
    rel_path: str,
    fragments: dict[str, list[ast.AST]],
    tainted: set[str],
) -> list[str]:
    errors: list[str] = []
    for part in _resolve_sql_parts(node.args[0], fragments):
        if _has_percent_placeholder(part):
            errors.append(f"{rel_path}:{node.lineno} uses %s instead of ?")
        if not _is_safe_fragment(part, fragments, tainted):
            offenders = _format_offenders(part)
            errors.append(
                f"{rel_path}:{node.lineno} interpolates SQL: {offenders}"
            )
    return errors


def _check_file_sql(path: Path) -> list[str]:
    tree = ast.parse(path.read_text(encoding="utf-8"))
    rel_path = os.path.relpath(path, _BACKEND_DIR)
    errors: list[str] = []
    for node in ast.walk(tree):
        if not isinstance(node, ast.Call) or not node.args:
            continue
        if not (
            isinstance(node.func, ast.Attribute) and node.func.attr == "execute"
        ):
            continue
        fn = _enclosing_function(tree, node)
        fragments = _scoped_fragments(tree, fn)
        tainted = _enclosing_tainted_params(fn)
        errors.extend(_check_execute_call(node, rel_path, fragments, tainted))
    return errors


def _bad_identity_arg(
    path: Path, arg: ast.arg, default: ast.AST | None
) -> bool:
    if not arg.arg.endswith("user_id") or _is_depends_call(default):
        return False
    if path.name == "admin.py" and arg.arg == "user_id":
        return False
    return True


def _inline_code_violation(path: Path, node: ast.Dict) -> str | None:
    for key, value in zip(node.keys, node.values):
        if not (isinstance(key, ast.Constant) and key.value == "code"):
            continue
        if not isinstance(value, ast.Constant):
            continue
        code = value.value
        if not isinstance(code, str) or not _SNAKE_CODE_RE.match(code):
            return f"{path.name}:{node.lineno} non-canonical {code!r}"
        if code not in ErrorCode._value2member_map_:
            return f"{path.name}:{node.lineno} unregistered {code!r}"
    return None


def _iter_api_routes(routes: list[Any]) -> Iterator[APIRoute]:
    for route in routes:
        if isinstance(route, APIRoute):
            yield route
        elif hasattr(route, "original_router"):
            yield from _iter_api_routes(route.original_router.routes)
        elif hasattr(route, "routes"):
            yield from _iter_api_routes(route.routes)


def _find_unprotected_api_routes(app: Any) -> list[str]:
    unprotected: list[str] = []
    for route in _iter_api_routes(app.routes):
        if not route.path.startswith("/api/"):
            continue
        methods = {m.upper() for m in route.methods or set()}
        if any((m, route.path) in _PUBLIC_ROUTES for m in methods):
            continue
        if not _dependency_names(route.dependant) & _AUTH_DEPENDENCIES:
            unprotected.append(f"{sorted(methods)} {route.path}")
    return unprotected


def test_api_routes_require_authentication() -> None:
    from main import app

    checked = [
        r for r in _iter_api_routes(app.routes) if r.path.startswith("/api/")
    ]
    assert len(checked) >= 50
    unprotected = _find_unprotected_api_routes(app)
    assert not unprotected, f"Missing auth dependency: {unprotected}"


def _route_identity_violations(path: Path) -> Iterator[str]:
    tree = ast.parse(path.read_text(encoding="utf-8"))
    for fn in _route_functions(tree):
        for arg, default in _paired_args(fn):
            if _bad_identity_arg(path, arg, default):
                yield f"{path.name}:{fn.lineno} {fn.name}.{arg.arg}"


def _file_code_violations(path: Path) -> Iterator[str]:
    if path.name == "errors.py":
        return
    tree = ast.parse(path.read_text(encoding="utf-8"))
    for node in ast.walk(tree):
        if isinstance(node, ast.Dict):
            issue = _inline_code_violation(path, node)
            if issue:
                yield issue


def test_routes_never_accept_user_id_from_request_inputs() -> None:
    violations = [
        issue
        for path in sorted((_BACKEND_DIR / "routers").glob("*.py"))
        for issue in _route_identity_violations(path)
    ]
    assert not violations, f"user_id must come from Depends(): {violations}"


def test_sql_uses_question_placeholders_and_no_value_interpolation() -> None:
    errors = [
        error
        for path in _iter_backend_files()
        for error in _check_file_sql(path)
    ]
    assert not errors, "\n".join(errors)


def test_inline_error_codes_are_registered_screaming_snake_case() -> None:
    violations = [
        issue
        for path in _iter_backend_files()
        for issue in _file_code_violations(path)
    ]
    assert not violations, f"Register codes in ErrorCode: {violations}"


def test_jwt_secret_is_not_hardcoded_and_env_files_ignored() -> None:
    repo_root = _BACKEND_DIR.parent.parent
    gitignore = (repo_root / ".gitignore").read_text(encoding="utf-8")
    assert ".env" in gitignore
    auth_source = (_BACKEND_DIR / "utils" / "auth.py").read_text(
        encoding="utf-8"
    )
    assert "SECRET_KEY = settings.JWT_SECRET_KEY" in auth_source


def test_checkers_reject_negative_controls(tmp_path: Path) -> None:
    from fastapi import FastAPI

    bad_app = FastAPI()

    @bad_app.get("/api/plans")
    def unprotected_list() -> dict:
        return {"success": True, "data": []}

    assert _find_unprotected_api_routes(bad_app) == ["['GET'] /api/plans"]

    bad_sql = tmp_path / "bad.py"
    bad_sql.write_text(
        "def q(db, plan_id):\n"
        "    db.execute('SELECT * FROM plans WHERE id = %s', (plan_id,))\n"
        "    db.execute(f'DELETE FROM plans WHERE id = {plan_id}')\n",
        encoding="utf-8",
    )
    errors = _check_file_sql(bad_sql)
    assert len(errors) == 2, errors


def test_trimmed_str_strips_whitespace_before_length_check() -> None:
    from pydantic import BaseModel, ValidationError

    from models import trimmed_str

    class _Payload(BaseModel):
        title: trimmed_str(max_length=120)

    padded = _Payload(title="  " + "x" * 120 + "  ")
    assert padded.title == "x" * 120
    for bad in ("   ", "x" * 121):
        with pytest.raises(ValidationError):
            _Payload(title=bad)
