"""Authentication, credential rate limits, and password recovery routes."""

import re
from typing import Optional

from fastapi import APIRouter, BackgroundTasks, Depends, Request
from fastapi.responses import JSONResponse
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from database import get_db_context
from models import (
    ForgotPasswordRequest,
    LoginRequest,
    RegisterRequest,
    ResetPasswordRequest,
)
from services.auth_rate_limit import (
    check_and_record_forgot,
    check_and_record_register,
    check_and_record_reset,
    check_login,
    clear_login_failures,
    record_login_failure,
)
from services.mailer import (
    send_password_changed_email,
    send_password_reset_email,
)
from services.password_reset import request_password_reset, reset_password
from utils.auth import (
    add_token_to_blacklist,
    create_access_token,
    get_current_user_id,
)
from utils.client_ip import get_client_ip
from utils.id_generator import generate_profile_id, generate_user_id
from utils.limiter import limiter
from utils.password import hash_password, verify_password

_bearer = HTTPBearer(auto_error=False)
# bits:allow(BCS011): FastAPI 路由注册表
router = APIRouter(prefix="/api/auth", tags=["认证"])


def validate_email(email: str) -> bool:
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


def _validate_password(password: str) -> Optional[JSONResponse]:
    if len(password) < 8:
        return _error_response(400, "WEAK_PASSWORD", "密码长度至少8位")
    if not re.search(r"[A-Za-z]", password) or not re.search(r"\d", password):
        return _error_response(
            400, "WEAK_PASSWORD", "密码须同时包含字母和数字"
        )
    return None


def _validate_registration(req: RegisterRequest) -> Optional[JSONResponse]:
    if not validate_email(req.email):
        return _error_response(400, "INVALID_EMAIL", "邮箱格式不正确")
    return _validate_password(req.password)


@router.post("/register")
@limiter.limit("5/15minutes")
def register(request: Request, req: RegisterRequest):
    invalid = _validate_registration(req)
    if invalid is not None:
        return invalid

    with get_db_context() as db:
        check_and_record_register(db, get_client_ip(request))
        existing = db.execute(
            "SELECT id FROM users WHERE email = ?", (req.email,)
        ).fetchone()
        if existing:
            return _error_response(409, "EMAIL_EXISTS", "邮箱已被注册")

        user_id = generate_user_id()
        db.execute(
            "INSERT INTO users (id, email, password_hash) VALUES (?, ?, ?)",
            (user_id, req.email, hash_password(req.password)),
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
        token = create_access_token(data={"sub": user_id, "sv": 0})
        return {
            "success": True,
            "data": {
                "user": {"id": user_id, "email": req.email},
                "token": token,
            },
        }


@router.post("/login")
@limiter.limit("5/15minutes")
def login(request: Request, req: LoginRequest):
    with get_db_context() as db:
        client_ip = get_client_ip(request)
        check_login(db, req.email, client_ip)
        user = db.execute(
            "SELECT id, email, password_hash, session_version FROM users "
            "WHERE email = ?",
            (req.email,),
        ).fetchone()
        if not user or not verify_password(
            req.password, user["password_hash"]
        ):
            record_login_failure(db, req.email, client_ip)
            return _error_response(
                401, "INVALID_CREDENTIALS", "邮箱或密码错误"
            )

        clear_login_failures(db, req.email, client_ip)
        token = create_access_token(
            data={
                "sub": user["id"],
                "email": user["email"],
                "sv": user["session_version"],
            }
        )
        return {
            "success": True,
            "data": {
                "user": {"id": user["id"], "email": user["email"]},
                "token": token,
                "expiresIn": 604800,
            },
        }


@router.post("/forgot-password")
def forgot_password(
    request: Request,
    req: ForgotPasswordRequest,
    background_tasks: BackgroundTasks,
):
    email = req.email.strip().lower()
    if not validate_email(email):
        return _error_response(400, "INVALID_EMAIL", "邮箱格式不正确")
    with get_db_context() as db:
        client_ip = get_client_ip(request)
        check_and_record_forgot(db, email, client_ip)
        reset_url = request_password_reset(db, email, client_ip)
    if reset_url:
        background_tasks.add_task(send_password_reset_email, email, reset_url)
    return {
        "success": True,
        "data": {
            "message": "如果该邮箱已注册，我们会发送找回链接，请查收邮件。"
        },
    }


@router.post("/reset-password")
def reset_password_endpoint(
    request: Request,
    req: ResetPasswordRequest,
    background_tasks: BackgroundTasks,
):
    if req.new_password != req.confirm_password:
        return _error_response(
            400, "PASSWORD_MISMATCH", "两次输入的密码不一致"
        )
    invalid = _validate_password(req.new_password)
    if invalid is not None:
        return invalid
    with get_db_context() as db:
        check_and_record_reset(db, get_client_ip(request))
        recipient = reset_password(db, req.token, req.new_password)
        if not recipient:
            return _error_response(
                400,
                "INVALID_RESET_TOKEN",
                "链接已失效或已过期，请重新申请",
            )
    background_tasks.add_task(send_password_changed_email, recipient)
    return {"success": True, "data": {"message": "密码已更新，请使用新密码登录。"}}


@router.post("/logout")
def logout(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(_bearer),
    user_id: str = Depends(get_current_user_id),
):
    """用户登出（将 token 加入黑名单使其立即失效）"""
    if credentials:
        add_token_to_blacklist(credentials.credentials)
    return {"success": True, "data": {"message": "已登出"}}
