from __future__ import annotations

from nextloop.contracts import FinishReason, ModelResponse, ModelUsage

from services.llm.providers.base import LLMMessage


class UnifiedModelProvider:
    def __init__(self, client, *, temperature=None, max_tokens=None, model=None, json_mode=True) -> None:
        self.client = client
        self.temperature = temperature
        self.max_tokens = max_tokens
        self.model = model
        self.json_mode = json_mode

    def with_options(self, *, temperature=None, max_tokens=None, model=None, json_mode=True):
        return UnifiedModelProvider(
            self.client,
            temperature=temperature,
            max_tokens=max_tokens,
            model=model,
            json_mode=json_mode,
        )

    async def complete(self, request, *, attempt, cancel) -> ModelResponse:
        messages = [
            LLMMessage(role=message.role, content=message.content)
            for message in request.messages
        ]
        options = {"max_retries": 1}
        if self.json_mode:
            options["response_format"] = {"type": "json_object"}
        if self.temperature is not None:
            options["temperature"] = self.temperature
        if self.max_tokens is not None:
            options["max_tokens"] = self.max_tokens
        if self.model is not None:
            options["model"] = self.model
        response = await self.client.chat(messages=messages, **options)
        usage = response.usage or {}
        try:
            finish_reason = FinishReason(response.finish_reason or FinishReason.STOP)
        except ValueError:
            finish_reason = FinishReason.ERROR
        return ModelResponse(
            content=response.content,
            usage=ModelUsage(
                input_tokens=usage.get("input_tokens", usage.get("prompt_tokens")),
                output_tokens=usage.get("output_tokens", usage.get("completion_tokens")),
            ),
            finish_reason=finish_reason,
        )
