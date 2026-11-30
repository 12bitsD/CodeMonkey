from __future__ import annotations

import pytest
from nextloop.testing import InjectedCrash

from services.graph_generation.checkpoint_store import CheckpointStore
from services.graph_generation.orchestrator import GraphGenerationOrchestrator
from services.graph_generation.plan_repository import InMemoryPlanRepository
from tests.unit.test_agent_runtime_poc import FakeProvider, collect


pytestmark = pytest.mark.no_db


class CrashOnceProvider(FakeProvider):
    def __init__(self, session_suffix: str):
        self.session_suffix = session_suffix
        self.crashed = False
        self.calls = 0

    async def complete(self, request, *, attempt, cancel):
        if request.session_id.endswith(self.session_suffix):
            self.calls += 1
            if not self.crashed:
                self.crashed = True
                raise InjectedCrash(f"crash at {self.session_suffix}")
        return await super().complete(request, attempt=attempt, cancel=cancel)


def _orchestrator(tmp_path, provider, repository=None, checkpoints=None):
    return GraphGenerationOrchestrator(
        state_directory=tmp_path,
        provider=provider,
        plan_repository=repository or InMemoryPlanRepository(),
        checkpoint_store=checkpoints,
    )


@pytest.mark.asyncio
@pytest.mark.parametrize("stage", [":planner", ":node:n2", ":integration"])
async def test_model_stage_crash_recovers_full_event_history(tmp_path, stage):
    provider = CrashOnceProvider(stage)
    with pytest.raises(InjectedCrash):
        await collect(_orchestrator(tmp_path, provider))

    resumed = _orchestrator(tmp_path, provider)
    events = [event async for event in resumed.resume("Learn neural networks", "run-1")]

    assert [event["seq"] for event in events] == [1, 2, 3, 4, 5, 6]
    assert [event["type"] for event in events][0] == "skeleton"
    assert [event["type"] for event in events][-2:] == ["integration_done", "done"]
    assert provider.calls == 2


class CrashOncePlanRepository(InMemoryPlanRepository):
    def __init__(self):
        super().__init__()
        self.attempts = 0

    def create_once(self, *args):
        self.attempts += 1
        if self.attempts == 1:
            raise InjectedCrash("crash before plan commit")
        return super().create_once(*args)


@pytest.mark.asyncio
async def test_plan_commit_crash_only_emits_missing_done(tmp_path):
    repository = CrashOncePlanRepository()
    with pytest.raises(InjectedCrash):
        await collect(_orchestrator(tmp_path, FakeProvider(), repository))

    events = [
        event async for event in _orchestrator(tmp_path, FakeProvider(), repository).resume(
            "Learn neural networks", "run-1", after=5
        )
    ]

    assert [event["type"] for event in events] == ["done"]
    assert repository.attempts == 2
    assert repository.create_count == 1


class CrashOnceDeliveryStore(CheckpointStore):
    def __init__(self, path, *, after_insert: bool):
        super().__init__(path)
        self.after_insert = after_insert
        self.crashed = False

    def append_event_once(self, run_id, event_key, event_type, payload):
        if event_key == "node_ready:n2" and not self.crashed and not self.after_insert:
            self.crashed = True
            raise InjectedCrash("crash before event insert")
        event = super().append_event_once(run_id, event_key, event_type, payload)
        if event_key == "node_ready:n2" and not self.crashed:
            self.crashed = True
            raise InjectedCrash("crash after event insert")
        return event


@pytest.mark.asyncio
@pytest.mark.parametrize("after_insert", [False, True])
async def test_delivery_crash_replays_without_regenerating_node(tmp_path, after_insert):
    provider = CrashOnceProvider(":node:never")
    checkpoints = CrashOnceDeliveryStore(tmp_path / "checkpoints.db", after_insert=after_insert)
    with pytest.raises(InjectedCrash):
        await collect(_orchestrator(tmp_path, provider, checkpoints=checkpoints))

    events = [
        event async for event in _orchestrator(
            tmp_path, provider, checkpoints=checkpoints
        ).resume("Learn neural networks", "run-1")
    ]

    assert [event["seq"] for event in events] == [1, 2, 3, 4, 5, 6]
    assert provider.calls == 0


@pytest.mark.asyncio
async def test_real_process_kill_recovers_in_new_process(tmp_path):
    import subprocess
    import sys
    import textwrap
    import time
    import asyncio

    marker = tmp_path / "integration-started"
    child_code = textwrap.dedent(
        """
        import asyncio
        import sys
        from pathlib import Path
        from services.graph_generation.orchestrator import GraphGenerationOrchestrator
        from services.graph_generation.plan_repository import InMemoryPlanRepository
        from tests.unit.test_agent_runtime_poc import FakeProvider

        class BlockingProvider(FakeProvider):
            async def complete(self, request, *, attempt, cancel):
                if request.session_id.endswith(':integration'):
                    Path(sys.argv[2]).write_text('started', encoding='utf-8')
                    await asyncio.sleep(30)
                return await super().complete(request, attempt=attempt, cancel=cancel)

        async def main():
            orchestrator = GraphGenerationOrchestrator(Path(sys.argv[1]), BlockingProvider(), InMemoryPlanRepository())
            async for _event in orchestrator.generate('Learn neural networks', run_id='run-1'):
                pass
        asyncio.run(main())
        """
    )
    process = subprocess.Popen(
        [sys.executable, "-c", child_code, str(tmp_path), str(marker)],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    deadline = time.monotonic() + 15
    while not marker.exists() and time.monotonic() < deadline:
        await asyncio.sleep(0.05)
    assert marker.exists(), "child did not reach integration"
    process.kill()
    process.wait(timeout=10)

    events = [
        event async for event in _orchestrator(tmp_path, FakeProvider()).resume(
            "Learn neural networks", "run-1"
        )
    ]

    assert [event["seq"] for event in events] == [1, 2, 3, 4, 5, 6]
