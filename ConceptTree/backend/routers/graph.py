from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timezone
from functools import wraps
import json
from typing import Any, Callable, List, TypeVar
import uuid

from fastapi import APIRouter, Depends, Header, HTTPException
from psycopg2 import InterfaceError, OperationalError
from pydantic import BaseModel

from database import get_db, get_db_context, transaction
from models import (
    BulkPositionUpdateRequest,
    BulkPositionUpdateResponse,
    ErrorResponse,
    GraphApiResponse,
    NodePositionUpdateRequest,
    NodePositionUpdateResponse,
    NodeStatusUpdateRequest,
    NodeStatusUpdateResponse,
    NodeUpdate,
    ResourceSearchRequest,
    ResourceSearchResponse,
)
from services.ai_service import get_ai_service
from services.search_service import SearchServiceError, get_search_service
from utils.auth import get_current_user_id
from utils.idempotency import (
    get_idempotent_response,
    store_idempotent_response,
)
from utils.json_field import parse_json_field
from services.graph_nodes import (
    _build_default_resource_query,
    _format_datetime,
    _merge_search_resources,
    _normalize_node_target_end_date,
    _record_mastered_knowledge,
    _refresh_plan_progress,
    _row_get,
    _serialize_graph_node,
    get_owned_plan,
    resolve_stored_node_id,
)
from utils.schema_guard import LazySchemaGuard

NODE_NOT_FOUND = "NODE_NOT_FOUND"
RESOURCE_SEARCH_UNAVAILABLE = "RESOURCE_SEARCH_UNAVAILABLE"
RESOURCE_CACHE_WRITE_FAILED = "RESOURCE_CACHE_WRITE_FAILED"
_DB_RETRY_ATTEMPTS = 2
_JSON_NODE_FIELDS = frozenset({"what", "mastery", "resources"})
_NODE_FIELD_MAP = {
    "status": "status",
    "x": "x",
    "y": "y",
    "why": "why",
    "what": "what",
    "mastery": "mastery",
    "prompt": "prompt",
    "resources": "resources",
    "targetEndDate": "target_end_date",
}

# bits:allow(BCS011): FastAPI 路由注册表
router = APIRouter(prefix="/api", tags=["graph"])

_resource_search_guard = LazySchemaGuard({"nodes": ("resource_search_cache",)})
_node_management_guard = LazySchemaGuard(
    {"nodes": ("resource_search_cache", "target_end_date")}
)


def _http_error(status_code: int, code: str, message: str) -> HTTPException:
    return HTTPException(
        status_code=status_code,
        detail={
            "success": False,
            "error": {"code": code, "message": message},
        },
    )


@router.get(
    "/plans/{plan_id}/graph",
    response_model=GraphApiResponse,
    responses={404: {"model": ErrorResponse}, 500: {"model": ErrorResponse}},
)
def get_graph(
    plan_id: str,
    current_user_id: str = Depends(get_current_user_id),
    db=Depends(get_db),
):
    _node_management_guard.ensure(db)
    plan = get_owned_plan(
        db,
        plan_id=plan_id,
        current_user_id=current_user_id,
        columns="id, user_id, title, target_node_id",
    )
    nodes = db.execute(
        "SELECT * FROM nodes WHERE plan_id = ?", (plan_id,)
    ).fetchall()
    edges = db.execute(
        "SELECT * FROM edges WHERE plan_id = ?", (plan_id,)
    ).fetchall()
    with transaction(db):
        db.execute(
            "UPDATE plans SET last_access_at = CURRENT_TIMESTAMP WHERE id = ?",
            (plan_id,),
        )
    return {
        "success": True,
        "data": {
            "planId": plan["id"],
            "title": plan["title"],
            "nodes": [_serialize_graph_node(n) for n in nodes],
            "edges": [
                {"from_node": e["from_node_id"], "to_node": e["to_node_id"]}
                for e in edges
            ],
        },
    }


@router.put(
    "/plans/{plan_id}/nodes/{node_id}/status",
    response_model=NodeStatusUpdateResponse,
    responses={
        400: {"model": ErrorResponse},
        404: {"model": ErrorResponse},
        500: {"model": ErrorResponse},
    },
)
def update_node_status(
    plan_id: str,
    node_id: str,
    req: NodeStatusUpdateRequest,
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
    current_user_id: str = Depends(get_current_user_id),
    db=Depends(get_db),
):
    get_owned_plan(db, plan_id=plan_id, current_user_id=current_user_id)
    endpoint = f"PUT /api/plans/{plan_id}/nodes/{node_id}/status"
    cached_response = get_idempotent_response(
        db,
        user_id=current_user_id,
        endpoint=endpoint,
        key=idempotency_key,
    )
    if cached_response:
        return cached_response

    stored_node_id = resolve_stored_node_id(
        db, plan_id=plan_id, node_id=node_id
    )
    node = db.execute(
        "SELECT name FROM nodes WHERE id = ? AND plan_id = ?",
        (stored_node_id, plan_id),
    ).fetchone()
    if not node:
        raise _http_error(404, NODE_NOT_FOUND, "Node not found")

    status_value = req.status.value
    with transaction(db):
        db.execute(
            "UPDATE nodes SET status = ? WHERE id = ? AND plan_id = ?",
            (status_value, stored_node_id, plan_id),
        )
        progress, total = _refresh_plan_progress(db, plan_id)
        db.execute(
            "INSERT INTO learning_sessions "
            "(id, user_id, plan_id, node_id, node_name, action) "
            "VALUES (?, ?, ?, ?, ?, ?)",
            (
                str(uuid.uuid4()),
                current_user_id,
                plan_id,
                stored_node_id,
                node["name"],
                status_value,
            ),
        )
        if status_value == "learned":
            _record_mastered_knowledge(
                db, user_id=current_user_id, node_name=node["name"]
            )
        response_data = {
            "success": True,
            "data": {
                "nodeId": node_id,
                "status": status_value,
                "plan": {"progress": progress, "total": total},
            },
        }
        store_idempotent_response(
            db,
            user_id=current_user_id,
            endpoint=endpoint,
            key=idempotency_key,
            response=response_data,
        )
    return response_data


@router.put(
    "/plans/{plan_id}/nodes/{node_id}/position",
    response_model=NodePositionUpdateResponse,
    responses={
        400: {"model": ErrorResponse},
        404: {"model": ErrorResponse},
        500: {"model": ErrorResponse},
    },
)
def update_node_position(
    plan_id: str,
    node_id: str,
    req: NodePositionUpdateRequest,
    current_user_id: str = Depends(get_current_user_id),
    db=Depends(get_db),
):
    get_owned_plan(db, plan_id=plan_id, current_user_id=current_user_id)
    with transaction(db):
        result = db.execute(
            "UPDATE nodes SET x = ?, y = ? WHERE id = ? AND plan_id = ?",
            (req.x, req.y, resolve_stored_node_id(
                db, plan_id=plan_id, node_id=node_id
            ), plan_id),
        )
    if result.rowcount == 0:
        raise _http_error(404, NODE_NOT_FOUND, "Node not found")
    return {
        "success": True,
        "data": {"nodeId": node_id, "x": req.x, "y": req.y},
    }


@router.put(
    "/plans/{plan_id}/nodes/positions",
    response_model=BulkPositionUpdateResponse,
    responses={404: {"model": ErrorResponse}, 500: {"model": ErrorResponse}},
)
def update_nodes_positions(
    plan_id: str,
    req: BulkPositionUpdateRequest,
    current_user_id: str = Depends(get_current_user_id),
    db=Depends(get_db),
):
    get_owned_plan(
        db,
        plan_id=plan_id,
        current_user_id=current_user_id,
        columns="id, user_id",
    )
    updated = 0
    with transaction(db):
        for pos in req.positions:
            node_id, x, y = pos.get("nodeId"), pos.get("x"), pos.get("y")
            if node_id is None or x is None or y is None:
                continue
            result = db.execute(
                "UPDATE nodes SET x = ?, y = ? WHERE id = ? AND plan_id = ?",
                (x, y, resolve_stored_node_id(
                    db, plan_id=plan_id, node_id=node_id
                ), plan_id),
            )
            updated += result.rowcount
    return {"success": True, "data": {"updated": updated}}


def _normalize_update_value(field_name: str, value: Any) -> Any:
    if field_name == "targetEndDate":
        return _normalize_node_target_end_date(value)
    if field_name in _JSON_NODE_FIELDS:
        return json.dumps(value or [])
    return value


@router.put(
    "/plans/{plan_id}/nodes/{node_id}",
    response_model=NodeStatusUpdateResponse,
    responses={
        400: {"model": ErrorResponse},
        404: {"model": ErrorResponse},
        500: {"model": ErrorResponse},
    },
)
def update_node(
    plan_id: str,
    node_id: str,
    req: NodeUpdate,
    current_user_id: str = Depends(get_current_user_id),
    db=Depends(get_db),
):
    _node_management_guard.ensure(db)
    get_owned_plan(db, plan_id=plan_id, current_user_id=current_user_id)
    node = db.execute(
        "SELECT id FROM nodes WHERE id = ? AND plan_id = ?",
        (node_id, plan_id),
    ).fetchone()
    if not node:
        raise _http_error(404, NODE_NOT_FOUND, "Node not found")

    updates = []
    params = []
    for field_name, value in req.model_dump(
        exclude_unset=True, mode="json"
    ).items():
        column = _NODE_FIELD_MAP.get(field_name)
        if not column:
            continue
        updates.append(f"{column} = ?")
        params.append(_normalize_update_value(field_name, value))

    if updates:
        params.extend([node_id, plan_id])
        set_clause = ", ".join(updates)
        with transaction(db):
            db.execute(
                f"UPDATE nodes SET {set_clause} "
                "WHERE id = ? AND plan_id = ?",
                tuple(params),
            )

    updated = db.execute(
        "SELECT id, status, target_end_date FROM nodes "
        "WHERE id = ? AND plan_id = ?",
        (node_id, plan_id),
    ).fetchone()
    return {
        "success": True,
        "data": {
            "nodeId": node_id,
            "status": updated["status"],
            "targetEndDate": _format_datetime(
                _row_get(updated, "target_end_date")
            ),
        },
    }


_T = TypeVar("_T")


def _retry_on_disconnect(code: str, message: str) -> Callable:
    """Retry transient dropped DB connections once, then translate to 503."""

    def decorator(func: Callable[..., _T]) -> Callable[..., _T]:
        @wraps(func)
        def wrapper(*args: Any, **kwargs: Any) -> _T:
            for attempt in range(_DB_RETRY_ATTEMPTS):
                try:
                    return func(*args, **kwargs)
                except (OperationalError, InterfaceError) as exc:
                    if attempt == _DB_RETRY_ATTEMPTS - 1:
                        raise _http_error(503, code, message) from exc
            raise AssertionError("unreachable retry loop exit")

        return wrapper

    return decorator


@_retry_on_disconnect(
    RESOURCE_SEARCH_UNAVAILABLE, "数据库连接暂时中断，请稍后重试"
)
def _read_resource_node(
    *, plan_id: str, node_id: str, current_user_id: str
) -> tuple[Any, Any]:
    with get_db_context() as read_db:
        plan = get_owned_plan(
            read_db,
            plan_id=plan_id,
            current_user_id=current_user_id,
            columns="id, user_id, title",
        )
        node = read_db.execute(
            "SELECT id, name, resources, resource_search_cache "
            "FROM nodes WHERE id = ? AND plan_id = ?",
            (node_id, plan_id),
        ).fetchone()
        if not node:
            raise _http_error(404, NODE_NOT_FOUND, "Node not found")
        return plan, node


@dataclass(frozen=True)
class _ResourceCacheUpdate:
    plan_id: str
    node_id: str
    query: str
    base_resources: list
    base_cache: dict
    summarized_results: list


@_retry_on_disconnect(
    RESOURCE_CACHE_WRITE_FAILED, "资源已检索到，但写入缓存失败，请稍后重试"
)
def _persist_resource_cache(update: _ResourceCacheUpdate) -> tuple[dict, int]:
    with get_db_context() as write_db:
        _resource_search_guard.ensure(write_db)
        latest = write_db.execute(
            "SELECT resources, resource_search_cache FROM nodes "
            "WHERE id = ? AND plan_id = ?",
            (update.node_id, update.plan_id),
        ).fetchone()
        latest_resources = (
            parse_json_field(latest["resources"], [])
            if latest
            else update.base_resources
        ) or []
        latest_cache = (
            parse_json_field(latest.get("resource_search_cache"), {})
            if latest
            else update.base_cache
        ) or {}
        cached_items = latest_cache.get("items", [])
        merged_items = _merge_search_resources(
            latest_resources, cached_items, update.summarized_results
        )
        cache_payload = {
            "items": merged_items,
            "query": update.query,
            "updatedAt": datetime.now(timezone.utc).isoformat(),
        }
        added = max(0, len(merged_items) - len(cached_items))
        with transaction(write_db):
            write_db.execute(
                "UPDATE nodes SET resource_search_cache = ? "
                "WHERE id = ? AND plan_id = ?",
                (cache_payload, update.node_id, update.plan_id),
            )
        return cache_payload, added


@router.post(
    "/plans/{plan_id}/nodes/{node_id}/search-resources",
    response_model=ResourceSearchResponse,
    responses={
        404: {"model": ErrorResponse},
        500: {"model": ErrorResponse},
    },
)
async def search_node_resources(
    plan_id: str,
    node_id: str,
    req: ResourceSearchRequest,
    current_user_id: str = Depends(get_current_user_id),
):
    plan, node = _read_resource_node(
        plan_id=plan_id, node_id=node_id, current_user_id=current_user_id
    )
    query = (req.query or "").strip() or _build_default_resource_query(
        node["name"], plan["title"]
    )
    base_resources = parse_json_field(node["resources"], []) or []
    base_cache = parse_json_field(node.get("resource_search_cache"), {}) or {}
    try:
        results = await get_search_service().search(query)
    except SearchServiceError as exc:
        raise _http_error(503, RESOURCE_SEARCH_UNAVAILABLE, str(exc)) from exc

    summary_map = await get_ai_service().summarize_resource_results(
        node_name=node["name"], query=query, results=results
    )
    summarized_results = [
        {
            **result,
            "snippet": summary_map.get(result.get("url", "").strip())
            or result.get("snippet", ""),
        }
        for result in results
    ]
    cache_payload, added = _persist_resource_cache(
        _ResourceCacheUpdate(
            plan_id=plan_id,
            node_id=node_id,
            query=query,
            base_resources=base_resources,
            base_cache=base_cache,
            summarized_results=summarized_results,
        )
    )
    return {
        "success": True,
        "data": {
            "nodeId": node_id,
            "resourceSearchCache": cache_payload,
            "resourcesAdded": added,
        },
    }


class ApplyChangesRequest(BaseModel):
    keep: List[str] = []
    remove: List[str] = []
    add: List[str] = []
    newTitle: str


@router.post("/plans/{plan_id}/apply-changes")
def apply_changes(
    plan_id: str,
    req: ApplyChangesRequest,
    current_user_id: str = Depends(get_current_user_id),
    db=Depends(get_db),
):
    get_owned_plan(
        db,
        plan_id=plan_id,
        current_user_id=current_user_id,
        columns="id, user_id",
    )
    with transaction(db):
        for node_id in req.remove:
            db.execute(
                "DELETE FROM nodes WHERE id = ? AND plan_id = ?",
                (resolve_stored_node_id(
                    db, plan_id=plan_id, node_id=node_id
                ), plan_id),
            )
        for node_name in req.add:
            new_id = f"n_{uuid.uuid4().hex[:10]}"
            db.execute(
                "INSERT INTO nodes ("
                "id, plan_id, name, status, x, y, why, what, mastery,"
                " prompt, resources"
                ") VALUES (?, ?, ?, 'unlearned', 0, 0, '', '[]', '[]', '', '[]')",
                (new_id, plan_id, node_name),
            )
        db.execute(
            "UPDATE plans SET title = ? WHERE id = ?",
            (req.newTitle, plan_id),
        )
        all_nodes = db.execute(
            "SELECT status FROM nodes WHERE plan_id = ?", (plan_id,)
        ).fetchall()
        new_total = len([n for n in all_nodes if n["status"] != "skipped"])
        new_progress = len([n for n in all_nodes if n["status"] == "learned"])
        db.execute(
            "UPDATE plans SET progress = ?, total = ? WHERE id = ?",
            (new_progress, new_total, plan_id),
        )
    return {"success": True, "data": {"planId": plan_id}}
