from __future__ import annotations

from dataclasses import replace

import pytest

from services.agent_runtime.artifact_store import ExecutionConflictError, PostgresArtifactStore
from services.agent_runtime.engine import AgentExecutionRequest


def _request(**changes):
    request = AgentExecutionRequest(
        session_id="graph:run-1:planner",
        operation_id="graph:run-1:planner",
        agent_role="curriculum_architect",
        input="goal",
        system_prompt="prompt",
        temperature=0.5,
        max_tokens=2000,
        input_refs={"kind": "learning_goal", "id": "run-1", "version": 1},
    )
    return replace(request, **changes)


def test_artifact_store_freezes_config_and_completes_idempotently(db):
    store = PostgresArtifactStore()
    request = _request()

    claim = store.begin(request)
    assert store.begin(request) == claim
    pending = store.get(request.operation_id)
    assert pending["status"] == "pending"
    assert pending["request_snapshot"]["temperature"] == 0.5
    assert pending["input_refs"]["version"] == 1

    store.complete(claim, '{"nodes":[]}')
    store.complete(claim, '{"nodes":[]}')

    completed = store.get(request.operation_id)
    assert completed["status"] == "complete"
    assert completed["response"] == '{"nodes":[]}'
    assert completed["completed_at"] is not None


def test_artifact_store_rejects_changed_input_config_and_stale_completion(db):
    store = PostgresArtifactStore()
    claim = store.begin(_request())

    with pytest.raises(ExecutionConflictError):
        store.begin(_request(input="changed goal"))
    with pytest.raises(ExecutionConflictError):
        store.begin(_request(temperature=0.9))

    with db.cursor() as cursor:
        cursor.execute(
            "UPDATE agent_artifacts SET config_hash='changed' WHERE operation_id=%s",
            (claim.operation_id,),
        )
    db.commit()
    with pytest.raises(ExecutionConflictError):
        store.complete(claim, "stale response")
