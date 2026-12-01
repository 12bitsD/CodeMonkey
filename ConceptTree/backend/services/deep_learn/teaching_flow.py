from __future__ import annotations

import asyncio
import logging
from typing import Any, AsyncGenerator, Callable

from models_deep_learn import SessionState, TeachingMode, TeachingOutput
from services.llm.client import LLMServiceError
from .lesson_context import (
    EnterStateFn,
    PersistFn,
    _LessonContext,
    _enter_questioning,
)
from .state_machine import TEACHING
from .stream_events import (
    AI_ERROR,
    RECENT_TURNS_WINDOW,
    _error_sse,
    _maybe_emit_note_suggestion,
    _split_text_for_streaming,
    _sse,
)
from .visuals import _build_visual_turn

logger = logging.getLogger(__name__)

_TEACHING_ERRORS = (LLMServiceError, ValueError, TypeError, KeyError)


class TeachingFlow:
    """Streaming orchestration for teaching, visuals, and note suggestions."""

    def __init__(
        self,
        service: Any,
        *,
        persist: PersistFn,
        enter_state: EnterStateFn,
        build_memory: Callable[[SessionState], str],
    ) -> None:
        self._service = service
        self._persist = persist
        self._enter_state = enter_state
        self._build_memory = build_memory

    async def _emit_visual_decision(
        self, ctx: _LessonContext, current_concept: str, output: TeachingOutput
    ) -> AsyncGenerator[str, None]:
        if output.visual_hint == "none":
            return
        try:
            decision = await self._service.visual_decision.decide(
                teaching_content=output.content,
                concept=current_concept,
                node_name=ctx.node_name,
                language=ctx.language,
            )
            built = _build_visual_turn(decision)
            if built is None:
                return
            visual_turn, event_data = built
            recent_turns = (ctx.session.recent_turns + [visual_turn])[
                -RECENT_TURNS_WINDOW:
            ]
            self._persist(ctx.session, recent_turns=recent_turns)
            event_name = (
                "visual_diagram"
                if visual_turn["kind"] == "diagram"
                else "illustration_offer"
            )
            yield _sse(event_name, **event_data)
        except _TEACHING_ERRORS as error:
            logger.warning("visual decision failed (non-fatal): %s", error)

    async def _emit_post_teaching(
        self,
        ctx: _LessonContext,
        *,
        idx: int,
        current_concept: str,
        output: TeachingOutput,
        streamed_content: str,
    ) -> AsyncGenerator[str, None]:
        if not streamed_content:
            for chunk in _split_text_for_streaming(output.content):
                yield _sse("chunk", text=chunk)
                await asyncio.sleep(0)
        if output.questions:
            yield _sse(
                "questions",
                items=output.questions,
                stage="concept",
                index=idx,
                total=len(ctx.display_concepts()),
            )
        yield _enter_questioning(ctx.session, idx, output, self._persist)
        async for event in self._emit_visual_decision(
            ctx, current_concept, output
        ):
            yield event
        snippet = _maybe_emit_note_suggestion(output.content)
        if snippet:
            yield _sse("notes_suggestion", snippet=snippet)

    async def run(
        self, ctx: _LessonContext, mode: TeachingMode
    ) -> AsyncGenerator[str, None]:
        session = ctx.session
        yield self._enter_state(session, TEACHING)
        idx = session.current_concept_index
        current_concept = ctx.current_concept()

        yield _sse("assistant_start")
        streamed_content = ""
        try:
            output = None
            async for item in self._service.teaching_agent.stream_run(
                node_name=ctx.node_meta["node_name"],
                node_why=ctx.node_meta["node_why"],
                current_concept=current_concept,
                concept_index=idx,
                total_concepts=len(ctx.display_concepts()),
                difficulty_level=session.difficulty_level,
                weak_points=session.weak_points,
                recent_turns=session.recent_turns[-RECENT_TURNS_WINDOW:],
                mode=mode,
                memory_context=self._build_memory(session),
                language=ctx.language,
            ):
                if item.get("type") == "content":
                    text = item.get("text", "")
                    streamed_content += text
                    yield _sse("chunk", text=text)
                elif item.get("type") == "done":
                    output = item.get("output")
            if output is None:
                raise ValueError("teaching stream ended without output")
        except _TEACHING_ERRORS as error:
            logger.error("TeachingAgent.run raised: %s", error)
            yield _error_sse(AI_ERROR, error)
            return

        async for event in self._emit_post_teaching(
            ctx,
            idx=idx,
            current_concept=current_concept,
            output=output,
            streamed_content=streamed_content,
        ):
            yield event
