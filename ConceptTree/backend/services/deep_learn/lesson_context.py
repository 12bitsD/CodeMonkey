from __future__ import annotations

import logging
from dataclasses import dataclass
from typing import Any, AsyncGenerator, Callable, Optional

from fastapi import BackgroundTasks

from models_deep_learn import (
    AssessmentOverallOutput,
    AssessmentPerQuestionOutput,
    DeepLearnState,
    SessionState,
    TeachingOutput,
)
from models_memory import MemoryEvent
from services.llm.client import (
    LLMServiceError,
    UnifiedLLMClient,
    get_llm_client,
)
from services.llm.language import ZH_CN, apply_response_language
from .state_machine import (
    CHOOSING_AFTER_FAIL,
    CONCEPT_CURRENT,
    CONCEPT_PENDING,
    DEFAULT_TEST_TOTAL,
    QUESTIONING,
    TEACHING,
    TESTING,
)
from .stream_events import (
    ASSISTANT_ROLE,
    RECENT_TURNS_WINDOW,
    _sse,
    _state_change_sse,
)

logger = logging.getLogger(__name__)

_MIN_DIFFICULTY = 1
_MAX_DIFFICULTY = 5

PersistFn = Callable[..., None]
EnterStateFn = Callable[[SessionState, DeepLearnState], str]


@dataclass(frozen=True)
class _LessonContext:
    """Immutable per-stream lesson scope shared by teaching/assessment steps."""

    session: SessionState
    node_meta: dict[str, Any]
    language: str = ZH_CN
    background_tasks: Optional[BackgroundTasks] = None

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
        merged_weak = list(
            dict.fromkeys([*session.weak_points, *result.update_weak_points])
        )
        difficulty = max(
            _MIN_DIFFICULTY,
            min(
                _MAX_DIFFICULTY,
                session.difficulty_level + result.difficulty_delta,
            ),
        )
        return cls(weak_points=merged_weak, difficulty_level=difficulty)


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
    concepts_status = {
        **session.concepts_status,
        str(outcome.idx): outcome.status,
    }
    fields: dict[str, Any] = {
        "wrong_count_current": outcome.wrong_count,
        "concepts_status": concepts_status,
        "weak_points": outcome.update.weak_points,
        "difficulty_level": outcome.update.difficulty_level,
    }
    if outcome.next_state:
        fields["state"] = outcome.next_state
    persist(session, **fields)


def _enter_questioning(
    session: SessionState, idx: int, output: TeachingOutput, persist: PersistFn
) -> str:
    assistant_turns = [
        {"role": ASSISTANT_ROLE, "kind": "text", "content": output.content}
    ]
    if output.questions:
        assistant_turns.append(
            {
                "role": ASSISTANT_ROLE,
                "kind": "questions",
                "content": output.questions,
            }
        )
    recent_turns = (session.recent_turns + assistant_turns)[
        -RECENT_TURNS_WINDOW:
    ]
    concepts_status = dict(session.concepts_status)
    if concepts_status.get(str(idx), CONCEPT_PENDING) == CONCEPT_PENDING:
        concepts_status[str(idx)] = CONCEPT_CURRENT
    persist(
        session,
        state=QUESTIONING,
        recent_turns=recent_turns,
        concepts_status=concepts_status,
    )
    return _state_change_sse(TEACHING, QUESTIONING)


def _fallback_test_questions(
    node_name: str, what_list: list[str], language: str
) -> list[str]:
    first_concept = what_list[0] if what_list else node_name
    if language == ZH_CN:
        return [
            f"请用自己的话解释 {first_concept} 的核心原理。",
            f"举一个 {node_name} 在实际场景中的应用例子。",
            f"列举学习 {node_name} 时常见的误区或陷阱。",
        ]
    return [
        f"Explain the core principle of {first_concept} in your own words.",
        f"Give one practical example of {node_name}.",
        f"Identify common misconceptions or pitfalls when learning {node_name}.",
    ]


@dataclass(frozen=True)
class QuizSpec:
    node_name: str
    what_list: list[str]
    weak_points: list[str]
    language: str = ZH_CN


async def _generate_test_questions(
    spec: QuizSpec,
    llm_client: Optional[UnifiedLLMClient] = None,
) -> list[str]:
    system = (
        f"你是出题专家。根据节点内容生成 {DEFAULT_TEST_TOTAL} 道综合测试题，"
        "测试用户对整个节点的掌握程度。仅返回 JSON："
        '{"questions": ["题1","题2","题3"]}'
    )
    system = apply_response_language(system, spec.language, json_mode=True)
    weak_str = "、".join(spec.weak_points) if spec.weak_points else "无"
    user = (
        f"节点：{spec.node_name}\n"
        f"概念列表：{spec.what_list}\n"
        f"已知弱点：{weak_str}\n"
        f"请出 {DEFAULT_TEST_TOTAL} 道综合测试题，覆盖核心概念，兼顾弱点。"
    )
    client = llm_client or get_llm_client()
    try:
        raw = await client.chat_json(
            system_prompt=system,
            user_prompt=user,
            temperature=0.4,
            max_tokens=800,
        )
        questions = raw.get("questions", [])
        if len(questions) >= DEFAULT_TEST_TOTAL:
            return questions[:DEFAULT_TEST_TOTAL]
    except LLMServiceError as error:
        logger.error("_generate_test_questions failed: %s", error)
    return _fallback_test_questions(
        spec.node_name, spec.what_list, spec.language
    )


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
    questions = await _generate_test_questions(
        spec, llm_client=getattr(ctx, "llm_client", None)
    )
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
