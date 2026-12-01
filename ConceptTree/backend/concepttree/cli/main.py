from __future__ import annotations

from typing import Any, Optional

import typer
from typer import _click
from typer.core import TyperGroup

from .catalog import get_catalog
from .context import CliOptions
from .io import INPUT_OPTION, CliError, emit_error, emit_success
from .learn_typer import register_learn_commands, session_app
from .plan_commands import plan_app
from .render_commands import render_app
from .runner import CliInvocation, run_cli_command


class _JsonGroup(TyperGroup):
    """Typer group that renders CLI usage errors as JSON envelopes."""

    def main(self, *args: Any, **kwargs: Any) -> Any:
        standalone = kwargs.get("standalone_mode", True)
        kwargs["standalone_mode"] = False
        try:
            rv = super().main(*args, **kwargs)
        except _click.exceptions.ClickException as error:
            if not standalone:
                raise
            emit_error("INVALID_COMMAND", error.format_message())
            raise SystemExit(1) from error
        except typer.Exit as exit_signal:
            if not standalone:
                raise
            raise SystemExit(exit_signal.exit_code) from exit_signal
        if standalone and isinstance(rv, int) and rv != 0:
            raise SystemExit(rv)
        return rv


# bits:allow(BCS011): Typer 应用注册表
app = typer.Typer(
    name="concepttree",
    cls=_JsonGroup,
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
    run_cli_command(CliInvocation(spec, input_raw, typer_ctx.obj))


@app.command("recommend-next")
def recommend_next_cmd(
    typer_ctx: typer.Context,
    input_raw: Optional[str] = typer.Option(None, INPUT_OPTION),
) -> None:
    spec = get_catalog().get("recommend-next")
    run_cli_command(CliInvocation(spec, input_raw, typer_ctx.obj))


def main() -> None:
    app()
