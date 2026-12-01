from __future__ import annotations

import asyncio
from typing import Optional

import typer

from services.llm import LLMServiceError
from services.llm.configs import ConfigLoadError

from .context import CliOptions, CommandContext, build_llm_client
from .io import (
    INVALID_INPUT,
    CliError,
    emit_error,
    emit_success,
    read_json_input,
)
from .registry import CommandSpec, run_registered_command


def context_for(spec: CommandSpec, options: CliOptions) -> CommandContext:
    client = build_llm_client(options) if spec.requires_llm else None
    return CommandContext(llm_client=client)


def run_cli_command(
    spec: CommandSpec, input_raw: Optional[str], ctx: CommandContext
) -> None:
    try:
        payload = read_json_input(input_raw)
        output = asyncio.run(run_registered_command(spec, payload, ctx))
    except CliError as error:
        emit_error(error.code, error.message)
        raise typer.Exit(code=1) from error
    except (LLMServiceError, ConfigLoadError) as error:
        emit_error("AI_SERVICE_ERROR", str(error))
        raise typer.Exit(code=1) from error
    except ValueError as error:
        emit_error(INVALID_INPUT, str(error))
        raise typer.Exit(code=1) from error
    emit_success(output)
