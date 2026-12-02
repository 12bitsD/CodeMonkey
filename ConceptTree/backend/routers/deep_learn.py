from __future__ import annotations

import logging
import time
from typing import Any, AsyncGenerator, Literal

from fastapi import (
    APIRouter,
    BackgroundTasks,
    Depends,
    HTTPException,
    Request,
)
from fastapi.responses import StreamingResponse

from database import DbSession, get_db, get_db_context
from models_deep_learn import (
    CommandRequest,
    CreateSessionData,
    CreateSessionRequest,
    IllustrationRequest,
    MessageRequest,
    SessionState,
)
from services.admin.tracing import emit_trace_event, trace_scope
from services.deep_learn.legacy_mermaid import normalize_legacy_visual_turns
from services.deep_learn.notes_repo import get_completion_note_by_id
from services.deep_learn.service import (
    fetch_node_meta,
    get_deep_learn_service,
)
from services.deep_learn.session_repo import get_session_by_id
from utils.auth import get_current_user_id
from utils.schema_guard import LazySchemaGuard
from utils.sse import SSE_HEADERS, SSE_MEDIA_TYPE

logger = logging.getLogger(__name__)

FORBIDDEN = "FORBIDDEN"
NOT_FOUND = "NOT_FOUND"
DISCONNECTED = "disconnected"
_MS_PER_SECOND = 1000

# bits:allow(BCS011): FastAPI 路由注册表
router = APIRouter(prefix="/api/deep-learn", tags=["DeepLearn"])

_schema_guard = LazySchemaGuard(
    {
        "deep_learn_sessions": (
            "id",
            "user_id",
            "plan_id",
            "node_id",
            "state",
            "current_concept_index",
            "difficulty_level",
            "wrong_count_current",
            "concepts_status",
            "weak_points",
            "recent_turns",
            "what_list",
            "conversation_summary",
            "test_questions",
            "test_current_index",
            "test_results",
            "status",
            "created_at",
            "updated_at",
            "ended_at",
        ),
    }
)

_IllustrationRule = tuple[tuple[int, ...], tuple[str, ...], str, str]
_ILLUSTRATION_RULES: tuple[_IllustrationRule, ...] = (
    (
        (401, 403),
        (),
        "IMAGE_AUTH_FAILED",
        "图像服务认证失败，请联系管理员检查 API Key",
    ),
    (
        (402,),
        ("insufficient credit", "insufficient balance"),
        "IMAGE_CREDIT_EXHAUSTED",
        "图像服务余额不足，请联系管理员充值后重试",
    ),
    (
        (429,),
        ("rate limit",),
        "IMAGE_RATE_LIMITED",
        "图像服务请求过于频繁，请稍后重试",
    ),
    (
        (408, 504),
        ("timeout", "timed out"),
        "IMAGE_TIMEOUT",
        "图像生成超时，请重试",
    ),
    (
        (),
        ("storage", "upload", "permission denied"),
        "IMAGE_STORAGE_FAILED",
        "图像已生成，但保存失败，请联系管理员检查存储配置",
    ),
    (
        (),
        ("no image", "image data"),
        "IMAGE_RESPONSE_INVALID",
        "图像服务未返回有效图片，请重试",
    ),
)


def _illustration_failure_detail(error: Exception) -> dict[str, str]:
    """Map provider/storage failures to safe, actionable client messages."""
    status_code = getattr(error, "status_code", None)
    error_text = str(error).lower()
    for statuses, keywords, code, message in _ILLUSTRATION_RULES:
        if status_code in statuses or any(k in error_text for k in keywords):
            return {"code": code, "message": message}
    return {
        "code": "ILLUSTRATION_FAILED",
        "message": "演示图生成失败，请稍后重试",
    }


def _load_owned_session(session_id: str, user_id: str) -> SessionState:
    with get_db_context() as db:
        _schema_guard.ensure(db)
        session = get_session_by_id(db, session_id=session_id, user_id=user_id)
    if not session:
        raise HTTPException(
            status_code=404,
            detail={"code": NOT_FOUND, "message": "会话不存在"},
        )
    return session


async def _load_localized_meta(session: SessionState, language: str) -> dict:
    with get_db_context() as db:
        node_meta = fetch_node_meta(db, session.node_id)
    service = get_deep_learn_service()
    return await service.localize_node_meta(node_meta, language)


def _elapsed_ms(started: float) -> float:
    return round((time.monotonic() - started) * _MS_PER_SECOND, 2)


def _request_id(http_request: Request) -> str | None:
    return getattr(http_request.state, "request_id", None)


async def _traced_sse_stream(
    *,
    session: SessionState,
    user_id: str,
    http_request: Request,
    event_name: str,
    attributes: dict[str, Any],
    stream: AsyncGenerator[str, None],
) -> AsyncGenerator[str, None]:
    started = time.monotonic()
    status = "ok"
    error_code = None
    with trace_scope(
        session_id=session.id,
        user_id=user_id,
        request_id=_request_id(http_request),
    ):
        try:
            async for event in stream:
                if await http_request.is_disconnected():
                    status = DISCONNECTED
                    return
                yield event
        except Exception as error:
            status = "error"
            error_code = type(error).__name__
            raise
        finally:
            emit_trace_event(
                event_type="interaction",
                event_name=event_name,
                status=status,
                duration_ms=_elapsed_ms(started),
                error_code=error_code,
                attributes=attributes,
            )


@router.post("/sessions")
async def create_session(
    req: CreateSessionRequest,
    http_request: Request,
    user_id: str = Depends(get_current_user_id),
    db: DbSession = Depends(get_db),
) -> dict:
    _schema_guard.ensure(db)
    row = db.execute(
        "SELECT id FROM plans WHERE id=? AND user_id=?",
        (req.plan_id, user_id),
    ).fetchone()
    if not row:
        raise HTTPException(
            status_code=403,
            detail={"code": FORBIDDEN, "message": "无权访问该计划"},
        )

    service = get_deep_learn_service()
    session, node_meta = await service.get_or_create_session(
        db=db, user_id=user_id, node_id=req.node_id, plan_id=req.plan_id
    )
    with trace_scope(
        session_id=session.id,
        user_id=user_id,
        request_id=_request_id(http_request),
    ):
        node_meta = await service.localize_node_meta(node_meta, req.language)
        is_resumed = session.state != "INITIALIZING"
        emit_trace_event(
            event_type="session",
            event_name="resume" if is_resumed else "create",
            attributes={"language": req.language, "state": session.state},
        )
    turns = (
        normalize_legacy_visual_turns(session.recent_turns)
        if is_resumed
        else []
    )
    data = CreateSessionData(
        session_id=session.id,
        state=session.state,
        is_resumed=is_resumed,
        node_name=node_meta["node_name"],
        node_why=node_meta["node_why"],
        what_list=node_meta["what_list"],
        concepts_status=session.concepts_status,
        weak_points=session.weak_points,
        current_concept_index=session.current_concept_index,
        test_current_index=session.test_current_index,
        test_total=len(session.test_questions),
        recent_turns=turns,
    )
    return {"success": True, "data": data.model_dump()}


@router.get("/sessions/{session_id}")
async def get_session(
    session_id: str,
    user_id: str = Depends(get_current_user_id),
    db: DbSession = Depends(get_db),
) -> dict:
    session = _load_owned_session(session_id, user_id)
    node_meta = fetch_node_meta(db, session.node_id)
    data = session.model_dump()
    data["recent_turns"] = normalize_legacy_visual_turns(session.recent_turns)
    return {"success": True, "data": {**data, **node_meta}}


@router.post("/sessions/{session_id}/initialize")
async def initialize(
    session_id: str,
    http_request: Request,
    background_tasks: BackgroundTasks,
    language: Literal["en-US", "zh-CN"] = "en-US",
    user_id: str = Depends(get_current_user_id),
):
    session = _load_owned_session(session_id, user_id)
    node_meta = await _load_localized_meta(session, language)
    stream = get_deep_learn_service().stream_initialize(
        session,
        node_meta,
        background_tasks=background_tasks,
        language=language,
    )
    return StreamingResponse(
        _traced_sse_stream(
            session=session,
            user_id=user_id,
            http_request=http_request,
            event_name="initialize",
            attributes={"language": language},
            stream=stream,
        ),
        media_type=SSE_MEDIA_TYPE,
        headers=SSE_HEADERS,
    )


@router.post("/sessions/{session_id}/message")
async def send_message(
    session_id: str,
    req: MessageRequest,
    http_request: Request,
    background_tasks: BackgroundTasks,
    user_id: str = Depends(get_current_user_id),
):
    session = _load_owned_session(session_id, user_id)
    node_meta = await _load_localized_meta(session, req.language)
    stream = get_deep_learn_service().stream_message(
        session,
        node_meta,
        req.content,
        background_tasks=background_tasks,
        language=req.language,
    )
    return StreamingResponse(
        _traced_sse_stream(
            session=session,
            user_id=user_id,
            http_request=http_request,
            event_name="message",
            attributes={
                "language": req.language,
                "contentLength": len(req.content),
            },
            stream=stream,
        ),
        media_type=SSE_MEDIA_TYPE,
        headers=SSE_HEADERS,
    )


@router.post("/sessions/{session_id}/command")
async def send_command(
    session_id: str,
    req: CommandRequest,
    http_request: Request,
    background_tasks: BackgroundTasks,
    user_id: str = Depends(get_current_user_id),
):
    session = _load_owned_session(session_id, user_id)
    node_meta = await _load_localized_meta(session, req.language)
    stream = get_deep_learn_service().stream_command(
        session,
        node_meta,
        req.command,
        background_tasks=background_tasks,
        language=req.language,
    )
    return StreamingResponse(
        _traced_sse_stream(
            session=session,
            user_id=user_id,
            http_request=http_request,
            event_name="command",
            attributes={
                "language": req.language,
                "command": req.command,
            },
            stream=stream,
        ),
        media_type=SSE_MEDIA_TYPE,
        headers=SSE_HEADERS,
    )


@router.post("/sessions/{session_id}/illustrations")
async def generate_illustration(
    session_id: str,
    req: IllustrationRequest,
    http_request: Request,
    user_id: str = Depends(get_current_user_id),
    db: DbSession = Depends(get_db),
) -> dict:
    session = _load_owned_session(session_id, user_id)
    started = time.monotonic()
    try:
        with trace_scope(
            session_id=session.id,
            user_id=user_id,
            request_id=_request_id(http_request),
        ):
            result = await get_deep_learn_service().generate_illustration(
                session, req.offer_id
            )
            emit_trace_event(
                event_type="interaction",
                event_name="illustration",
                duration_ms=_elapsed_ms(started),
                attributes={"offerId": req.offer_id},
            )
    except ValueError as error:
        emit_trace_event(
            event_type="interaction",
            event_name="illustration",
            status="error",
            session_id=session.id,
            user_id=user_id,
            request_id=_request_id(http_request),
            duration_ms=_elapsed_ms(started),
            error_code="ILLUSTRATION_NOT_AVAILABLE",
        )
        raise HTTPException(
            status_code=409,
            detail={
                "code": "ILLUSTRATION_NOT_AVAILABLE",
                "message": str(error),
            },
        ) from error
    except Exception as error:
        logger.warning("illustration generation failed: %s", error)
        detail = _illustration_failure_detail(error)
        emit_trace_event(
            event_type="interaction",
            event_name="illustration",
            status="error",
            session_id=session.id,
            user_id=user_id,
            request_id=_request_id(http_request),
            duration_ms=_elapsed_ms(started),
            error_code=detail["code"],
        )
        raise HTTPException(status_code=502, detail=detail) from error
    return {"success": True, "data": result}


@router.get("/notes/{note_id}")
async def get_completion_note(
    note_id: str,
    user_id: str = Depends(get_current_user_id),
    db: DbSession = Depends(get_db),
):
    """Fetch a completion note by ID with ownership enforcement."""
    note = get_completion_note_by_id(db, note_id)
    if not note:
        raise HTTPException(
            status_code=404,
            detail={"code": NOT_FOUND, "message": "笔记不存在"},
        )
    if note["user_id"] != user_id:
        raise HTTPException(
            status_code=403,
            detail={"code": FORBIDDEN, "message": "无权访问"},
        )
    return {
        "id": note["id"],
        "node_id": note["node_id"],
        "session_id": note["session_id"],
        "content": note["content"],
        "created_at": note["created_at"],
    }
