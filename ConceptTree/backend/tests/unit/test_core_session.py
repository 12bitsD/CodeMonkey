from __future__ import annotations

import subprocess
import sys
from pathlib import Path

import pytest

from concepttree.core.session import (
    SessionEvent,
    apply_concept_outcome,
    decide_session_step,
    merge_assessment_update,
    questioning_turn_fields,
)
from concepttree.core.session_models import ConceptOutcome
from models_deep_learn import (
    AssessmentPerQuestionOutput,
    SessionState,
    TeachingOutput,
)

pytestmark = pytest.mark.no_db  # bits:allow(BCS011): pytest 模块级标记

_BACKEND_DIR = Path(__file__).resolve().parents[2]

_PURITY_PROBE = """
import sys
BLOCKED = ("fastapi", "psycopg2", "database", "openai", "httpx", "config")

class _Blocker:
    def find_spec(self, fullname, path=None, target=None):
        if any(fullname == b or fullname.startswith(b + ".") for b in BLOCKED):
            raise ImportError(f"blocked import: {fullname}")
        return None

sys.meta_path.insert(0, _Blocker())
from concepttree.core.session import decide_session_step
print("core-pure-ok")
"""


def _session(**overrides) -> SessionState:
    base = {
        "id": "s_1",
        "user_id": "u_1",
        "node_id": "n1",
        "plan_id": "p_1",
        "state": "AWAITING_COMMAND",
        "current_concept_index": 0,
        "difficulty_level": 4,
        "wrong_count_current": 1,
        "concepts_status": {"0": "current", "1": "pending"},
        "weak_points": ["极限概念"],
        "recent_turns": [],
        "what_list": ["导数定义", "求导法则"],
        "test_questions": ["Q1", "Q2", "Q3"],
        "test_current_index": 0,
        "test_results": [],
        "status": "in_progress",
    }
    base.update(overrides)
    return SessionState(**base)


def _assessment(**overrides) -> AssessmentPerQuestionOutput:
    base = {
        "is_correct": True,
        "quality_score": 0.9,
        "explanation": "对",
        "feedback": "好",
        "update_weak_points": ["几何直觉", "极限概念"],
        "difficulty_delta": 2,
        "wrong_count": 0,
    }
    base.update(overrides)
    return AssessmentPerQuestionOutput(**base)


def test_core_session_imports_without_web_db_or_llm_sdks() -> None:
    result = subprocess.run(
        [sys.executable, "-c", _PURITY_PROBE],
        cwd=_BACKEND_DIR,
        capture_output=True,
        text=True,
        check=False,
    )
    assert result.returncode == 0, result.stderr
    assert "core-pure-ok" in result.stdout


def test_merge_assessment_update_dedupes_and_clamps_difficulty() -> None:
    session = _session(difficulty_level=4, weak_points=["极限概念"])
    update = merge_assessment_update(session, _assessment(difficulty_delta=2))
    assert update.weak_points == ["极限概念", "几何直觉"]
    assert update.difficulty_level == 5

    low = _session(difficulty_level=1)
    low_update = merge_assessment_update(low, _assessment(difficulty_delta=-2))
    assert low_update.difficulty_level == 1


def test_apply_concept_outcome_keeps_input_immutable() -> None:
    session = _session()
    update = merge_assessment_update(session, _assessment())
    updated = apply_concept_outcome(
        session,
        ConceptOutcome(
            idx=0,
            status="done",
            wrong_count=0,
            update=update,
            next_state="AWAITING_COMMAND",
        ),
    )
    assert updated.concepts_status == {"0": "done", "1": "pending"}
    assert updated.wrong_count_current == 0
    assert updated.difficulty_level == 5
    assert session.concepts_status == {"0": "current", "1": "pending"}


def test_questioning_turn_fields_appends_and_trims_recent_turns() -> None:
    prior = [{"role": "user", "content": f"t{i}"} for i in range(8)]
    session = _session(
        recent_turns=prior, concepts_status={"0": "pending", "1": "pending"}
    )
    output = TeachingOutput(content="讲解正文", questions=["Q1", "Q2"])
    fields = questioning_turn_fields(session, 0, output)

    assert fields["state"] == "QUESTIONING"
    assert fields["concepts_status"] == {"0": "current", "1": "pending"}
    assert len(fields["recent_turns"]) == 8
    assert fields["recent_turns"][0] == {"role": "user", "content": "t2"}
    assert fields["recent_turns"][-2]["content"] == "讲解正文"
    assert fields["recent_turns"][-1]["content"] == ["Q1", "Q2"]


def test_decide_session_step_continue_advances_concept() -> None:
    step = decide_session_step(
        _session(), SessionEvent(kind="command", command="continue")
    )
    assert step.session.current_concept_index == 1
    assert step.session.concepts_status["1"] == "current"
    assert step.session.state == "TEACHING"
    assert step.decision.action == "teach"
    assert step.decision.teach_mode == "normal"


def test_decide_session_step_second_wrong_triggers_probe_stuck() -> None:
    session = _session(state="EVALUATING", wrong_count_current=1)
    result = _assessment(
        is_correct=False,
        quality_score=0.2,
        update_weak_points=["链式求导"],
        difficulty_delta=-1,
        wrong_count=2,
    )
    step = decide_session_step(
        session,
        SessionEvent(kind="assessment_done", result=result),
    )
    assert step.decision.action == "teach"
    assert step.decision.teach_mode == "probe_stuck"
    assert step.session.wrong_count_current == 2
    assert step.session.concepts_status["0"] == "failed"
    assert step.session.difficulty_level == 3
    assert step.session.weak_points == ["极限概念", "链式求导"]


def test_decide_session_step_last_concept_correct_requests_readiness() -> None:
    session = _session(
        state="EVALUATING",
        current_concept_index=1,
        concepts_status={"0": "done", "1": "current"},
    )
    step = decide_session_step(
        session, SessionEvent(kind="assessment_done", result=_assessment())
    )
    assert step.session.concepts_status == {"0": "done", "1": "done"}
    assert step.session.state == "AI_ASSESSING_READINESS"
    assert step.decision.action == "check_readiness"


def test_decide_session_step_test_answer_advances_question_index() -> None:
    session = _session(state="EVALUATING_TEST", test_current_index=0)
    step = decide_session_step(
        session,
        SessionEvent(
            kind="assessment_done",
            result=_assessment(),
            is_test=True,
            question="Q1",
            user_answer="A1",
        ),
    )
    assert step.session.test_current_index == 1
    assert step.session.state == "TESTING"
    assert step.decision.action == "emit_next_test_q"
    assert step.session.test_results == [
        {
            "question": "Q1",
            "answer": "A1",
            "is_correct": True,
            "feedback": "好",
        }
    ]

    last = _session(state="EVALUATING_TEST", test_current_index=2)
    final_step = decide_session_step(
        last,
        SessionEvent(
            kind="assessment_done", result=_assessment(), is_test=True
        ),
    )
    assert final_step.decision.action == "final_judge"
