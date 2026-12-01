"""Unified LLM Client with retry and fallback support"""

from __future__ import annotations

import asyncio
import json
import logging
import time
from collections.abc import Mapping
from dataclasses import dataclass
from typing import Any, AsyncGenerator, Callable, Dict, List, Optional

from config import _get_env, settings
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


TraceSink = Callable[..., Any]


@dataclass
class _TraceSinkRegistry:
    sink: Optional[TraceSink] = None


_trace_sinks = _TraceSinkRegistry()


def set_default_trace_sink(sink: Optional[TraceSink]) -> None:
    """Register the process-wide trace sink used by web deployments."""
    _trace_sinks.sink = sink


@dataclass(frozen=True)
class LLMClientConfig:
    """Self-contained client settings; enables headless/BYOK usage."""

    provider: str = "kimi"
    api_key: str = ""
    base_url: str = "https://api.moonshot.cn/v1"
    model: str = "kimi-k3"
    timeout: int = 120
    max_retries: int = 2
    temperature: float = 0.7
    reasoning_effort: str = "low"
    fallback_enabled: bool = False
    fallback_provider: str = "openai"
    fallback_api_key: str = ""
    fallback_base_url: str = ""
    fallback_model: str = "gpt-4o-mini"
    image_provider: str = "openrouter"
    image_api_key: str = ""
    image_base_url: str = "https://openrouter.ai/api/v1"
    image_model: str = "openai/gpt-5.4-image-2"
    image_timeout: int = 300

    @classmethod
    def from_env(cls, env: Mapping[str, str]) -> "LLMClientConfig":
        return cls(
            provider=_get_env("LLM_PROVIDER", "kimi", env),
            api_key=_get_env("LLM_API_KEY", "", env),
            base_url=_get_env(
                "LLM_BASE_URL", "https://api.moonshot.cn/v1", env
            ),
            model=_get_env("LLM_MODEL", "kimi-k3", env),
            timeout=int(_get_env("LLM_TIMEOUT", "120", env)),
            max_retries=int(_get_env("LLM_MAX_RETRIES", "2", env)),
            temperature=float(_get_env("LLM_TEMPERATURE", "0.7", env)),
            reasoning_effort=_get_env("LLM_REASONING_EFFORT", "low", env),
        )

    @classmethod
    def from_settings(cls, source: Any) -> "LLMClientConfig":
        return cls(
            provider=source.LLM_PROVIDER,
            api_key=source.LLM_API_KEY,
            base_url=source.LLM_BASE_URL,
            model=source.LLM_MODEL,
            timeout=source.LLM_TIMEOUT,
            max_retries=source.LLM_MAX_RETRIES,
            temperature=source.LLM_TEMPERATURE,
            reasoning_effort=source.LLM_REASONING_EFFORT,
            fallback_enabled=source.LLM_FALLBACK_ENABLED,
            fallback_provider=source.LLM_FALLBACK_PROVIDER,
            fallback_api_key=source.LLM_FALLBACK_API_KEY,
            fallback_base_url=source.LLM_FALLBACK_BASE_URL,
            fallback_model=source.LLM_FALLBACK_MODEL,
            image_provider=source.IMAGE_PROVIDER,
            image_api_key=source.IMAGE_API_KEY,
            image_base_url=source.IMAGE_BASE_URL,
            image_model=source.IMAGE_MODEL,
            image_timeout=source.IMAGE_TIMEOUT,
        )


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


def redact_secrets(text: str, secrets: list[str] | tuple[str, ...]) -> str:
    """Replace configured API credentials in upstream errors with [REDACTED]."""
    redacted = text
    for secret in secrets:
        token = (secret or "").strip()
        if len(token) >= 4:
            redacted = redacted.replace(f"Bearer {token}", "[REDACTED]")
            redacted = redacted.replace(token, "[REDACTED]")
    return redacted


def _sanitize_provider_error(
    error: Exception, secrets: tuple[str, ...]
) -> Exception:
    safe = redact_secrets(str(error), secrets)
    if isinstance(error, LLMProviderError):
        return LLMProviderError(safe, status_code=error.status_code)
    return LLMTimeoutError(safe)


def _resolve_sink(sink: Optional[TraceSink]) -> Optional[TraceSink]:
    return sink if sink is not None else _trace_sinks.sink


@dataclass(frozen=True)
class _AttemptContext:
    meta: _ProviderCallMeta
    start: float
    request: ChatRequest
    attempt: int
    trace_sink: Optional[TraceSink] = None
    secrets: tuple[str, ...] = ()


def _trace_chat_attempt(
    ctx: _AttemptContext,
    *,
    response: Optional[LLMResponse] = None,
    error: Optional[Exception] = None,
) -> None:
    duration_ms = int((time.monotonic() - ctx.start) * _MS_PER_SECOND)
    status = "error" if error else "ok"
    logger.log(
        logging.WARNING if error else logging.INFO,
        "llm_call provider=%s model=%s attempt=%d "
        "duration_ms=%d status=%s error=%s",
        ctx.meta.label,
        ctx.meta.model,
        ctx.attempt,
        duration_ms,
        status,
        error,
    )
    sink = _resolve_sink(ctx.trace_sink)
    if sink is None:
        return
    usage = (response.usage or {}) if response else {}
    sink(
        event_type="llm",
        event_name="chat",
        status=status,
        provider=ctx.meta.provider_name,
        model=ctx.meta.model,
        duration_ms=duration_ms,
        input_tokens=usage.get("prompt_tokens"),
        output_tokens=usage.get("completion_tokens"),
        retry_count=ctx.attempt,
        error_code=type(error).__name__ if error else None,
        attributes=(
            {"responseFormat": bool(ctx.request.response_format)}
            if response
            else None
        ),
    )


async def _request_provider(
    provider: OpenAICompatibleProvider, request: ChatRequest, timeout: int
) -> LLMResponse:
    return await asyncio.wait_for(
        provider.chat(
            messages=request.messages,
            temperature=request.temperature,
            response_format=request.response_format,
            max_tokens=request.max_tokens,
            model=request.model,
        ),
        timeout=timeout,
    )


async def _chat_attempt(
    provider: OpenAICompatibleProvider,
    ctx: _AttemptContext,
    *,
    default_timeout: int,
) -> LLMResponse:
    provider_timeout = getattr(provider, "timeout", None) or default_timeout
    try:
        response = await _request_provider(
            provider, ctx.request, provider_timeout
        )
    except asyncio.TimeoutError as error:
        timeout_error = LLMTimeoutError(
            f"Request timed out after {provider_timeout}s"
        )
        _trace_chat_attempt(ctx, error=timeout_error)
        raise timeout_error from error
    except (LLMTimeoutError, LLMProviderError) as error:
        safe_error = _sanitize_provider_error(error, ctx.secrets)
        _trace_chat_attempt(ctx, error=safe_error)
        raise safe_error from error
    _trace_chat_attempt(ctx, response=response)
    return response


class UnifiedLLMClient:
    """Primary/fallback LLM client with retry, streaming, and JSON helpers."""

    def __init__(
        self,
        config: Optional[LLMClientConfig] = None,
        *,
        trace_sink: Optional[TraceSink] = None,
    ) -> None:
        self._config = config or LLMClientConfig.from_settings(settings)
        self._trace_sink = trace_sink
        self.primary = self._create_primary_provider()
        self.fallback = (
            self._create_fallback_provider()
            if self._cfg.fallback_enabled
            else None
        )
        self.image = self._create_image_provider()
        self.max_retries = self._cfg.max_retries

    @property
    def _cfg(self) -> LLMClientConfig:
        cfg = getattr(self, "_config", None)
        return (
            cfg if cfg is not None else LLMClientConfig.from_settings(settings)
        )

    def _secrets(self) -> tuple[str, ...]:
        providers = (
            getattr(self, "primary", None),
            getattr(self, "fallback", None),
            getattr(self, "image", None),
        )
        keys = [getattr(p, "api_key", "") for p in providers if p]
        cfg = self._cfg
        return tuple(
            dict.fromkeys(
                [
                    *keys,
                    cfg.api_key,
                    cfg.fallback_api_key,
                    cfg.image_api_key,
                ]
            )
        )

    def _redact(self, text: str) -> str:
        return redact_secrets(text, self._secrets())

    def _emit(self, **event: Any) -> None:
        sink = _resolve_sink(getattr(self, "_trace_sink", None))
        if sink is not None:
            sink(**event)

    def _temperature(self, override: Optional[float]) -> float:
        return override if override is not None else self._cfg.temperature

    def _create_primary_provider(self) -> OpenAICompatibleProvider:
        cfg = self._cfg
        return OpenAICompatibleProvider(
            api_key=cfg.api_key,
            base_url=cfg.base_url or None,
            model=cfg.model,
            timeout=cfg.timeout,
            reasoning_effort=cfg.reasoning_effort,
        )

    def _create_fallback_provider(self) -> Optional[OpenAICompatibleProvider]:
        cfg = self._cfg
        if not cfg.fallback_api_key:
            return None
        return OpenAICompatibleProvider(
            api_key=cfg.fallback_api_key,
            base_url=cfg.fallback_base_url or None,
            model=cfg.fallback_model,
            timeout=cfg.timeout,
        )

    def _create_image_provider(self) -> Optional[OpenAICompatibleProvider]:
        cfg = self._cfg
        if not cfg.image_api_key:
            return None
        return OpenAICompatibleProvider(
            api_key=cfg.image_api_key,
            base_url=cfg.image_base_url or None,
            model=cfg.image_model,
            timeout=cfg.image_timeout,
        )

    def _describe_provider(
        self,
        provider: OpenAICompatibleProvider,
        model: Optional[str],
    ) -> _ProviderCallMeta:
        cfg = self._cfg
        if provider is getattr(self, "fallback", None):
            return _ProviderCallMeta(
                label="fallback",
                provider_name=cfg.fallback_provider,
                model=model or cfg.fallback_model,
            )
        return _ProviderCallMeta(
            label="primary",
            provider_name=cfg.provider,
            model=model or cfg.model,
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

        request = ImageRequest(prompt=prompt, model=self._cfg.image_model)
        started = time.monotonic()
        try:
            image = await self.image.generate_image(
                prompt=request.prompt, model=request.model
            )
        except (LLMTimeoutError, LLMProviderError) as error:
            self._emit(
                event_type="image",
                event_name="generate",
                status="error",
                provider=self._cfg.image_provider,
                model=request.model,
                duration_ms=round(
                    (time.monotonic() - started) * _MS_PER_SECOND, 2
                ),
                error_code=type(error).__name__,
                attributes={"promptLength": len(prompt)},
            )
            raise _sanitize_provider_error(error, self._secrets()) from error
        self._emit(
            event_type="image",
            event_name="generate",
            provider=self._cfg.image_provider,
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
            ctx = _AttemptContext(
                meta=meta,
                start=time.monotonic(),
                request=request,
                attempt=attempt,
                trace_sink=getattr(self, "_trace_sink", None),
                secrets=self._secrets(),
            )
            try:
                return await _chat_attempt(
                    provider, ctx, default_timeout=self._cfg.timeout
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
            f"LLM request failed after {retry_count} retries: "
            f"{self._redact(str(last_error))}"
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
        temp = self._temperature(temperature)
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
        self._emit(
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
        temp = self._temperature(temperature)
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
                last_error = _sanitize_provider_error(error, self._secrets())
                has_next_provider = index < len(providers) - 1
                if progress.emitted_any_chunk or not has_next_provider:
                    break
                logger.warning(
                    "Stream chat failed on %s provider before first chunk, "
                    "trying fallback: %s",
                    provider_name,
                    last_error,
                )

        raise LLMServiceError(
            f"LLM stream failed: {self._redact(str(last_error))}"
        )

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
