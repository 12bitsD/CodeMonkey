from __future__ import annotations

import pytest

from services.agent_runtime.model_provider import UnifiedModelProvider
from services.llm.providers.base import LLMResponse


pytestmark = pytest.mark.no_db


class FakeUnifiedClient:
    def __init__(self):
        self.calls = []

    async def chat(self, messages, **kwargs):
        self.calls.append((messages, kwargs))
        return LLMResponse(
            content="generated content",
            usage={"input_tokens": 11, "output_tokens": 7},
        )


@pytest.mark.asyncio
async def test_model_adapter_delegates_single_attempt_and_preserves_usage():
    from nextloop.contracts import CandidateRequest, Message

    client = FakeUnifiedClient()
    provider = UnifiedModelProvider(client)
    request = CandidateRequest(
        session_id="session-1",
        turn=1,
        step=1,
        messages=(Message(role="user", content="hello"),),
        tools=(),
    )

    response = await provider.complete(request, attempt=1, cancel=None)

    assert response.content == "generated content"
    assert response.usage.input_tokens == 11
    assert response.usage.output_tokens == 7
    assert len(client.calls) == 1
    messages, kwargs = client.calls[0]
    assert [(message.role, message.content) for message in messages] == [("user", "hello")]
    assert kwargs["max_retries"] == 1
    assert kwargs["response_format"] == {"type": "json_object"}


@pytest.mark.asyncio
async def test_model_adapter_applies_call_specific_generation_parameters():
    from nextloop.contracts import CandidateRequest, Message

    client = FakeUnifiedClient()
    provider = UnifiedModelProvider(client).with_options(
        temperature=0.2,
        max_tokens=1500,
        model="graph-model",
    )
    request = CandidateRequest(
        session_id="session-1",
        turn=1,
        step=1,
        messages=(Message(role="user", content="hello"),),
        tools=(),
    )

    await provider.complete(request, attempt=1, cancel=None)

    _, kwargs = client.calls[0]
    assert kwargs["temperature"] == 0.2
    assert kwargs["max_tokens"] == 1500
    assert kwargs["model"] == "graph-model"


@pytest.mark.asyncio
async def test_engine_delivers_openai_compatible_finish_reason(tmp_path):
    from services.agent_runtime.engine import AgentExecutionEngine, AgentExecutionRequest

    class RealisticClient(FakeUnifiedClient):
        async def chat(self, messages, **kwargs):
            self.calls.append((messages, kwargs))
            return LLMResponse(
                content="generated content",
                usage={"prompt_tokens": 11, "completion_tokens": 7},
                finish_reason="stop",
            )

    client = RealisticClient()
    provider = UnifiedModelProvider(client)
    engine = AgentExecutionEngine(str(tmp_path / "nextloop.db"), provider)
    request = AgentExecutionRequest(
        session_id="session-1",
        operation_id="operation-1",
        agent_role="content_generator",
        input="hello",
        system_prompt="Return JSON",
    )

    result = await engine.execute(request)

    assert result.content == "generated content"
    assert client.calls[-1][1]["max_retries"] == 1


@pytest.mark.asyncio
async def test_model_adapter_normalizes_openai_usage_and_finish_reason():
    from nextloop.contracts import CandidateRequest, FinishReason, Message

    class RealisticClient(FakeUnifiedClient):
        async def chat(self, messages, **kwargs):
            return LLMResponse(
                content="generated content",
                usage={"prompt_tokens": 11, "completion_tokens": 7},
                finish_reason="stop",
            )

    provider = UnifiedModelProvider(RealisticClient())
    request = CandidateRequest(
        session_id="session-1",
        turn=1,
        step=1,
        messages=(Message(role="user", content="hello"),),
        tools=(),
    )

    response = await provider.complete(request, attempt=1, cancel=None)

    assert response.finish_reason is FinishReason.STOP
    assert response.usage.input_tokens == 11
    assert response.usage.output_tokens == 7


@pytest.mark.asyncio
async def test_engine_replays_committed_operation_without_second_model_call(tmp_path):
    from services.agent_runtime.engine import AgentExecutionEngine, AgentExecutionRequest

    client = FakeUnifiedClient()
    engine = AgentExecutionEngine(str(tmp_path / "nextloop.db"), UnifiedModelProvider(client))
    request = AgentExecutionRequest(
        session_id="note-session",
        operation_id="session-1:completion-note",
        agent_role="note_generator",
        input="note input",
        system_prompt="Write notes",
        json_mode=False,
    )

    first = await engine.execute(request)
    second = await engine.execute(request)

    assert first.content == second.content == "generated content"
    assert len(client.calls) == 1
    assert "response_format" not in client.calls[0][1]
