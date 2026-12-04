"""用户画像路由"""

from fastapi import APIRouter, Depends
from fastapi.responses import JSONResponse

from database import get_db_context
from models import UpdateProfileRequest
from utils.auth import get_current_user_id
from utils.json_field import parse_json_field
from utils.errors import ErrorCode

# bits:allow(BCS011): FastAPI 路由注册表
router = APIRouter(prefix="/api/user", tags=["用户"])

_PROFILE_COLUMNS = (
    "occupation, education, programming_level, math_level, "
    "abilities, mastered_knowledge"
)
_PROFILE_FIELD_MAP = {
    "occupation": "occupation",
    "education": "education",
    "programmingLevel": "programming_level",
    "mathLevel": "math_level",
    "abilities": "abilities",
}


def _profile_not_found() -> JSONResponse:
    return JSONResponse(
        status_code=404,
        content={
            "success": False,
            "error": {
                "code": ErrorCode.PROFILE_NOT_FOUND,
                "message": "用户画像不存在",
            },
        },
    )


def _serialize_profile(profile) -> dict:
    return {
        "success": True,
        "data": {
            "occupation": profile["occupation"],
            "education": profile["education"],
            "programmingLevel": profile["programming_level"],
            "mathLevel": profile["math_level"],
            "abilities": parse_json_field(profile["abilities"]),
            "masteredKnowledge": parse_json_field(
                profile["mastered_knowledge"]
            ),
        },
    }


def _fetch_profile(db, user_id: str):
    return db.execute(
        f"SELECT {_PROFILE_COLUMNS} FROM user_profiles WHERE user_id = ?",
        (user_id,),
    ).fetchone()


@router.get("/profile")
def get_profile(user_id: str = Depends(get_current_user_id)):
    """获取用户画像"""
    with get_db_context() as db:
        profile = _fetch_profile(db, user_id)
        if not profile:
            return _profile_not_found()
        return _serialize_profile(profile)


@router.put("/profile")
def update_profile(
    req: UpdateProfileRequest, user_id: str = Depends(get_current_user_id)
):
    """更新用户画像"""
    with get_db_context() as db:
        if not _fetch_profile(db, user_id):
            return _profile_not_found()

        updates = []
        params = []
        payload = req.model_dump(exclude_unset=True)
        for field_name, value in payload.items():
            column = _PROFILE_FIELD_MAP.get(field_name)
            if column and value is not None:
                updates.append(f"{column} = ?")
                params.append(value)

        if updates:
            updates.append("updated_at = CURRENT_TIMESTAMP")
            params.append(user_id)
            set_clause = ", ".join(updates)
            db.execute(
                f"UPDATE user_profiles SET {set_clause} WHERE user_id = ?",
                params,
            )
            db.commit()

        return _serialize_profile(_fetch_profile(db, user_id))
