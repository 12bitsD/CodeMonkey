"""Single-shot and multi-agent knowledge graph generation pipeline."""

from __future__ import annotations

import asyncio
from dataclasses import dataclass
import json
import logging
from typing import Any, AsyncGenerator, Optional

from models import (
    GeneratedNodeContent,
    GenerateGraphAIResult,
    GenerateGraphResponse,
    IntegrationResult,
    SkeletonGraph,
    SkeletonNode,
)
from services.ai_prompts import (
    EN_US,
    _ai_failure,
    _format_background,
    _repair_generated_graph,
    _sse,
    _VALIDATION_ERRORS,
)
from services.fallback_graph import build_fallback_graph
from services.llm import LLMServiceError
from utils.errors import ErrorCode

logger = logging.getLogger(__name__)

_PHASE2_CONCURRENCY = 8


@dataclass(frozen=True)
class GraphGenSpec:
    """Immutable inputs shared across graph-generation phases."""

    interpretation: str
    original_input: str = ""
    user_background: Optional[dict] = None
    learning_purpose: str = "apply"
    language: str = EN_US


class GraphGenerationPipeline:
    """Coordinates skeleton, parallel node content, and integration phases."""

    def __init__(self, service: Any) -> None:
        self._service = service

    async def generate_graph(self, spec: GraphGenSpec) -> GenerateGraphAIResult:
        try:
            result = await self._service._configured_chat_json(
                "generate_graph",
                spec.interpretation,
                language=spec.language,
                default_temp=0.7,
                default_tokens=4096,
                max_retries=1,
                original_input=spec.original_input,
                background=_format_background(spec.user_background),
                learning_purpose=spec.learning_purpose,
            )
            parsed = _repair_generated_graph(GenerateGraphResponse(**result))
            return GenerateGraphAIResult(success=True, data=parsed)
        except LLMServiceError as error:
            logger.warning(
                "generate_graph LLM failed, using fallback graph: %s", error
            )
            fallback = build_fallback_graph(
                spec.interpretation,
                learning_purpose=spec.learning_purpose,
                language=spec.language,
            )
            return GenerateGraphAIResult(success=True, data=fallback)
        except Exception as error:
            return _ai_failure(GenerateGraphAIResult, "generate graph", error)

    async def _run_phase1(self, spec: GraphGenSpec) -> SkeletonGraph:
        """Phase 1: Curriculum Architect returns graph skeleton."""
        result = await self._service._configured_chat_json(
            "curriculum_architect",
            spec.interpretation,
            language=spec.language,
            default_temp=0.5,
            default_tokens=2000,
            original_input=spec.original_input,
            background=_format_background(spec.user_background),
            learning_purpose=spec.learning_purpose,
        )
        skeleton = SkeletonGraph(**result)
        node_ids = {node.id for node in skeleton.nodes}
        skeleton.edges = [
            edge
            for edge in skeleton.edges
            if edge.from_node in node_ids and edge.to_node in node_ids
        ]
        if skeleton.targetNodeId not in node_ids and skeleton.nodes:
            skeleton.targetNodeId = skeleton.nodes[-1].id
        return skeleton

    async def _run_phase2_node(
        self,
        spec: GraphGenSpec,
        *,
        node: SkeletonNode,
        skeleton: SkeletonGraph,
        semaphore: asyncio.Semaphore,
    ) -> GeneratedNodeContent:
        """Phase 2: Content Generator creates content for one node."""
        all_nodes = skeleton.nodes
        neighbor_names = ", ".join(n.name for n in all_nodes if n.id != node.id)
        prerequisite_ids = {
            e.from_node for e in skeleton.edges if e.to_node == node.id
        }
        prerequisite_names = (
            ", ".join(n.name for n in all_nodes if n.id in prerequisite_ids)
            or "无"
        )
        node_label = f"{node.id}: {node.name}（领域：{node.domain or '通用'}）"
        async with semaphore:
            result = await self._service._configured_chat_json(
                "content_generator",
                node_label,
                language=spec.language,
                default_temp=0.7,
                default_tokens=1500,
                learning_goal=spec.interpretation,
                learning_purpose=spec.learning_purpose,
                neighbor_names=neighbor_names,
                prerequisite_names=prerequisite_names,
            )
        result["node_id"] = node.id
        return GeneratedNodeContent(**result)

    async def _run_phase3(
        self,
        *,
        contents: list[GeneratedNodeContent],
        learning_goal: str,
        language: str = EN_US,
    ) -> IntegrationResult:
        """Phase 3: Integration Agent deduplicates what lists across nodes."""
        nodes_payload = json.dumps(
            [
                {"node_id": c.node_id, "name_hint": c.node_id, "what": c.what}
                for c in contents
            ],
            ensure_ascii=False,
        )
        try:
            result = await self._service._configured_chat_json(
                "integration_agent",
                nodes_payload,
                language=language,
                default_temp=0.2,
                default_tokens=3000,
                learning_goal=learning_goal,
            )
            return IntegrationResult(**result)
        except _VALIDATION_ERRORS:
            return IntegrationResult(revised_nodes=[])

    async def _stream_phase2_nodes(
        self, spec: GraphGenSpec, *, skeleton: SkeletonGraph
    ) -> AsyncGenerator[Any, None]:
        semaphore = asyncio.Semaphore(_PHASE2_CONCURRENCY)
        pending = {
            asyncio.ensure_future(
                self._run_phase2_node(
                    spec, node=node, skeleton=skeleton, semaphore=semaphore
                )
            )
            for node in skeleton.nodes
        }
        while pending:
            done, pending = await asyncio.wait(
                pending, return_when=asyncio.FIRST_COMPLETED
            )
            for fut in done:
                yield fut

    async def _collect_phase2_events(
        self, spec: GraphGenSpec, skeleton: SkeletonGraph
    ) -> AsyncGenerator[tuple[str, Any], None]:
        async for fut in self._stream_phase2_nodes(spec, skeleton=skeleton):
            try:
                content = fut.result()
                yield "node_ready", content
                await asyncio.sleep(0)
            except _VALIDATION_ERRORS as error:
                yield "node_error", {"message": str(error)}

    async def build_skeleton(self, spec: GraphGenSpec) -> SkeletonGraph:
        """Public Phase 1 capability: produce a validated DAG skeleton."""
        return await self._run_phase1(spec)

    async def generate_node_content(
        self, spec: GraphGenSpec, *, node_id: str, skeleton: SkeletonGraph
    ) -> GeneratedNodeContent:
        """Public Phase 2 capability: generate content for one skeleton node."""
        node = next((n for n in skeleton.nodes if n.id == node_id), None)
        if node is None:
            raise ValueError(f"node '{node_id}' not found in skeleton")
        return await self._run_phase2_node(
            spec,
            node=node,
            skeleton=skeleton,
            semaphore=asyncio.Semaphore(1),
        )

    async def integrate_contents(
        self,
        *,
        contents: list[GeneratedNodeContent],
        learning_goal: str,
        language: str = EN_US,
    ) -> IntegrationResult:
        """Public Phase 3 capability: deduplicate what lists across nodes."""
        return await self._run_phase3(
            contents=contents, learning_goal=learning_goal, language=language
        )

    async def generate_v2_events(
        self, spec: GraphGenSpec
    ) -> AsyncGenerator[dict, None]:
        """Multi-agent graph generation yielding structured event dicts."""
        try:
            skeleton = await self._run_phase1(spec)
        except _VALIDATION_ERRORS as error:
            yield {
                "type": "error",
                "data": {
                    "code": ErrorCode.PHASE1_FAILED,
                    "message": str(error),
                },
            }
            return

        yield {
            "type": "skeleton",
            "data": {
                "nodes": [n.model_dump() for n in skeleton.nodes],
                "edges": [e.model_dump() for e in skeleton.edges],
                "targetNodeId": skeleton.targetNodeId,
                "total_nodes": len(skeleton.nodes),
            },
        }
        await asyncio.sleep(0)

        completed: list[GeneratedNodeContent] = []
        async for event_type, data in self._collect_phase2_events(
            spec, skeleton
        ):
            if event_type == "node_ready":
                completed.append(data)
                yield {"type": "node_ready", "data": data.model_dump()}
            else:
                yield {"type": "node_error", "data": data}

        integration = await self._run_phase3(
            contents=completed,
            learning_goal=spec.interpretation,
            language=spec.language,
        )
        yield {"type": "integration_done", "data": integration.model_dump()}
        await asyncio.sleep(0)
        yield {"type": "done"}

    async def generate_v2_stream(
        self, spec: GraphGenSpec
    ) -> AsyncGenerator[str, None]:
        """Multi-agent graph generation, yielding SSE-formatted strings."""
        async for event in self.generate_v2_events(spec):
            yield _sse(event)
