"""Pure prompt, SSE, and AI boundary-result helpers."""

from __future__ import annotations

from functools import wraps
import json
import logging
from pathlib import Path
from typing import Any, Callable, Optional, TypeVar

from models import ApiError, GenerateGraphResponse
from services.llm import LLMServiceError
from services.llm.configs import ConfigLoadError
from services.llm.language import normalize_language

logger = logging.getLogger(__name__)

EN_US = "en-US"
ZH_CN = "zh-CN"
AI_SERVICE_ERROR = "AI_SERVICE_ERROR"
_CONFIG_DIR = Path(__file__).parent / "llm" / "configs"
_LLM_ERRORS = (LLMServiceError, ConfigLoadError)
_VALIDATION_ERRORS = (
    LLMServiceError,
    ConfigLoadError,
    ValueError,
    TypeError,
    KeyError,
)
_ResultT = TypeVar("_ResultT")


def _compact_goal_title(
    value: Optional[str], *, fallback: str, language: str
) -> str:
    raw = str(value or fallback)
    title = " ".join(raw.split()).strip(" \t\r\n,.;:!?，。；：！？")
    if not title:
        title = (
            "新学习计划"
            if normalize_language(language) == ZH_CN
            else "New learning plan"
        )
    has_cjk = any("\u3400" <= char <= "\u9fff" for char in title)
    if has_cjk:
        if len(title) <= 13:
            return title
        return f"{title[:13].rstrip('，、；：,.!?。！？')}…"
    words = title.split()
    if len(words) <= 7:
        return title
    return f"{' '.join(words[:7]).rstrip(',;:.!?')}…"


def _looks_like_incomplete_answer(text: str) -> bool:
    stripped = (text or "").strip()
    if not stripped:
        return False
    closing = ("。", "！", "？", ".", "!", "?", "”", "）", ")", "]", "】")
    if stripped.endswith(closing):
        return False
    trailing = ("\\", "=", "+", "-", ":", "：", ",", "，", ";", "；")
    if stripped.endswith(trailing):
        return True
    if stripped.count("\\[") > stripped.count("\\]"):
        return True
    if stripped.count("$$") % 2 == 1:
        return True
    return len(stripped) > 1200


def _repair_generated_graph(
    parsed: GenerateGraphResponse,
) -> GenerateGraphResponse:
    if not parsed.nodes:
        return parsed
    node_ids = {node.id for node in parsed.nodes}
    if parsed.targetNodeId not in node_ids:
        fallback_target = next(
            (node for node in parsed.nodes if node.isTarget), None
        )
        parsed.targetNodeId = (fallback_target or parsed.nodes[-1]).id
    for node in parsed.nodes:
        node.isTarget = node.id == parsed.targetNodeId
    parsed.edges = [
        edge
        for edge in parsed.edges
        if edge.from_node in node_ids and edge.to_node in node_ids
    ]
    return parsed


def _load_stream_config(config_name: str, fallback_system: str) -> dict:
    config_path = _CONFIG_DIR / f"{config_name}.json"
    try:
        with open(config_path, "r", encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return {"model_params": {}, "system_prompt": fallback_system}


def _sse(payload: dict) -> str:
    return f"data: {json.dumps(payload, ensure_ascii=False)}\n\n"


def _format_background(user_background: Optional[dict]) -> str:
    if not user_background:
        return "无"
    return json.dumps(user_background, ensure_ascii=False)


def _ai_failure(
    result_cls: type[_ResultT], action: str, error: Exception
) -> _ResultT:
    prefix = (
        "AI service error"
        if isinstance(error, _LLM_ERRORS)
        else f"Failed to {action}"
    )
    return result_cls(
        success=False,
        error=ApiError(code=AI_SERVICE_ERROR, message=f"{prefix}: {error}"),
    )


def _translate_ai_errors(result_cls: type, action: str) -> Callable:
    """System-boundary translator from LLM/validation errors to Result types."""

    def decorator(func: Callable) -> Callable:
        @wraps(func)
        async def wrapper(*args: Any, **kwargs: Any):
            try:
                return await func(*args, **kwargs)
            except Exception as error:
                logger.warning("%s failed: %s", action, error)
                return _ai_failure(result_cls, action, error)

        return wrapper

    return decorator


def _build_search_context(sources: list[dict], *, language: str = EN_US) -> str:
    is_chinese = language == ZH_CN
    labels = (
        ("来源", "标题", "链接", "摘要")
        if is_chinese
        else ("Source", "Title", "URL", "Snippet")
    )
    tag, title_lbl, url_lbl, snippet_lbl = labels
    source_lines = [
        "\n".join(
            [
                f"[{tag} {index}]",
                f"{title_lbl}：{source.get('title', '')}",
                f"{url_lbl}：{source.get('url', '')}",
                f"{snippet_lbl}：{source.get('snippet', '')}",
            ]
        )
        for index, source in enumerate(sources, start=1)
    ]
    sources_block = "\n\n".join(source_lines)
    intro = (
        "以下是联网搜索结果，请优先依据这些资料回答。"
        "如果搜索结果不足以支持结论，请明确说明不确定性，不要编造来源。"
        if is_chinese
        else "These are web search results. Base the answer on them when "
        "relevant. If they do not support a conclusion, state the "
        "uncertainty clearly and do not invent sources."
    )
    return f"{intro}\n\n{sources_block}"
