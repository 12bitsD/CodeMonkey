"""认证路由"""

import re
from typing import Optional

from fastapi import APIRouter, Depends, Request
from fastapi.responses import JSONResponse
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from database import get_db_context
from models import LoginRequest, RegisterRequest
from utils.auth import (
    add_token_to_blacklist,
    create_access_token,
    get_current_user_id,
)
from utils.id_generator import generate_profile_id, generate_user_id
from utils.limiter import limiter
from utils.password import hash_password, verify_password

_bearer = HTTPBearer(auto_error=False)
# bits:allow(BCS011): FastAPI 路由注册表
router = APIRouter(prefix="/api/auth", tags=["认证"])


def validate_email(email: str) -> bool:
    """验证邮箱格式"""
    pattern = r"^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$"
    return re.match(pattern, email) is not None


def _error_response(status_code: int, code: str, message: str) -> JSONResponse:
    return JSONResponse(
        status_code=status_code,
        content={
            "success": False,
            "error": {"code": code, "message": message},
        },
    )


def _validate_registration(req: RegisterRequest) -> Optional[JSONResponse]:
    if not validate_email(req.email):
        return _error_response(400, "INVALID_EMAIL", "邮箱格式不正确")
    if len(req.password) < 8:
        return _error_response(400, "WEAK_PASSWORD", "密码长度至少8位")
    has_letter = re.search(r"[A-Za-z]", req.password)
    has_digit = re.search(r"\d", req.password)
    if not has_letter or not has_digit:
        return _error_response(400, "WEAK_PASSWORD", "密码须同时包含字母和数字")
    return None


@router.post("/register")
@limiter.limit("5/15minutes")
def register(request: Request, req: RegisterRequest):
    """用户注册"""
    invalid = _validate_registration(req)
    if invalid is not None:
        return invalid

    with get_db_context() as db:
        existing = db.execute(
            "SELECT id FROM users WHERE email = ?", (req.email,)
        ).fetchone()
        if existing:
            return _error_response(409, "EMAIL_EXISTS", "邮箱已被注册")

        user_id = generate_user_id()
        password_hash = hash_password(req.password)
        db.execute(
            "INSERT INTO users (id, email, password_hash) VALUES (?, ?, ?)",
            (user_id, req.email, password_hash),
        )
        db.execute(
            """INSERT INTO user_profiles (
                   id, user_id, occupation, education,
                   programming_level, math_level, abilities, mastered_knowledge
               )
               VALUES (?, ?, ?, ?, ?, ?, ?, ?)""",
            (
                generate_profile_id(),
                user_id,
                None,
                None,
                "入门",
                "入门",
                "[]",
                "[]",
            ),
        )
        db.commit()
        token = create_access_token(data={"sub": user_id})
        return {
            "success": True,
            "data": {
                "user": {"id": user_id, "email": req.email, "role": "user"},
                "token": token,
            },
        }


@router.post("/login")
@limiter.limit("5/15minutes")
def login(request: Request, req: LoginRequest):
    """用户登录"""
    with get_db_context() as db:
        user = db.execute(
            "SELECT id, email, password_hash, role FROM users WHERE email = ?",
            (req.email,),
        ).fetchone()
        if not user or not verify_password(req.password, user["password_hash"]):
            return _error_response(401, "INVALID_CREDENTIALS", "邮箱或密码错误")
        token = create_access_token(data={"sub": user["id"]})
        return {
            "success": True,
            "data": {
                "user": {"id": user["id"], "email": user["email"], "role": user["role"]},
                "token": token,
                "expiresIn": 604800,
            },
        }


@router.post("/logout")
def logout(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(_bearer),
    user_id: str = Depends(get_current_user_id),
):
    """用户登出（将 token 加入黑名单使其立即失效）"""
    if credentials:
        add_token_to_blacklist(credentials.credentials)
    return {"success": True, "data": {"message": "已登出"}}
