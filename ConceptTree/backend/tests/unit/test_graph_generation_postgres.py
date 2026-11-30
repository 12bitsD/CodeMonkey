from __future__ import annotations

import pytest
from nextloop.testing import InjectedCrash

from services.graph_generation.orchestrator import GraphGenerationOrchestrator
from services.graph_generation.plan_repository import InMemoryPlanRepository
from services.graph_generation.postgres_checkpoint_store import PostgresCheckpointStore
from tests.unit.test_agent_runtime_poc import CrashingProvider, FakeProvider


@pytest.fixture(autouse=True)
def clear_graph_generation_state(db):
    with db.cursor() as cursor:
        cursor.execute(
            "TRUNCATE TABLE graph_generation_runs, graph_generation_checkpoints, graph_generation_events"
        )
    db.commit()


@pytest.mark.asyncio
async def test_postgres_checkpoint_emits_stable_sequential_event_ids(db, tmp_path):
    orchestrator = GraphGenerationOrchestrator(
        state_directory=tmp_path,
        provider=FakeProvider(),
        plan_repository=InMemoryPlanRepository(),
        checkpoint_store=PostgresCheckpointStore(),
    )

    events = [event async for event in orchestrator.generate("goal", run_id="run-1")]

    assert [event["seq"] for event in events] == [1, 2, 3, 4, 5, 6]
    assert all(event["run_id"] == "run-1" for event in events)
    replayed = orchestrator.checkpoints.events_after("run-1", after=3)
    assert [event["seq"] for event in replayed] == [4, 5, 6]


@pytest.mark.asyncio
async def test_postgres_checkpoint_recovers_without_duplicate_events_or_plan(db, tmp_path):
    provider = CrashingProvider()
    repository = InMemoryPlanRepository()
    with pytest.raises(InjectedCrash):
        await _collect(GraphGenerationOrchestrator(
            state_directory=tmp_path,
            provider=provider,
            plan_repository=repository,
            checkpoint_store=PostgresCheckpointStore(),
        ))

    resumed = GraphGenerationOrchestrator(
        state_directory=tmp_path,
        provider=provider,
        plan_repository=repository,
        checkpoint_store=PostgresCheckpointStore(),
    )
    events = [event async for event in resumed.resume("goal", "run-1", after=4)]

    assert [event["type"] for event in events] == ["integration_done", "done"]
    assert repository.create_count == 1
    assert [event async for event in resumed.resume("goal", "run-1", after=6)] == []


async def _collect(orchestrator):
    return [event async for event in orchestrator.generate("goal", run_id="run-1")]
