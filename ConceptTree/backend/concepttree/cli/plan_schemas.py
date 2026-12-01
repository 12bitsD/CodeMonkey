from __future__ import annotations

from typing import Literal, Optional

from pydantic import BaseModel, Field

from models import (
    GeneratedNodeContent,
    IntegrationResult,
    IntegrationRevision,
    SkeletonGraph,
)

LanguageCode = Literal["en-US", "zh-CN"]
LearningPurpose = Literal["explore", "apply", "master"]


class ParseGoalInput(BaseModel):
    input: str = Field(min_length=1, max_length=4000)
    user_background: Optional[dict] = None
    language: LanguageCode = "zh-CN"


class PlanGenerateInput(BaseModel):
    interpretation: str = Field(min_length=1)
    original_input: str = ""
    user_background: Optional[dict] = None
    learning_purpose: LearningPurpose = "apply"
    language: LanguageCode = "zh-CN"


class PlanNodeInput(BaseModel):
    interpretation: str = Field(min_length=1)
    node_id: str = Field(min_length=1)
    skeleton: SkeletonGraph
    original_input: str = ""
    user_background: Optional[dict] = None
    learning_purpose: LearningPurpose = "apply"
    language: LanguageCode = "zh-CN"


class PlanIntegrateInput(BaseModel):
    learning_goal: str = Field(min_length=1)
    contents: list[GeneratedNodeContent]
    language: LanguageCode = "zh-CN"


class RecommendNextInput(BaseModel):
    graph: dict
    learning_goal: str
    user_profile: dict = Field(default_factory=dict)
    learning_history: dict = Field(default_factory=dict)
    language: LanguageCode = "zh-CN"


class PlanGenerateOutput(BaseModel):
    skeleton: SkeletonGraph
    nodes: list[GeneratedNodeContent]
    integration: IntegrationResult
    errors: list[dict] = Field(default_factory=list)


def apply_revisions(
    nodes: list[GeneratedNodeContent], revisions: list[IntegrationRevision]
) -> list[GeneratedNodeContent]:
    revision_map = {rev.node_id: rev.what for rev in revisions}
    return [
        (
            node.model_copy(update={"what": revision_map[node.node_id]})
            if node.node_id in revision_map
            else node
        )
        for node in nodes
    ]
