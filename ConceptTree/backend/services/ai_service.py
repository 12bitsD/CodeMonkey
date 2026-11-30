"""AI Service facade — goal parsing, graph generation, and contextual chat."""

from __future__ import annotations

import json
from typing import Any, AsyncGenerator, Optional
from uuid import uuid4

from config import settings

from models import (
    ClarifyGoalAIResult,
    ClarifyGoalResponse,
    GenerateGraphAIResult,
    ParseGoalAIResult,
    ParseGoalResponse,
    RecommendNextAIResult,
    RecommendNextResponse,
)
from services.ai_chat import ChatSession, ContextualChatService
from services.graph_generation.facade import GraphGenerationFacade
from services.graph_generation.runtime_factory import create_nextloop_orchestrator
from services.ai_graph_pipeline import GraphGenSpec, GraphGenerationPipeline
from services.ai_prompts import (
    EN_US,
    _compact_goal_title,
    _format_background,
    _translate_ai_errors,
)
from services.llm import get_llm_client
from services.llm.configs import load_ai_config
from services.llm.language import apply_response_language
from services.search_service import get_search_service

__all__ = [
    "AIService",
    "ChatSession",
    "GraphGenSpec",
    "get_ai_service",
]


class AIService:
    """AI service for learning goal parsing and graph generation"""

    def __init__(self, graph_facade: Optional[GraphGenerationFacade] = None):
        self.llm_client = get_llm_client()
        self.search_service = get_search_service()
        self.graph_facade = graph_facade

    @property
    def _graph(self) -> GraphGenerationPipeline:
        cached = self.__dict__.get("_graph_pipeline")
        if cached is None:
            cached = GraphGenerationPipeline(self)
            self._graph_pipeline = cached
        return cached

    @property
    def _chat(self) -> ContextualChatService:
        cached = self.__dict__.get("_chat_service")
        if cached is None:
            cached = ContextualChatService(self)
            self._chat_service = cached
        return cached

    async def _configured_chat_json(
        self,
        config_name: str,
        user_input: str,
        *,
        language: str,
        default_temp: float,
        default_tokens: int,
        max_retries: Optional[int] = None,
        **prompt_vars: Any,
    ) -> dict:
        params, sys_prompt, usr_prompt = load_ai_config(
            config_name, user_input, **prompt_vars
        )
        sys_prompt = apply_response_language(
            sys_prompt, language, json_mode=True
        )
        return await self.llm_client.chat_json(
            system_prompt=sys_prompt,
            user_prompt=usr_prompt,
            temperature=params.get("temperature", default_temp),
            max_tokens=params.get("max_tokens", default_tokens),
            model=params.get("model"),
            max_retries=max_retries,
        )

    @_translate_ai_errors(ParseGoalAIResult, "parse goal")
    async def parse_goal(
        self,
        user_input: str,
        user_background: Optional[dict] = None,
        language: str = EN_US,
    ) -> ParseGoalAIResult:
        """Parse a raw learning goal into structured metadata."""
        result = await self._configured_chat_json(
            "parse_goal",
            user_input,
            language=language,
            default_temp=0.7,
            default_tokens=4096,
            background=_format_background(user_background),
        )
        result["title"] = _compact_goal_title(
            result.get("title"),
            fallback=result.get("interpretation") or user_input,
            language=language,
        )
        return ParseGoalAIResult(success=True, data=ParseGoalResponse(**result))

    async def generate_graph(
        self,
        *,
        interpretation: str,
        original_input: str,
        user_background: Optional[dict] = None,
        learning_purpose: str = "apply",
        language: str = EN_US,
    ) -> GenerateGraphAIResult:
        """Generate a full knowledge graph, falling back on LLM failure."""
        spec = GraphGenSpec(
            interpretation=interpretation,
            original_input=original_input,
            user_background=user_background,
            learning_purpose=learning_purpose,
            language=language,
        )
        return await self._graph.generate_graph(spec)

    def prepare_graph_run(
        self, run_id: str, user_id: str, *, create: bool
    ) -> None:
        if self.graph_facade is not None:
            self.graph_facade.prepare_run(run_id, user_id, create=create)

    async def generate_graph_v2_stream(
        self,
        *,
        interpretation: str,
        original_input: str,
        user_background: Optional[dict],
        learning_purpose: str,
        language: str = EN_US,
        run_id: Optional[str] = None,
        resume: bool = False,
        last_event_id: int = 0,
    ) -> AsyncGenerator[str, None]:
        """Multi-agent graph generation, yielding SSE-formatted strings."""
        spec = GraphGenSpec(
            interpretation=interpretation,
            original_input=original_input,
            user_background=user_background,
            learning_purpose=learning_purpose,
            language=language,
        )
        if self.graph_facade is None:
            async for event in self._graph.generate_v2_stream(spec):
                yield event
            return
        async for event in self.graph_facade.generate_graph_v2_stream(
            legacy_generate=lambda: self._graph.generate_v2_stream(spec),
            goal=interpretation,
            run_id=run_id or f"graph-{uuid4().hex}",
            original_input=original_input,
            user_background=user_background,
            learning_purpose=learning_purpose,
            language=language,
            resume=resume,
            last_event_id=last_event_id,
        ):
            yield event

    @_translate_ai_errors(ClarifyGoalAIResult, "clarify goal")
    async def clarify_goal(
        self,
        *,
        original_goal: str,
        new_goal: str,
        existing_nodes: Optional[list] = None,
        language: str = EN_US,
    ) -> ClarifyGoalAIResult:
        nodes_context = ""
        if existing_nodes:
            nodes_list = "\n".join(
                f"  - id={n['id']}, name={n['name']}, status={n['status']}"
                for n in existing_nodes
            )
            nodes_context = f"\nExisting nodes:\n{nodes_list}"
        combined = f"original: {original_goal}, new: {new_goal}{nodes_context}"
        result = await self._configured_chat_json(
            "clarify_goal",
            combined,
            language=language,
            default_temp=0.3,
            default_tokens=2000,
        )
        parsed = ClarifyGoalResponse(**result)
        return ClarifyGoalAIResult(success=True, data=parsed)

    @_translate_ai_errors(RecommendNextAIResult, "recommend")
    async def recommend_next(
        self,
        *,
        graph: dict,
        user_profile: dict,
        learning_history: dict,
        learning_goal: str,
        language: str = EN_US,
    ) -> RecommendNextAIResult:
        context = json.dumps(
            {
                "graph": graph,
                "user_profile": user_profile,
                "learning_history": learning_history,
                "learning_goal": learning_goal,
            },
            ensure_ascii=False,
        )
        result = await self._configured_chat_json(
            "recommend_next",
            context,
            language=language,
            default_temp=0.5,
            default_tokens=1024,
        )
        parsed = RecommendNextResponse(**result)
        return RecommendNextAIResult(success=True, data=parsed)

    async def explain_topic_stream(
        self,
        *,
        topic_text: str,
        node_name: str,
        plan_title: Optional[str] = None,
        why: Optional[str] = None,
        language: str = EN_US,
    ) -> AsyncGenerator[str, None]:
        """F7: Stream an explanation for a specific what-item topic."""
        async for chunk in self._chat.explain_topic_stream(
            topic_text=topic_text,
            node_name=node_name,
            plan_title=plan_title,
            why=why,
            language=language,
        ):
            yield chunk

    async def chat_stream(
        self,
        *,
        messages_input: list,
        node_name: str = "",
        plan_title: Optional[str] = None,
        enable_web_search: bool = False,
        language: str = EN_US,
    ) -> AsyncGenerator[str, None]:
        """F4: Stream a chat response given message history + node context."""
        session = await self.prepare_chat_session(
            messages_input=messages_input,
            node_name=node_name,
            plan_title=plan_title,
            enable_web_search=enable_web_search,
            language=language,
        )
        async for chunk in self.stream_chat_session(session):
            yield chunk

    async def prepare_chat_session(
        self,
        *,
        messages_input: list,
        node_name: str = "",
        plan_title: Optional[str] = None,
        enable_web_search: bool = False,
        language: str = EN_US,
    ) -> ChatSession:
        return await self._chat.prepare_chat_session(
            messages_input=messages_input,
            node_name=node_name,
            plan_title=plan_title,
            enable_web_search=enable_web_search,
            language=language,
        )

    async def stream_chat_session(
        self, session: ChatSession
    ) -> AsyncGenerator[str, None]:
        async for chunk in self._chat.stream_chat_session(session):
            yield chunk

    async def summarize_resource_results(
        self,
        *,
        node_name: str,
        query: str,
        results: list[dict],
    ) -> dict[str, str]:
        return await self._chat.summarize_resource_results(
            node_name=node_name, query=query, results=results
        )


class _AIServiceRegistry:
    def __init__(self) -> None:
        self._service: Optional[AIService] = None

    def get(self) -> AIService:
        if self._service is None:
            facade = None
            if settings.AGENT_RUNTIME == "nextloop":
                facade = GraphGenerationFacade(
                    runtime="nextloop",
                    nextloop_factory=create_nextloop_orchestrator,
                )
            self._service = AIService(graph_facade=facade)
        return self._service


_ai_service_registry = _AIServiceRegistry()


def get_ai_service() -> AIService:
    """Get or create AI service singleton"""
    return _ai_service_registry.get()
