from __future__ import annotations

import asyncio
import json
import logging
from typing import Annotated, Any, AsyncGenerator, Literal, Optional
from uuid import uuid4

import psycopg2
from fastapi import APIRouter, Depends, Header, HTTPException, Request
from fastapi.responses import StreamingResponse
from pydantic import AfterValidator, BaseModel

from config import settings
from database import get_db, get_db_context
from models import (
    ChatRequest,
    ErrorResponse,
    ExplainTopicRequest,
    UserBackgroundInput,
)
from services.ai_service import get_ai_service
from services.graph_generation.stream import with_run_metadata
from services.recommender import load_recommendation_context
from utils.auth import get_current_user_id
from utils.json_field import parse_json_field
from utils.sse import SSE_HEADERS, SSE_MEDIA_TYPE

logger = logging.getLogger(__name__)

FORBIDDEN = "FORBIDDEN"
_RECOMMEND_TIMEOUT_SECONDS = 8

# bits:allow(BCS011): FastAPI 路由注册表
router = APIRouter(prefix="/api/ai", tags=["AI"])
GRAPH_GENERATION_TIMEOUT_SECONDS = max(
    150,
    settings.LLM_TIMEOUT * settings.LLM_MAX_RETRIES + 30,
)


def _validate_goal_length(v: str) -> str:
    if len(v.strip()) < 5:
        raise ValueError("Goal must be at least 5 characters")
    if len(v) > 2000:
        raise ValueError("Goal must be less than 2000 characters")
    return v


GoalText = Annotated[str, AfterValidator(_validate_goal_length)]


class ParseGoalRequest(BaseModel):
    input: GoalText
    userBackground: Optional[UserBackgroundInput] = None
    language: Literal["en-US", "zh-CN"] = "en-US"


class GenerateGraphRequest(BaseModel):
    input: str
    interpretation: str
    userBackground: Optional[UserBackgroundInput] = None
    learning_purpose: str = "apply"
    language: Literal["en-US", "zh-CN"] = "en-US"


class ParseGoalResponseWrapper(BaseModel):
    success: bool
    data: dict


class ClarifyGoalRequest(BaseModel):
    originalGoal: str
    newGoal: GoalText
    planId: Optional[str] = None
    language: Literal["en-US", "zh-CN"] = "en-US"


class ClarifyGoalResponseWrapper(BaseModel):
    success: bool
    data: dict


class RecommendNextRequest(BaseModel):
    planId: str
    language: Literal["en-US", "zh-CN"] = "en-US"


class RecommendNextResponseWrapper(BaseModel):
    success: bool
    data: dict


def _sse(payload: dict) -> str:
    return f"data: {json.dumps(payload, ensure_ascii=False)}\n\n"


def _sse_error(code: str, error: Exception | str) -> str:
    payload = {
        "type": "error",
        "error": {"code": code, "message": str(error)},
    }
    return _sse(payload)


def _ai_error_detail(result: Any) -> dict:
    return {
        "success": False,
        "error": result.error.model_dump() if result.error else {},
    }


def _success_payload(result: Any) -> dict:
    return {
        "success": True,
        "data": result.data.model_dump() if result.data else {},
    }


def _generation_kwargs(request: GenerateGraphRequest) -> dict:
    user_bg = (
        request.userBackground.model_dump() if request.userBackground else None
    )
    kwargs: dict[str, Any] = {
        "interpretation": request.interpretation,
        "original_input": request.input,
        "user_background": user_bg,
        "learning_purpose": request.learning_purpose,
    }
    if "language" in request.model_fields_set:
        kwargs["language"] = request.language
    return kwargs


@router.post(
    "/parse-goal",
    response_model=ParseGoalResponseWrapper,
    responses={403: {"model": ErrorResponse}, 500: {"model": ErrorResponse}},
)
async def parse_goal(
    request: ParseGoalRequest,
    current_user_id: str = Depends(get_current_user_id),
    db=Depends(get_db),
):
    """AI解析学习目标"""
    ai_service = get_ai_service()
    user_bg = (
        request.userBackground.model_dump() if request.userBackground else None
    )
    parse_kwargs: dict[str, Any] = {"user_background": user_bg}
    if "language" in request.model_fields_set:
        parse_kwargs["language"] = request.language
    result = await ai_service.parse_goal(request.input, **parse_kwargs)
    if not result.success:
        raise HTTPException(status_code=500, detail=_ai_error_detail(result))
    return _success_payload(result)


async def _stream_graph_nodes(
    request: GenerateGraphRequest,
    current_user_id: str,
) -> AsyncGenerator[str, None]:
    """F5 — SSE 生成器：调用 LLM 后逐节点流式返回。"""
    ai_service = get_ai_service()
    try:
        result = await asyncio.wait_for(
            ai_service.generate_graph(**_generation_kwargs(request)),
            timeout=GRAPH_GENERATION_TIMEOUT_SECONDS,
        )
    except asyncio.TimeoutError:
        yield _sse_error(
            "AI_TIMEOUT", "生成图谱超时，请稍后重试或换一个更具体的学习目标"
        )
        return

    if not result.success:
        err = (
            result.error.model_dump()
            if result.error
            else {"code": "UNKNOWN", "message": "Unknown error"}
        )
        yield _sse({"type": "error", "error": err})
        return

    data = result.data
    yield _sse(
        {
            "type": "meta",
            "interpretation": data.interpretation,
            "targetNodeId": data.targetNodeId,
            "totalNodes": len(data.nodes),
        }
    )
    await asyncio.sleep(0)
    for node in data.nodes:
        yield _sse({"type": "node", "node": node.model_dump()})
        await asyncio.sleep(0.05)
    edges_payload = [e.model_dump() for e in data.edges]
    yield _sse({"type": "edges", "edges": edges_payload})
    yield _sse({"type": "done"})


@router.post("/generate-graph")
async def generate_graph(
    request: GenerateGraphRequest,
    current_user_id: str = Depends(get_current_user_id),
    db=Depends(get_db),
):
    """AI生成知识图谱 — SSE 流式返回 meta/node/edges/done/error。"""
    return StreamingResponse(
        _stream_graph_nodes(request, current_user_id),
        media_type=SSE_MEDIA_TYPE,
        headers=SSE_HEADERS,
    )


@router.post("/generate-graph-v2")
async def generate_graph_v2(
    request: GenerateGraphRequest,
    x_run_id: Optional[str] = Header(default=None, alias="X-Run-ID"),
    last_event_id: int = Header(default=0, alias="Last-Event-ID", ge=0),
    current_user_id: str = Depends(get_current_user_id),
    db=Depends(get_db),
):
    """Multi-agent graph generation with stable SSE recovery metadata."""
    ai_service = get_ai_service()
    run_id = x_run_id or f"graph-{uuid4().hex}"
    resume = last_event_id > 0
    if resume and (
        ai_service.graph_facade is None
        or ai_service.graph_facade.runtime != "nextloop"
    ):
        raise HTTPException(
            status_code=409,
            detail={
                "code": "RECOVERY_UNAVAILABLE",
                "message": "当前运行不支持断线恢复",
            },
        )
    prepare_run = getattr(ai_service, "prepare_graph_run", None)
    try:
        if prepare_run is not None:
            prepare_run(run_id, current_user_id, create=not resume)
    except LookupError:
        raise HTTPException(
            status_code=404,
            detail={"code": "GRAPH_RUN_NOT_FOUND", "message": "图谱生成记录不存在"},
        )
    except PermissionError:
        raise HTTPException(
            status_code=403,
            detail={"code": "GRAPH_RUN_FORBIDDEN", "message": "无权访问该图谱生成记录"},
        )
    kwargs = _generation_kwargs(request)
    kwargs.update(
        run_id=run_id,
        resume=resume,
        last_event_id=last_event_id,
    )
    return StreamingResponse(
        with_run_metadata(
            ai_service.generate_graph_v2_stream(**kwargs),
            run_id,
            after=last_event_id,
        ),
        media_type=SSE_MEDIA_TYPE,
        headers={**SSE_HEADERS, "X-Run-ID": run_id},
    )


def _load_plan_nodes_for_clarify(
    db, *, plan_id: Optional[str], current_user_id: str
) -> list[dict]:
    if not plan_id:
        return []
    plan = db.execute(
        "SELECT user_id FROM plans WHERE id = ?", (plan_id,)
    ).fetchone()
    if not plan:
        return []
    if plan["user_id"] != current_user_id:
        raise HTTPException(
            status_code=403,
            detail={"code": FORBIDDEN, "message": "Forbidden"},
        )
    rows = db.execute(
        "SELECT id, name, status FROM nodes WHERE plan_id = ?", (plan_id,)
    ).fetchall()
    return [
        {"id": r["id"], "name": r["name"], "status": r["status"]} for r in rows
    ]


@router.post(
    "/clarify-goal",
    response_model=ClarifyGoalResponseWrapper,
    responses={403: {"model": ErrorResponse}, 500: {"model": ErrorResponse}},
)
async def clarify_goal(
    request: ClarifyGoalRequest,
    current_user_id: str = Depends(get_current_user_id),
    db=Depends(get_db),
):
    existing_nodes = _load_plan_nodes_for_clarify(
        db, plan_id=request.planId, current_user_id=current_user_id
    )
    result = await get_ai_service().clarify_goal(
        original_goal=request.originalGoal,
        new_goal=request.newGoal,
        existing_nodes=existing_nodes,
        language=request.language,
    )
    if not result.success:
        raise HTTPException(status_code=500, detail=_ai_error_detail(result))
    return _success_payload(result)


def _read_topic_cache(
    *, node_id: str, current_user_id: str, cache_key: str
) -> tuple[bool, Optional[str]]:
    with get_db_context() as db:
        row = db.execute(
            "SELECT plan_id, content_cache FROM nodes WHERE id = ?",
            (node_id,),
        ).fetchone()
        if not row:
            return False, None
        plan_row = db.execute(
            "SELECT user_id FROM plans WHERE id = ?", (row["plan_id"],)
        ).fetchone()
        if not plan_row or plan_row["user_id"] != current_user_id:
            raise HTTPException(
                status_code=403,
                detail={
                    "success": False,
                    "error": {"code": FORBIDDEN, "message": "Forbidden"},
                },
            )
        cache = parse_json_field(row["content_cache"], {})
        return True, cache.get(cache_key)


def _write_topic_cache(*, node_id: str, cache_key: str, full_text: str) -> None:
    if not full_text:
        return
    try:
        with get_db_context() as db:
            db.execute(
                "UPDATE nodes SET content_cache = content_cache || ? "
                "WHERE id = ?",
                ({cache_key: full_text}, node_id),
            )
            db.commit()
    except (psycopg2.Error, RuntimeError):
        logger.debug("explain_topic cache write failed", exc_info=True)


@router.post("/explain-topic")
async def explain_topic(
    request: ExplainTopicRequest,
    http_request: Request,
    current_user_id: str = Depends(get_current_user_id),
):
    """F7: AI 解释 what 列表中的某个主题，带 content_cache 缓存。"""
    node_id = request.nodeId
    cache_key = f"{request.topicIndex}:{request.language}"
    node_id_exists, cached_text = _read_topic_cache(
        node_id=node_id,
        current_user_id=current_user_id,
        cache_key=cache_key,
    )

    async def _stream() -> AsyncGenerator[str, None]:
        if cached_text:
            yield _sse({"type": "chunk", "text": cached_text})
            yield _sse({"type": "done", "cached": True})
            return
        accumulated: list[str] = []
        try:
            stream = get_ai_service().explain_topic_stream(
                topic_text=request.topicText,
                node_name=request.nodeContext.nodeName,
                plan_title=request.nodeContext.planTitle,
                why=request.nodeContext.why,
                language=request.language,
            )
            async for chunk in stream:
                if await http_request.is_disconnected():
                    return
                accumulated.append(chunk)
                yield _sse({"type": "chunk", "text": chunk})
                await asyncio.sleep(0)
        except Exception as e:
            logger.error(
                "explain_topic_stream error: %s: %s",
                type(e).__name__,
                e,
            )
            yield _sse_error("AI_ERROR", e)
            return

        if node_id_exists:
            _write_topic_cache(
                node_id=node_id,
                cache_key=cache_key,
                full_text="".join(accumulated),
            )
        yield _sse({"type": "done"})

    return StreamingResponse(
        _stream(), media_type=SSE_MEDIA_TYPE, headers=SSE_HEADERS
    )


async def _stream_chat(
    request: ChatRequest,
    current_user_id: str,
    http_request: Request | None = None,
) -> AsyncGenerator[str, None]:
    """F4: SSE generator for contextual chat."""
    ai_service = get_ai_service()
    node_name = request.nodeContext.nodeName if request.nodeContext else ""
    plan_title = request.nodeContext.planTitle if request.nodeContext else None
    messages_input = [
        {"role": m.role, "content": m.content} for m in request.messages
    ]
    try:
        if request.enableWebSearch:
            yield _sse({"type": "search_status", "status": "searching"})
        session = await ai_service.prepare_chat_session(
            messages_input=messages_input,
            node_name=node_name,
            plan_title=plan_title,
            enable_web_search=request.enableWebSearch,
            language=request.language,
        )
        async for chunk in ai_service.stream_chat_session(session):
            if http_request and await http_request.is_disconnected():
                return
            yield _sse({"type": "chunk", "text": chunk})
            await asyncio.sleep(0)

        if request.enableWebSearch:
            if session.sources:
                yield _sse({"type": "sources", "sources": session.sources})
                yield _sse({"type": "search_status", "status": "done"})
            else:
                yield _sse({"type": "search_status", "status": "fallback"})
    except Exception as e:
        yield _sse_error("AI_ERROR", e)
        return
    yield _sse({"type": "done"})


@router.post("/chat")
async def chat_endpoint(
    request: ChatRequest,
    http_request: Request,
    current_user_id: str = Depends(get_current_user_id),
):
    """F4: AI 聊天助手 — SSE 流式对话，结合节点学习上下文。"""
    return StreamingResponse(
        _stream_chat(request, current_user_id, http_request),
        media_type=SSE_MEDIA_TYPE,
        headers=SSE_HEADERS,
    )


@router.post(
    "/recommend-next",
    response_model=RecommendNextResponseWrapper,
    responses={
        403: {"model": ErrorResponse},
        404: {"model": ErrorResponse},
        500: {"model": ErrorResponse},
    },
)
async def recommend_next(
    request: RecommendNextRequest,
    current_user_id: str = Depends(get_current_user_id),
    db=Depends(get_db),
):
    context = load_recommendation_context(
        db,
        plan_id=request.planId,
        current_user_id=current_user_id,
        language=request.language,
    )
    local_recommendation = context.pop("local")
    try:
        result = await asyncio.wait_for(
            get_ai_service().recommend_next(
                **context, language=request.language
            ),
            timeout=_RECOMMEND_TIMEOUT_SECONDS,
        )
    except asyncio.TimeoutError:
        logger.warning("recommend_next timed out; using deterministic fallback")
        result = None

    if not result or not result.success:
        return {"success": True, "data": local_recommendation}

    payload = result.data.model_dump(by_alias=True) if result.data else {}
    if not payload.get("recommended_node_id"):
        payload = local_recommendation
    else:
        payload["recommendation_source"] = "ai"
    return {"success": True, "data": payload}
