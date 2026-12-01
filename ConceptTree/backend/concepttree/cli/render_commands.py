from __future__ import annotations

from pathlib import Path
from typing import Any, Literal, Optional

import typer

from concepttree.render.renderer import DEFAULT_RENDER_FORMAT, render_artifact

from .context import CommandContext
from .io import INPUT_OPTION
from .plan_schemas import LanguageCode
from .registry import CommandRegistry, CommandSpec
from .runner import run_cli_command
from pydantic import BaseModel, Field

# bits:allow(BCS011): Typer 子命令注册表
render_app = typer.Typer(help="Render flow JSON artifacts to PNG and HTML")

OUT_DIR_OPTION = "--out-dir"
FORMAT_OPTION = "--format"
RenderFormat = Literal["png", "html", "both"]


class RenderGraphInput(BaseModel):
    title: str = ""
    targetNodeId: Optional[str] = None
    nodes: list[dict] = Field(min_length=1)
    edges: list[dict] = Field(default_factory=list)
    recommendedNodeId: Optional[str] = None
    language: LanguageCode = "zh-CN"
    format: RenderFormat = DEFAULT_RENDER_FORMAT


class RenderDiagramInput(BaseModel):
    version: int = 1
    title: str
    layout: str
    nodes: list[dict]
    edges: list[dict]
    language: LanguageCode = "zh-CN"
    format: RenderFormat = DEFAULT_RENDER_FORMAT


class RenderNoteInput(BaseModel):
    title: str
    markdown: str = ""
    content: str = ""
    language: LanguageCode = "zh-CN"
    format: RenderFormat = DEFAULT_RENDER_FORMAT


class RenderedArtifactOutput(BaseModel):
    kind: str
    png: Optional[str] = None
    html: Optional[str] = None


def _strip_language(data: BaseModel) -> dict[str, Any]:
    return {
        k: v
        for k, v in data.model_dump(mode="json").items()
        if k not in {"language", "format"}
    }


async def _render_into_context(
    kind: str, data: BaseModel, ctx: CommandContext
) -> RenderedArtifactOutput:
    out_dir = ctx.output_dir or Path.cwd()
    language = getattr(data, "language", "zh-CN")
    render_format = getattr(data, "format", DEFAULT_RENDER_FORMAT)
    paths = await render_artifact(
        kind,
        _strip_language(data),
        out_dir,
        language=language,
        format=render_format,
    )
    ctx.artifacts.update(paths)
    return RenderedArtifactOutput(kind=kind, **paths)


async def _render_graph(data: RenderGraphInput, ctx: CommandContext) -> Any:
    return await _render_into_context("graph", data, ctx)


async def _render_diagram(data: RenderDiagramInput, ctx: CommandContext) -> Any:
    return await _render_into_context("diagram", data, ctx)


async def _render_note(data: RenderNoteInput, ctx: CommandContext) -> Any:
    return await _render_into_context("note", data, ctx)


def command_specs() -> list[CommandSpec]:
    return [
        CommandSpec(
            "render graph",
            "Render a learning graph JSON to PNG and HTML",
            RenderGraphInput,
            RenderedArtifactOutput,
            _render_graph,
            requires_llm=False,
        ),
        CommandSpec(
            "render diagram",
            "Render a DiagramSpec JSON to PNG and HTML",
            RenderDiagramInput,
            RenderedArtifactOutput,
            _render_diagram,
            requires_llm=False,
        ),
        CommandSpec(
            "render note",
            "Render a Markdown/KaTeX note to PNG and HTML",
            RenderNoteInput,
            RenderedArtifactOutput,
            _render_note,
            requires_llm=False,
        ),
    ]


# bits:allow(BCS004): Typer 命令选项属于框架回调签名
def _run_render(
    kind: str,
    input_raw: Optional[str],
    out_dir: Optional[str],
    *,
    format: Optional[str] = None,
) -> None:
    from concepttree.cli.context import CliOptions
    from concepttree.cli.runner import CliInvocation

    spec = CommandRegistry(command_specs()).get(f"render {kind}")
    run_cli_command(
        CliInvocation(
            spec,
            input_raw,
            CliOptions(),
            out_dir=out_dir,
            input_overrides={"format": format} if format else None,
        )
    )


@render_app.command("graph")
def render_graph_cmd(
    input_raw: Optional[str] = typer.Option(None, INPUT_OPTION),
    out_dir: Optional[str] = typer.Option(None, OUT_DIR_OPTION),
    format: Optional[str] = typer.Option(None, FORMAT_OPTION),
) -> None:
    _run_render("graph", input_raw, out_dir, format=format)


@render_app.command("diagram")
def render_diagram_cmd(
    input_raw: Optional[str] = typer.Option(None, INPUT_OPTION),
    out_dir: Optional[str] = typer.Option(None, OUT_DIR_OPTION),
    format: Optional[str] = typer.Option(None, FORMAT_OPTION),
) -> None:
    _run_render("diagram", input_raw, out_dir, format=format)


@render_app.command("note")
def render_note_cmd(
    input_raw: Optional[str] = typer.Option(None, INPUT_OPTION),
    out_dir: Optional[str] = typer.Option(None, OUT_DIR_OPTION),
    format: Optional[str] = typer.Option(None, FORMAT_OPTION),
) -> None:
    _run_render("note", input_raw, out_dir, format=format)
