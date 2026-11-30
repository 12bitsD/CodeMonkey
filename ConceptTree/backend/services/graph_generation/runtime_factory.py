from __future__ import annotations

from pathlib import Path

from config import settings
from services.agent_runtime.model_provider import UnifiedModelProvider
from services.agent_runtime.artifact_store import PostgresArtifactStore
from services.agent_runtime.postgres_store import PostgresEventStore
from services.graph_generation.orchestrator import GraphGenerationOrchestrator
from services.graph_generation.postgres_checkpoint_store import PostgresCheckpointStore
from services.llm import get_llm_client


def create_nextloop_orchestrator() -> GraphGenerationOrchestrator:
    return GraphGenerationOrchestrator(
        state_directory=Path(settings.GRAPH_RUNTIME_STATE_DIR),
        provider=UnifiedModelProvider(get_llm_client()),
        plan_repository=None,
        checkpoint_store=PostgresCheckpointStore(),
        event_store=PostgresEventStore(),
        artifact_store=PostgresArtifactStore(),
    )
