from __future__ import annotations

import logging
from dataclasses import dataclass
from typing import Any, AsyncGenerator, Callable, Optional

from fastapi import BackgroundTasks

from concepttree.core.session import (
    concept_outcome_fields,
    merge_assessment_update,
    questioning_turn_fields,
)
from concepttree.core.session_models import AssessmentUpdate, ConceptOutcome
from models_deep_learn import (
    AssessmentOverallOutput,
    AssessmentPerQuestionOutput,
    DeepLearnState,
    SessionState,
    TeachingOutput,
)
from models_memory import MemoryEvent
from services.llm.client import UnifiedLLMClient
from services.llm.language import ZH_CN
from .quiz import QuizSpec, _generate_test_questions
from .state_machine import (
    CHOOSING_AFTER_FAIL,
    QUESTIONING,
    TEACHING,
    TESTING,
)
from .stream_events import (
    RECENT_TURNS_WINDOW,
    _sse,
    _state_change_sse,
)

logger = logging.getLogger(__name__)

PersistFn = Callable[..., None]
EnterStateFn = Callable[[SessionState, DeepLearnState], str]


@dataclass(frozen=True)
class _LessonContext:
    """Immutable per-stream lesson scope shared by teaching/assessment steps."""

    session: SessionState
    node_meta: dict[str, Any]
    language: str = ZH_CN
    background_tasks: Optional[BackgroundTasks] = None
    llm_client: Optional[UnifiedLLMClient] = None

    @property
    def node_name(self) -> str:
        return str(self.node_meta.get("node_name") or "")

    def display_concepts(self) -> list[str]:
        localized = self.node_meta.get("what_list") or []
        if len(localized) == len(self.session.what_list):
            return localized
        return self.session.what_list

    def current_concept(self) -> str:
        concepts = self.display_concepts()
        idx = self.session.current_concept_index
        return concepts[idx] if idx < len(concepts) else ""

    def concepts_by_status(self, status: str) -> list[str]:
        concepts = self.display_concepts()
        return [
            concepts[i]
            for i in range(len(concepts))
            if self.session.concepts_status.get(str(i)) == status
        ]

    def memory_event(
        self, event_type: str, payload: dict[str, Any]
    ) -> MemoryEvent:
        return MemoryEvent(
            user_id=self.session.user_id,
            session_id=self.session.id,
            node_id=self.session.node_id,
            event_type=event_type,
            payload=payload,
        )


@dataclass(frozen=True)
class _AssessmentUpdate:
    """Merged learner-model changes produced by one assessment."""

    weak_points: list[str]
    difficulty_level: int

    @classmethod
    def from_result(
        cls, session: SessionState, result: AssessmentPerQuestionOutput
    ) -> _AssessmentUpdate:
        merged = merge_assessment_update(session, result)
        return cls(
            weak_points=merged.weak_points,
            difficulty_level=merged.difficulty_level,
        )


@dataclass(frozen=True)
class _ConceptOutcome:
    """Complete state transition for the active concept after assessment."""

    idx: int
    status: str
    wrong_count: int
    update: _AssessmentUpdate
    next_state: Optional[DeepLearnState] = None


def _apply_concept_outcome(
    session: SessionState, outcome: _ConceptOutcome, persist: PersistFn
) -> None:
    update = AssessmentUpdate(
        weak_points=outcome.update.weak_points,
        difficulty_level=outcome.update.difficulty_level,
    )
    core_outcome = ConceptOutcome(
        idx=outcome.idx,
        status=outcome.status,
        wrong_count=outcome.wrong_count,
        update=update,
        next_state=outcome.next_state,
    )
    persist(session, **concept_outcome_fields(session, core_outcome))


def _enter_questioning(
    session: SessionState, idx: int, output: TeachingOutput, persist: PersistFn
) -> str:
    fields = questioning_turn_fields(
        session, idx, output, window=RECENT_TURNS_WINDOW
    )
    persist(session, **fields)
    return _state_change_sse(TEACHING, QUESTIONING)


async def _generate_test_stream(
    ctx: _LessonContext, persist: PersistFn, enter_state: EnterStateFn
) -> AsyncGenerator[str, None]:
    session = ctx.session
    yield enter_state(session, TESTING)
    spec = QuizSpec(
        node_name=ctx.node_name,
        what_list=ctx.display_concepts(),
        weak_points=session.weak_points,
        language=ctx.language,
    )
    questions = await _generate_test_questions(spec, llm_client=ctx.llm_client)
    persist(
        session,
        test_questions=questions,
        test_current_index=0,
        test_results=[],
    )
    yield _sse("questions", items=[questions[0]])


def _fail_session(
    session: SessionState,
    result: AssessmentOverallOutput,
    language: str,
    enter_state: EnterStateFn,
) -> list[str]:
    state_event = enter_state(session, CHOOSING_AFTER_FAIL)
    is_zh = language == ZH_CN
    if result.weak_areas:
        sep = "、" if is_zh else ", "
        weak_str = sep.join(result.weak_areas)
    else:
        weak_str = "部分概念" if is_zh else "some concepts"
    message = (
        f"综合评估未通过。{result.reason} 薄弱点：{weak_str}"
        if is_zh
        else f"The comprehensive assessment was not passed. "
        f"{result.reason} Review: {weak_str}."
    )
    options = [
        {
            "command": "restart",
            "label": "🔄 重新开始" if is_zh else "🔄 Start over",
        },
        {
            "command": "not_ready",
            "label": "📚 针对弱点复习" if is_zh else "📚 Review weak areas",
        },
    ]
    return [
        state_event,
        _sse("fail_options", message=message, options=options),
    ]
