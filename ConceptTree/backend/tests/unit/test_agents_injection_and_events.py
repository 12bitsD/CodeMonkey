from __future__ import annotations

import json
from typing import Any

import pytest

from models_deep_learn import SessionState
from services.ai_graph_pipeline import GraphGenSpec
from services.ai_service import AIService
from services.deep_learn.agents.assessment_overall import AssessmentOverallAgent
from services.deep_learn.agents.assessment_per_question import (
    AssessmentPerQuestionAgent,
)
from services.deep_learn.agents.note_generator import NoteGeneratorAgent
from services.deep_learn.agents.teaching import TeachingAgent
from services.deep_learn.agents.visual_decision import VisualDecisionAgent
from services.deep_learn.memory.update_agent import MemoryUpdateAgent
from services.llm.client import LLMClientConfig, UnifiedLLMClient
from services.llm.providers import LLMResponse

pytestmark = pytest.mark.no_db  # bits:allow(BCS011): pytest 模块级标记

_SKELETON_PAYLOAD = {
    "nodes": [
        {"id": "n1", "name": "导数", "domain": "数学"},
        {"id": "n2", "name": "链式法则", "domain": "数学"},
    ],
    "edges": [
        {"from_node": "n1", "to_node": "n2"},
        {"from_node": "ghost", "to_node": "n2"},
    ],
    "targetNodeId": "n2",
}
_NODE_PAYLOAD = {
    "why": "基础",
    "what": ["定义"],
    "mastery": ["能求导"],
    "prompt": "请解释",
    "resources": [],
}
_INTEGRATION_PAYLOAD = {
    "revised_nodes": [{"node_id": "n2", "what": ["链式求导"]}]
}
_DETAILED_ANSWER = (
    "导数描述函数在某一点的瞬时变化率，可以用函数增量与自变量增量之比的极限来严格定义，"
    "在几何上对应曲线在该点处切线的斜率。"
)


class _JsonStubProvider:
    timeout = 5

    def __init__(self, payloads: list[dict | str]) -> None:
        self._payloads = list(payloads)
        self.calls: list[dict] = []

    def is_available(self) -> bool:
        return True

    async def chat(self, **kwargs: Any) -> LLMResponse:
        self.calls.append(kwargs)
        payload = self._payloads.pop(0)
        text = payload if isinstance(payload, str) else json.dumps(payload)
        return LLMResponse(
            content=text,
            usage={
                "prompt_tokens": 2,
                "completion_tokens": 2,
                "total_tokens": 4,
            },
        )


def _client_with(payloads: list[dict | str]) -> UnifiedLLMClient:
    client = UnifiedLLMClient(
        config=LLMClientConfig(api_key="stub-key", model="stub-model")
    )
    client.primary = _JsonStubProvider(payloads)
    return client


@pytest.fixture(autouse=True)
def _forbid_global_singleton(monkeypatch: pytest.MonkeyPatch) -> None:
    def _boom() -> Any:
        raise AssertionError("global get_llm_client() must not be called")

    monkeypatch.setattr("services.llm.client._client_registry.get", _boom)


def _session() -> SessionState:
    return SessionState(
        id="s_1",
        user_id="u_1",
        node_id="n1",
        plan_id="p_1",
        state="QUESTIONING",
        current_concept_index=0,
        difficulty_level=3,
        wrong_count_current=0,
        concepts_status={"0": "current"},
        weak_points=[],
        recent_turns=[],
        what_list=["导数定义"],
        test_questions=[],
        test_current_index=0,
        test_results=[],
        status="in_progress",
    )


def _pipeline_payloads() -> list[dict]:
    return [
        _SKELETON_PAYLOAD,
        _NODE_PAYLOAD,
        _NODE_PAYLOAD,
        _INTEGRATION_PAYLOAD,
    ]


@pytest.mark.asyncio
async def test_teaching_agent_uses_injected_client() -> None:
    client = _client_with([{"content": "导数是变化率", "questions": ["q1"]}])
    output = await TeachingAgent(llm_client=client).run(
        node_name="导数",
        node_why="基础",
        current_concept="导数定义",
        concept_index=0,
        total_concepts=1,
        difficulty_level=3,
        weak_points=[],
        recent_turns=[],
        mode="normal",
    )
    assert output.content == "导数是变化率"
    assert output.questions == ["q1"]
    assert len(client.primary.calls) == 1


@pytest.mark.asyncio
async def test_assessment_agents_use_injected_client() -> None:
    per_q_client = _client_with(
        [
            {
                "is_correct": True,
                "quality_score": 0.9,
                "explanation": "准确",
                "feedback": "很好",
                "update_weak_points": [],
                "difficulty_delta": 1,
                "wrong_count": 0,
            }
        ]
    )
    result = await AssessmentPerQuestionAgent(llm_client=per_q_client).run(
        concept="导数定义",
        question="什么是导数？",
        user_answer=_DETAILED_ANSWER,
        prev_wrong_count=0,
        weak_points=[],
    )
    assert result.is_correct is True
    assert result.difficulty_delta == 1
    assert len(per_q_client.primary.calls) == 1

    overall_client = _client_with(
        [
            {
                "passed": True,
                "confidence": 0.8,
                "ready_for_test": True,
                "reason": "稳",
            }
        ]
    )
    readiness = await AssessmentOverallAgent(
        llm_client=overall_client
    ).run_readiness(
        node_name="导数",
        concepts_done=["导数定义"],
        concepts_skipped=[],
        weak_points=[],
    )
    assert readiness.ready_for_test is True
    assert len(overall_client.primary.calls) == 1


@pytest.mark.asyncio
async def test_note_visual_and_memory_agents_use_injected_client() -> None:
    note_client = _client_with(["# 结课笔记\n导数的本质是瞬时变化率。"])
    note = await NoteGeneratorAgent(llm_client=note_client).generate(
        session=_session(), node_name="导数", node_why="基础"
    )
    assert "瞬时变化率" in note.content

    visual_client = _client_with(
        [{"visual_type": "none", "reason": "纯文字足够"}]
    )
    visual = await VisualDecisionAgent(llm_client=visual_client).decide(
        teaching_content="导数是变化率",
        concept="导数定义",
        node_name="导数",
        language="zh-CN",
    )
    assert visual.visual_type == "none"

    memory_client = _client_with([{"summary": "用户已掌握导数定义"}])
    summary = await MemoryUpdateAgent(llm_client=memory_client).summarize(
        session_data={"state": "COMPLETED"},
        concepts_covered=["导数定义"],
        test_results=[],
    )
    assert summary == "用户已掌握导数定义"


@pytest.mark.asyncio
async def test_generate_v2_events_and_sse_parity() -> None:
    service = AIService(llm_client=_client_with(_pipeline_payloads()))
    spec = GraphGenSpec(interpretation="学会链式法则", language="zh-CN")
    events = [event async for event in service.generate_graph_v2_events(spec)]

    assert [e["type"] for e in events] == [
        "skeleton",
        "node_ready",
        "node_ready",
        "integration_done",
        "done",
    ]
    assert events[0]["data"]["edges"] == [{"from_node": "n1", "to_node": "n2"}]
    assert events[3]["data"]["revised_nodes"] == [
        {"node_id": "n2", "what": ["链式求导"]}
    ]

    sse_service = AIService(llm_client=_client_with(_pipeline_payloads()))
    frames = [
        frame async for frame in sse_service._graph.generate_v2_stream(spec)
    ]
    decoded = [
        json.loads(frame.removeprefix("data: ").strip()) for frame in frames
    ]
    assert all(f.startswith("data: ") and f.endswith("\n\n") for f in frames)
    assert _normalize_events(decoded) == _normalize_events(events)


def _normalize_events(items: list[dict]) -> list[dict]:
    ready = sorted(
        (e for e in items if e["type"] == "node_ready"),
        key=lambda e: e["data"]["node_id"],
    )
    others = [e for e in items if e["type"] != "node_ready"]
    return [*others, *ready]
