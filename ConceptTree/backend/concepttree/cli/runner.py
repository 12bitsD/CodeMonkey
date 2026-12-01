from __future__ import annotations

import asyncio
from pathlib import Path
from typing import Any, Optional

import typer

from models_deep_learn import SessionState
from services.llm import LLMServiceError
from services.llm.configs import ConfigLoadError

from .context import CliOptions, CommandContext, build_llm_client
from .io import (
    INVALID_INPUT,
    CliError,
    emit_error,
    emit_success,
    read_json_input,
    write_json_input,
)
from .registry import CommandSpec, run_registered_command

STATE_OPTION = "--state"


def context_for(
    spec: CommandSpec, options: CliOptions, state: Optional[str] = None
) -> CommandContext:
    client = build_llm_client(options) if spec.requires_llm else None
    return CommandContext(
        llm_client=client,
        state_path=Path(state) if state else None,
    )


def _persist_session_state(ctx: CommandContext, output: Any) -> None:
    if ctx.state_path is None:
        return
    session = (
        output
        if isinstance(output, SessionState)
        else getattr(output, "session", None)
    )
    if isinstance(session, SessionState):
        write_json_input(ctx.state_path, session.model_dump(mode="json"))


def run_cli_command(
    spec: CommandSpec, input_raw: Optional[str], ctx: CommandContext
) -> None:
    try:
        payload = read_json_input(input_raw)
        output = asyncio.run(run_registered_command(spec, payload, ctx))
        _persist_session_state(ctx, output)
    except CliError as error:
        emit_error(error.code, error.message)
        raise typer.Exit(code=1) from error
    except (LLMServiceError, ConfigLoadError) as error:
        emit_error("AI_SERVICE_ERROR", str(error))
        raise typer.Exit(code=1) from error
    except ValueError as error:
        emit_error(INVALID_INPUT, str(error))
        raise typer.Exit(code=1) from error
    except RuntimeError as error:
        emit_error("RENDER_ERROR", str(error))
        raise typer.Exit(code=1) from error
    emit_success(output, artifacts=ctx.artifacts or None)
