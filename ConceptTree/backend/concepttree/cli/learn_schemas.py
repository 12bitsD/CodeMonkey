from __future__ import annotations

from dataclasses import asdict
from typing import Any, Optional

from pydantic import BaseModel, Field

from concepttree.core.session_models import SessionEvent, SessionEventKind
from models_deep_learn import (
    AssessmentOverallOutput,
    AssessmentPerQuestionOutput,
    DeepLearnCommand,
    NoteGeneratorOutput,
    SessionState,
    TeachingMode,
    TeachingOutput,
)
from models_memory import ProceduralPattern
from services.deep_learn.state_machine import Decision

from .plan_schemas import LanguageCode


class SessionInitInput(BaseModel):
    node_id: str = Field(min_length=1)
    what_list: list[str] = Field(min_length=1)
    plan_id: str = "local-plan"
    user_id: str = "local-user"
    session_id: Optional[str] = None


class SessionEventInput(BaseModel):
    kind: SessionEventKind
    command: Optional[DeepLearnCommand] = None
    result: Optional[AssessmentPerQuestionOutput] = None
    teaching: Optional[TeachingOutput] = None
    is_test: bool = False
    question: str = ""
    user_answer: str = ""
    ready_for_test: Optional[bool] = None
    passed: Optional[bool] = None

    def to_domain(self) -> SessionEvent:
        return SessionEvent(**self.model_dump())


class SessionDecideInput(BaseModel):
    event: SessionEventInput
    session: Optional[SessionState] = None


class DecisionPayload(BaseModel):
    next_state: str
    action: str
    teach_mode: Optional[str] = None
    advance_concept: bool = False
    mark_skipped: bool = False

    @classmethod
    def from_domain(cls, decision: Decision) -> "DecisionPayload":
        return cls(**asdict(decision))


class SessionDecideOutput(BaseModel):
    session: SessionState
    decision: DecisionPayload


class TeachInput(BaseModel):
    node_name: str = ""
    node_why: str = ""
    mode: TeachingMode = "normal"
    memory_context: str = ""
    language: LanguageCode = "zh-CN"
    session: Optional[SessionState] = None


class TeachOutput(BaseModel):
    teaching: TeachingOutput
    session: Optional[SessionState] = None


class AssessAnswerInput(BaseModel):
    user_answer: str = Field(min_length=1)
    concept: str = ""
    question: str = ""
    prev_wrong_count: int = 0
    weak_points: list[str] = Field(default_factory=list)
    is_test: bool = False
    language: LanguageCode = "zh-CN"
    session: Optional[SessionState] = None


class AssessAnswerOutput(BaseModel):
    result: AssessmentPerQuestionOutput
    session: Optional[SessionState] = None
    decision: Optional[DecisionPayload] = None


class CheckReadinessInput(BaseModel):
    node_name: str = ""
    concepts_done: list[str] = Field(default_factory=list)
    concepts_skipped: list[str] = Field(default_factory=list)
    weak_points: list[str] = Field(default_factory=list)
    language: LanguageCode = "zh-CN"
    session: Optional[SessionState] = None


class CheckReadinessOutput(BaseModel):
    result: AssessmentOverallOutput
    session: Optional[SessionState] = None


class GenerateQuizInput(BaseModel):
    node_name: str = ""
    what_list: list[str] = Field(default_factory=list)
    weak_points: list[str] = Field(default_factory=list)
    language: LanguageCode = "zh-CN"
    session: Optional[SessionState] = None


class GenerateQuizOutput(BaseModel):
    questions: list[str]
    session: Optional[SessionState] = None


class JudgeQuizInput(BaseModel):
    node_name: str = ""
    test_qa_pairs: list[dict] = Field(default_factory=list)
    weak_points: list[str] = Field(default_factory=list)
    language: LanguageCode = "zh-CN"
    session: Optional[SessionState] = None


class JudgeQuizOutput(BaseModel):
    result: AssessmentOverallOutput
    session: Optional[SessionState] = None


class GenerateNoteInput(BaseModel):
    node_name: str
    node_why: str = ""
    language: LanguageCode = "zh-CN"
    session: Optional[SessionState] = None


class GenerateNoteOutput(BaseModel):
    note: NoteGeneratorOutput
    session: SessionState


class UpdateMemoryInput(BaseModel):
    session_data: dict[str, Any]
    concepts_covered: list[str] = Field(default_factory=list)
    test_results: list[dict] = Field(default_factory=list)
    recent_records: list[dict] = Field(default_factory=list)


class UpdateMemoryOutput(BaseModel):
    summary: str
    patterns: list[ProceduralPattern] = Field(default_factory=list)
