from __future__ import annotations

from typing import Any, Callable, Optional
from uuid import uuid4

from models_deep_learn import (
    AssessmentPerQuestionOutput,
    DeepLearnState,
    SessionState,
    TeachingOutput,
)
from services.deep_learn.state_machine import (
    AI_ASSESSING_READINESS,
    AWAITING_COMMAND,
    CONCEPT_CURRENT,
    CONCEPT_DONE,
    CONCEPT_FAILED,
    CONCEPT_PENDING,
    CONCEPT_SKIPPED,
    DEFAULT_TEST_TOTAL,
    EVALUATING,
    EVALUATING_TEST,
    INITIALIZING,
    QUESTIONING,
    SETTLED_CONCEPT_STATUSES,
    TEACHING,
    TESTING,
    Decision,
    decide_on_assessment_done,
    decide_on_command,
    decide_on_final_judge,
    decide_on_init,
    decide_on_readiness_done,
    decide_on_user_message,
)

from .session_models import (
    AssessmentUpdate,
    ConceptOutcome,
    SessionEvent,
    SessionEventKind,
    SessionStep,
)

MIN_DIFFICULTY = 1
MAX_DIFFICULTY = 5
DEFAULT_DIFFICULTY = 3
DEFAULT_RECENT_TURNS_WINDOW = 8
ASSISTANT_ROLE = "assistant"


def create_initial_session(
    *,
    user_id: str,
    node_id: str,
    plan_id: str,
    what_list: list[str],
    session_id: Optional[str] = None,
) -> SessionState:
    return SessionState(
        id=session_id or str(uuid4()),
        user_id=user_id,
        node_id=node_id,
        plan_id=plan_id,
        state=INITIALIZING,
        current_concept_index=0,
        difficulty_level=DEFAULT_DIFFICULTY,
        wrong_count_current=0,
        concepts_status={
            str(i): CONCEPT_PENDING for i in range(len(what_list))
        },
        weak_points=[],
        recent_turns=[],
        what_list=list(what_list),
        test_questions=[],
        test_current_index=0,
        test_results=[],
        status="in_progress",
    )


def merge_assessment_update(
    session: SessionState, result: AssessmentPerQuestionOutput
) -> AssessmentUpdate:
    merged_weak = list(
        dict.fromkeys([*session.weak_points, *result.update_weak_points])
    )
    difficulty = max(
        MIN_DIFFICULTY,
        min(MAX_DIFFICULTY, session.difficulty_level + result.difficulty_delta),
    )
    return AssessmentUpdate(
        weak_points=merged_weak, difficulty_level=difficulty
    )


def concept_outcome_fields(
    session: SessionState, outcome: ConceptOutcome
) -> dict[str, Any]:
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
    return fields


def apply_concept_outcome(
    session: SessionState, outcome: ConceptOutcome
) -> SessionState:
    fields = concept_outcome_fields(session, outcome)
    return session.model_copy(update=fields, deep=True)


def questioning_turn_fields(
    session: SessionState,
    idx: int,
    output: TeachingOutput,
    *,
    window: int = DEFAULT_RECENT_TURNS_WINDOW,
) -> dict[str, Any]:
    turns = [
        {"role": ASSISTANT_ROLE, "kind": "text", "content": output.content}
    ]
    if output.questions:
        turns.append(
            {
                "role": ASSISTANT_ROLE,
                "kind": "questions",
                "content": output.questions,
            }
        )
    recent_turns = (session.recent_turns + turns)[-window:]
    concepts_status = dict(session.concepts_status)
    if concepts_status.get(str(idx), CONCEPT_PENDING) == CONCEPT_PENDING:
        concepts_status[str(idx)] = CONCEPT_CURRENT
    return {
        "state": QUESTIONING,
        "recent_turns": recent_turns,
        "concepts_status": concepts_status,
    }


def advance_concept_fields(
    session: SessionState, *, skip: bool
) -> dict[str, Any]:
    idx = session.current_concept_index
    concepts_status = dict(session.concepts_status)
    if skip:
        concepts_status[str(idx)] = CONCEPT_SKIPPED
    has_next = idx + 1 < len(session.what_list)
    if has_next:
        concepts_status[str(idx + 1)] = CONCEPT_CURRENT
        return {
            "current_concept_index": idx + 1,
            "concepts_status": concepts_status,
            "state": TEACHING,
        }
    return {
        "concepts_status": concepts_status,
        "state": AI_ASSESSING_READINESS,
    }


def all_concepts_settled(session: SessionState) -> bool:
    return all(
        session.concepts_status.get(str(i), CONCEPT_PENDING)
        in SETTLED_CONCEPT_STATUSES
        for i in range(len(session.what_list))
    )


def _on_command(session: SessionState, event: SessionEvent) -> SessionStep:
    if event.command is None:
        raise ValueError("command event requires a command")
    if session.state == INITIALIZING and event.command == "continue":
        decision = decide_on_init()
        return SessionStep(
            session=session.model_copy(update={"state": TEACHING}),
            decision=decision,
        )
    decision = decide_on_command(
        session.state,
        event.command,
        current_concept_index=session.current_concept_index,
        what_list_len=len(session.what_list),
    )
    if decision.action == "abandon_and_restart":
        fresh = create_initial_session(
            user_id=session.user_id,
            node_id=session.node_id,
            plan_id=session.plan_id,
            what_list=session.what_list,
        )
        return SessionStep(session=fresh, decision=decision)
    if decision.advance_concept:
        fields = advance_concept_fields(session, skip=decision.mark_skipped)
        return SessionStep(
            session=session.model_copy(update=fields, deep=True),
            decision=decision,
        )
    updated = (
        session.model_copy(update={"state": decision.next_state})
        if decision.next_state != session.state
        else session
    )
    return SessionStep(session=updated, decision=decision)


def _on_concept_assessment(
    session: SessionState, result: AssessmentPerQuestionOutput
) -> SessionStep:
    idx = session.current_concept_index
    update = merge_assessment_update(session, result)
    decision = decide_on_assessment_done(
        EVALUATING,
        is_correct=result.is_correct,
        new_wrong_count=result.wrong_count,
    )
    status = CONCEPT_DONE if result.is_correct else CONCEPT_FAILED
    next_state: Optional[DeepLearnState] = (
        AWAITING_COMMAND
        if decision.action == "show_commands"
        else decision.next_state
    )
    done_status = {**session.concepts_status, str(idx): CONCEPT_DONE}
    done_session = session.model_copy(update={"concepts_status": done_status})
    settled = result.is_correct and all_concepts_settled(done_session)
    if settled:
        next_state = AI_ASSESSING_READINESS
        decision = Decision(
            next_state=AI_ASSESSING_READINESS, action="check_readiness"
        )
    outcome = ConceptOutcome(
        idx=idx,
        status=status,
        wrong_count=result.wrong_count,
        update=update,
        next_state=next_state,
    )
    return SessionStep(
        session=apply_concept_outcome(session, outcome), decision=decision
    )


def _on_test_assessment(
    session: SessionState, event: SessionEvent
) -> SessionStep:
    result = event.result
    assert result is not None
    update = merge_assessment_update(session, result)
    test_results = session.test_results + [
        {
            "question": event.question,
            "answer": event.user_answer,
            "is_correct": result.is_correct,
            "feedback": result.feedback,
        }
    ]
    decision = decide_on_assessment_done(
        EVALUATING_TEST,
        is_correct=result.is_correct,
        new_wrong_count=result.wrong_count,
        test_current_index=session.test_current_index,
        test_total=max(len(session.test_questions), DEFAULT_TEST_TOTAL),
    )
    fields: dict[str, Any] = {
        "test_results": test_results,
        "weak_points": update.weak_points,
        "difficulty_level": update.difficulty_level,
    }
    if decision.action == "emit_next_test_q":
        fields["test_current_index"] = session.test_current_index + 1
        fields["state"] = TESTING
    return SessionStep(
        session=session.model_copy(update=fields, deep=True),
        decision=decision,
    )


def _on_user_message(
    session: SessionState, _event: SessionEvent
) -> SessionStep:
    decision = decide_on_user_message(session.state)
    return SessionStep(
        session=session.model_copy(update={"state": decision.next_state}),
        decision=decision,
    )


def _on_teaching_done(
    session: SessionState, event: SessionEvent
) -> SessionStep:
    if event.teaching is None:
        raise ValueError("teaching_done requires teaching output")
    fields = questioning_turn_fields(
        session, session.current_concept_index, event.teaching
    )
    decision = Decision(next_state=QUESTIONING, action="wait_user")
    return SessionStep(
        session=session.model_copy(update=fields, deep=True),
        decision=decision,
    )


def _on_assessment(session: SessionState, event: SessionEvent) -> SessionStep:
    if event.result is None:
        raise ValueError("assessment_done requires an assessment result")
    updated = session
    if event.user_answer:
        turns = session.recent_turns + [
            {"role": "user", "content": event.user_answer}
        ]
        updated = session.model_copy(
            update={"recent_turns": turns[-DEFAULT_RECENT_TURNS_WINDOW:]},
            deep=True,
        )
    if event.is_test:
        return _on_test_assessment(updated, event)
    return _on_concept_assessment(updated, event.result)


def _on_readiness(session: SessionState, event: SessionEvent) -> SessionStep:
    if event.ready_for_test is None:
        raise ValueError("readiness_done requires ready_for_test")
    decision = decide_on_readiness_done(ready_for_test=event.ready_for_test)
    return SessionStep(
        session=session.model_copy(update={"state": decision.next_state}),
        decision=decision,
    )


def _on_final_judge(session: SessionState, event: SessionEvent) -> SessionStep:
    if event.passed is None:
        raise ValueError("final_judge_done requires passed")
    decision = decide_on_final_judge(passed=event.passed)
    return SessionStep(
        session=session.model_copy(update={"state": decision.next_state}),
        decision=decision,
    )


_STEP_HANDLERS: dict[
    SessionEventKind, Callable[[SessionState, SessionEvent], SessionStep]
] = {
    "command": _on_command,
    "user_message": _on_user_message,
    "teaching_done": _on_teaching_done,
    "assessment_done": _on_assessment,
    "readiness_done": _on_readiness,
    "final_judge_done": _on_final_judge,
}


def decide_session_step(
    session: SessionState, event: SessionEvent
) -> SessionStep:
    handler = _STEP_HANDLERS.get(event.kind)
    if handler is None:
        raise ValueError(f"unsupported session event kind: {event.kind}")
    return handler(session, event)
