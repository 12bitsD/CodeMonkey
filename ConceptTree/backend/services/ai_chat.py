"""Contextual node chat, topic explanations, and resource summarization."""

from __future__ import annotations

from dataclasses import dataclass, replace
import json
from typing import Any, AsyncGenerator, Optional

from services.ai_prompts import (
    EN_US,
    ZH_CN,
    _build_search_context,
    _load_stream_config,
    _looks_like_incomplete_answer,
)
from services.llm import LLMServiceError
from services.llm.language import apply_response_language, normalize_language
from services.llm.providers import LLMMessage
from services.search_service import SearchServiceError


@dataclass(frozen=True)
class ChatSession:
    """Prepared LLM chat context, search metadata, and continuation rules."""

    messages: list[LLMMessage]
    temperature: float
    max_tokens: int
    model: Optional[str]
    sources: list[dict]
    search_status: str
    language: str

    def continuation(self, partial: str) -> ChatSession:
        prompt = (
            "你的上一条回答明显还没有结束。请从中断处继续，"
            "不要重复已经说过的内容，直接补完剩余推导或结论。"
            if self.language == ZH_CN
            else "Your previous answer is clearly incomplete. Continue "
            "exactly where it stopped, without repeating earlier content, "
            "and finish the remaining reasoning or conclusion in English."
        )
        messages = [
            *self.messages,
            LLMMessage(role="assistant", content=partial),
            LLMMessage(role="user", content=prompt),
        ]
        return replace(
            self, messages=messages, max_tokens=min(self.max_tokens, 2048)
        )


def _latest_user_query(messages_input: list) -> str:
    return next(
        (
            str(msg.get("content", "")).strip()
            for msg in reversed(messages_input)
            if msg.get("role") == "user" and str(msg.get("content", "")).strip()
        ),
        "",
    )


class ContextualChatService:
    """Builds grounded chat prompts and streams replies with continuation."""

    def __init__(self, service: Any) -> None:
        self._service = service

    async def explain_topic_stream(
        self,
        *,
        topic_text: str,
        node_name: str,
        plan_title: Optional[str] = None,
        why: Optional[str] = None,
        language: str = EN_US,
    ) -> AsyncGenerator[str, None]:
        config = _load_stream_config(
            "explain_topic", "你是专业学习教练，请详细解释给定主题。"
        )
        params = config.get("model_params", {})
        system_prompt = apply_response_language(
            config.get("system_prompt", ""), language
        )
        context_parts = [f"正在学习的节点：{node_name}"]
        if plan_title:
            context_parts.append(f"学习计划：{plan_title}")
        if why:
            context_parts.append(f"学习原因：{why}")
        context_str = "\n".join(context_parts)
        messages = [
            LLMMessage(role="system", content=system_prompt),
            LLMMessage(
                role="user",
                content=f"{context_str}\n\n请解释以下主题：{topic_text}",
            ),
        ]
        async for chunk in self._service.llm_client.chat_stream(
            messages=messages,
            temperature=params.get("temperature", 0.5),
            max_tokens=params.get("max_tokens", 1024),
            model=params.get("model"),
        ):
            yield chunk

    async def _collect_search_sources(
        self, *, messages_input: list, enable_web_search: bool
    ) -> tuple[list[dict], str]:
        if not enable_web_search:
            return [], "disabled"
        query = _latest_user_query(messages_input)
        if not query:
            return [], "fallback"
        try:
            sources = await self._service.search_service.search(query)
            return sources, ("done" if sources else "fallback")
        except SearchServiceError:
            return [], "fallback"

    async def prepare_chat_session(
        self,
        *,
        messages_input: list,
        node_name: str = "",
        plan_title: Optional[str] = None,
        enable_web_search: bool = False,
        language: str = EN_US,
    ) -> ChatSession:
        config = _load_stream_config(
            "chat", "你是学习辅导助手，请用中文回答问题。"
        )
        params = config.get("model_params", {})
        system_prompt = (
            config.get("system_prompt", "")
            .replace("{{node_name}}", node_name)
            .replace("{{plan_title}}", plan_title or "")
        )
        system_prompt = apply_response_language(system_prompt, language)

        sources, search_status = await self._collect_search_sources(
            messages_input=messages_input,
            enable_web_search=enable_web_search,
        )
        llm_messages = [LLMMessage(role="system", content=system_prompt)]
        if sources:
            llm_messages.append(
                LLMMessage(
                    role="system",
                    content=_build_search_context(sources, language=language),
                )
            )
        for msg in messages_input:
            llm_messages.append(
                LLMMessage(role=msg["role"], content=msg["content"])
            )

        return ChatSession(
            messages=llm_messages,
            temperature=params.get("temperature", 0.7),
            max_tokens=params.get("max_tokens", 1024),
            model=params.get("model"),
            sources=sources,
            search_status=search_status,
            language=normalize_language(language),
        )

    async def stream_chat_session(
        self, session: ChatSession
    ) -> AsyncGenerator[str, None]:
        emitted = []
        async for chunk in self._service.llm_client.chat_stream(
            messages=session.messages,
            temperature=session.temperature,
            max_tokens=session.max_tokens,
            model=session.model,
        ):
            emitted.append(chunk)
            yield chunk

        partial = "".join(emitted)
        if not _looks_like_incomplete_answer(partial):
            return
        next_session = session.continuation(partial)
        yield "\n\n"
        async for chunk in self._service.llm_client.chat_stream(
            messages=next_session.messages,
            temperature=next_session.temperature,
            max_tokens=next_session.max_tokens,
            model=next_session.model,
        ):
            yield chunk

    async def summarize_resource_results(
        self,
        *,
        node_name: str,
        query: str,
        results: list[dict],
    ) -> dict[str, str]:
        """Generate short AI summaries for searched resources keyed by URL."""
        if not results:
            return {}
        prompt_payload = json.dumps(
            {
                "node_name": node_name,
                "query": query,
                "results": [
                    {
                        "title": item.get("title", ""),
                        "url": item.get("url", ""),
                        "snippet": item.get("snippet", ""),
                    }
                    for item in results
                ],
            },
            ensure_ascii=False,
        )
        system_prompt = (
            "你是学习资源整理助手。"
            "请根据每条资源的标题与摘要，输出简短、准确、适合卡片展示的中文简介。"
            "每条简介控制在18到36个中文字符之间，不要使用编号，不要重复标题。"
            '只返回 JSON，格式为 {"items":[{"url":"...","summary":"..."}]}。'
        )
        user_prompt = (
            f"请为知识点“{node_name}”的联网搜索结果生成资源简介。\n\n"
            f"{prompt_payload}"
        )
        try:
            result = await self._service.llm_client.chat_json(
                system_prompt=system_prompt,
                user_prompt=user_prompt,
                temperature=0.2,
                max_tokens=1200,
            )
        except LLMServiceError:
            return {}

        return {
            url: summary
            for item in result.get("items", [])
            if (url := str(item.get("url", "")).strip())
            and (summary := str(item.get("summary", "")).strip())
        }
