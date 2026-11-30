"""Unified LLM Client with retry and fallback support"""

from __future__ import annotations

import asyncio
import json
import logging
import time
from dataclasses import dataclass
from typing import Any, AsyncGenerator, Dict, List, Optional

from config import settings
from services.admin.tracing import emit_trace_event
from .providers import (
    ChatRequest,
    ImageRequest,
    LLMMessage,
    LLMProviderError,
    LLMResponse,
    LLMTimeoutError,
    OpenAICompatibleProvider,
)

logger = logging.getLogger(__name__)

_MS_PER_SECOND = 1000
_MAX_BACKOFF_SECONDS = 3
_DEFAULT_CHAT_MAX_TOKENS = 4096
_DEFAULT_STREAM_MAX_TOKENS = 1024
_JSON_OBJECT_FORMAT = {"type": "json_object"}


class LLMServiceError(Exception):
    """Unified LLM service error"""


@dataclass(frozen=True)
class _ProviderCallMeta:
    label: str
    provider_name: str
    model: str


@dataclass
class _StreamProgress:
    emitted_any_chunk: bool = False
    output_characters: int = 0

    def record(self, chunk: str) -> None:
        self.emitted_any_chunk = True
        self.output_characters += len(chunk)


def _is_non_retryable_provider_error(error: Exception) -> bool:
    status_code = getattr(error, "status_code", None)
    return status_code in {400, 401, 403, 404}


def _trace_chat_attempt(
    meta: _ProviderCallMeta,
    start: float,
    request: ChatRequest,
    *,
    attempt: int,
    response: Optional[LLMResponse] = None,
    error: Optional[Exception] = None,
) -> None:
    duration_ms = int((time.monotonic() - start) * _MS_PER_SECOND)
    status = "error" if error else "ok"
    logger.log(
        logging.WARNING if error else logging.INFO,
        "llm_call provider=%s model=%s attempt=%d "
        "duration_ms=%d status=%s error=%s",
        meta.label,
        meta.model,
        attempt,
        duration_ms,
        status,
        error,
    )
    usage = (response.usage or {}) if response else {}
    emit_trace_event(
        event_type="llm",
        event_name="chat",
        status=status,
        provider=meta.provider_name,
        model=meta.model,
        duration_ms=duration_ms,
        input_tokens=usage.get("prompt_tokens"),
        output_tokens=usage.get("completion_tokens"),
        retry_count=attempt,
        error_code=type(error).__name__ if error else None,
        attributes=(
            {"responseFormat": bool(request.response_format)}
            if response
            else None
        ),
    )


async def _chat_attempt(
    provider: OpenAICompatibleProvider,
    meta: _ProviderCallMeta,
    request: ChatRequest,
    *,
    attempt: int,
) -> LLMResponse:
    start = time.monotonic()
    provider_timeout = getattr(provider, "timeout", settings.LLM_TIMEOUT)
    try:
        response = await asyncio.wait_for(
            provider.chat(
                messages=request.messages,
                temperature=request.temperature,
                response_format=request.response_format,
                max_tokens=request.max_tokens,
                model=request.model,
            ),
            timeout=provider_timeout,
        )
    except asyncio.TimeoutError as error:
        timeout_error = LLMTimeoutError(
            f"Request timed out after {provider_timeout}s"
        )
        _trace_chat_attempt(
            meta, start, request, attempt=attempt, error=timeout_error
        )
        raise timeout_error from error
    except (LLMTimeoutError, LLMProviderError) as error:
        _trace_chat_attempt(meta, start, request, attempt=attempt, error=error)
        raise
    _trace_chat_attempt(
        meta, start, request, attempt=attempt, response=response
    )
    return response


class UnifiedLLMClient:
    """Primary/fallback LLM client with retry, streaming, and JSON helpers."""

    def __init__(self):
        self.primary = self._create_primary_provider()
        self.fallback = (
            self._create_fallback_provider()
            if settings.LLM_FALLBACK_ENABLED
            else None
        )
        self.image = self._create_image_provider()
        self.max_retries = settings.LLM_MAX_RETRIES

    def _create_primary_provider(self) -> OpenAICompatibleProvider:
        return OpenAICompatibleProvider(
            api_key=settings.LLM_API_KEY,
            base_url=settings.LLM_BASE_URL or None,
            model=settings.LLM_MODEL,
            timeout=settings.LLM_TIMEOUT,
            reasoning_effort=settings.LLM_REASONING_EFFORT,
        )

    def _create_fallback_provider(self) -> Optional[OpenAICompatibleProvider]:
        if not settings.LLM_FALLBACK_API_KEY:
            return None
        return OpenAICompatibleProvider(
            api_key=settings.LLM_FALLBACK_API_KEY,
            base_url=settings.LLM_FALLBACK_BASE_URL or None,
            model=settings.LLM_FALLBACK_MODEL,
            timeout=settings.LLM_TIMEOUT,
        )

    def _create_image_provider(self) -> Optional[OpenAICompatibleProvider]:
        if not settings.IMAGE_API_KEY:
            return None
        return OpenAICompatibleProvider(
            api_key=settings.IMAGE_API_KEY,
            base_url=settings.IMAGE_BASE_URL or None,
            model=settings.IMAGE_MODEL,
            timeout=settings.IMAGE_TIMEOUT,
        )

    def _describe_provider(
        self,
        provider: OpenAICompatibleProvider,
        model: Optional[str],
    ) -> _ProviderCallMeta:
        if provider is self.fallback:
            return _ProviderCallMeta(
                label="fallback",
                provider_name=settings.LLM_FALLBACK_PROVIDER,
                model=model or settings.LLM_FALLBACK_MODEL,
            )
        return _ProviderCallMeta(
            label="primary",
            provider_name=settings.LLM_PROVIDER,
            model=model or settings.LLM_MODEL,
        )

    def _select_chat_provider(
        self, *, use_fallback: bool
    ) -> OpenAICompatibleProvider:
        if use_fallback:
            if self.fallback and self.fallback.is_available():
                return self.fallback
            raise LLMServiceError("Fallback provider not available")
        if self.primary and self.primary.is_available():
            return self.primary
        if self.fallback and self.fallback.is_available():
            return self.fallback
        raise LLMServiceError("No LLM provider available")

    async def generate_image(self, prompt: str) -> bytes:
        """Generate an image with the dedicated image provider."""
        if not self.image or not self.image.is_available():
            raise LLMServiceError("Image provider not available")

        request = ImageRequest(prompt=prompt, model=settings.IMAGE_MODEL)
        started = time.monotonic()
        try:
            image = await self.image.generate_image(
                prompt=request.prompt, model=request.model
            )
        except (LLMTimeoutError, LLMProviderError) as error:
            emit_trace_event(
                event_type="image",
                event_name="generate",
                status="error",
                provider=settings.IMAGE_PROVIDER,
                model=request.model,
                duration_ms=round(
                    (time.monotonic() - started) * _MS_PER_SECOND, 2
                ),
                error_code=type(error).__name__,
                attributes={"promptLength": len(prompt)},
            )
            raise
        emit_trace_event(
            event_type="image",
            event_name="generate",
            provider=settings.IMAGE_PROVIDER,
            model=request.model,
            duration_ms=round((time.monotonic() - started) * _MS_PER_SECOND, 2),
            attributes={"bytes": len(image), "promptLength": len(prompt)},
        )
        return image

    async def _execute_chat(
        self,
        request: ChatRequest,
        *,
        use_fallback: bool,
        max_retries: Optional[int],
    ) -> LLMResponse:
        provider = self._select_chat_provider(use_fallback=use_fallback)
        meta = self._describe_provider(provider, request.model)
        retry_count = (
            max_retries if max_retries is not None else self.max_retries
        )
        last_error: Optional[Exception] = None

        for attempt in range(retry_count):
            try:
                return await _chat_attempt(
                    provider, meta, request, attempt=attempt
                )
            except (LLMTimeoutError, LLMProviderError) as error:
                last_error = error
                if _is_non_retryable_provider_error(error):
                    break
                if attempt < retry_count - 1:
                    await asyncio.sleep(min(2**attempt, _MAX_BACKOFF_SECONDS))

        if not use_fallback and self.fallback:
            try:
                return await self._execute_chat(
                    request, use_fallback=True, max_retries=max_retries
                )
            except LLMServiceError as fallback_error:
                logger.warning(
                    "Fallback provider also failed: %s", fallback_error
                )

        raise LLMServiceError(
            f"LLM request failed after {retry_count} retries: {last_error}"
        )

    async def chat(
        self,
        messages: List[LLMMessage],
        temperature: Optional[float] = None,
        response_format: Optional[Dict] = None,
        max_tokens: int = _DEFAULT_CHAT_MAX_TOKENS,
        use_fallback: bool = False,
        model: Optional[str] = None,
        max_retries: Optional[int] = None,
    ) -> LLMResponse:
        """Send chat completion with bounded retries and optional fallback."""
        temp = (
            temperature if temperature is not None else settings.LLM_TEMPERATURE
        )
        request = ChatRequest(
            messages=messages,
            temperature=temp,
            max_tokens=max_tokens,
            model=model,
            response_format=response_format,
        )
        return await self._execute_chat(
            request, use_fallback=use_fallback, max_retries=max_retries
        )

    def _available_stream_providers(
        self,
    ) -> list[tuple[str, OpenAICompatibleProvider]]:
        providers: list[tuple[str, OpenAICompatibleProvider]] = []
        if self.primary and self.primary.is_available():
            providers.append(("primary", self.primary))
        if self.fallback and self.fallback.is_available():
            providers.append(("fallback", self.fallback))
        if not providers:
            raise LLMServiceError("No LLM provider available")
        return providers

    def _trace_stream_outcome(
        self,
        provider: OpenAICompatibleProvider,
        model: Optional[str],
        started: float,
        *,
        index: int,
        output_characters: int = 0,
        emitted_any_chunk: bool = False,
        error: Optional[Exception] = None,
    ) -> None:
        meta = self._describe_provider(provider, model)
        emit_trace_event(
            event_type="llm",
            event_name="chat_stream",
            status="error" if error else "ok",
            provider=meta.provider_name,
            model=meta.model,
            duration_ms=round((time.monotonic() - started) * _MS_PER_SECOND, 2),
            retry_count=index,
            error_code=type(error).__name__ if error else None,
            attributes=(
                {"emittedOutput": emitted_any_chunk}
                if error
                else {"outputCharacters": output_characters}
            ),
        )

    async def _stream_from_provider(
        self,
        provider: OpenAICompatibleProvider,
        request: ChatRequest,
        progress: _StreamProgress,
        *,
        index: int,
    ) -> AsyncGenerator[str, None]:
        started = time.monotonic()
        try:
            async for chunk in provider.chat_stream(
                messages=request.messages,
                temperature=request.temperature,
                max_tokens=request.max_tokens,
                model=request.model,
            ):
                progress.record(chunk)
                yield chunk
        except (LLMTimeoutError, LLMProviderError) as error:
            self._trace_stream_outcome(
                provider,
                request.model,
                started,
                index=index,
                emitted_any_chunk=progress.emitted_any_chunk,
                error=error,
            )
            raise
        self._trace_stream_outcome(
            provider,
            request.model,
            started,
            index=index,
            output_characters=progress.output_characters,
        )

    async def chat_stream(
        self,
        messages: List[LLMMessage],
        temperature: Optional[float] = None,
        max_tokens: int = _DEFAULT_STREAM_MAX_TOKENS,
        model: Optional[str] = None,
    ) -> AsyncGenerator[str, None]:
        """Stream chat chunks, falling back only before the first chunk."""
        providers = self._available_stream_providers()
        temp = (
            temperature if temperature is not None else settings.LLM_TEMPERATURE
        )
        request = ChatRequest(
            messages=messages,
            temperature=temp,
            max_tokens=max_tokens,
            model=model,
            stream=True,
        )
        last_error: Optional[Exception] = None

        for index, (provider_name, provider) in enumerate(providers):
            progress = _StreamProgress()
            try:
                async for chunk in self._stream_from_provider(
                    provider, request, progress, index=index
                ):
                    yield chunk
                return
            except (LLMTimeoutError, LLMProviderError) as error:
                last_error = error
                has_next_provider = index < len(providers) - 1
                if progress.emitted_any_chunk or not has_next_provider:
                    break
                logger.warning(
                    "Stream chat failed on %s provider before first chunk, "
                    "trying fallback: %s",
                    provider_name,
                    error,
                )

        raise LLMServiceError(f"LLM stream failed: {last_error}")

    async def chat_json(
        self,
        *,
        system_prompt: str,
        user_prompt: str,
        temperature: Optional[float] = None,
        max_tokens: int = _DEFAULT_CHAT_MAX_TOKENS,
        model: Optional[str] = None,
        max_retries: Optional[int] = None,
    ) -> Dict[str, Any]:
        """Send a JSON-mode chat request and parse the JSON object response."""
        messages = [
            LLMMessage(role="system", content=system_prompt),
            LLMMessage(role="user", content=user_prompt),
        ]
        response = await self.chat(
            messages=messages,
            temperature=temperature,
            response_format=_JSON_OBJECT_FORMAT,
            max_tokens=max_tokens,
            model=model,
            max_retries=max_retries,
        )
        try:
            return json.loads(response.content, strict=False)
        except json.JSONDecodeError as error:
            raise LLMServiceError(
                f"Failed to parse JSON response: {error}"
            ) from error


class _LLMClientRegistry:
    def __init__(self) -> None:
        self._client: Optional[UnifiedLLMClient] = None

    def get(self) -> UnifiedLLMClient:
        if self._client is None:
            self._client = UnifiedLLMClient()
        return self._client

    def close(self) -> None:
        self._client = None


_client_registry = _LLMClientRegistry()


def get_llm_client() -> UnifiedLLMClient:
    """Get or create LLM client singleton"""
    return _client_registry.get()


def close_llm_client() -> None:
    """Close LLM client connections"""
    _client_registry.close()
