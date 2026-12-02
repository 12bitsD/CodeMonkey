from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Awaitable, Callable, Optional

from pydantic import BaseModel, ValidationError

from .context import CommandContext
from .io import INVALID_INPUT, CliError

CommandHandler = Callable[[Any, CommandContext], Awaitable[Any]]


@dataclass(frozen=True)
class CommandSpec:
    """Transport-agnostic capability descriptor shared by CLI and MCP."""

    name: str
    summary: str
    input_model: type[BaseModel]
    output_model: type[BaseModel]
    handler: CommandHandler
    requires_llm: bool = True

    @property
    def key(self) -> str:
        return self.name.replace(" ", "-")


class CommandRegistry:
    """Immutable lookup over statically declared capability specs."""

    def __init__(self, specs: list[CommandSpec]) -> None:
        self._commands = {spec.key: spec for spec in specs}

    def get(self, name: str) -> CommandSpec:
        key = name.strip().replace(" ", "-")
        spec = self._commands.get(key)
        if spec is None:
            known = ", ".join(sorted(self._commands))
            raise CliError(
                "UNKNOWN_COMMAND",
                f"unknown command '{name}'; available: {known}",
            )
        return spec

    def all(self) -> list[CommandSpec]:
        return [self._commands[key] for key in sorted(self._commands)]


async def run_registered_command(
    spec: CommandSpec,
    payload: dict[str, Any],
    ctx: Optional[CommandContext] = None,
) -> Any:
    context = ctx or CommandContext()
    try:
        validated = spec.input_model(**payload)
    except ValidationError as error:
        raise CliError(INVALID_INPUT, str(error)) from error
    output = await spec.handler(validated, context)
    return spec.output_model.model_validate(output)
