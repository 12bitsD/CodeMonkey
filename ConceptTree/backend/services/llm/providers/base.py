"""Abstract base class and immutable value objects for LLM providers"""

from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from typing import Any, AsyncGenerator, Dict, Optional, Sequence


@dataclass(frozen=True)
class LLMMessage:
    """Standardized message format"""

    role: str  # "system", "user", "assistant"
    content: str


@dataclass(frozen=True)
class LLMResponse:
    """Standardized response format"""

    content: str
    usage: Optional[Dict[str, int]] = None
    model: Optional[str] = None
    finish_reason: Optional[str] = None


@dataclass(frozen=True)
class ChatRequest:
    """Immutable chat completion parameters shared across retries/fallbacks."""

    messages: Sequence[LLMMessage] = field(default_factory=tuple)
    temperature: float = 0.7
    max_tokens: int = 4096
    model: Optional[str] = None
    response_format: Optional[Dict[str, Any]] = None
    stream: bool = False


@dataclass(frozen=True)
class ImageRequest:
    """Immutable image generation parameters."""

    prompt: str
    model: str = "openai/gpt-image-2"
    size: str = "1024x1024"
    quality: str = "standard"


class BaseLLMProvider(ABC):
    """Abstract base for LLM providers"""

    def __init__(
        self,
        api_key: str,
        base_url: Optional[str] = None,
        model: str = "",
        timeout: int = 30,
    ):
        self.api_key = api_key
        self.base_url = base_url
        self.model = model
        self.timeout = timeout

    @abstractmethod
    async def chat(
        self,
        messages: Sequence[LLMMessage],
        temperature: float = 0.7,
        response_format: Optional[Dict] = None,
        max_tokens: int = 4096,
    ) -> LLMResponse:
        """Send a chat completion request and return standardized content."""

    @abstractmethod
    async def chat_stream(
        self,
        messages: Sequence[LLMMessage],
        temperature: float = 0.7,
        max_tokens: int = 1024,
        model: Optional[str] = None,
    ) -> AsyncGenerator[str, None]:
        """Stream chat completion, yielding text chunks as they arrive."""

    @abstractmethod
    def is_available(self) -> bool:
        """Check if provider is properly configured and available"""
