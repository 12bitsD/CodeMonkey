from __future__ import annotations

import asyncio
import json
import hashlib
from pathlib import Path

from models import GeneratedNodeContent, IntegrationResult, SkeletonGraph, SkeletonNode
from services.agent_runtime.engine import AgentExecutionEngine, AgentExecutionRequest
from services.graph_generation.checkpoint_store import CheckpointStore
from services.graph_generation.plan_repository import InMemoryPlanRepository
from services.graph_generation.prompts import GraphPrompt, GraphPromptFactory
from services.graph_generation.workflow import validate_workflow


class GraphGenerationOrchestrator:
    def __init__(self, state_directory: Path, provider, plan_repository: InMemoryPlanRepository, checkpoint_store=None, event_store=None, artifact_store=None) -> None:
        self.state_directory = Path(state_directory)
        self.state_directory.mkdir(parents=True, exist_ok=True)
        self.provider = provider
        self.plan_repository = plan_repository
        self.event_store = event_store
        self.artifact_store = artifact_store
        self.workflow = validate_workflow()
        self.checkpoints = checkpoint_store or CheckpointStore(self.state_directory / "checkpoints.db")

    def prepare_run(self, run_id: str, user_id: str, *, create: bool) -> None:
        self.checkpoints.claim_run(run_id, user_id, create=create)

    def engine(self) -> AgentExecutionEngine:
        return AgentExecutionEngine(
            str(self.state_directory / "nextloop.db"),
            self.provider,
            event_store=self.event_store,
        )

    async def _execute(self, engine, run_id: str, stage: str, role: str, prompt: GraphPrompt, input_refs: dict | None = None):
        step_id = "node" if stage.startswith("node:") else stage
        step = self.workflow[step_id]
        if step.agent_role != role:
            raise ValueError(f"Workflow role mismatch for {step_id}: {role}")
        request = AgentExecutionRequest(
            session_id=f"graph:{run_id}:{stage}",
            operation_id=f"graph:{run_id}:{stage}",
            agent_role=role,
            input=prompt.user,
            system_prompt=prompt.system,
            temperature=prompt.params.get("temperature"),
            max_tokens=prompt.params.get("max_tokens"),
            model=prompt.params.get("model"),
            input_refs=input_refs or {},
        )
        claim = self.artifact_store.begin(request) if self.artifact_store is not None else None
        result = await engine.execute(request)
        if claim is not None:
            self.artifact_store.complete(claim, result.content)
        return result

    async def generate(
        self,
        goal: str,
        run_id: str | None = None,
        *,
        original_input: str | None = None,
        user_background: dict | None = None,
        learning_purpose: str = "apply",
        language: str = "en-US",
    ):
        run_id = run_id or "run-1"
        engine = self.engine()

        skeleton = self.checkpoints.get(run_id, "skeleton")
        if skeleton is None:
            try:
                prompt = GraphPromptFactory.planner(
                    interpretation=goal,
                    original_input=original_input or goal,
                    user_background=user_background,
                    learning_purpose=learning_purpose,
                    language=language,
                )
                result = await self._execute(
                    engine, run_id, "planner", "curriculum_architect", prompt,
                    input_refs={"kind": "learning_goal", "id": run_id, "version": 1},
                )
                parsed = SkeletonGraph(**json.loads(result.content))
                node_ids = {node.id for node in parsed.nodes}
                parsed.edges = [
                    edge for edge in parsed.edges
                    if edge.from_node in node_ids and edge.to_node in node_ids
                ]
                if parsed.targetNodeId not in node_ids and parsed.nodes:
                    parsed.targetNodeId = parsed.nodes[-1].id
                skeleton = parsed.model_dump()
                self.checkpoints.save(run_id, "skeleton", skeleton)
            except Exception as exc:
                event = self.checkpoints.append_event_once(
                    run_id,
                    "error:planner",
                    "error",
                    {"code": "PHASE1_FAILED", "message": str(exc)},
                )
                if event:
                    yield event
                return
        graph = SkeletonGraph(**skeleton)
        skeleton_version = hashlib.sha256(
            json.dumps(skeleton, ensure_ascii=False, sort_keys=True).encode("utf-8")
        ).hexdigest()
        event = self.checkpoints.append_event_once(
            run_id,
            "skeleton",
            "skeleton",
            {**skeleton, "total_nodes": len(graph.nodes)},
        )
        if event:
            yield event

        contents = {}
        semaphore = asyncio.Semaphore(8)

        async def generate_node(node: SkeletonNode) -> dict:
            stage = f"node:{node.id}"
            existing = self.checkpoints.get(run_id, stage)
            if existing is not None:
                return existing
            prompt = GraphPromptFactory.content(
                node=node,
                all_nodes=graph.nodes,
                edges=graph.edges,
                interpretation=goal,
                learning_purpose=learning_purpose,
                language=language,
            )
            async with semaphore:
                result = await self._execute(
                    engine, run_id, stage, "content_generator", prompt,
                    input_refs={"kind": "skeleton", "id": run_id, "version": skeleton_version},
                )
            payload = json.loads(result.content)
            payload["node_id"] = node.id
            content = GeneratedNodeContent(**payload).model_dump()
            self.checkpoints.save(run_id, stage, content)
            return content

        node_tasks = {
            asyncio.ensure_future(generate_node(node)): node.id
            for node in graph.nodes
            if self.checkpoints.get(run_id, f"node:{node.id}") is None
        }
        pending = set(node_tasks)
        while pending:
            done, pending = await asyncio.wait(pending, return_when=asyncio.FIRST_COMPLETED)
            for task in done:
                node_id = node_tasks[task]
                try:
                    content = task.result()
                except Exception as exc:
                    event = self.checkpoints.append_event_once(
                        run_id,
                        f"node_error:{node_id}",
                        "node_error",
                        {"node_id": node_id, "message": str(exc)},
                    )
                    if event:
                        yield event
                    continue
                contents[content["node_id"]] = content
                event = self.checkpoints.append_event_once(
                    run_id,
                    f"node_ready:{content['node_id']}",
                    "node_ready",
                    content,
                )
                if event:
                    yield event

        for node in graph.nodes:
            content = self.checkpoints.get(run_id, f"node:{node.id}")
            if content is not None:
                contents[content["node_id"]] = content
                event = self.checkpoints.append_event_once(
                    run_id,
                    f"node_ready:{content['node_id']}",
                    "node_ready",
                    content,
                )
                if event:
                    yield event

        integration = self.checkpoints.get(run_id, "integration")
        if integration is None:
            generated_contents = [
                GeneratedNodeContent(**contents[node.id])
                for node in graph.nodes
                if node.id in contents
            ]
            try:
                prompt = GraphPromptFactory.integration(
                    contents=generated_contents,
                    interpretation=goal,
                    language=language,
                )
                result = await self._execute(
                    engine, run_id, "integration", "integration_agent", prompt,
                    input_refs={
                        "kind": "node_contents",
                        "id": run_id,
                        "version": hashlib.sha256(
                            json.dumps(contents, ensure_ascii=False, sort_keys=True).encode("utf-8")
                        ).hexdigest(),
                    },
                )
                integration = IntegrationResult(**json.loads(result.content)).model_dump()
            except Exception:
                integration = IntegrationResult(revised_nodes=[]).model_dump()
            self.checkpoints.save(run_id, "integration", integration)
        event = self.checkpoints.append_event_once(run_id, "integration_done", "integration_done", integration)
        if event:
            yield event

        plan_data = {}
        if self.plan_repository is not None:
            plan_data["plan_id"] = self.plan_repository.create_once(
                run_id,
                goal,
                contents,
                integration,
            )
        event = self.checkpoints.append_event_once(run_id, "done", "done", plan_data)
        if event:
            yield event

    async def resume(
        self,
        goal: str,
        run_id: str,
        *,
        original_input: str | None = None,
        user_background: dict | None = None,
        learning_purpose: str = "apply",
        language: str = "en-US",
        after: int = 0,
    ):
        for event in self.checkpoints.events_after(run_id, after=after):
            yield event
        engine = self.engine()
        sessions = [
            f"graph:{run_id}:planner",
            f"graph:{run_id}:integration",
        ]
        skeleton = self.checkpoints.get(run_id, "skeleton")
        if skeleton:
            sessions.extend(
                f"graph:{run_id}:node:{node['id']}"
                for node in skeleton["nodes"]
            )
        for session_id in sessions:
            await engine.recover(session_id)
        async for event in self.generate(
            goal,
            run_id=run_id,
            original_input=original_input,
            user_background=user_background,
            learning_purpose=learning_purpose,
            language=language,
        ):
            yield event
