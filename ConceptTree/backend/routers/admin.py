import math
import json
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query

from database import get_db
from models import AdminOverviewApiResponse, AdminUserListApiResponse
from services.prompt_lab import PromptLabRunRequest, PromptLabService
from services.agent_runtime.artifact_store import ExecutionConflictError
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
             (SELECT COUNT(*) FROM plans WHERE status = 'paused') AS paused_plans,
             (SELECT COUNT(*) FROM plans WHERE status = 'archived') AS archived_plans,
             (SELECT COUNT(*) FROM plans
              WHERE status = 'archived' AND progress = total AND total > 0) AS completed_plans,
             (SELECT COUNT(*) FROM nodes) AS total_nodes,
             (SELECT COUNT(*) FROM nodes WHERE status = 'learned') AS mastered_nodes,
             (SELECT COUNT(*) FROM notes) AS total_notes,
             (SELECT COUNT(*) FROM learning_sessions) AS total_sessions,
             (SELECT COUNT(*) FROM learning_sessions
              WHERE created_at::date = CURRENT_DATE) AS today_sessions,
             (SELECT COUNT(*) FROM learning_sessions
              WHERE created_at >= NOW() - INTERVAL '7 days') AS weekly_sessions,
             (SELECT COUNT(*) FROM users
              WHERE created_at >= NOW() - INTERVAL '7 days') AS weekly_new_users,
             (SELECT COUNT(*) FROM notes
              WHERE created_at >= NOW() - INTERVAL '7 days') AS weekly_new_notes"""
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
                "pausedPlans": summary["paused_plans"],
                "archivedPlans": summary["archived_plans"],
                "completedPlans": summary["completed_plans"],
                "totalNodes": summary["total_nodes"],
                "masteredNodes": summary["mastered_nodes"],
                "totalNotes": summary["total_notes"],
                "totalSessions": summary["total_sessions"],
                "todaySessions": summary["today_sessions"],
                "weeklySessions": summary["weekly_sessions"],
                "weeklyNewUsers": summary["weekly_new_users"],
                "weeklyNewNotes": summary["weekly_new_notes"],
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
        f"""WITH page_users AS (
                SELECT u.id, u.email, u.role, u.created_at
                FROM users u
                {where_sql}
                ORDER BY u.created_at DESC, u.id
                LIMIT ? OFFSET ?
            ),
            plan_stats AS (
                SELECT p.user_id,
                       COUNT(DISTINCT p.id) AS plan_count,
                       COUNT(DISTINCT n.id) FILTER (WHERE n.status = 'learned') AS mastered_nodes
                FROM plans p
                JOIN page_users pu ON pu.id = p.user_id
                LEFT JOIN nodes n ON n.plan_id = p.id
                GROUP BY p.user_id
            ),
            note_stats AS (
                SELECT notes.user_id, COUNT(*) AS note_count
                FROM notes
                JOIN page_users pu ON pu.id = notes.user_id
                GROUP BY notes.user_id
            ),
            activity_stats AS (
                SELECT ls.user_id, MAX(ls.created_at) AS last_active_at
                FROM learning_sessions ls
                JOIN page_users pu ON pu.id = ls.user_id
                GROUP BY ls.user_id
            )
            SELECT pu.id, pu.email, pu.role, pu.created_at,
                   COALESCE(ps.plan_count, 0) AS plan_count,
                   COALESCE(ps.mastered_nodes, 0) AS mastered_nodes,
                   COALESCE(ns.note_count, 0) AS note_count,
                   ast.last_active_at
            FROM page_users pu
            LEFT JOIN plan_stats ps ON ps.user_id = pu.id
            LEFT JOIN note_stats ns ON ns.user_id = pu.id
            LEFT JOIN activity_stats ast ON ast.user_id = pu.id
            ORDER BY pu.created_at DESC, pu.id""",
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


@router.post("/prompt-lab/run")
async def run_prompt_lab(
    request: PromptLabRunRequest,
    _admin_id: str = Depends(get_current_admin_id),
):
    try:
        result = await PromptLabService().run(request)
        return {"success": True, "data": result}
    except ExecutionConflictError as exc:
        raise HTTPException(status_code=409, detail={"code": "PROMPT_LAB_CONFLICT", "message": str(exc)})
    except (ValueError, json.JSONDecodeError) as exc:
        raise HTTPException(status_code=400, detail={"code": "PROMPT_LAB_INVALID_OUTPUT", "message": str(exc)})
