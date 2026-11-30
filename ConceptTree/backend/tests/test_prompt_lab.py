from __future__ import annotations

import pytest

from services.agent_runtime.artifact_store import ArtifactClaim
from services.prompt_lab import PromptLabRunRequest, PromptLabService


class FakeArtifactStore:
    def __init__(self):
        self.requests = []
        self.completed = []

    def begin(self, request):
        self.requests.append(request)
        return ArtifactClaim(request.operation_id, "input", "config")

    def complete(self, claim, response):
        self.completed.append((claim, response))


@pytest.mark.asyncio
@pytest.mark.no_db
async def test_prompt_lab_records_exact_prompt_config_and_output_without_learning_writes():
    store = FakeArtifactStore()
    requests = []

    async def executor(request):
        requests.append(request)
        return '{"revised_nodes":[]}'

    service = PromptLabService(artifact_store=store, executor=executor)
    result = await service.run(PromptLabRunRequest(
        config_name="integration_agent",
        user_input='[{"node_id":"n1","what":["A"]}]',
        variables={"learning_goal": "Goal"},
        operation_id="case-1",
    ))

    assert result["operationId"] == "prompt-lab:case-1"
    assert result["jsonOutput"] == {"revised_nodes": []}
    assert "Goal" in result["systemPrompt"]
    assert store.requests[0].input_refs["kind"] == "prompt_lab"
    assert store.completed[0][1] == '{"revised_nodes":[]}'
    assert requests[0].agent_role == "integration_agent"


def test_prompt_lab_route_requires_elevated_admin(client, auth_headers_a):
    response = client.post(
        "/api/admin/prompt-lab/run",
        headers=auth_headers_a,
        json={"config_name": "integration_agent", "user_input": "[]"},
    )

    assert response.status_code == 401


def test_prompt_lab_route_returns_admin_result(client, auth_headers_a, monkeypatch):
    async def fake_run(self, request):
        return {"operationId": "prompt-lab:case-1", "output": '{"revised_nodes":[]}'}

    monkeypatch.setattr(PromptLabService, "run", fake_run)
    from main import app
    from services.admin.access import require_admin

    app.dependency_overrides[require_admin] = lambda: "u_a"
    try:
        response = client.post(
            "/api/admin/prompt-lab/run",
            headers=auth_headers_a,
            json={"config_name": "integration_agent", "user_input": "[]"},
        )
    finally:
        app.dependency_overrides.pop(require_admin, None)

    assert response.status_code == 200, response.text
    assert response.json()["data"]["operationId"] == "prompt-lab:case-1"
