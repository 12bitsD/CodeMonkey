"""认证路由"""

import re
from fastapi import APIRouter, BackgroundTasks, Depends, Request
from fastapi.responses import JSONResponse
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from typing import Optional
from database import get_db_context
from models import ForgotPasswordRequest, LoginRequest, RegisterRequest, ResetPasswordRequest
from utils.password import hash_password, verify_password
from utils.auth import (
    create_access_token,
    get_current_user_id,
    add_token_to_blacklist,
)
from utils.id_generator import generate_user_id, generate_profile_id
from utils.client_ip import get_client_ip
from services.auth_rate_limit import (
    check_and_record_forgot,
    check_and_record_register,
    check_and_record_reset,
    check_login,
    clear_login_failures,
    record_login_failure,
)
from services.mailer import send_password_changed_email, send_password_reset_email
from services.password_reset import request_password_reset, reset_password

_bearer = HTTPBearer(auto_error=False)
router = APIRouter(prefix="/api/auth", tags=["认证"])


def validate_email(email: str) -> bool:
    """验证邮箱格式"""
    pattern = r"^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$"
    return re.match(pattern, email) is not None


@router.post("/register")

def register(request: Request, req: RegisterRequest):
    """用户注册"""
    # 验证邮箱格式
    if not validate_email(req.email):
        return JSONResponse(
            status_code=400,
            content={
                "success": False,
                "error": {"code": "INVALID_EMAIL", "message": "邮箱格式不正确"},
            },
        )

    # 验证密码强度：至少8位，包含字母和数字
    if len(req.password) < 8:
        return JSONResponse(
            status_code=400,
            content={
                "success": False,
                "error": {"code": "WEAK_PASSWORD", "message": "密码长度至少8位"},
            },
        )
    if not re.search(r"[A-Za-z]", req.password) or not re.search(r"\d", req.password):
        return JSONResponse(
            status_code=400,
            content={
                "success": False,
                "error": {"code": "WEAK_PASSWORD", "message": "密码须同时包含字母和数字"},
            },
        )

    with get_db_context() as db:
        check_and_record_register(db, get_client_ip(request))
        # 检查邮箱是否已存在
        existing = db.execute(
            "SELECT id FROM users WHERE email = ?", (req.email,)
        ).fetchone()

        if existing:
            return JSONResponse(
                status_code=409,
                content={
                    "success": False,
                    "error": {"code": "EMAIL_EXISTS", "message": "邮箱已被注册"},
                },
            )

        # 创建用户
        user_id = generate_user_id()
        password_hash = hash_password(req.password)

        db.execute(
            "INSERT INTO users (id, email, password_hash) VALUES (?, ?, ?)",
            (user_id, req.email, password_hash),
        )

        # 创建空的用户画像
        profile_id = generate_profile_id()
        db.execute(
            """INSERT INTO user_profiles (
                   id,
                   user_id,
                   occupation,
                   education,
                   programming_level,
                   math_level,
                   abilities,
                   mastered_knowledge
               )
               VALUES (?, ?, ?, ?, ?, ?, ?, ?)""",
            (profile_id, user_id, None, None, "入门", "入门", "[]", "[]"),
        )

        db.commit()

        # 生成token
        token = create_access_token(data={"sub": user_id, "email": req.email, "sv": 0})

        return {
            "success": True,
            "data": {
                "user": {"id": user_id, "email": req.email, "role": "user"},
                "token": token,
            },
        }


@router.post("/login")

def login(request: Request, req: LoginRequest):
    """用户登录"""
    with get_db_context() as db:
        check_login(db, req.email, get_client_ip(request))
        user = db.execute(
            "SELECT id, email, password_hash, role, session_version FROM users WHERE email = ?",
            (req.email,),
        ).fetchone()

        if not user or not verify_password(
            req.password,
            user["password_hash"],
        ):
            record_login_failure(db, req.email, get_client_ip(request))
            return JSONResponse(
                status_code=401,
                content={
                    "success": False,
                    "error": {
                        "code": "INVALID_CREDENTIALS",
                        "message": "邮箱或密码错误",
                    },
                },
            )

        clear_login_failures(db, req.email, get_client_ip(request))
        # 生成token
        token = create_access_token(data={"sub": user["id"], "email": user["email"], "sv": user["session_version"]})

        return {
            "success": True,
            "data": {
                "user": {"id": user["id"], "email": user["email"], "role": user["role"]},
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
        return JSONResponse(
            status_code=400,
            content={
                "success": False,
                "error": {"code": "INVALID_EMAIL", "message": "邮箱格式不正确"},
            },
        )
    with get_db_context() as db:
        check_and_record_forgot(db, email, get_client_ip(request))
        reset_url = request_password_reset(db, email, get_client_ip(request))
    if reset_url:
        background_tasks.add_task(send_password_reset_email, email, reset_url)
    return {
        "success": True,
        "data": {"message": "如果该邮箱已注册，我们会发送找回链接，请查收邮件。"},
    }


@router.post("/reset-password")
def reset_password_endpoint(
    request: Request,
    req: ResetPasswordRequest,
    background_tasks: BackgroundTasks,
):
    if req.new_password != req.confirm_password:
        return JSONResponse(
            status_code=400,
            content={"success": False, "error": {"code": "PASSWORD_MISMATCH", "message": "两次输入的密码不一致"}},
        )
    if (
        len(req.new_password) < 8
        or not re.search(r"[A-Za-z]", req.new_password)
        or not re.search(r"\d", req.new_password)
    ):
        return JSONResponse(
            status_code=400,
            content={"success": False, "error": {"code": "WEAK_PASSWORD", "message": "密码至少8位，且须同时包含字母和数字"}},
        )
    with get_db_context() as db:
        check_and_record_reset(db, get_client_ip(request))
        recipient = reset_password(db, req.token, req.new_password)
        if not recipient:
            return JSONResponse(
                status_code=400,
                content={"success": False, "error": {"code": "INVALID_RESET_TOKEN", "message": "链接已失效或已过期，请重新申请"}},
            )
    if recipient:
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
