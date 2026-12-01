from __future__ import annotations

from dataclasses import replace
from pathlib import Path
from typing import Optional

import typer

from concepttree.cli.io import INPUT_OPTION
from concepttree.cli.learn_commands import command_specs
from concepttree.cli.registry import CommandRegistry
from concepttree.cli.runner import STATE_OPTION, context_for, run_cli_command

# bits:allow(BCS011): Typer 子命令注册表
session_app = typer.Typer(help="Stateful pedagogical session policy commands")


def _run_learn(
    name: str,
    input_raw: Optional[str],
    state: Optional[str],
    typer_ctx: typer.Context,
) -> None:
    spec = CommandRegistry(command_specs()).get(name)
    ctx = context_for(spec, typer_ctx.obj, state)
    run_cli_command(spec, input_raw, ctx)


@session_app.command("init")
def session_init_cmd(
    typer_ctx: typer.Context,
    input_raw: Optional[str] = typer.Option(None, INPUT_OPTION),
    state: Optional[str] = typer.Option(None, STATE_OPTION),
) -> None:
    _run_learn("session init", input_raw, state, typer_ctx)


@session_app.command("decide")
def session_decide_cmd(
    typer_ctx: typer.Context,
    input_raw: Optional[str] = typer.Option(None, INPUT_OPTION),
    state: Optional[str] = typer.Option(None, STATE_OPTION),
) -> None:
    _run_learn("session decide", input_raw, state, typer_ctx)


def _single_command_app(name: str) -> typer.Typer:
    sub = typer.Typer(invoke_without_command=True)

    @sub.callback(invoke_without_command=True)
    def _cmd(
        typer_ctx: typer.Context,
        input_raw: Optional[str] = typer.Option(None, INPUT_OPTION),
        state: Optional[str] = typer.Option(None, STATE_OPTION),
        render: bool = typer.Option(False, "--render"),
        out_dir: Optional[str] = typer.Option(None, "--out-dir"),
    ) -> None:
        spec = CommandRegistry(command_specs()).get(name)
        ctx = context_for(spec, typer_ctx.obj, state)
        ctx = replace(
            ctx,
            render=render,
            output_dir=Path(out_dir) if out_dir else None,
        )
        run_cli_command(spec, input_raw, ctx)

    return sub


def register_learn_commands(app: typer.Typer) -> None:
    for spec in command_specs():
        if not spec.name.startswith("session "):
            app.add_typer(_single_command_app(spec.name), name=spec.name)
