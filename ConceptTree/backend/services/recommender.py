"""Deterministic dependency-aware fallback for next-node recommendation."""

from __future__ import annotations

from typing import Any

from fastapi import HTTPException

from database import ensure_schema_columns
from services.learning_history import get_learning_history
from utils.json_field import parse_json_field
from utils.errors import ErrorCode

_FAR_FUTURE = "9999-12-31T23:59:59"

_REASONS = {
    "zh-CN": {
        "empty": "当前计划还没有可推荐的节点。",
        "all_done": "当前计划没有未学习节点，可以复盘或归档计划。",
        "ready": "基于本地依赖关系推荐：这个节点的前置节点已经完成或不阻塞当前学习。",
        "fallback": (
            "基于本地规则推荐：当前没有完全就绪节点，"
            "先从未学习节点中选择一个继续推进。"
        ),
    },
    "en-US": {
        "empty": "This plan does not have a concept to recommend yet.",
        "all_done": (
            "There are no unlearned concepts left. "
            "You can review or archive this plan."
        ),
        "ready": (
            "Recommended from the dependency map: its prerequisites "
            "are complete or do not block your next step."
        ),
        "fallback": (
            "Recommended by the local fallback: no concept is fully ready, "
            "so this is the best unlearned concept to continue with."
        ),
    },
}


def _row_get(row: Any, key: str) -> Any:
    if hasattr(row, "get"):
        return row.get(key)
    try:
        return row[key]
    except (KeyError, IndexError, TypeError):
        return None


def _empty_result(reason: str) -> dict:
    return {
        "recommended_node_id": None,
        "reason": reason,
        "recommendation_source": "local",
    }


def _candidate_sort_key(node: dict) -> tuple[str, int, str]:
    due = str(node["target_end_date"] or _FAR_FUTURE)
    return (due, 0 if node["is_target"] else 1, node["name"])


def deterministic_recommend_next(
    nodes: list, edges: list, language: str = "en-US"
) -> dict:
    texts = _REASONS["zh-CN" if language == "zh-CN" else "en-US"]
    node_list = [
        {
            "id": n["id"],
            "name": n["name"],
            "status": n["status"],
            "is_target": bool(n["is_target"]),
            "target_end_date": _row_get(n, "target_end_date"),
        }
        for n in nodes
    ]
    if not node_list:
        return _empty_result(texts["empty"])

    node_by_id = {node["id"]: node for node in node_list}
    prerequisites_by_node: dict[str, list[str]] = {}
    for edge in edges:
        prerequisites_by_node.setdefault(edge["to_node_id"], []).append(
            edge["from_node_id"]
        )

    unlearned = [n for n in node_list if n["status"] == "unlearned"]
    ready = [
        node
        for node in unlearned
        if all(
            node_by_id.get(prereq, {}).get("status") != "unlearned"
            for prereq in prerequisites_by_node.get(node["id"], [])
        )
    ]
    candidates = ready or unlearned
    if not candidates:
        return _empty_result(texts["all_done"])

    selected = min(candidates, key=_candidate_sort_key)
    return {
        "recommended_node_id": selected["id"],
        "reason": texts["ready"] if ready else texts["fallback"],
        "recommendation_source": "local",
    }


def _load_owned_plan_summary(db: Any, *, plan_id: str, current_user_id: str):
    plan = db.execute(
        "SELECT id, user_id, title, target_node_id FROM plans WHERE id = ?",
        (plan_id,),
    ).fetchone()
    if not plan:
        raise HTTPException(
            status_code=404,
            detail={
                "success": False,
                "error": {
                    "code": ErrorCode.PLAN_NOT_FOUND,
                    "message": "Plan not found",
                },
            },
        )
    if plan["user_id"] != current_user_id:
        raise HTTPException(
            status_code=403,
            detail={
                "success": False,
                "error": {"code": ErrorCode.FORBIDDEN, "message": "Forbidden"},
            },
        )
    return plan


def _load_user_profile(db: Any, user_id: str) -> dict:
    row = db.execute(
        "SELECT occupation, math_level, programming_level, abilities "
        "FROM user_profiles WHERE user_id = ?",
        (user_id,),
    ).fetchone()
    if not row:
        return {}
    return {
        "occupation": row["occupation"] or "",
        "math_level": row["math_level"] or "入门",
        "programming_level": row["programming_level"] or "入门",
        "abilities": parse_json_field(row["abilities"]) or [],
    }


def _graph_payload(plan: dict, nodes: list, edges: list) -> dict:
    return {
        "nodes": [
            {
                "id": n["id"],
                "name": n["name"],
                "status": n["status"],
                "isTarget": bool(n["is_target"]),
            }
            for n in nodes
        ],
        "edges": [
            {"from_node": e["from_node_id"], "to_node": e["to_node_id"]}
            for e in edges
        ],
        "target_node_id": plan["target_node_id"],
    }


def load_recommendation_context(
    db: Any, *, plan_id: str, current_user_id: str, language: str
) -> dict:
    """Assemble plan graph, learner profile, and history for recommendation."""
    plan = _load_owned_plan_summary(
        db, plan_id=plan_id, current_user_id=current_user_id
    )
    ensure_schema_columns(db, {"nodes": ("target_end_date",)})
    nodes = db.execute(
        "SELECT id, name, status, is_target, target_end_date "
        "FROM nodes WHERE plan_id = ?",
        (plan_id,),
    ).fetchall()
    edges = db.execute(
        "SELECT from_node_id, to_node_id FROM edges WHERE plan_id = ?",
        (plan_id,),
    ).fetchall()
    return {
        "local": deterministic_recommend_next(nodes, edges, language),
        "graph": _graph_payload(plan, nodes, edges),
        "user_profile": _load_user_profile(db, current_user_id),
        "learning_history": get_learning_history(
            user_id=current_user_id, plan_id=plan_id, db=db
        ),
        "learning_goal": plan["title"],
    }
