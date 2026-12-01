from __future__ import annotations

from dataclasses import dataclass
from typing import Literal, Optional

from models_deep_learn import (
    AssessmentPerQuestionOutput,
    DeepLearnCommand,
    DeepLearnState,
    SessionState,
    TeachingOutput,
)
from services.deep_learn.state_machine import Decision

SessionEventKind = Literal[
    "command",
    "user_message",
    "assessment_done",
    "teaching_done",
    "readiness_done",
    "final_judge_done",
]


@dataclass(frozen=True)
class AssessmentUpdate:
    """Merged learner-model changes produced by one assessment."""

    weak_points: list[str]
    difficulty_level: int


@dataclass(frozen=True)
class ConceptOutcome:
    """State transition for the active concept after one assessment."""

    idx: int
    status: str
    wrong_count: int
    update: AssessmentUpdate
    next_state: Optional[DeepLearnState] = None


@dataclass(frozen=True)
class SessionEvent:
    """External signal fed into the pure pedagogical policy."""

    kind: SessionEventKind
    command: Optional[DeepLearnCommand] = None
    result: Optional[AssessmentPerQuestionOutput] = None
    teaching: Optional[TeachingOutput] = None
    is_test: bool = False
    question: str = ""
    user_answer: str = ""
    ready_for_test: Optional[bool] = None
    passed: Optional[bool] = None


@dataclass(frozen=True)
class SessionStep:
    """Next immutable session snapshot paired with the policy decision."""

    session: SessionState
    decision: Decision
