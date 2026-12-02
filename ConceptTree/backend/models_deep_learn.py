from __future__ import annotations

from datetime import datetime
from typing import Literal, Optional
from pydantic import BaseModel, Field

DeepLearnState = Literal[
    "INITIALIZING",
    "TEACHING",
    "QUESTIONING",
    "EVALUATING",
    "AWAITING_COMMAND",
    "AI_ASSESSING_READINESS",
    "CONFIRMING_TEST",
    "TESTING",
    "EVALUATING_TEST",
    "CHOOSING_AFTER_FAIL",
    "GENERATING_NOTE",
    "COMPLETED",
]

DeepLearnCommand = Literal[
    "continue",
    "expand",
    "skip",
    "reteach",
    "restart",
    "confirm_test",
    "not_ready",
]

ConceptStatus = Literal["pending", "current", "done", "failed", "skipped"]

SessionStatus = Literal["in_progress", "completed", "abandoned"]

TeachingMode = Literal[
    "normal", "expand", "reteach", "probe_stuck", "review_weak"
]


class SessionState(BaseModel):
    id: str
    user_id: str
    node_id: str
    plan_id: str
    state: DeepLearnState
    current_concept_index: int
    difficulty_level: int
    wrong_count_current: int
    concepts_status: dict[str, str]
    weak_points: list[str]
    recent_turns: list[dict]
    what_list: list[str]
    test_questions: list[str]
    test_current_index: int
    test_results: list[dict]
    status: SessionStatus
    ended_at: Optional[datetime] = None
    conversation_summary: Optional[str] = None


class TeachingOutput(BaseModel):
    content: str
    questions: list[str]
    visual_hint: Literal["none", "relationship", "illustration"] = "none"


class AssessmentPerQuestionOutput(BaseModel):
    is_correct: bool
    quality_score: float
    explanation: str
    feedback: str
    update_weak_points: list[str] = []
    difficulty_delta: int = 0
    wrong_count: int = 0

    def normalize(
        self, *, prev_wrong_count: int
    ) -> "AssessmentPerQuestionOutput":
        self.quality_score = max(0.0, min(1.0, self.quality_score))
        if self.is_correct and self.quality_score < 0.65:
            self.is_correct = False
            self.wrong_count = prev_wrong_count + 1
        if self.difficulty_delta not in (-1, 0, 1):
            self.difficulty_delta = 0
        return self


class AssessmentOverallOutput(BaseModel):
    passed: bool
    confidence: float
    ready_for_test: bool
    reason: str
    strong_areas: list[str] = []
    weak_areas: list[str] = []
    suggest_review_concepts: list[str] = []


class CreateSessionRequest(BaseModel):
    node_id: str
    plan_id: str
    language: Literal["en-US", "zh-CN"] = "en-US"


class CreateSessionData(BaseModel):
    session_id: str
    state: DeepLearnState
    is_resumed: bool
    node_name: str
    node_why: str
    what_list: list[str]
    concepts_status: dict[str, str]
    weak_points: list[str]
    current_concept_index: int
    test_current_index: int
    test_total: int
    recent_turns: list[dict]


class MessageRequest(BaseModel):
    content: str
    language: Literal["en-US", "zh-CN"] = "en-US"


class CommandRequest(BaseModel):
    command: DeepLearnCommand
    language: Literal["en-US", "zh-CN"] = "en-US"


class IllustrationRequest(BaseModel):
    offer_id: str = Field(min_length=1, max_length=64)


class NoteGeneratorOutput(BaseModel):
    content: str  # Full markdown of the completion note
