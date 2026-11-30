from datetime import datetime, timedelta

from fastapi import APIRouter, Depends

from database import get_db
from utils.auth import get_current_user_id
from utils.json_field import parse_json_field

# bits:allow(BCS011): FastAPI 路由注册表
router = APIRouter(prefix="/api", tags=["stats"])


def _count(db, sql: str, params: tuple) -> int:
    return db.execute(sql, params).fetchone()["count"]


@router.get("/stats/overview")
def get_stats_overview(
    current_user_id: str = Depends(get_current_user_id),
    db=Depends(get_db),
):
    completed_plans = _count(
        db,
        "SELECT COUNT(*) as count FROM plans "
        "WHERE user_id = ? AND status = 'archived' "
        "AND progress = total AND total > 0",
        (current_user_id,),
    )
    active_plans = _count(
        db,
        "SELECT COUNT(*) as count FROM plans "
        "WHERE user_id = ? AND status = 'active'",
        (current_user_id,),
    )
    profile = db.execute(
        "SELECT mastered_knowledge FROM user_profiles WHERE user_id = ?",
        (current_user_id,),
    ).fetchone()
    mastered_list = (
        parse_json_field(profile["mastered_knowledge"]) if profile else []
    )
    total_notes = _count(
        db,
        "SELECT COUNT(*) as count FROM notes WHERE user_id = ?",
        (current_user_id,),
    )
    week_ago = datetime.utcnow() - timedelta(days=7)
    completed_nodes_this_week = _count(
        db,
        "SELECT COUNT(*) as count FROM learning_sessions "
        "WHERE user_id = ? AND action = 'learned' AND created_at >= ?",
        (current_user_id, week_ago),
    )
    new_notes_this_week = _count(
        db,
        "SELECT COUNT(*) as count FROM notes "
        "WHERE user_id = ? AND created_at >= ?",
        (current_user_id, week_ago),
    )
    return {
        "success": True,
        "data": {
            "summary": {
                "completedPlans": completed_plans,
                "activePlans": active_plans,
                "masteredKnowledge": len(mastered_list),
                "totalNotes": total_notes,
            },
            "thisWeek": {
                "completedNodes": completed_nodes_this_week,
                "newNotes": new_notes_this_week,
            },
        },
    }


@router.get("/stats/distribution")
def get_stats_distribution(
    current_user_id: str = Depends(get_current_user_id),
    db=Depends(get_db),
):
    rows = db.execute(
        """SELECT n.domain, COUNT(*) as count
           FROM nodes n
           JOIN plans p ON n.plan_id = p.id
           WHERE p.user_id = ? AND n.status = 'learned'
             AND n.domain IS NOT NULL AND n.domain != ''
           GROUP BY n.domain
           ORDER BY count DESC""",
        (current_user_id,),
    ).fetchall()
    total = sum(row["count"] for row in rows)
    distribution = [
        {
            "domain": row["domain"],
            "count": row["count"],
            "percentage": (
                round(row["count"] * 100 / total) if total > 0 else 0
            ),
        }
        for row in rows
    ]
    return {
        "success": True,
        "data": {"distribution": distribution, "total": total},
    }
