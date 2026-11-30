from fastapi import APIRouter, Depends, Query

from database import get_db
from models import AdminContentApiResponse
from utils.auth import get_current_admin_id
from utils.observability import get_request_traces

router = APIRouter(prefix="/api/admin", tags=["admin-content"])


def isoformat(value):
    return value.isoformat() if value else None


def pagination(page, page_size, total):
    return {
        "page": page,
        "pageSize": page_size,
        "total": total,
        "totalPages": (total + page_size - 1) // page_size if total else 0,
    }


def search_filter(query, columns):
    if not query or not query.strip():
        return "", []
    search = query.strip()
    return f"WHERE ({' OR '.join(f'{column} ILIKE ?' for column in columns)})", [f"%{search}%"] * len(columns)


@router.get("/plans", response_model=AdminContentApiResponse)
def get_admin_plans(
    query: str = Query(default="", max_length=120),
    page: int = Query(default=1, ge=1),
    pageSize: int = Query(default=20, ge=1, le=100),
    _admin_id: str = Depends(get_current_admin_id),
    db=Depends(get_db),
):
    where, params = search_filter(query, ["p.title", "u.email"])
    total = db.execute(f"SELECT COUNT(*) AS count FROM plans p JOIN users u ON u.id = p.user_id {where}", tuple(params)).fetchone()["count"]
    rows = db.execute(
        f"""SELECT p.id, p.title, p.status, p.progress, p.total, p.last_access_at, p.created_at,
                   u.email AS owner_email,
                   (SELECT COUNT(*) FROM nodes n WHERE n.plan_id = p.id) AS node_count,
                   (SELECT COUNT(*) FROM notes nt WHERE nt.plan_id = p.id) AS note_count
            FROM plans p JOIN users u ON u.id = p.user_id
            {where}
            ORDER BY p.last_access_at DESC NULLS LAST, p.id
            LIMIT ? OFFSET ?""",
        (*params, pageSize, (page - 1) * pageSize),
    ).fetchall()
    return {"success": True, "data": {
        "items": [{
            "id": row["id"], "title": row["title"], "status": row["status"],
            "progress": row["progress"], "total": row["total"],
            "ownerEmail": row["owner_email"], "nodeCount": row["node_count"],
            "noteCount": row["note_count"], "lastAccessAt": isoformat(row["last_access_at"]),
            "createdAt": isoformat(row["created_at"]),
        } for row in rows],
        "pagination": pagination(page, pageSize, total),
    }}


@router.get("/nodes", response_model=AdminContentApiResponse)
def get_admin_nodes(
    query: str = Query(default="", max_length=120),
    page: int = Query(default=1, ge=1),
    pageSize: int = Query(default=20, ge=1, le=100),
    _admin_id: str = Depends(get_current_admin_id),
    db=Depends(get_db),
):
    where, params = search_filter(query, ["n.name", "p.title", "u.email", "n.domain"])
    total = db.execute(f"SELECT COUNT(*) AS count FROM nodes n JOIN plans p ON p.id = n.plan_id JOIN users u ON u.id = p.user_id {where}", tuple(params)).fetchone()["count"]
    rows = db.execute(
        f"""SELECT n.id, n.name, n.status, n.domain, n.created_at,
                   p.title AS plan_title, u.email AS owner_email
            FROM nodes n
            JOIN plans p ON p.id = n.plan_id
            JOIN users u ON u.id = p.user_id
            {where}
            ORDER BY n.created_at DESC NULLS LAST, n.id
            LIMIT ? OFFSET ?""",
        (*params, pageSize, (page - 1) * pageSize),
    ).fetchall()
    return {"success": True, "data": {
        "items": [{
            "id": row["id"], "name": row["name"], "status": row["status"],
            "domain": row["domain"] or "未分类", "planTitle": row["plan_title"],
            "ownerEmail": row["owner_email"], "createdAt": isoformat(row["created_at"]),
        } for row in rows],
        "pagination": pagination(page, pageSize, total),
    }}


@router.get("/notes", response_model=AdminContentApiResponse)
def get_admin_notes(
    query: str = Query(default="", max_length=120),
    page: int = Query(default=1, ge=1),
    pageSize: int = Query(default=20, ge=1, le=100),
    _admin_id: str = Depends(get_current_admin_id),
    db=Depends(get_db),
):
    where, params = search_filter(query, ["notes.content", "p.title", "n.name", "u.email"])
    total = db.execute(f"SELECT COUNT(*) AS count FROM notes JOIN plans p ON p.id = notes.plan_id JOIN nodes n ON n.id = notes.node_id JOIN users u ON u.id = notes.user_id {where}", tuple(params)).fetchone()["count"]
    rows = db.execute(
        f"""SELECT notes.id, LEFT(notes.content, 240) AS content,
                   notes.created_at, notes.updated_at,
                   p.title AS plan_title, n.name AS node_name, u.email AS owner_email
            FROM notes
            JOIN plans p ON p.id = notes.plan_id
            JOIN nodes n ON n.id = notes.node_id
            JOIN users u ON u.id = notes.user_id
            {where}
            ORDER BY notes.updated_at DESC NULLS LAST, notes.id
            LIMIT ? OFFSET ?""",
        (*params, pageSize, (page - 1) * pageSize),
    ).fetchall()
    return {"success": True, "data": {
        "items": [{
            "id": row["id"], "content": row["content"],
            "planTitle": row["plan_title"], "nodeName": row["node_name"],
            "ownerEmail": row["owner_email"], "createdAt": isoformat(row["created_at"]),
            "updatedAt": isoformat(row["updated_at"]),
        } for row in rows],
        "pagination": pagination(page, pageSize, total),
    }}


@router.get("/activity", response_model=AdminContentApiResponse)
def get_admin_activity(
    query: str = Query(default="", max_length=120),
    page: int = Query(default=1, ge=1),
    pageSize: int = Query(default=20, ge=1, le=100),
    _admin_id: str = Depends(get_current_admin_id),
    db=Depends(get_db),
):
    where, params = search_filter(query, ["ls.action", "ls.node_name", "p.title", "u.email"])
    total = db.execute(f"SELECT COUNT(*) AS count FROM learning_sessions ls JOIN plans p ON p.id = ls.plan_id JOIN users u ON u.id = ls.user_id {where}", tuple(params)).fetchone()["count"]
    rows = db.execute(
        f"""SELECT ls.id, ls.action, ls.node_name, ls.created_at,
                   p.title AS plan_title, u.email AS owner_email
            FROM learning_sessions ls
            JOIN plans p ON p.id = ls.plan_id
            JOIN users u ON u.id = ls.user_id
            {where}
            ORDER BY ls.created_at DESC, ls.id
            LIMIT ? OFFSET ?""",
        (*params, pageSize, (page - 1) * pageSize),
    ).fetchall()
    return {"success": True, "data": {
        "items": [{
            "id": row["id"], "action": row["action"], "nodeName": row["node_name"],
            "planTitle": row["plan_title"], "ownerEmail": row["owner_email"],
            "createdAt": isoformat(row["created_at"]),
        } for row in rows],
        "pagination": pagination(page, pageSize, total),
    }}


@router.get("/traces", response_model=AdminContentApiResponse)
def get_admin_traces(
    query: str = Query(default="", max_length=120),
    method: str = Query(default="", max_length=12),
    status: str = Query(default="", max_length=12),
    pageSize: int = Query(default=100, ge=1, le=500),
    _admin_id: str = Depends(get_current_admin_id),
    db=Depends(get_db),
):
    items = get_request_traces(
        limit=pageSize,
        method=method or None,
        status=status or None,
        query=query,
    )
    actor_ids = list({item["actorId"] for item in items if item.get("actorId") and not item.get("actorEmail")})
    if actor_ids:
        placeholders = ", ".join("?" for _ in actor_ids)
        rows = db.execute(
            f"SELECT id, email FROM users WHERE id IN ({placeholders})",
            tuple(actor_ids),
        ).fetchall()
        emails = {row["id"]: row["email"] for row in rows}
        items = [
            {**item, "actorEmail": item.get("actorEmail") or emails.get(item.get("actorId"))}
            for item in items
        ]
    return {"success": True, "data": {
        "items": items,
        "pagination": {"page": 1, "pageSize": pageSize, "total": len(items), "totalPages": 1 if items else 0},
    }}
