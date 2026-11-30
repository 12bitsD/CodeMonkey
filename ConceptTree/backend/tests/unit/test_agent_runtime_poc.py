from __future__ import annotations

import json

import pytest

from services.graph_generation.orchestrator import GraphGenerationOrchestrator
from services.graph_generation.plan_repository import InMemoryPlanRepository


pytestmark = pytest.mark.no_db


class FakeProvider:
    async def complete(self, request, *, attempt, cancel):
        from nextloop.contracts import ModelResponse

        if request.session_id.endswith(":planner"):
            content = json.dumps({
                "targetNodeId": "n3",
                "nodes": [
                    {"id": "n1", "name": "Neuron"},
                    {"id": "n2", "name": "Layers"},
                    {"id": "n3", "name": "Backpropagation"},
                ],
                "edges": [],
            })
        elif ":node:" in request.session_id:
            content = json.dumps({
                "node_id": request.session_id.rsplit(":", 1)[-1],
                "why": "Why this node matters",
                "what": ["Concept"],
                "mastery": ["Can explain"],
                "prompt": "Go deeper",
                "resources": [],
            })
        else:
            content = json.dumps({"revised_nodes": []})
        return ModelResponse(content=content)


async def collect(orchestrator, goal="Learn neural networks", run_id="run-1"):
    return [event async for event in orchestrator.generate(goal, run_id=run_id)]


@pytest.mark.asyncio
async def test_three_node_pipeline_emits_business_events_and_creates_one_plan(tmp_path):
    repository = InMemoryPlanRepository()
    orchestrator = GraphGenerationOrchestrator(
        state_directory=tmp_path,
        provider=FakeProvider(),
        plan_repository=repository,
    )

    events = await collect(orchestrator)

    assert [event["type"] for event in events] == [
        "skeleton",
        "node_ready",
        "node_ready",
        "node_ready",
        "integration_done",
        "done",
    ]
    node_ids = [event["data"]["node_id"] for event in events[1:4]]
    assert len(node_ids) == 3
    assert set(node_ids) == {"n1", "n2", "n3"}
    assert events[-1]["data"]["plan_id"] == "plan-run-1"
    assert repository.create_count == 1


class FailingNodeProvider(FakeProvider):
    async def complete(self, request, *, attempt, cancel):
        if request.session_id.endswith(":node:n2"):
            raise RuntimeError("node failed")
        return await super().complete(request, attempt=attempt, cancel=cancel)


@pytest.mark.asyncio
async def test_node_failure_is_non_fatal_and_includes_node_id(tmp_path):
    orchestrator = GraphGenerationOrchestrator(
        state_directory=tmp_path,
        provider=FailingNodeProvider(),
        plan_repository=InMemoryPlanRepository(),
    )

    events = await collect(orchestrator)

    assert events[0]["type"] == "skeleton"
    assert [event["type"] for event in events[-2:]] == ["integration_done", "done"]
    assert sorted(event["type"] for event in events[1:-2]) == [
        "node_error", "node_ready", "node_ready",
    ]
    error = next(event for event in events if event["type"] == "node_error")
    assert error["data"]["node_id"] == "n2"
    assert "node failed" in error["data"]["message"]
    assert len([event for event in events if event["type"] == "node_ready"]) == 2


class CrashingProvider(FakeProvider):
    def __init__(self):
        self.integration_calls = 0

    async def complete(self, request, *, attempt, cancel):
        from nextloop.testing import InjectedCrash

        if request.session_id.endswith(":integration"):
            self.integration_calls += 1
            if self.integration_calls == 1:
                raise InjectedCrash("integration crashed before plan creation")
        return await super().complete(request, attempt=attempt, cancel=cancel)


@pytest.mark.asyncio
async def test_resume_skips_completed_nodes_without_duplicate_events_or_plan(tmp_path):
    from nextloop.testing import InjectedCrash

    repository = InMemoryPlanRepository()
    provider = CrashingProvider()
    with pytest.raises(InjectedCrash):
        await collect(GraphGenerationOrchestrator(
            state_directory=tmp_path,
            provider=provider,
            plan_repository=repository,
        ))

    resumed = GraphGenerationOrchestrator(
        state_directory=tmp_path,
        provider=provider,
        plan_repository=repository,
    )
    events = [event async for event in resumed.resume("Learn neural networks", "run-1", after=4)]

    assert [event["type"] for event in events] == ["integration_done", "done"]
    assert repository.create_count == 1
    replayed = [event async for event in resumed.resume("Learn neural networks", "run-1")]
    assert [event["seq"] for event in replayed] == [1, 2, 3, 4, 5, 6]
    assert repository.create_count == 1
    assert [event async for event in resumed.resume("Learn neural networks", "run-1", after=6)] == []
