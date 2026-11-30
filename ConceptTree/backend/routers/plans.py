from datetime import datetime, timezone
from typing import Optional
import json
import uuid

from fastapi import APIRouter, Body, Depends, Header, HTTPException, Query

from database import get_db, transaction
from models import (
    ArchivePlanRequest,
    ErrorResponse,
    PlanCreateRequest,
    PlanCreateResponse,
    PlanListResponse,
    PlanUpdateRequest,
    PlanUpdateResponse,
)
from services.graph_nodes import get_owned_plan
from utils.auth import get_current_user_id
from utils.idempotency import get_idempotent_response, store_idempotent_response
from utils.schema_guard import LazySchemaGuard

# bits:allow(BCS011): FastAPI 路由注册表
router = APIRouter(prefix="/api", tags=["plans"])

STUDY_FREQUENCY = "study_frequency"
STUDY_DAYS_PER_WEEK = "study_days_per_week"
REMINDER_ENABLED = "reminder_enabled"
REMINDER_TIMEZONE = "reminder_timezone"

_PLAN_SCHEMA_GUARD = LazySchemaGuard(
    {
        "plans": (
            "start_date",
            "target_end_date",
            STUDY_FREQUENCY,
            STUDY_DAYS_PER_WEEK,
            REMINDER_ENABLED,
            "reminder_time",
            REMINDER_TIMEZONE,
            "archived_reason",
        ),
        "nodes": ("target_end_date",),
    }
)


def _format_datetime(value) -> Optional[str]:
    if not value:
        return None
    if isinstance(value, datetime):
        return value.isoformat()
    return str(value)


def _serialize_plan(plan) -> dict:
    return {
        "id": plan["id"],
        "title": plan["title"],
        "progress": plan["progress"] or 0,
        "total": plan["total"] or 0,
        "status": plan["status"] or "active",
        "lastAccess": _format_datetime(plan["last_access_at"]),
        "createdAt": _format_datetime(plan["created_at"]),
        "startDate": _format_datetime(plan["start_date"]),
        "targetEndDate": _format_datetime(plan["target_end_date"]),
        "studyFrequency": plan[STUDY_FREQUENCY] or "flexible",
        "studyDaysPerWeek": plan[STUDY_DAYS_PER_WEEK] or 3,
        "reminderEnabled": bool(plan[REMINDER_ENABLED]),
        "reminderTime": plan["reminder_time"],
        "reminderTimezone": plan[REMINDER_TIMEZONE],
        "archivedReason": plan["archived_reason"],
    }


def _jsonable(value):
    if hasattr(value, "model_dump"):
        return value.model_dump()
    if isinstance(value, list):
        return [_jsonable(item) for item in value]
    if isinstance(value, dict):
        return {key: _jsonable(item) for key, item in value.items()}
    return value


def _json_dumps(value) -> str:
    return json.dumps(_jsonable(value or []), ensure_ascii=False)


def _fetch_plan_row(db, plan_id: str):
    return db.execute("SELECT * FROM plans WHERE id = ?", (plan_id,)).fetchone()


@router.get(
    "/plans",
    response_model=PlanListResponse,
    responses={500: {"model": ErrorResponse}},
)
def list_plans(
    status: Optional[str] = Query(default=None),
    current_user_id: str = Depends(get_current_user_id),
    db=Depends(get_db),
):
    _PLAN_SCHEMA_GUARD.ensure(db)
    if status is not None and status not in {"active", "paused", "archived"}:
        raise HTTPException(
            status_code=400,
            detail={"code": "INVALID_PLAN_STATUS", "message": "Invalid status"},
        )
    if status is None:
        plans = db.execute(
            "SELECT * FROM plans WHERE user_id = ? "
            "ORDER BY last_access_at DESC, created_at DESC",
            (current_user_id,),
        ).fetchall()
    else:
        plans = db.execute(
            "SELECT * FROM plans WHERE user_id = ? AND status = ? "
            "ORDER BY last_access_at DESC, created_at DESC",
            (current_user_id, status),
        ).fetchall()
    return {"success": True, "data": [_serialize_plan(p) for p in plans]}


def _insert_plan_row(
    db, *, plan_id: str, user_id: str, request: PlanCreateRequest, now, node_map
) -> None:
    active_total = len(
        [node for node in request.nodes if node.status != "skipped"]
    )
    target_id = node_map.get(request.targetNodeId, request.targetNodeId)
    db.execute(
        """
        INSERT INTO plans (
            id, user_id, title, original_input, target_node_id,
            progress, total, status, last_access_at, created_at,
            learning_purpose, start_date, target_end_date,
            study_frequency, study_days_per_week, reminder_enabled,
            reminder_time, reminder_timezone, archived_reason
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            plan_id,
            user_id,
            request.title,
            request.originalInput,
            target_id,
            0,
            active_total,
            "active",
            now,
            now,
            request.learning_purpose,
            request.startDate or now,
            request.targetEndDate,
            request.studyFrequency,
            request.studyDaysPerWeek,
            request.reminderEnabled,
            request.reminderTime,
            request.reminderTimezone,
            None,
        ),
    )


def _insert_plan_nodes(db, *, plan_id: str, nodes, node_map) -> None:
    for node in nodes:
        db.execute(
            """
            INSERT INTO nodes (
                id, plan_id, name, status, x, y, why, what, mastery, prompt,
                resources, is_target, domain, phase, phase_order, depth_level,
                target_end_date
            ) VALUES (
                ?, ?, ?, ?, ?, ?, ?, ?::jsonb, ?::jsonb, ?, ?::jsonb,
                ?, ?, ?, ?, ?, ?
            )
            """,
            (
                node_map[node.id],
                plan_id,
                node.name,
                node.status.value,
                node.x,
                node.y,
                node.why,
                _json_dumps(node.what),
                _json_dumps(node.mastery),
                node.prompt,
                _json_dumps(node.resources),
                node.isTarget,
                node.domain,
                node.phase,
                node.phase_order,
                node.depth_level,
                node.targetEndDate,
            ),
        )


def _insert_plan_edges(db, *, plan_id: str, edges, node_map) -> None:
    for edge in edges:
        db.execute(
            """
            INSERT INTO edges (id, plan_id, from_node_id, to_node_id)
            VALUES (?, ?, ?, ?)
            """,
            (
                str(uuid.uuid4()),
                plan_id,
                node_map.get(edge.from_node, edge.from_node),
                node_map.get(edge.to_node, edge.to_node),
            ),
        )


@router.post(
    "/plans",
    response_model=PlanCreateResponse,
    responses={400: {"model": ErrorResponse}, 500: {"model": ErrorResponse}},
)
def create_plan(
    request: PlanCreateRequest,
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
    current_user_id: str = Depends(get_current_user_id),
    db=Depends(get_db),
):
    _PLAN_SCHEMA_GUARD.ensure(db)
    endpoint = "POST /api/plans"
    cached_response = get_idempotent_response(
        db,
        user_id=current_user_id,
        endpoint=endpoint,
        key=idempotency_key,
    )
    if cached_response:
        return cached_response
    plan_id = str(uuid.uuid4())
    now = datetime.now(timezone.utc)
    node_map = {node.id: f"{plan_id}_{node.id}" for node in request.nodes}
    with transaction(db):
        _insert_plan_row(
            db,
            plan_id=plan_id,
            user_id=current_user_id,
            request=request,
            now=now,
            node_map=node_map,
        )
        _insert_plan_nodes(
            db, plan_id=plan_id, nodes=request.nodes, node_map=node_map
        )
        _insert_plan_edges(
            db, plan_id=plan_id, edges=request.edges, node_map=node_map
        )
    plan = _fetch_plan_row(db, plan_id)
    response = {"success": True, "data": _serialize_plan(plan)}
    store_idempotent_response(
        db,
        user_id=current_user_id,
        endpoint=endpoint,
        key=idempotency_key,
        response=response,
    )
    db.commit()
    return response


_PLAN_UPDATE_FIELD_MAP = {
    "title": "title",
    "startDate": "start_date",
    "targetEndDate": "target_end_date",
    "studyFrequency": STUDY_FREQUENCY,
    "studyDaysPerWeek": STUDY_DAYS_PER_WEEK,
    "reminderEnabled": REMINDER_ENABLED,
    "reminderTime": "reminder_time",
    "reminderTimezone": REMINDER_TIMEZONE,
}


@router.put(
    "/plans/{plan_id}",
    response_model=PlanUpdateResponse,
    responses={404: {"model": ErrorResponse}, 500: {"model": ErrorResponse}},
)
def update_plan(
    plan_id: str,
    request: PlanUpdateRequest,
    current_user_id: str = Depends(get_current_user_id),
    db=Depends(get_db),
):
    _PLAN_SCHEMA_GUARD.ensure(db)
    get_owned_plan(
        db, plan_id=plan_id, current_user_id=current_user_id, columns="*"
    )

    updates = []
    params = []
    payload = request.model_dump(exclude_unset=True)
    for field_name, value in payload.items():
        column = _PLAN_UPDATE_FIELD_MAP.get(field_name)
        if column:
            updates.append(f"{column} = ?")
            params.append(value)

    if updates:
        updates.append("last_access_at = CURRENT_TIMESTAMP")
        params.extend([plan_id, current_user_id])
        set_clause = ", ".join(updates)
        with transaction(db):
            db.execute(
                f"UPDATE plans SET {set_clause} WHERE id = ? AND user_id = ?",
                tuple(params),
            )

    plan = _fetch_plan_row(db, plan_id)
    return {"success": True, "data": _serialize_plan(plan)}


def _update_plan_status(
    db,
    *,
    plan_id: str,
    current_user_id: str,
    status: str,
    archived_reason: Optional[str] = None,
):
    _PLAN_SCHEMA_GUARD.ensure(db)
    get_owned_plan(
        db, plan_id=plan_id, current_user_id=current_user_id, columns="*"
    )
    with transaction(db):
        db.execute(
            """
            UPDATE plans
            SET status = ?, archived_reason = ?,
                last_access_at = CURRENT_TIMESTAMP
            WHERE id = ? AND user_id = ?
            """,
            (status, archived_reason, plan_id, current_user_id),
        )
    return _fetch_plan_row(db, plan_id)


@router.put(
    "/plans/{plan_id}/archive",
    response_model=PlanUpdateResponse,
    responses={404: {"model": ErrorResponse}, 500: {"model": ErrorResponse}},
)
def archive_plan(
    plan_id: str,
    request: Optional[ArchivePlanRequest] = Body(default=None),
    current_user_id: str = Depends(get_current_user_id),
    db=Depends(get_db),
):
    existing = get_owned_plan(
        db, plan_id=plan_id, current_user_id=current_user_id, columns="*"
    )
    if existing["status"] == "archived":
        raise HTTPException(
            status_code=400,
            detail={
                "code": "ALREADY_ARCHIVED",
                "message": "Plan is already archived",
            },
        )
    plan = _update_plan_status(
        db,
        plan_id=plan_id,
        current_user_id=current_user_id,
        status="archived",
        archived_reason=(request.reason if request else None) or "manual",
    )
    return {"success": True, "data": _serialize_plan(plan)}


def _set_plan_state(
    plan_id: str,
    *,
    status: str,
    current_user_id: str,
    db,
):
    plan = _update_plan_status(
        db,
        plan_id=plan_id,
        current_user_id=current_user_id,
        status=status,
    )
    return {"success": True, "data": _serialize_plan(plan)}


@router.put(
    "/plans/{plan_id}/restore",
    response_model=PlanUpdateResponse,
    responses={404: {"model": ErrorResponse}, 500: {"model": ErrorResponse}},
)
def restore_plan(
    plan_id: str,
    current_user_id: str = Depends(get_current_user_id),
    db=Depends(get_db),
):
    existing = get_owned_plan(
        db, plan_id=plan_id, current_user_id=current_user_id, columns="*"
    )
    if existing["status"] == "active":
        raise HTTPException(
            status_code=400,
            detail={"code": "ALREADY_ACTIVE", "message": "Plan is already active"},
        )
    return _set_plan_state(
        plan_id, status="active", current_user_id=current_user_id, db=db
    )


@router.put(
    "/plans/{plan_id}/pause",
    response_model=PlanUpdateResponse,
    responses={404: {"model": ErrorResponse}, 500: {"model": ErrorResponse}},
)
def pause_plan(
    plan_id: str,
    current_user_id: str = Depends(get_current_user_id),
    db=Depends(get_db),
):
    return _set_plan_state(
        plan_id, status="paused", current_user_id=current_user_id, db=db
    )


@router.put(
    "/plans/{plan_id}/resume",
    response_model=PlanUpdateResponse,
    responses={404: {"model": ErrorResponse}, 500: {"model": ErrorResponse}},
)
def resume_plan(
    plan_id: str,
    current_user_id: str = Depends(get_current_user_id),
    db=Depends(get_db),
):
    return _set_plan_state(
        plan_id, status="active", current_user_id=current_user_id, db=db
    )


@router.delete(
    "/plans/{plan_id}",
    response_model=PlanUpdateResponse,
    responses={404: {"model": ErrorResponse}, 500: {"model": ErrorResponse}},
)
def delete_plan(
    plan_id: str,
    current_user_id: str = Depends(get_current_user_id),
    db=Depends(get_db),
):
    get_owned_plan(
        db, plan_id=plan_id, current_user_id=current_user_id, columns="*"
    )
    with transaction(db):
        db.execute(
            "DELETE FROM plans WHERE id = ? AND user_id = ?",
            (plan_id, current_user_id),
        )
    return {"success": True, "data": {"id": plan_id}}
