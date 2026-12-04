from datetime import datetime
from typing import Annotated, Optional
import uuid

from fastapi import APIRouter, Depends, Header, HTTPException, Query
from pydantic import AfterValidator, BaseModel

from database import get_db, transaction
from services.graph_nodes import FORBIDDEN, get_owned_plan
from utils.auth import get_current_user_id
from utils.errors import ErrorCode
from utils.idempotency import (
    get_idempotent_response,
    store_idempotent_response,
)

NOTE_NOT_FOUND = "NOTE_NOT_FOUND"


def _require_non_empty(v: str) -> str:
    if not v.strip():
        raise ValueError("content cannot be empty")
    return v


NonEmptyContent = Annotated[str, AfterValidator(_require_non_empty)]


class CreateNoteRequest(BaseModel):
    planId: str
    nodeId: Optional[str] = None
    content: NonEmptyContent


class UpdateNoteRequest(BaseModel):
    content: NonEmptyContent


# bits:allow(BCS011): FastAPI 路由注册表
router = APIRouter(prefix="/api", tags=["notes"])


def format_date(dt_value) -> str:
    """Format datetime string to friendly date like '12/28'"""
    if not dt_value:
        return ""
    try:
        if isinstance(dt_value, datetime):
            dt = dt_value
        else:
            dt = datetime.fromisoformat(str(dt_value).replace("Z", "+00:00"))
        return f"{dt.month}/{dt.day}"
    except (ValueError, TypeError):
        raw = str(dt_value)
        return raw[:10] if raw else ""


def _resolve_node_id(db, plan_id: str, node_id: Optional[str]) -> str:
    if not node_id:
        raise HTTPException(
            status_code=400,
            detail={
                "success": False,
                "error": {
                    "code": ErrorCode.NODE_REQUIRED,
                    "message": "Node is required",
                },
            },
        )
    prefixed_id = f"{plan_id}_{node_id}"
    rows = db.execute(
        "SELECT id FROM nodes WHERE plan_id = ? AND id IN (?, ?)",
        (plan_id, node_id, prefixed_id),
    ).fetchall()
    matched = {row["id"] for row in rows}
    for candidate in (node_id, prefixed_id):
        if candidate in matched:
            return candidate
    raise HTTPException(
        status_code=404,
        detail={
            "success": False,
            "error": {
                "code": ErrorCode.NODE_NOT_FOUND,
                "message": "Node not found",
            },
        },
    )


def _get_owned_note(db, *, note_id: str, current_user_id: str):
    note = db.execute(
        "SELECT id, user_id FROM notes WHERE id = ?", (note_id,)
    ).fetchone()
    if not note:
        raise HTTPException(
            status_code=404,
            detail={
                "success": False,
                "error": {
                    "code": NOTE_NOT_FOUND,
                    "message": "Note not found",
                },
            },
        )
    if note["user_id"] != current_user_id:
        raise HTTPException(
            status_code=403,
            detail={"code": FORBIDDEN, "message": "Forbidden"},
        )
    return note


@router.get("/notes")
def get_notes(
    planId: Optional[str] = Query(None),
    search: Optional[str] = Query(None),
    current_user_id: str = Depends(get_current_user_id),
    db=Depends(get_db),
):
    query = """
        SELECT
            n.id, n.plan_id, n.node_id, n.content, n.created_at,
            p.title as plan_title,
            nd.name as node_name
        FROM notes n
        JOIN plans p ON n.plan_id = p.id
        JOIN nodes nd ON n.node_id = nd.id
        WHERE n.user_id = ?
    """
    params = [current_user_id]
    if planId:
        query += " AND n.plan_id = ?"
        params.append(planId)
    if search:
        query += " AND n.content LIKE ?"
        params.append(f"%{search}%")
    query += " ORDER BY n.created_at DESC"

    rows = db.execute(query, params).fetchall()
    notes = [
        {
            "id": row["id"],
            "planId": row["plan_id"],
            "planTitle": row["plan_title"],
            "nodeId": row["node_id"],
            "nodeName": row["node_name"],
            "content": row["content"],
            "date": format_date(row["created_at"]),
            "createdAt": row["created_at"],
        }
        for row in rows
    ]
    return {"success": True, "data": {"notes": notes, "total": len(notes)}}


@router.post("/notes")
def create_note(
    body: CreateNoteRequest,
    idempotency_key: Optional[str] = Header(
        default=None, alias="Idempotency-Key"
    ),
    current_user_id: str = Depends(get_current_user_id),
    db=Depends(get_db),
):
    plan_id = body.planId
    endpoint = "POST /api/notes"
    cached_response = get_idempotent_response(
        db,
        user_id=current_user_id,
        endpoint=endpoint,
        key=idempotency_key,
    )
    if cached_response:
        return cached_response

    get_owned_plan(db, plan_id=plan_id, current_user_id=current_user_id)
    resolved_node_id = _resolve_node_id(db, plan_id, body.nodeId)
    note_id = f"note_{uuid.uuid4().hex[:12]}"
    now = datetime.utcnow().isoformat() + "Z"
    response = {
        "success": True,
        "data": {
            "id": note_id,
            "planId": plan_id,
            "nodeId": resolved_node_id,
            "content": body.content,
            "date": format_date(now),
            "createdAt": now,
        },
    }
    with transaction(db):
        db.execute(
            """INSERT INTO notes (
                   id, plan_id, node_id, user_id, content, created_at, updated_at
               )
               VALUES (?, ?, ?, ?, ?, ?, ?)""",
            (
                note_id,
                plan_id,
                resolved_node_id,
                current_user_id,
                body.content,
                now,
                now,
            ),
        )
        store_idempotent_response(
            db,
            user_id=current_user_id,
            endpoint=endpoint,
            key=idempotency_key,
            response=response,
        )
    return response


@router.put("/notes/{note_id}")
def update_note(
    note_id: str,
    body: UpdateNoteRequest,
    current_user_id: str = Depends(get_current_user_id),
    db=Depends(get_db),
):
    _get_owned_note(db, note_id=note_id, current_user_id=current_user_id)
    now = datetime.utcnow().isoformat() + "Z"
    with transaction(db):
        db.execute(
            "UPDATE notes SET content = ?, updated_at = ? WHERE id = ?",
            (body.content, now, note_id),
        )
    return {
        "success": True,
        "data": {
            "id": note_id,
            "content": body.content,
            "updatedAt": now,
        },
    }


@router.delete("/notes/{note_id}")
def delete_note(
    note_id: str,
    current_user_id: str = Depends(get_current_user_id),
    db=Depends(get_db),
):
    _get_owned_note(db, note_id=note_id, current_user_id=current_user_id)
    with transaction(db):
        db.execute("DELETE FROM notes WHERE id = ?", (note_id,))
    return {"success": True, "data": {"message": "笔记已删除"}}
