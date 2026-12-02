from __future__ import annotations

import logging
from typing import Any, AsyncGenerator, Callable

from models_deep_learn import AssessmentPerQuestionOutput, SessionState
from services.llm.client import LLMServiceError
from .lesson_context import (
    EnterStateFn,
    PersistFn,
    _apply_concept_outcome,
    _AssessmentUpdate,
    _ConceptOutcome,
    _LessonContext,
)
from .state_machine import (
    AWAITING_COMMAND,
    CONCEPT_DONE,
    CONCEPT_FAILED,
    CONCEPT_PENDING,
    EVALUATING,
    EVALUATING_TEST,
    SETTLED_CONCEPT_STATUSES,
    decide_on_assessment_done,
)
from .stream_events import (
    AI_ERROR,
    ASSISTANT_ROLE,
    RECENT_TURNS_WINDOW,
    _error_sse,
    _sse,
    _state_change_sse,
)
from .test_flow import TestFlow

logger = logging.getLogger(__name__)

_AGENT_ERRORS = (LLMServiceError, ValueError, TypeError, KeyError)
_COMMANDS_AFTER_CONCEPT = ["continue", "expand", "skip", "reteach"]


def _all_concepts_done_or_skipped(session: SessionState) -> bool:
    return all(
        session.concepts_status.get(str(i), CONCEPT_PENDING)
        in SETTLED_CONCEPT_STATUSES
        for i in range(len(session.what_list))
    )


async def _emit_concept_commands() -> AsyncGenerator[str, None]:
    yield _state_change_sse(EVALUATING, AWAITING_COMMAND)
    yield _sse("show_commands", commands=_COMMANDS_AFTER_CONCEPT)


class AssessmentFlow:
    """Per-concept Q&A evaluation and concept progression."""

    def __init__(
        self,
        service: Any,
        test_flow: TestFlow,
        *,
        persist: PersistFn,
        enter_state: EnterStateFn,
        teach: Callable[..., AsyncGenerator[str, None]],
    ) -> None:
        self._service = service
        self._test_flow = test_flow
        self._persist = persist
        self._enter_state = enter_state
        self._teach = teach

    def _fire_concept_memory(
        self, ctx: _LessonContext, event_type: str
    ) -> None:
        self._service.memory_updater.fire(
            ctx.memory_event(event_type, {"concept": ctx.current_concept()}),
            ctx.background_tasks,
        )

    def _record_assessment(
        self, session: SessionState, result: AssessmentPerQuestionOutput
    ) -> dict:
        sequences = [
            turn.get("content", {}).get("sequence", 0)
            for turn in session.recent_turns
            if turn.get("kind") == "assessment"
            and isinstance(turn.get("content"), dict)
        ]
        sequence = max(sequences, default=0) + 1
        content = {
            "is_correct": result.is_correct,
            "explanation": result.explanation,
            "feedback": result.feedback,
            "sequence": sequence,
        }
        turn = {
            "id": f"{session.id}:feedback:{sequence}",
            "role": ASSISTANT_ROLE,
            "kind": "assessment",
            "content": content,
        }
        recent_turns = (session.recent_turns + [turn])[-RECENT_TURNS_WINDOW:]
        self._persist(session, recent_turns=recent_turns)
        return content

    async def _handle_correct_concept(
        self, ctx: _LessonContext, update: _AssessmentUpdate
    ) -> AsyncGenerator[str, None]:
        session = ctx.session
        idx = session.current_concept_index
        self._fire_concept_memory(ctx, "concept_passed")
        _apply_concept_outcome(
            session,
            _ConceptOutcome(
                idx=idx,
                status=CONCEPT_DONE,
                wrong_count=0,
                update=update,
                next_state=AWAITING_COMMAND,
            ),
            self._persist,
        )
        yield _sse("concept_update", index=idx, status=CONCEPT_DONE)
        is_last = idx == len(ctx.display_concepts()) - 1
        if is_last and _all_concepts_done_or_skipped(session):
            async for event in self._test_flow.readiness(ctx):
                yield event
            return
        async for event in _emit_concept_commands():
            yield event

    async def _advance_concept_step(
        self,
        ctx: _LessonContext,
        *,
        result: AssessmentPerQuestionOutput,
        update: _AssessmentUpdate,
    ) -> AsyncGenerator[str, None]:
        if result.is_correct:
            async for event in self._handle_correct_concept(ctx, update):
                yield event
            return

        session = ctx.session
        idx = session.current_concept_index
        decision = decide_on_assessment_done(
            EVALUATING,
            is_correct=False,
            new_wrong_count=result.wrong_count,
        )
        if decision.teach_mode == "probe_stuck":
            self._fire_concept_memory(ctx, "concept_failed_twice")
        next_state = None if decision.action == "teach" else AWAITING_COMMAND
        _apply_concept_outcome(
            session,
            _ConceptOutcome(
                idx=idx,
                status=CONCEPT_FAILED,
                wrong_count=result.wrong_count,
                update=update,
                next_state=next_state,
            ),
            self._persist,
        )
        yield _sse("concept_update", index=idx, status=CONCEPT_FAILED)
        if decision.action == "teach":
            async for event in self._teach(
                session,
                ctx.node_meta,
                mode="probe_stuck",
                background_tasks=ctx.background_tasks,
                language=ctx.language,
            ):
                yield event
        else:
            async for event in _emit_concept_commands():
                yield event

    async def run(
        self, ctx: _LessonContext, user_answer: str, *, is_test: bool
    ) -> AsyncGenerator[str, None]:
        session = ctx.session
        yield self._enter_state(
            session, EVALUATING_TEST if is_test else EVALUATING
        )
        current_concept = ctx.current_concept()
        q_idx = session.test_current_index
        has_test_question = is_test and q_idx < len(session.test_questions)
        question = (
            session.test_questions[q_idx]
            if has_test_question
            else current_concept
        )

        try:
            result = await self._service.assessment_per_q.run(
                concept=current_concept,
                question=question,
                user_answer=user_answer,
                prev_wrong_count=session.wrong_count_current,
                weak_points=session.weak_points,
                language=ctx.language,
                operation_id=(
                    f"{session.id}:test-assessment:{q_idx}:"
                    f"{session.wrong_count_current}"
                    if is_test
                    else f"{session.id}:assessment:{session.current_concept_index}:"
                    f"{session.wrong_count_current}"
                ),
            )
        except _AGENT_ERRORS as error:
            logger.error("AssessmentPerQuestionAgent raised: %s", error)
            yield _error_sse(AI_ERROR, error)
            return

        assessment = self._record_assessment(session, result)
        yield _sse("assessment", **assessment)
        update = _AssessmentUpdate.from_result(session, result)
        if is_test:
            step = self._test_flow.advance_test(
                ctx,
                result=result,
                question=question,
                user_answer=user_answer,
                update=update,
            )
        else:
            session.wrong_count_current = result.wrong_count
            step = self._advance_concept_step(ctx, result=result, update=update)
        async for event in step:
            yield event
