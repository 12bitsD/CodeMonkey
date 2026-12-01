from __future__ import annotations

import asyncio
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Optional

import typer

from models_deep_learn import SessionState
from services.llm import LLMServiceError
from services.llm.client import redact_secrets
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
IO_ERROR = "IO_ERROR"
INTERNAL_ERROR = "INTERNAL_ERROR"


@dataclass(frozen=True)
class CliInvocation:
    """One guarded CLI execution request; built before entering the boundary."""

    spec: CommandSpec
    input_raw: Optional[str]
    options: CliOptions
    state: Optional[str] = None
    render: bool = False
    out_dir: Optional[str] = None
    input_overrides: Optional[dict[str, Any]] = None

    def build_context(self) -> CommandContext:
        client = (
            build_llm_client(self.options) if self.spec.requires_llm else None
        )
        return CommandContext(
            llm_client=client,
            state_path=Path(self.state) if self.state else None,
            output_dir=Path(self.out_dir) if self.out_dir else None,
            render=self.render,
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
        try:
            write_json_input(ctx.state_path, session.model_dump(mode="json"))
        except OSError as error:
            raise CliError(
                IO_ERROR, f"cannot write state file: {error}"
            ) from error


def _redacted_error(ctx: Optional[CommandContext], error: Exception) -> str:
    secrets = list(ctx.llm_client._secrets()) if ctx and ctx.llm_client else []
    return redact_secrets(str(error), secrets)


def _fail(code: str, message: str) -> None:
    emit_error(code, message)
    raise typer.Exit(code=1)


def run_cli_command(inv: CliInvocation) -> None:
    ctx: Optional[CommandContext] = None
    try:
        ctx = inv.build_context()
        payload = {
            **read_json_input(inv.input_raw),
            **(inv.input_overrides or {}),
        }
        output = asyncio.run(run_registered_command(inv.spec, payload, ctx))
        _persist_session_state(ctx, output)
        emit_success(output, artifacts=ctx.artifacts or None)
    except CliError as error:
        _fail(error.code, error.message)
    except (LLMServiceError, ConfigLoadError) as error:
        _fail("AI_SERVICE_ERROR", _redacted_error(ctx, error))
    except ValueError as error:
        _fail(INVALID_INPUT, str(error))
    except OSError as error:
        _fail(IO_ERROR, str(error))
    except RuntimeError as error:
        _fail("RENDER_ERROR", str(error))
    except Exception as error:  # bits:allow(BCS013): CLI 最外层 JSON 错误契约
        _fail(INTERNAL_ERROR, _redacted_error(ctx, error))
