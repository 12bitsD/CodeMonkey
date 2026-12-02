from __future__ import annotations

from concepttree.cli import learn_commands, plan_commands, render_commands
from concepttree.cli.registry import CommandRegistry


def get_catalog() -> CommandRegistry:
    """Full capability catalog shared by CLI introspection and MCP."""
    specs = [
        *plan_commands.command_specs(),
        *learn_commands.command_specs(),
        *render_commands.command_specs(),
    ]
    return CommandRegistry(specs)
