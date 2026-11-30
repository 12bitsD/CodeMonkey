from __future__ import annotations

from pathlib import Path

from config import settings
from services.agent_runtime.engine import AgentExecutionEngine, AgentExecutionRequest
from services.agent_runtime.artifact_store import PostgresArtifactStore
from services.agent_runtime.model_provider import UnifiedModelProvider
from services.agent_runtime.postgres_store import PostgresEventStore
from services.llm import get_llm_client


async def execute_nextloop_agent(request: AgentExecutionRequest) -> str:
    engine = AgentExecutionEngine(
        str(Path(settings.GRAPH_RUNTIME_STATE_DIR) / "deep-learn.db"),
        UnifiedModelProvider(get_llm_client()),
        event_store=PostgresEventStore(),
    )
    artifact_store = PostgresArtifactStore()
    claim = artifact_store.begin(request)
    result = await engine.execute(request)
    artifact_store.complete(claim, result.content)
    return result.content
