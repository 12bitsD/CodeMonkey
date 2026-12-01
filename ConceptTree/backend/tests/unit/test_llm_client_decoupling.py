from __future__ import annotations

import subprocess
import sys
from pathlib import Path

import pytest

from services.llm.client import (
    LLMClientConfig,
    UnifiedLLMClient,
    set_default_trace_sink,
)
from services.llm.providers import LLMMessage, LLMResponse

pytestmark = pytest.mark.no_db  # bits:allow(BCS011): pytest 模块级标记

_BACKEND_DIR = Path(__file__).resolve().parents[2]
_BLOCKED_IMPORTS = ("database", "psycopg2", "fastapi", "services.admin.tracing")

_SUBPROCESS_PROBE = """
import sys

BLOCKED = {blocked!r}

class _Blocker:
    def find_spec(self, fullname, path=None, target=None):
        if any(fullname == b or fullname.startswith(b + ".") for b in BLOCKED):
            raise ImportError(f"blocked web/db import: {{fullname}}")
        return None

sys.meta_path.insert(0, _Blocker())
from services.llm.client import LLMClientConfig, UnifiedLLMClient

client = UnifiedLLMClient(config=LLMClientConfig(api_key="k", model="m"))
assert client.primary.model == "m"
print("standalone-ok")
"""


class _RecordingProvider:
    timeout = 17

    def __init__(self) -> None:
        self.calls: list[dict] = []

    def is_available(self) -> bool:
        return True

    async def chat(self, **kwargs) -> LLMResponse:
        self.calls.append(kwargs)
        return LLMResponse(
            content="ok",
            usage={
                "prompt_tokens": 5,
                "completion_tokens": 3,
                "total_tokens": 8,
            },
        )


def _cli_config() -> LLMClientConfig:
    return LLMClientConfig(
        provider="custom-llm",
        api_key="cli-key",
        base_url="https://cli.example/v1",
        model="cli-model",
        timeout=17,
        max_retries=4,
        temperature=0.25,
    )


def test_llm_client_imports_without_fastapi_or_database() -> None:
    code = _SUBPROCESS_PROBE.format(blocked=_BLOCKED_IMPORTS)
    result = subprocess.run(
        [sys.executable, "-c", code],
        cwd=_BACKEND_DIR,
        capture_output=True,
        text=True,
        check=False,
    )
    assert result.returncode == 0, result.stderr
    assert "standalone-ok" in result.stdout


@pytest.mark.asyncio
async def test_explicit_config_drives_provider_and_chat_defaults() -> None:
    events: list[dict] = []
    client = UnifiedLLMClient(
        config=_cli_config(),
        trace_sink=lambda **event: events.append(event),
    )
    assert client.primary.api_key == "cli-key"
    assert client.primary.base_url == "https://cli.example/v1"
    assert client.primary.model == "cli-model"
    assert client.primary.timeout == 17
    assert client.max_retries == 4
    assert client.fallback is None

    provider = _RecordingProvider()
    client.primary = provider
    response = await client.chat([LLMMessage(role="user", content="hello")])

    assert response.content == "ok"
    assert provider.calls[0]["temperature"] == 0.25
    assert events[0]["provider"] == "custom-llm"
    assert events[0]["model"] == "cli-model"
    assert events[0]["input_tokens"] == 5
    assert events[0]["output_tokens"] == 3


@pytest.mark.asyncio
async def test_default_trace_sink_is_used_when_instance_sink_omitted() -> None:
    events: list[dict] = []
    set_default_trace_sink(lambda **event: events.append(event))
    try:
        client = UnifiedLLMClient(config=_cli_config())
        client.primary = _RecordingProvider()
        await client.chat([LLMMessage(role="user", content="hello")])
    finally:
        set_default_trace_sink(None)

    assert len(events) == 1
    assert events[0]["event_name"] == "chat"
    assert events[0]["status"] == "ok"
