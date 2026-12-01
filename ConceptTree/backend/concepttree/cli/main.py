from __future__ import annotations

from typing import Optional

import typer

from .catalog import get_catalog
from .context import CliOptions
from .io import INPUT_OPTION, CliError, emit_error, emit_success
from .learn_typer import register_learn_commands, session_app
from .plan_commands import plan_app
from .render_commands import render_app
from .runner import context_for, run_cli_command

# bits:allow(BCS011): Typer 应用注册表
app = typer.Typer(
    name="concepttree",
    help="ConceptTree Agent Harness — stateless learning workflow nodes",
    no_args_is_help=True,
)
app.add_typer(plan_app, name="plan")
app.add_typer(session_app, name="session")
app.add_typer(render_app, name="render")
register_learn_commands(app)


@app.callback()
def _root_callback(
    ctx: typer.Context,
    api_key: Optional[str] = typer.Option(
        None, "--api-key", envvar="LLM_API_KEY", help="Override LLM API key"
    ),
    base_url: Optional[str] = typer.Option(
        None, "--base-url", envvar="LLM_BASE_URL", help="Override LLM base URL"
    ),
    model: Optional[str] = typer.Option(
        None, "--model", envvar="LLM_MODEL", help="Override LLM model"
    ),
) -> None:
    options = CliOptions(api_key=api_key, base_url=base_url, model=model)
    ctx.obj = options


@app.command("schema")
def schema_cmd(command: str) -> None:
    """Print input/output JSON Schemas for a command (e.g. plan-generate)."""
    try:
        spec = get_catalog().get(command)
    except CliError as error:
        emit_error(error.code, error.message)
        raise typer.Exit(code=1) from error
    emit_success(
        {
            "name": spec.name,
            "summary": spec.summary,
            "requires_llm": spec.requires_llm,
            "input": spec.input_model.model_json_schema(),
            "output": spec.output_model.model_json_schema(),
        }
    )


@app.command("parse-goal")
def parse_goal_cmd(
    typer_ctx: typer.Context,
    input_raw: Optional[str] = typer.Option(None, INPUT_OPTION),
) -> None:
    spec = get_catalog().get("parse-goal")
    run_cli_command(spec, input_raw, context_for(spec, typer_ctx.obj))


@app.command("recommend-next")
def recommend_next_cmd(
    typer_ctx: typer.Context,
    input_raw: Optional[str] = typer.Option(None, INPUT_OPTION),
) -> None:
    spec = get_catalog().get("recommend-next")
    run_cli_command(spec, input_raw, context_for(spec, typer_ctx.obj))


def main() -> None:
    app()
