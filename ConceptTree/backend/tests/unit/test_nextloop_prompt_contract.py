from __future__ import annotations

import json

import pytest

from services.graph_generation.orchestrator import GraphGenerationOrchestrator
from services.graph_generation.plan_repository import InMemoryPlanRepository


pytestmark = pytest.mark.no_db


class StructuredFakeProvider:
    def __init__(self):
        self.system_prompts = []

    async def complete(self, request, *, attempt, cancel):
        from nextloop.contracts import ModelResponse

        self.system_prompts.append(request.messages[0].content)
        if request.session_id.endswith(":planner"):
            content = json.dumps({
                "targetNodeId": "n1",
                "nodes": [{"id": "n1", "name": "Node", "domain": "Theory"}],
                "edges": [],
            })
        elif ":node:" in request.session_id:
            content = json.dumps({
                "node_id": "n1",
                "why": "Why this matters",
                "what": ["Concept"],
                "mastery": ["Can explain"],
                "prompt": "Go deeper",
                "resources": [],
            })
        else:
            content = json.dumps({"revised_nodes": []})
        return ModelResponse(content=content)


@pytest.mark.asyncio
async def test_nextloop_path_reuses_prompts_and_preserves_business_output_schema(tmp_path):
    provider = StructuredFakeProvider()
    orchestrator = GraphGenerationOrchestrator(
        state_directory=tmp_path,
        provider=provider,
        plan_repository=InMemoryPlanRepository(),
    )

    events = [event async for event in orchestrator.generate("goal", run_id="run-1")]

    node = next(event for event in events if event["type"] == "node_ready")
    assert set(node["data"]) == {"node_id", "why", "what", "mastery", "prompt", "resources"}
    assert next(event for event in events if event["type"] == "integration_done")["data"] == {
        "revised_nodes": []
    }
    assert any("curriculum architect" in prompt.lower() for prompt in provider.system_prompts)
    assert any("learning content designer" in prompt.lower() for prompt in provider.system_prompts)
