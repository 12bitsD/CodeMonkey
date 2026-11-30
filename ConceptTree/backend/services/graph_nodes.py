"""Pure domain rules for graph nodes, deadlines, resources, and progress."""

from __future__ import annotations

from datetime import date, datetime
from typing import Any
import uuid

from fastapi import HTTPException

from utils.json_field import parse_json_field

FORBIDDEN = "FORBIDDEN"
PLAN_NOT_FOUND = "PLAN_NOT_FOUND"
INVALID_TARGET_END_DATE = "INVALID_TARGET_END_DATE"
TARGET_END_DATE_IN_PAST = "TARGET_END_DATE_IN_PAST"


def _http_error(status_code: int, code: str, message: str) -> HTTPException:
    return HTTPException(
        status_code=status_code,
        detail={"success": False, "error": {"code": code, "message": message}},
    )


def get_owned_plan(
    db: Any, *, plan_id: str, current_user_id: str, columns: str = "user_id"
) -> Any:
    plan = db.execute(
        f"SELECT {columns} FROM plans WHERE id = ?", (plan_id,)
    ).fetchone()
    if not plan:
        raise _http_error(404, PLAN_NOT_FOUND, "Plan not found")
    if plan["user_id"] != current_user_id:
        raise _http_error(403, FORBIDDEN, "Forbidden")
    return plan


def _format_datetime(value: Any) -> str | None:
    if not value:
        return None
    if isinstance(value, datetime):
        return value.isoformat()
    return str(value)


def _row_get(row: Any, key: str, default: Any = None) -> Any:
    if hasattr(row, "get"):
        return row.get(key, default)
    try:
        return row[key]
    except (KeyError, IndexError, TypeError):
        return default


def _invalid_target_date(message: str, code: str) -> HTTPException:
    return _http_error(400, code, message)


def _parse_date_string(raw: str) -> tuple[date, str]:
    try:
        if len(raw) == 10:
            parsed = date.fromisoformat(raw)
            return parsed, parsed.isoformat()
        parsed_dt = datetime.fromisoformat(raw.replace("Z", "+00:00"))
        return parsed_dt.date(), parsed_dt.isoformat()
    except ValueError as exc:
        raise _invalid_target_date(
            "节点截止日期格式无效，请通过日历选择日期",
            INVALID_TARGET_END_DATE,
        ) from exc


def _parse_target_date(value: Any) -> tuple[date, str]:
    if isinstance(value, datetime):
        return value.date(), value.isoformat()
    if isinstance(value, date):
        return value, value.isoformat()
    if isinstance(value, str):
        return _parse_date_string(value.strip())
    raise _invalid_target_date(
        "节点截止日期格式无效，请通过日历选择日期",
        INVALID_TARGET_END_DATE,
    )


def _normalize_node_target_end_date(value: Any) -> str | None:
    if value in (None, ""):
        return None
    target_date, normalized = _parse_target_date(value)
    if target_date < date.today():
        raise _invalid_target_date(
            "节点截止日期不能早于今天", TARGET_END_DATE_IN_PAST
        )
    return normalized


def _serialize_graph_node(node: dict) -> dict:
    search_cache = parse_json_field(node.get("resource_search_cache"), {})
    return {
        "id": node["id"],
        "name": node["name"],
        "status": node["status"],
        "x": node["x"],
        "y": node["y"],
        "why": node["why"],
        "what": parse_json_field(node["what"]),
        "mastery": parse_json_field(node["mastery"]),
        "prompt": node["prompt"],
        "resources": parse_json_field(node["resources"]),
        "contentCache": parse_json_field(node["content_cache"]) or {},
        "resourceSearchCache": search_cache or {},
        "isTarget": bool(node["is_target"]),
        "phase": node["phase"],
        "phase_order": node["phase_order"] or 0,
        "depth_level": node["depth_level"] or 2,
        "targetEndDate": _format_datetime(_row_get(node, "target_end_date")),
    }


def _normalize_resource_key(resource: dict) -> tuple[str, str]:
    url = str(resource.get("url") or "").strip().lower()
    if url:
        return ("url", url)
    return ("name", str(resource.get("name") or "").strip().lower())


def _build_default_resource_query(
    node_name: str, plan_title: str | None = None
) -> str:
    base = node_name.strip()
    if plan_title:
        return f"{base} {plan_title.strip()} 学习资源 教程"
    return f"{base} 学习资源 教程"


def _map_search_result(result: dict) -> dict:
    return {
        "name": (result.get("title") or "").strip(),
        "url": (result.get("url") or "").strip(),
        "reason": (result.get("snippet") or "").strip(),
        "source": "web_search",
    }


def _merge_search_resources(
    existing_resources: list, cached_items: list, search_results: list
) -> list[dict]:
    seen = {
        _normalize_resource_key(r)
        for r in [*(existing_resources or []), *(cached_items or [])]
    }
    merged = list(cached_items or [])
    for result in search_results:
        mapped = _map_search_result(result)
        if not mapped["name"] or not mapped["url"]:
            continue
        key = _normalize_resource_key(mapped)
        if key in seen:
            continue
        seen.add(key)
        merged.append(mapped)
    return merged


def _refresh_plan_progress(db: Any, plan_id: str) -> tuple[int, int]:
    nodes = db.execute(
        "SELECT status FROM nodes WHERE plan_id = ?", (plan_id,)
    ).fetchall()
    total = len([n for n in nodes if n["status"] != "skipped"])
    progress = len([n for n in nodes if n["status"] == "learned"])
    db.execute(
        "UPDATE plans SET progress = ?, total = ? WHERE id = ?",
        (progress, total, plan_id),
    )
    if total > 0 and progress == total:
        db.execute(
            "UPDATE plans "
            "SET status = 'archived', archived_reason = 'completed' "
            "WHERE id = ? AND status = 'active'",
            (plan_id,),
        )
    return progress, total


def _record_mastered_knowledge(
    db: Any, *, user_id: str, node_name: str
) -> None:
    profile = db.execute(
        "SELECT id, mastered_knowledge FROM user_profiles WHERE user_id = ?",
        (user_id,),
    ).fetchone()
    if not profile:
        db.execute(
            "INSERT INTO user_profiles (id, user_id, mastered_knowledge) "
            "VALUES (?, ?, ?)",
            ("profile_" + str(uuid.uuid4()), user_id, [node_name]),
        )
        return
    mastered = parse_json_field(profile["mastered_knowledge"])
    if node_name not in mastered:
        mastered.append(node_name)
        db.execute(
            "UPDATE user_profiles SET mastered_knowledge = ? WHERE user_id = ?",
            (mastered, user_id),
        )


def resolve_stored_node_id(db: Any, *, plan_id: str, node_id: str) -> str:
    exact = db.execute(
        "SELECT id FROM nodes WHERE id = ? AND plan_id = ?",
        (node_id, plan_id),
    ).fetchone()
    return node_id if exact else f"{plan_id}_{node_id}"
