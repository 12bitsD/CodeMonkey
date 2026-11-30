from __future__ import annotations

import json

import pytest

from services.graph_generation.facade import GraphGenerationFacade


pytestmark = pytest.mark.no_db


class FakeOrchestrator:
    def __init__(self):
        self.run_id = None
        self.kwargs = None

    async def generate(self, goal, run_id=None, **kwargs):
        self.run_id = run_id
        self.kwargs = kwargs
        yield {"type": "skeleton", "data": {"total_nodes": 1}}
        yield {"type": "done", "data": {}}


@pytest.mark.asyncio
async def test_facade_defaults_to_legacy_stream():
    async def legacy():
        yield "legacy-event"

    facade = GraphGenerationFacade(runtime="legacy")
    events = [event async for event in facade.generate_graph_v2_stream(
        legacy_generate=legacy,
        goal="goal",
        run_id="run-1",
    )]

    assert events == ["legacy-event"]


@pytest.mark.asyncio
async def test_facade_emits_nextloop_events_as_sse_when_enabled():
    orchestrator = FakeOrchestrator()
    facade = GraphGenerationFacade(
        runtime="nextloop",
        nextloop_factory=lambda: orchestrator,
    )
    events = [event async for event in facade.generate_graph_v2_stream(
        legacy_generate=None,
        goal="goal",
        run_id="run-1",
        original_input="original goal",
        user_background={"level": "beginner"},
        learning_purpose="master",
        language="zh-CN",
    )]

    assert orchestrator.run_id == "run-1"
    assert orchestrator.kwargs == {
        "original_input": "original goal",
        "user_background": {"level": "beginner"},
        "learning_purpose": "master",
        "language": "zh-CN",
    }
    assert [json.loads(event.removeprefix("data: ").strip())["type"] for event in events] == [
        "skeleton",
        "done",
    ]


@pytest.mark.asyncio
async def test_ai_service_preserves_legacy_stream_without_facade():
    from services.ai_service import AIService

    service = AIService()

    class FakeGraphPipeline:
        async def generate_v2_stream(self, _spec):
            yield "legacy-sse"

    service._graph_pipeline = FakeGraphPipeline()
    events = [event async for event in service.generate_graph_v2_stream(
        interpretation="goal",
        original_input="input",
        user_background=None,
        learning_purpose="apply",
    )]

    assert events == ["legacy-sse"]


def test_nextloop_factory_uses_postgres_for_execution_and_checkpoints(tmp_path):
    from services.agent_runtime.postgres_store import PostgresEventStore
    from services.graph_generation.postgres_checkpoint_store import PostgresCheckpointStore
    from services.graph_generation.runtime_factory import create_nextloop_orchestrator

    orchestrator = create_nextloop_orchestrator()

    assert isinstance(orchestrator.event_store, PostgresEventStore)
    assert isinstance(orchestrator.checkpoints, PostgresCheckpointStore)
