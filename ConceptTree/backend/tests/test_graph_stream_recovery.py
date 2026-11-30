from __future__ import annotations

import json

from services.ai_service import AIService
from services.graph_generation.facade import GraphGenerationFacade


def _events(response):
    return [
        json.loads(line.removeprefix("data: "))
        for line in response.text.splitlines()
        if line.startswith("data: ")
    ]


def test_graph_stream_includes_run_id_and_sequence(client, auth_headers_a, monkeypatch):
    class FakeService:
        graph_facade = None

        async def generate_graph_v2_stream(self, **_kwargs):
            yield 'data: {"type":"skeleton","data":{}}\n\n'
            yield 'data: {"type":"done","data":{}}\n\n'

    monkeypatch.setattr("routers.ai.get_ai_service", lambda: FakeService())
    response = client.post(
        "/api/ai/generate-graph-v2",
        headers={**auth_headers_a, "X-Run-ID": "run-1"},
        json={"input": "goal", "interpretation": "goal"},
    )

    assert response.status_code == 200, response.text
    assert response.headers["x-run-id"] == "run-1"
    events = _events(response)
    assert [event["seq"] for event in events] == [1, 2]
    assert all(event["run_id"] == "run-1" for event in events)


def test_graph_stream_replays_only_events_after_last_event_id(client, auth_headers_a, monkeypatch):
    class Orchestrator:
        def __init__(self):
            self.resumed = False

        async def generate(self, goal, run_id=None, **kwargs):
            yield {"type": "skeleton", "data": {}, "run_id": run_id, "seq": 1}
            yield {"type": "done", "data": {}, "run_id": run_id, "seq": 2}

        async def resume(self, goal, run_id, after=0, **kwargs):
            self.resumed = True
            async for event in self.generate(goal, run_id, **kwargs):
                yield event

        def prepare_run(self, run_id, user_id, *, create):
            return None

    orchestrator = Orchestrator()
    monkeypatch.setattr(
        "routers.ai.get_ai_service",
        lambda: AIService(graph_facade=GraphGenerationFacade(
            runtime="nextloop",
            nextloop_factory=lambda: orchestrator,
        )),
    )
    response = client.post(
        "/api/ai/generate-graph-v2",
        headers={**auth_headers_a, "X-Run-ID": "run-1", "Last-Event-ID": "1"},
        json={"input": "goal", "interpretation": "goal"},
    )

    assert response.status_code == 200, response.text
    assert orchestrator.resumed is True
    events = _events(response)
    assert [event["seq"] for event in events] == [2]


def test_legacy_stream_rejects_recovery_instead_of_duplicating_work(client, auth_headers_a, monkeypatch):
    class FakeService:
        graph_facade = None

        async def generate_graph_v2_stream(self, **_kwargs):
            yield 'data: {"type":"done","data":{}}\n\n'

    monkeypatch.setattr("routers.ai.get_ai_service", lambda: FakeService())
    response = client.post(
        "/api/ai/generate-graph-v2",
        headers={**auth_headers_a, "X-Run-ID": "run-1", "Last-Event-ID": "1"},
        json={"input": "goal", "interpretation": "goal"},
    )

    assert response.status_code == 409


def test_nextloop_run_is_scoped_to_owner(client, auth_headers_a, auth_headers_b, monkeypatch, tmp_path):
    from services.graph_generation.orchestrator import GraphGenerationOrchestrator
    from services.graph_generation.plan_repository import InMemoryPlanRepository
    from tests.unit.test_agent_runtime_poc import FakeProvider

    orchestrator = GraphGenerationOrchestrator(
        state_directory=tmp_path,
        provider=FakeProvider(),
        plan_repository=InMemoryPlanRepository(),
    )
    monkeypatch.setattr(
        "routers.ai.get_ai_service",
        lambda: AIService(graph_facade=GraphGenerationFacade(
            runtime="nextloop",
            nextloop_factory=lambda: orchestrator,
        )),
    )
    payload = {"input": "goal", "interpretation": "goal"}
    first = client.post(
        "/api/ai/generate-graph-v2",
        headers={**auth_headers_a, "X-Run-ID": "owned-run"},
        json=payload,
    )
    assert first.status_code == 200, first.text

    stolen = client.post(
        "/api/ai/generate-graph-v2",
        headers={**auth_headers_b, "X-Run-ID": "owned-run"},
        json=payload,
    )
    assert stolen.status_code == 403

    resumed_by_other = client.post(
        "/api/ai/generate-graph-v2",
        headers={**auth_headers_b, "X-Run-ID": "owned-run", "Last-Event-ID": "1"},
        json=payload,
    )
    assert resumed_by_other.status_code == 403

    missing = client.post(
        "/api/ai/generate-graph-v2",
        headers={**auth_headers_a, "X-Run-ID": "missing-run", "Last-Event-ID": "1"},
        json=payload,
    )
    assert missing.status_code == 404

    resumed = client.post(
        "/api/ai/generate-graph-v2",
        headers={**auth_headers_a, "X-Run-ID": "owned-run", "Last-Event-ID": "4"},
        json=payload,
    )
    assert resumed.status_code == 200, resumed.text
    assert [event["seq"] for event in _events(resumed)] == [5, 6]
