from __future__ import annotations

import asyncio
import json
from pathlib import Path
import subprocess
import sys
import tempfile
from typing import Any
from unittest.mock import AsyncMock

import pytest
from typer.testing import CliRunner

from concepttree.cli.main import app
from concepttree.mcp_server import create_mcp_server
from models_deep_learn import SessionState
from services.deep_learn import service as service_module
from services.deep_learn.service import DeepLearnService
from services.llm.client import (
    LLMClientConfig,
    LLMServiceError,
    UnifiedLLMClient,
)
from services.llm.providers.openai_compatible import LLMProviderError

pytestmark = pytest.mark.no_db  # bits:allow(BCS011): pytest 模块级标记

_runner = CliRunner()
_BACKEND_DIR = Path(__file__).resolve().parents[2]
SECRET = "sk-live-secret-987654"

_CLEAN_ENV_PROBE = """
import json, os, sys
os.environ["LLM_API_KEY"] = ""
BLOCKED = ("fastapi", "psycopg2", "database", "slowapi", "jose", "passlib")

class _Blocker:
    def find_spec(self, fullname, path=None, target=None):
        if any(fullname == b or fullname.startswith(b + ".") for b in BLOCKED):
            raise ImportError(f"blocked web dependency: {fullname}")
        return None

sys.meta_path.insert(0, _Blocker())
from typer.testing import CliRunner
from concepttree.cli.main import app

res = CliRunner().invoke(
    app, ["session", "init", "--input", '{"node_id": "n1", "what_list": ["A"]}']
)
assert res.exit_code == 0, res.output
print(res.output.strip())
"""


def _session(turns: list[dict] | None = None) -> SessionState:
    return SessionState(
        id="s1",
        user_id="u1",
        node_id="n1",
        plan_id="p1",
        state="CONFIRMING_TEST",
        current_concept_index=0,
        difficulty_level=3,
        wrong_count_current=0,
        concepts_status={"0": "done"},
        weak_points=[],
        recent_turns=turns or [],
        what_list=["导数"],
        test_questions=[],
        test_current_index=0,
        test_results=[],
        status="in_progress",
    )


def test_cli_runs_without_fastapi_or_db_installed() -> None:
    result = subprocess.run(
        [sys.executable, "-c", _CLEAN_ENV_PROBE],
        cwd=_BACKEND_DIR,
        capture_output=True,
        text=True,
        check=False,
    )
    assert result.returncode == 0, result.stderr
    assert json.loads(result.stdout)["success"] is True


@pytest.mark.asyncio
async def test_llm_error_redacts_credentials() -> None:
    client = UnifiedLLMClient(config=LLMClientConfig(api_key=SECRET))

    class _EchoProvider:
        timeout = 5

        def is_available(self) -> bool:
            return True

        async def chat(self, **_kwargs: Any) -> Any:
            raise LLMProviderError(
                f"401 Unauthorized: Bearer {SECRET}", status_code=401
            )

    client.primary = _EchoProvider()
    with pytest.raises(LLMServiceError) as exc_info:
        await client.chat_json(system_prompt="s", user_prompt="u")
    assert SECRET not in str(exc_info.value)


def test_cli_missing_key_and_bad_state_path_return_json() -> None:
    missing = _runner.invoke(
        app,
        ["parse-goal", "--input", '{"input": "我想学导数"}'],
        env={"LLM_API_KEY": ""},
    )
    assert missing.exit_code == 1
    assert "Traceback" not in missing.output
    assert json.loads(missing.output)["error"]["code"] == "MISSING_LLM_CONFIG"

    bad_state = _runner.invoke(
        app,
        [
            "session",
            "init",
            "--state",
            "/dev/null/session.json",
            "--input",
            '{"node_id": "n1", "what_list": ["A"]}',
        ],
    )
    assert bad_state.exit_code == 1
    assert "Traceback" not in bad_state.output
    assert json.loads(bad_state.output)["success"] is False


@pytest.mark.asyncio
async def test_deep_learn_service_uses_injected_client_everywhere(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def _boom() -> Any:
        raise AssertionError("global get_llm_client() must not be called")

    monkeypatch.setattr("services.llm.client._client_registry.get", _boom)
    injected = AsyncMock(spec=UnifiedLLMClient)
    injected.chat_json.return_value = {"questions": ["Q1", "Q2", "Q3"]}
    injected.generate_image.return_value = b"png-bytes"

    monkeypatch.setattr(
        service_module.image_storage,
        "upload_image",
        AsyncMock(return_value="https://cdn.example/img.png"),
    )

    class _DbCtx:
        def __enter__(self) -> Any:
            return object()

        def __exit__(self, *args: Any) -> None:
            return None

    monkeypatch.setattr(service_module, "get_db_context", lambda: _DbCtx())
    monkeypatch.setattr(
        service_module, "append_recent_turn", lambda *a, **k: None
    )
    monkeypatch.setattr(service_module, "update_session", lambda *a, **k: None)

    service = DeepLearnService(llm_client=injected)
    session = _session(
        [
            {
                "role": "assistant",
                "kind": "illustration_offer",
                "id": "offer1",
                "content": {"prompt": "画一个导数几何图"},
            }
        ]
    )
    await service.generate_illustration(session, "offer1")
    injected.generate_image.assert_awaited_once()

    events = [
        e
        async for e in service.stream_command(
            session, {"node_name": "导数"}, "confirm_test"
        )
    ]
    assert any("questions" in e for e in events)
    injected.chat_json.assert_awaited_once()


@pytest.mark.asyncio
async def test_mcp_concurrent_renders_isolated_and_temp_cleaned(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    monkeypatch.delenv("CONCEPTTREE_RENDER_DIR", raising=False)
    server = create_mcp_server(render_dir=tmp_path)

    async def _render(tag: str) -> dict:
        res = await server.call_tool(
            "render-graph",
            {"title": tag, "nodes": [{"id": "n1", "name": tag}], "edges": []},
        )
        return json.loads(res.content[0].text)

    res_a, res_b = await asyncio.gather(
        _render("GRAPH-A-UNIQUE"), _render("GRAPH-B-UNIQUE")
    )
    assert "GRAPH-A-UNIQUE" in res_a["data"]["html"]
    assert "GRAPH-B-UNIQUE" in res_b["data"]["html"]
    assert res_a["artifacts"]["png"] != res_b["artifacts"]["png"]

    temp_root = Path(tempfile.gettempdir())
    before = set(temp_root.glob("concepttree-mcp-*"))
    auto_server = create_mcp_server()
    auto_res = await auto_server.call_tool(
        "render-graph",
        {"title": "AUTO", "nodes": [{"id": "n1", "name": "AUTO"}], "edges": []},
    )
    after = set(temp_root.glob("concepttree-mcp-*"))
    assert after == before
    auto_body = json.loads(auto_res.content[0].text)
    assert "artifacts" not in auto_body


def test_cli_unknown_command_returns_json_envelope() -> None:
    result = _runner.invoke(app, ["not-a-command"])
    assert result.exit_code == 1
    body = json.loads(result.output)
    assert body["success"] is False
    assert body["error"]["code"] == "INVALID_COMMAND"


def test_cli_missing_playwright_returns_json_guidance(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    import builtins

    real_import = builtins.__import__

    def _blocked(name: str, *args: Any, **kwargs: Any) -> Any:
        if name.startswith("playwright"):
            raise ModuleNotFoundError("No module named 'playwright'")
        return real_import(name, *args, **kwargs)

    monkeypatch.setattr(builtins, "__import__", _blocked)
    result = _runner.invoke(
        app,
        [
            "render",
            "graph",
            "--out-dir",
            str(tmp_path),
            "--input",
            '{"nodes": [{"id": "n1", "name": "A"}]}',
        ],
    )
    assert result.exit_code == 1
    assert "Traceback" not in result.output
    body = json.loads(result.output)
    assert body["success"] is False
    assert "concepttree-harness[render]" in body["error"]["message"]


@pytest.mark.asyncio
async def test_mcp_missing_api_key_returns_structured_error(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("LLM_API_KEY", "")
    server = create_mcp_server()
    result = await server.call_tool("parse-goal", {"input": "我想学导数"})
    body = json.loads(result.content[0].text)
    assert body["success"] is False
    assert body["error"]["code"] == "MISSING_LLM_CONFIG"


@pytest.mark.asyncio
async def test_generate_image_redacts_and_preserves_web_error_code() -> None:
    from routers.deep_learn import _illustration_failure_detail

    client = UnifiedLLMClient(
        config=LLMClientConfig(api_key="chat-key", image_api_key=SECRET)
    )

    class _FailImageProvider:
        def is_available(self) -> bool:
            return True

        async def generate_image(self, **_kwargs: Any) -> bytes:
            raise LLMProviderError(
                f"401 Unauthorized: Bearer {SECRET}", status_code=401
            )

    client.image = _FailImageProvider()
    with pytest.raises(Exception) as exc_info:
        await client.generate_image("画一张图")
    assert SECRET not in str(exc_info.value)
    detail = _illustration_failure_detail(exc_info.value)
    assert detail["code"] == "IMAGE_AUTH_FAILED"
