from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Optional

import typer

from models import (
    GeneratedNodeContent,
    IntegrationResult,
    ParseGoalResponse,
    RecommendNextResponse,
    SkeletonGraph,
)
from services.ai_graph_pipeline import GraphGenSpec, GraphGenerationPipeline
from services.ai_service import AIService

from .context import CliOptions, CommandContext
from .io import INPUT_OPTION, CliError, emit_json, read_json_input
from .plan_schemas import (
    ParseGoalInput,
    PlanGenerateInput,
    PlanGenerateOutput,
    PlanIntegrateInput,
    PlanNodeInput,
    RecommendNextInput,
    apply_revisions,
)
from .registry import CommandRegistry, CommandSpec
from .runner import (
    CliInvocation,
    classify_error,
    redacted_error,
    run_cli_command,
)

# bits:allow(BCS011): Typer 子命令注册表
plan_app = typer.Typer(help="Knowledge graph planning nodes and pipeline")


def _unwrap(result: Any) -> Any:
    if result.success:
        return result.data
    error = result.error
    raise CliError(
        error.code if error else "AI_SERVICE_ERROR",
        error.message if error else "AI service failed",
    )


def _spec_of(data: PlanGenerateInput | PlanNodeInput) -> GraphGenSpec:
    return GraphGenSpec(
        interpretation=data.interpretation,
        original_input=data.original_input,
        user_background=data.user_background,
        learning_purpose=data.learning_purpose,
        language=data.language,
    )


def _pipeline(ctx: CommandContext) -> GraphGenerationPipeline:
    return AIService(llm_client=ctx.llm_client)._graph


async def _parse_goal(data: ParseGoalInput, ctx: CommandContext) -> Any:
    service = AIService(llm_client=ctx.llm_client)
    result = await service.parse_goal(
        data.input, user_background=data.user_background, language=data.language
    )
    return _unwrap(result)


async def _plan_skeleton(data: PlanGenerateInput, ctx: CommandContext) -> Any:
    return await _pipeline(ctx).build_skeleton(_spec_of(data))


async def _plan_node(data: PlanNodeInput, ctx: CommandContext) -> Any:
    return await _pipeline(ctx).generate_node_content(
        _spec_of(data), node_id=data.node_id, skeleton=data.skeleton
    )


async def _plan_integrate(data: PlanIntegrateInput, ctx: CommandContext) -> Any:
    return await _pipeline(ctx).integrate_contents(
        contents=data.contents,
        learning_goal=data.learning_goal,
        language=data.language,
    )


async def _recommend_next(data: RecommendNextInput, ctx: CommandContext) -> Any:
    service = AIService(llm_client=ctx.llm_client)
    result = await service.recommend_next(
        graph=data.graph,
        user_profile=data.user_profile,
        learning_history=data.learning_history,
        learning_goal=data.learning_goal,
        language=data.language,
    )
    return _unwrap(result)


@dataclass
class _GenerateAccumulator:
    skeleton: Optional[SkeletonGraph] = None
    nodes: list[GeneratedNodeContent] = field(default_factory=list)
    integration: IntegrationResult = field(default_factory=IntegrationResult)
    errors: list[dict] = field(default_factory=list)

    def add(self, event: dict) -> None:
        kind = event["type"]
        if kind == "skeleton":
            raw = {k: v for k, v in event["data"].items() if k != "total_nodes"}
            self.skeleton = SkeletonGraph(**raw)
        elif kind == "node_ready":
            self.nodes.append(GeneratedNodeContent(**event["data"]))
        elif kind == "integration_done":
            self.integration = IntegrationResult(**event["data"])
        elif kind == "node_error":
            self.errors.append(event["data"])
        elif kind == "error":
            raise CliError(event["data"]["code"], event["data"]["message"])

    def build(self) -> PlanGenerateOutput:
        if self.skeleton is None:
            raise CliError("PHASE1_FAILED", "pipeline produced no skeleton")
        revised = apply_revisions(self.nodes, self.integration.revised_nodes)
        return PlanGenerateOutput(
            skeleton=self.skeleton,
            nodes=revised,
            integration=self.integration,
            errors=self.errors,
        )


async def _collect_generate(
    service: AIService, spec: GraphGenSpec
) -> PlanGenerateOutput:
    accumulated = _GenerateAccumulator()
    async for event in service.generate_graph_v2_events(spec):
        accumulated.add(event)
    return accumulated.build()


def _graph_render_payload(
    data: PlanGenerateInput, output: PlanGenerateOutput
) -> dict:
    content_by_id = {node.node_id: node for node in output.nodes}
    nodes = []
    for skeleton_node in output.skeleton.nodes:
        content = content_by_id.get(skeleton_node.id)
        nodes.append(
            {
                **skeleton_node.model_dump(),
                "isTarget": skeleton_node.id == output.skeleton.targetNodeId,
                "status": "unlearned",
                "why": content.why if content else "",
                "what": content.what if content else [],
            }
        )
    return {
        "title": data.original_input or data.interpretation,
        "targetNodeId": output.skeleton.targetNodeId,
        "nodes": nodes,
        "edges": [edge.model_dump() for edge in output.skeleton.edges],
    }


async def _render_generated_plan(
    data: PlanGenerateInput, output: PlanGenerateOutput, ctx: CommandContext
) -> dict[str, str]:
    from pathlib import Path

    from concepttree.render.renderer import render_artifact

    paths = await render_artifact(
        "graph",
        _graph_render_payload(data, output),
        ctx.output_dir or Path.cwd(),
        language=data.language,
    )
    ctx.artifacts.update(paths)
    return paths


async def _plan_generate(data: PlanGenerateInput, ctx: CommandContext) -> Any:
    service = AIService(llm_client=ctx.llm_client)
    output = await _collect_generate(service, _spec_of(data))
    if ctx.render:
        await _render_generated_plan(data, output, ctx)
    return output


def command_specs() -> list[CommandSpec]:
    return [
        CommandSpec(
            "parse-goal",
            "Parse a raw learning goal into structured metadata",
            ParseGoalInput,
            ParseGoalResponse,
            _parse_goal,
        ),
        CommandSpec(
            "plan skeleton",
            "Phase 1: generate a knowledge graph DAG skeleton",
            PlanGenerateInput,
            SkeletonGraph,
            _plan_skeleton,
        ),
        CommandSpec(
            "plan node",
            "Phase 2: generate learning content for one node",
            PlanNodeInput,
            GeneratedNodeContent,
            _plan_node,
        ),
        CommandSpec(
            "plan integrate",
            "Phase 3: deduplicate topics across nodes",
            PlanIntegrateInput,
            IntegrationResult,
            _plan_integrate,
        ),
        CommandSpec(
            "plan generate",
            "Run the full 3-phase graph generation pipeline",
            PlanGenerateInput,
            PlanGenerateOutput,
            _plan_generate,
        ),
        CommandSpec(
            "recommend-next",
            "Recommend the next node to study",
            RecommendNextInput,
            RecommendNextResponse,
            _recommend_next,
        ),
    ]


def command_registry() -> CommandRegistry:
    return CommandRegistry(command_specs())


def _run_named(
    name: str, input_raw: Optional[str], options: CliOptions
) -> None:
    run_cli_command(
        CliInvocation(command_registry().get(name), input_raw, options)
    )


@plan_app.command("skeleton")
def skeleton_cmd(
    typer_ctx: typer.Context,
    input_raw: Optional[str] = typer.Option(None, INPUT_OPTION),
) -> None:
    _run_named("plan skeleton", input_raw, typer_ctx.obj)


@plan_app.command("node")
def node_cmd(
    typer_ctx: typer.Context,
    input_raw: Optional[str] = typer.Option(None, INPUT_OPTION),
) -> None:
    _run_named("plan node", input_raw, typer_ctx.obj)


@plan_app.command("integrate")
def integrate_cmd(
    typer_ctx: typer.Context,
    input_raw: Optional[str] = typer.Option(None, INPUT_OPTION),
) -> None:
    _run_named("plan integrate", input_raw, typer_ctx.obj)


@plan_app.command("generate")
def generate_cmd(
    typer_ctx: typer.Context,
    input_raw: Optional[str] = typer.Option(None, INPUT_OPTION),
    stream: bool = typer.Option(False, "--stream", help="Emit NDJSON events"),
    render: bool = typer.Option(False, "--render", help="Also render PNG/HTML"),
    out_dir: Optional[str] = typer.Option(None, "--out-dir"),
) -> None:
    if not stream:
        run_cli_command(
            CliInvocation(
                command_registry().get("plan generate"),
                input_raw,
                typer_ctx.obj,
                render=render,
                out_dir=out_dir,
            )
        )
        return
    _stream_generate(input_raw, typer_ctx.obj, render=render, out_dir=out_dir)


def _stream_error(code: str, message: str) -> None:
    emit_json({"type": "error", "data": {"code": code, "message": message}})
    raise typer.Exit(code=1)


def _redacted_stream_event(ctx: CommandContext, event: dict) -> dict:
    data = event.get("data", {})
    if event["type"] not in {"error", "node_error"} or "message" not in data:
        return event
    message = redacted_error(ctx, data["message"])
    return {**event, "data": {**data, "message": message}}


def _stream_generate(
    input_raw: Optional[str],
    options: CliOptions,
    *,
    render: bool = False,
    out_dir: Optional[str] = None,
) -> None:
    import asyncio

    ctx: Optional[CommandContext] = None

    async def _run(payload: PlanGenerateInput, ctx: CommandContext) -> None:
        service = AIService(llm_client=ctx.llm_client)
        accumulated = _GenerateAccumulator()
        async for raw_event in service.generate_graph_v2_events(
            _spec_of(payload)
        ):
            event = _redacted_stream_event(ctx, raw_event)
            if event["type"] == "done":
                continue
            emit_json(event)
            if event["type"] == "error":
                raise typer.Exit(code=1)
            accumulated.add(event)
        output = accumulated.build()
        if ctx.render:
            paths = await _render_generated_plan(payload, output, ctx)
            emit_json({"type": "artifacts", "data": paths})
        emit_json({"type": "done"})

    try:
        inv = CliInvocation(
            command_registry().get("plan generate"),
            input_raw,
            options,
            render=render,
            out_dir=out_dir,
        )
        ctx = inv.build_context()
        payload = PlanGenerateInput(**read_json_input(input_raw))
        asyncio.run(_run(payload, ctx))
    except typer.Exit:
        raise
    except Exception as error:  # bits:allow(BCS013): CLI 最外层 NDJSON 错误契约
        _stream_error(*classify_error(ctx, error))
