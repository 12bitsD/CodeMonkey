from __future__ import annotations

import asyncio
import base64
import inspect
import json
from pathlib import Path
import tempfile
from typing import Any, Optional

from mcp.server.mcpserver import MCPServer
from mcp.types import ImageContent, TextContent
from pydantic import BaseModel

from config import current_env
from services.llm import LLMServiceError
from services.llm.client import redact_secrets
from services.llm.configs import ConfigLoadError

from .cli.catalog import get_catalog
from .cli.context import CliOptions, CommandContext, build_llm_client
from .cli.io import INVALID_INPUT, CliError, to_jsonable
from .cli.registry import CommandSpec, run_registered_command

_SERVER_INSTRUCTIONS = (
    "ConceptTree learning harness. Tools mirror the concepttree CLI nodes: "
    "plan-generate builds a full knowledge DAG; session-init + session-decide "
    "+ teach + assess-answer drive a 12-state pedagogical loop; render-* "
    "tools return PNG images plus a self-contained HTML document."
)


def _parameter_for(name: str, field: Any) -> inspect.Parameter:
    default = (
        inspect.Parameter.empty
        if field.is_required()
        else field.get_default(call_default_factory=True)
    )
    return inspect.Parameter(
        name,
        inspect.Parameter.KEYWORD_ONLY,
        default=default,
        annotation=field.annotation,
    )


def _signature_for(model: type[BaseModel]) -> inspect.Signature:
    params = [
        _parameter_for(name, field)
        for name, field in model.model_fields.items()
    ]
    return inspect.Signature(params)


def _mcp_context(
    spec: CommandSpec, render_dir: Optional[Path]
) -> CommandContext:
    client = build_llm_client(CliOptions()) if spec.requires_llm else None
    return CommandContext(llm_client=client, output_dir=render_dir)


def _redacted_error(ctx: Optional[CommandContext], error: Exception) -> str:
    secrets = list(ctx.llm_client._secrets()) if ctx and ctx.llm_client else []
    return redact_secrets(str(error), secrets)


def _error_blocks(code: str, message: str) -> list[TextContent | ImageContent]:
    payload = {"success": False, "error": {"code": code, "message": message}}
    return [
        TextContent(type="text", text=json.dumps(payload, ensure_ascii=False))
    ]


def _success_blocks(
    spec: CommandSpec,
    output: Any,
    ctx: CommandContext,
    *,
    include_paths: bool,
) -> list[TextContent | ImageContent]:
    data = to_jsonable(output)
    blocks: list[TextContent | ImageContent] = []
    if spec.name.startswith("render "):
        data = {"kind": spec.name.split(" ", 1)[1]}
        if "html" in ctx.artifacts:
            data["html"] = Path(ctx.artifacts["html"]).read_text(
                encoding="utf-8"
            )
        if "png" in ctx.artifacts:
            png_path = Path(ctx.artifacts["png"])
            encoded = base64.b64encode(png_path.read_bytes()).decode("ascii")
            blocks.append(
                ImageContent(type="image", data=encoded, mimeType="image/png")
            )
    envelope = {"success": True, "data": data}
    if include_paths and ctx.artifacts:
        envelope["artifacts"] = dict(ctx.artifacts)
    blocks.insert(
        0,
        TextContent(type="text", text=json.dumps(envelope, ensure_ascii=False)),
    )
    return blocks


async def _guarded_invoke(
    spec: CommandSpec,
    kwargs: dict[str, Any],
    render_dir: Optional[Path],
    *,
    include_paths: bool,
) -> list[TextContent | ImageContent]:
    ctx: Optional[CommandContext] = None
    try:
        ctx = _mcp_context(spec, render_dir)
        output = await run_registered_command(spec, kwargs, ctx)
        return _success_blocks(spec, output, ctx, include_paths=include_paths)
    except CliError as error:
        return _error_blocks(error.code, error.message)
    except (LLMServiceError, ConfigLoadError) as error:
        return _error_blocks("AI_SERVICE_ERROR", _redacted_error(ctx, error))
    except ValueError as error:
        return _error_blocks(INVALID_INPUT, str(error))
    except OSError as error:
        return _error_blocks("IO_ERROR", str(error))
    except RuntimeError as error:
        return _error_blocks("RENDER_ERROR", str(error))
    except Exception as error:  # bits:allow(BCS013): MCP 最外层 JSON 错误契约
        return _error_blocks("INTERNAL_ERROR", _redacted_error(ctx, error))


def _make_tool(spec: CommandSpec, render_dir: Optional[Path]) -> Any:
    async def _invoke(**kwargs: Any) -> list[TextContent | ImageContent]:
        if spec.name.startswith("render ") and render_dir is None:
            with tempfile.TemporaryDirectory(prefix="concepttree-mcp-") as tmp:
                return await _guarded_invoke(
                    spec, kwargs, Path(tmp), include_paths=False
                )
        return await _guarded_invoke(
            spec, kwargs, render_dir, include_paths=True
        )

    _invoke.__name__ = spec.key.replace("-", "_")
    _invoke.__signature__ = _signature_for(spec.input_model)
    return _invoke


def create_mcp_server(render_dir: Optional[Path] = None) -> MCPServer:
    """Build a single MCP server exposing the full ConceptTree catalog."""
    configured = current_env().get("CONCEPTTREE_RENDER_DIR", "").strip()
    target_dir = render_dir or (Path(configured) if configured else None)
    server = MCPServer("concepttree-harness", instructions=_SERVER_INSTRUCTIONS)
    for spec in get_catalog().all():
        server.add_tool(
            _make_tool(spec, target_dir),
            name=spec.key,
            description=spec.summary,
            structured_output=False,
        )
    return server


def main() -> None:
    asyncio.run(create_mcp_server().run_stdio_async())
