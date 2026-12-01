from __future__ import annotations

from datetime import datetime, timezone
import logging
from typing import Any, AsyncGenerator, Callable, Optional

from models_deep_learn import (
    AssessmentPerQuestionOutput,
    TeachingMode,
)
from services.llm.client import LLMServiceError
from services.llm.language import ZH_CN
from .lesson_context import (
    EnterStateFn,
    PersistFn,
    _AssessmentUpdate,
    _fail_session,
    _LessonContext,
)
from .state_machine import (
    AI_ASSESSING_READINESS,
    COMPLETED,
    CONCEPT_DONE,
    CONCEPT_SKIPPED,
    CONFIRMING_TEST,
    DEFAULT_TEST_TOTAL,
    EVALUATING_TEST,
    GENERATING_NOTE,
    TESTING,
    decide_on_assessment_done,
    decide_on_final_judge,
    decide_on_readiness_done,
)
from .stream_events import (
    AI_ERROR,
    _error_sse,
    _sse,
    _state_change_sse,
)

logger = logging.getLogger(__name__)

_AGENT_ERRORS = (LLMServiceError, ValueError, TypeError, KeyError)
_TEST_CONFIRM_COMMANDS = ["confirm_test", "not_ready"]


class TestFlow:
    """Comprehensive quiz progression, readiness gate, and note completion."""

    def __init__(
        self,
        service: Any,
        *,
        persist: PersistFn,
        enter_state: EnterStateFn,
        teach: Callable[..., AsyncGenerator[str, None]],
        store_note: Callable[[_LessonContext, str], Optional[str]],
        mark_node_learned: Callable[[str], None],
    ) -> None:
        self._service = service
        self._persist = persist
        self._enter_state = enter_state
        self._teach = teach
        self._store_note = store_note
        self._mark_node_learned = mark_node_learned

    def _teach_mode(self, ctx: _LessonContext, mode: TeachingMode):
        return self._teach(
            ctx.session,
            ctx.node_meta,
            mode=mode,
            background_tasks=ctx.background_tasks,
            language=ctx.language,
        )

    def _fire_memory(
        self, ctx: _LessonContext, event_type: str, payload: dict[str, Any]
    ) -> None:
        self._service.memory_updater.fire(
            ctx.memory_event(event_type, payload), ctx.background_tasks
        )

    async def advance_test(
        self,
        ctx: _LessonContext,
        *,
        result: AssessmentPerQuestionOutput,
        question: str,
        user_answer: str,
        update: _AssessmentUpdate,
    ) -> AsyncGenerator[str, None]:
        session = ctx.session
        test_results = session.test_results + [
            {
                "question": question,
                "answer": user_answer,
                "is_correct": result.is_correct,
                "feedback": result.feedback,
            }
        ]
        session.test_results = test_results
        decision = decide_on_assessment_done(
            EVALUATING_TEST,
            is_correct=result.is_correct,
            new_wrong_count=result.wrong_count,
            test_current_index=session.test_current_index,
            test_total=DEFAULT_TEST_TOTAL,
        )
        if decision.action == "emit_next_test_q":
            new_idx = session.test_current_index + 1
            self._persist(
                session,
                state=TESTING,
                test_current_index=new_idx,
                test_results=test_results,
                weak_points=update.weak_points,
                difficulty_level=update.difficulty_level,
            )
            yield _state_change_sse(EVALUATING_TEST, TESTING)
            questions = session.test_questions
            next_q = questions[new_idx] if new_idx < len(questions) else ""
            yield _sse(
                "questions",
                items=[next_q],
                stage="test",
                index=new_idx,
                total=len(questions),
            )
            return

        self._persist(
            session,
            test_results=test_results,
            weak_points=update.weak_points,
            difficulty_level=update.difficulty_level,
        )
        async for event in self.final_judge(ctx):
            yield event

    async def readiness(self, ctx: _LessonContext) -> AsyncGenerator[str, None]:
        session = ctx.session
        yield self._enter_state(session, AI_ASSESSING_READINESS)
        try:
            result = await self._service.assessment_overall.run_readiness(
                node_name=ctx.node_meta["node_name"],
                concepts_done=ctx.concepts_by_status(CONCEPT_DONE),
                concepts_skipped=ctx.concepts_by_status(CONCEPT_SKIPPED),
                weak_points=session.weak_points,
                language=ctx.language,
                operation_id=(
                    f"{session.id}:readiness:"
                    f"{len(ctx.concepts_by_status(CONCEPT_DONE))}:"
                    f"{len(ctx.concepts_by_status(CONCEPT_SKIPPED))}"
                ),
            )
        except _AGENT_ERRORS as error:
            logger.error("run_readiness raised: %s", error)
            yield _error_sse(AI_ERROR, error)
            return

        decision = decide_on_readiness_done(
            ready_for_test=result.ready_for_test
        )
        if decision.action == "show_test_confirm":
            yield self._enter_state(session, CONFIRMING_TEST)
            message = (
                f"综合评估：{result.reason} 准备好进行综合测试了吗？"
                if ctx.language == ZH_CN
                else f"Readiness check: {result.reason} "
                "Ready for the comprehensive quiz?"
            )
            yield _sse(
                "test_confirm_prompt",
                message=message,
                commands=_TEST_CONFIRM_COMMANDS,
            )
        else:
            async for event in self._teach_mode(ctx, "review_weak"):
                yield event

    async def _generate_and_store_note(
        self, ctx: _LessonContext
    ) -> Optional[str]:
        session = ctx.session
        try:
            localized = session.model_copy(
                update={"what_list": ctx.display_concepts()}
            )
            note_output = await self._service.note_generator.generate(
                session=localized,
                node_name=ctx.node_name,
                node_why=ctx.node_meta.get("node_why", ""),
                language=ctx.language,
                operation_id=f"{session.id}:completion-note",
            )
            return self._store_note(ctx, note_output.content)
        except (*_AGENT_ERRORS, RuntimeError):
            logger.exception(
                "Note generation failed (non-fatal) — completing without note"
            )
            return None

    async def _complete_passed_session(
        self, ctx: _LessonContext
    ) -> AsyncGenerator[str, None]:
        session = ctx.session
        yield self._enter_state(session, GENERATING_NOTE)
        yield _sse("note_generating")

        note_id = await self._generate_and_store_note(ctx)
        self._mark_node_learned(session.node_id)
        self._persist(
            session,
            state=COMPLETED,
            status="completed",
            ended_at=datetime.now(timezone.utc),
        )
        yield _state_change_sse(GENERATING_NOTE, COMPLETED)
        if note_id:
            yield _sse("note_ready", note_id=note_id)
        yield _sse("node_completed", node_id=session.node_id)

        self._fire_memory(
            ctx,
            "test_passed",
            {
                "plan_id": session.plan_id,
                "concepts_covered": ctx.concepts_by_status(CONCEPT_DONE),
                "weak_points": session.weak_points,
                "test_results": session.test_results,
                "conversation_turns": len(session.recent_turns),
            },
        )

    async def final_judge(
        self, ctx: _LessonContext
    ) -> AsyncGenerator[str, None]:
        session = ctx.session
        try:
            result = await self._service.assessment_overall.run_final_judge(
                node_name=ctx.node_meta["node_name"],
                test_qa_pairs=session.test_results,
                weak_points=session.weak_points,
                language=ctx.language,
                operation_id=(
                    f"{session.id}:final-judge:{len(session.test_results)}"
                ),
            )
        except _AGENT_ERRORS as error:
            logger.error("run_final_judge raised: %s", error)
            yield _error_sse(AI_ERROR, error)
            return

        decision = decide_on_final_judge(passed=result.passed)
        if decision.action == "generate_note":
            async for event in self._complete_passed_session(ctx):
                yield event
            return

        for event in _fail_session(
            session, result, ctx.language, self._enter_state
        ):
            yield event
        self._fire_memory(
            ctx,
            "test_failed",
            {
                "plan_id": session.plan_id,
                "concepts_covered": ctx.concepts_by_status(CONCEPT_DONE),
                "weak_points": session.weak_points,
                "conversation_turns": len(session.recent_turns),
            },
        )
