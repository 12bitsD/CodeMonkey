import math
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query

from database import get_db
from models import AdminOverviewApiResponse, AdminUserListApiResponse
from utils.auth import get_current_admin_id

router = APIRouter(prefix="/api/admin", tags=["admin"])


def isoformat(value):
    return value.isoformat() if value else None


@router.get("/overview", response_model=AdminOverviewApiResponse)
def get_admin_overview(
    days: int = Query(default=7, ge=7, le=30),
    _admin_id: str = Depends(get_current_admin_id),
    db=Depends(get_db),
):
    if days not in {7, 30}:
        raise HTTPException(status_code=400, detail="days must be 7 or 30")
    summary = db.execute(
        """SELECT
             (SELECT COUNT(*) FROM users) AS total_users,
             (SELECT COUNT(*) FROM users WHERE role = 'admin') AS admin_users,
             (SELECT COUNT(*) FROM plans) AS total_plans,
             (SELECT COUNT(*) FROM plans WHERE status = 'active') AS active_plans,
             (SELECT COUNT(*) FROM nodes) AS total_nodes,
             (SELECT COUNT(*) FROM nodes WHERE status = 'learned') AS mastered_nodes,
             (SELECT COUNT(*) FROM notes) AS total_notes,
             (SELECT COUNT(*) FROM learning_sessions
              WHERE created_at >= NOW() - INTERVAL '7 days') AS weekly_sessions"""
    ).fetchone()
    trend_rows = db.execute(
        """SELECT day::date AS date, COUNT(ls.id) AS sessions
           FROM generate_series(CURRENT_DATE - (?::int - 1), CURRENT_DATE, INTERVAL '1 day') AS day
           LEFT JOIN learning_sessions ls ON ls.created_at::date = day::date
           GROUP BY day::date
           ORDER BY day::date""",
        (days,),
    ).fetchall()
    domain_rows = db.execute(
        """SELECT COALESCE(NULLIF(domain, ''), '未分类') AS domain, COUNT(*) AS count
           FROM nodes WHERE status = 'learned'
           GROUP BY COALESCE(NULLIF(domain, ''), '未分类')
           ORDER BY count DESC, domain"""
    ).fetchall()
    total_domain_nodes = sum(row["count"] for row in domain_rows)
    distribution = [
        {
            "domain": row["domain"],
            "count": row["count"],
            "percentage": round(row["count"] * 100 / total_domain_nodes) if total_domain_nodes else 0,
        }
        for row in domain_rows
    ]
    return {
        "success": True,
        "data": {
            "summary": {
                "totalUsers": summary["total_users"],
                "adminUsers": summary["admin_users"],
                "totalPlans": summary["total_plans"],
                "activePlans": summary["active_plans"],
                "totalNodes": summary["total_nodes"],
                "masteredNodes": summary["mastered_nodes"],
                "totalNotes": summary["total_notes"],
                "weeklySessions": summary["weekly_sessions"],
            },
            "trend": [
                {"date": row["date"].isoformat(), "sessions": row["sessions"]}
                for row in trend_rows
            ],
            "distribution": distribution,
        },
    }


@router.get("/users", response_model=AdminUserListApiResponse)
def get_admin_users(
    query: Optional[str] = Query(default=None, max_length=120),
    page: int = Query(default=1, ge=1),
    pageSize: int = Query(default=20, ge=1, le=100),
    _admin_id: str = Depends(get_current_admin_id),
    db=Depends(get_db),
):
    filters = []
    params = []
    if query and query.strip():
        filters.append("(u.email ILIKE ? OR u.id = ?)")
        search = query.strip()
        params.extend([f"%{search}%", search])
    where_sql = f"WHERE {' AND '.join(filters)}" if filters else ""
    total = db.execute(
        f"SELECT COUNT(*) AS count FROM users u {where_sql}",
        tuple(params),
    ).fetchone()["count"]
    rows = db.execute(
        f"""SELECT u.id, u.email, u.role, u.created_at,
                   COUNT(DISTINCT p.id) AS plan_count,
                   COUNT(DISTINCT n.id) FILTER (WHERE n.status = 'learned') AS mastered_nodes,
                   COUNT(DISTINCT notes.id) AS note_count,
                   MAX(ls.created_at) AS last_active_at
            FROM users u
            LEFT JOIN plans p ON p.user_id = u.id
            LEFT JOIN nodes n ON n.plan_id = p.id
            LEFT JOIN notes ON notes.user_id = u.id
            LEFT JOIN learning_sessions ls ON ls.user_id = u.id
            {where_sql}
            GROUP BY u.id, u.email, u.role, u.created_at
            ORDER BY u.created_at DESC, u.id
            LIMIT ? OFFSET ?""",
        (*params, pageSize, (page - 1) * pageSize),
    ).fetchall()
    return {
        "success": True,
        "data": {
            "items": [
                {
                    "id": row["id"],
                    "email": row["email"],
                    "role": row["role"],
                    "createdAt": isoformat(row["created_at"]),
                    "planCount": row["plan_count"],
                    "masteredNodes": row["mastered_nodes"],
                    "noteCount": row["note_count"],
                    "lastActiveAt": isoformat(row["last_active_at"]),
                }
                for row in rows
            ],
            "pagination": {
                "page": page,
                "pageSize": pageSize,
                "total": total,
                "totalPages": math.ceil(total / pageSize) if total else 0,
            },
        },
    }
