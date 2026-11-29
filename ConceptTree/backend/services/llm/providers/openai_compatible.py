"""OpenAI SDK compatible provider (works with MiMo, Kimi, OpenAI, etc.)"""

from __future__ import annotations

import base64
from contextlib import contextmanager
from typing import Any, AsyncGenerator, Dict, Iterator, Optional, Sequence

import httpx
from openai import APIConnectionError, APIError, APITimeoutError, AsyncOpenAI

from .base import (
    BaseLLMProvider,
    ChatRequest,
    ImageRequest,
    LLMMessage,
    LLMResponse,
)

_KIMI_K3_MODEL = "kimi-k3"
_OPENROUTER_DEFAULT_BASE_URL = "https://openrouter.ai/api/v1"
_OPENROUTER_MAX_ATTEMPTS = 2
_OPENROUTER_SIZE_MAP = {
    "0.5K": "0.5K",
    "1K": "1K",
    "2K": "2K",
    "4K": "4K",
    "512x512": "1K",
    "768x768": "1K",
    "1024x1024": "1K",
    "1536x1536": "2K",
    "2048x2048": "2K",
}


class LLMProviderError(Exception):
    """LLM provider specific error"""

    def __init__(self, message: str, status_code: Optional[int] = None):
        super().__init__(message)
        self.status_code = status_code


class LLMTimeoutError(Exception):
    """LLM request timeout"""


def _is_temperature_constraint_error(error: APIError) -> bool:
    return (
        getattr(error, "status_code", None) == 400
        and "temperature" in str(error).lower()
    )


class OpenAICompatibleProvider(BaseLLMProvider):
    """Provider using the OpenAI SDK against compatible chat APIs."""

    def __init__(
        self,
        api_key: str,
        base_url: Optional[str] = None,
        model: str = "",
        timeout: int = 30,
        reasoning_effort: Optional[str] = None,
    ):
        super().__init__(api_key, base_url, model, timeout)
        self.reasoning_effort = reasoning_effort

        self._client_kwargs: Dict[str, Any] = {
            "api_key": api_key,
            "timeout": timeout,
            "http_client": httpx.AsyncClient(timeout=timeout, trust_env=False),
        }
        if base_url:
            self._client_kwargs["base_url"] = base_url
        self._client: Optional[AsyncOpenAI] = None

    @property
    def client(self) -> AsyncOpenAI:
        if self._client is None:
            self._client = AsyncOpenAI(**self._client_kwargs)
        return self._client

    def is_available(self) -> bool:
        """Check if API key is configured"""
        key = (self.api_key or "").strip()
        return bool(key and not (key.startswith("<<") and key.endswith(">>")))

    @contextmanager
    def _translate_sdk_errors(self, operation: str) -> Iterator[None]:
        try:
            yield
        except APITimeoutError as error:
            raise LLMTimeoutError(
                f"{operation} timed out after {self.timeout}s"
            ) from error
        except APIConnectionError as error:
            raise LLMProviderError(
                f"Connection error during {operation}: {error}"
            ) from error
        except APIError as error:
            raise LLMProviderError(
                f"API error during {operation}: "
                f"{getattr(error, 'message', str(error))}",
                status_code=getattr(error, "status_code", None),
            ) from error
        except LLMProviderError:
            raise
        except Exception as error:
            raise LLMProviderError(
                f"Unexpected error during {operation}: {error}"
            ) from error

    def _build_chat_request(self, request: ChatRequest) -> Dict[str, Any]:
        selected_model = request.model or self.model
        request_kwargs: Dict[str, Any] = {
            "model": selected_model,
            "messages": [
                {"role": msg.role, "content": msg.content}
                for msg in request.messages
            ],
        }
        if request.stream:
            request_kwargs["stream"] = True
        if selected_model == _KIMI_K3_MODEL:
            request_kwargs["max_completion_tokens"] = request.max_tokens
            if self.reasoning_effort:
                request_kwargs["reasoning_effort"] = self.reasoning_effort
        else:
            request_kwargs["temperature"] = request.temperature
            request_kwargs["max_tokens"] = request.max_tokens
        if request.response_format:
            request_kwargs["response_format"] = request.response_format
        return request_kwargs

    async def _create_with_temperature_fallback(
        self, request_kwargs: Dict[str, Any]
    ) -> Any:
        try:
            return await self.client.chat.completions.create(**request_kwargs)
        except APIError as error:
            is_kimi = request_kwargs.get("model") == _KIMI_K3_MODEL
            if is_kimi or not _is_temperature_constraint_error(error):
                raise
            retry_kwargs = {**request_kwargs, "temperature": 1}
            return await self.client.chat.completions.create(**retry_kwargs)

    async def _complete(self, request: ChatRequest) -> LLMResponse:
        with self._translate_sdk_errors("chat request"):
            payload = self._build_chat_request(request)
            response = await self._create_with_temperature_fallback(payload)
            return self._parse_chat_response(response)

    async def chat(
        self,
        messages: Sequence[LLMMessage],
        temperature: float = 0.7,
        response_format: Optional[Dict] = None,
        max_tokens: int = 4096,
        model: Optional[str] = None,
    ) -> LLMResponse:
        """Send a non-streaming chat completion request."""
        request = ChatRequest(
            messages=messages,
            temperature=temperature,
            max_tokens=max_tokens,
            model=model,
            response_format=response_format,
        )
        return await self._complete(request)

    def _parse_chat_response(self, response: Any) -> LLMResponse:
        if not response.choices:
            raise LLMProviderError("Empty response from API")
        choice = response.choices[0]
        content = choice.message.content
        if content is None or content.strip() == "":
            raise LLMProviderError(
                f"API returned empty content "
                f"(finish_reason={choice.finish_reason}). "
                "Possible causes: max_tokens too low for reasoning model."
            )
        usage = None
        if response.usage:
            usage = {
                "prompt_tokens": response.usage.prompt_tokens,
                "completion_tokens": response.usage.completion_tokens,
                "total_tokens": response.usage.total_tokens,
            }
        return LLMResponse(
            content=content,
            usage=usage,
            model=response.model,
            finish_reason=choice.finish_reason,
        )

    async def _download_image_bytes(self, image_url: str) -> bytes:
        async with httpx.AsyncClient(
            timeout=self.timeout, trust_env=False
        ) as client:
            downloaded = await client.get(image_url)
            downloaded.raise_for_status()
            return downloaded.content

    async def _generate_openai_image(self, request: ImageRequest) -> bytes:
        response = await self.client.images.generate(
            model=request.model,
            prompt=request.prompt,
            n=1,
            size=request.size,
            response_format="b64_json",
        )
        image = response.data[0]
        b64 = getattr(image, "b64_json", None)
        if b64:
            return base64.b64decode(b64)
        image_url = getattr(image, "url", None)
        if image_url:
            return await self._download_image_bytes(image_url)
        raise LLMProviderError("Image API returned neither b64_json nor url")

    async def generate_image(
        self,
        prompt: str,
        *,
        model: str = "openai/gpt-image-2",
        size: str = "1024x1024",
        quality: str = "standard",
    ) -> bytes:
        """Generate an image and return the raw image bytes."""
        request = ImageRequest(
            prompt=prompt, model=model, size=size, quality=quality
        )
        if self.base_url and "openrouter.ai" in self.base_url:
            return await self._generate_openrouter_image(request)
        with self._translate_sdk_errors("image generation"):
            try:
                return await self._generate_openai_image(request)
            except httpx.HTTPError as error:
                raise LLMProviderError(
                    f"Image download failed: {error}"
                ) from error

    def _build_openrouter_payload(
        self, request: ImageRequest
    ) -> Dict[str, Any]:
        payload: Dict[str, Any] = {
            "model": request.model,
            "messages": [{"role": "user", "content": request.prompt}],
            "modalities": ["image", "text"],
            "stream": False,
        }
        image_config: Dict[str, Any] = {}
        image_size = _OPENROUTER_SIZE_MAP.get(request.size)
        if image_size:
            image_config["image_size"] = image_size
        if request.quality and request.quality != "standard":
            image_config["quality"] = request.quality
        if image_config:
            payload["image_config"] = image_config
        return payload

    def _extract_openrouter_image_url(self, data: Dict[str, Any]) -> str:
        message = (data.get("choices") or [{}])[0].get("message") or {}
        images = message.get("images") or []
        if not images:
            content = str(message.get("content") or "").strip()
            detail = f": {content[:200]}" if content else ""
            raise LLMProviderError(
                f"OpenRouter image response contained no images{detail}"
            )
        image_url = (images[0].get("image_url") or {}).get("url")
        if not image_url:
            raise LLMProviderError(
                "OpenRouter image response missing image_url.url"
            )
        return image_url

    async def _post_openrouter_image(
        self, payload: Dict[str, Any]
    ) -> Dict[str, Any]:
        base_url = (self.base_url or _OPENROUTER_DEFAULT_BASE_URL).rstrip("/")
        headers = {
            "Authorization": f"Bearer {self.api_key}",
            "Content-Type": "application/json",
        }
        async with httpx.AsyncClient(
            timeout=self.timeout, trust_env=False
        ) as client:
            response = await client.post(
                f"{base_url}/chat/completions",
                headers=headers,
                json=payload,
            )
            response.raise_for_status()
            return response.json()

    async def _generate_openrouter_image(self, request: ImageRequest) -> bytes:
        """Call OpenRouter's chat-completions image API with one retry."""
        payload = self._build_openrouter_payload(request)
        last_error: Optional[Exception] = None
        last_attempt = _OPENROUTER_MAX_ATTEMPTS - 1
        for attempt in range(_OPENROUTER_MAX_ATTEMPTS):
            try:
                data = await self._post_openrouter_image(payload)
                image_url = self._extract_openrouter_image_url(data)
                return await self._image_url_to_bytes(image_url)
            except httpx.HTTPStatusError as error:
                body = (
                    error.response.text[:500]
                    if error.response is not None
                    else ""
                )
                status_code = (
                    error.response.status_code
                    if error.response is not None
                    else None
                )
                raise LLMProviderError(
                    f"OpenRouter image API error: {body}",
                    status_code=status_code,
                ) from error
            except httpx.TimeoutException as error:
                last_error = error
                if attempt == last_attempt:
                    raise LLMProviderError(
                        "OpenRouter image generation timed out "
                        f"after {self.timeout}s"
                    ) from error
            except httpx.RequestError as error:
                last_error = error
                if attempt == last_attempt:
                    raise LLMProviderError(
                        "Connection error during OpenRouter image "
                        f"generation: {error}"
                    ) from error

        raise LLMProviderError(
            f"OpenRouter image generation failed: {last_error}"
        )

    async def _image_url_to_bytes(self, image_url: str) -> bytes:
        if image_url.startswith("data:"):
            _, encoded = image_url.split(",", 1)
            return base64.b64decode(encoded)
        return await self._download_image_bytes(image_url)

    async def _stream(self, request: ChatRequest) -> AsyncGenerator[str, None]:
        with self._translate_sdk_errors("stream request"):
            payload = self._build_chat_request(request)
            stream = await self._create_with_temperature_fallback(payload)
            async for chunk in stream:
                if not chunk.choices:
                    continue
                delta = chunk.choices[0].delta.content
                if delta:
                    yield delta

    async def chat_stream(
        self,
        messages: Sequence[LLMMessage],
        temperature: float = 0.7,
        max_tokens: int = 1024,
        model: Optional[str] = None,
    ) -> AsyncGenerator[str, None]:
        """Stream chat completion using OpenAI SDK, yielding text chunks."""
        request = ChatRequest(
            messages=messages,
            temperature=temperature,
            max_tokens=max_tokens,
            model=model,
            stream=True,
        )
        async for chunk in self._stream(request):
            yield chunk
