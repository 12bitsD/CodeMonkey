from __future__ import annotations

from dataclasses import dataclass, field, replace
from pathlib import Path
from typing import Optional

from config import current_env
from services.llm.client import LLMClientConfig, UnifiedLLMClient

from .io import CliError


@dataclass(frozen=True)
class CliOptions:
    api_key: Optional[str] = None
    base_url: Optional[str] = None
    model: Optional[str] = None


@dataclass(frozen=True)
class CommandContext:
    llm_client: Optional[UnifiedLLMClient] = None
    state_path: Optional[Path] = None
    output_dir: Optional[Path] = None
    render: bool = False
    artifacts: dict[str, str] = field(default_factory=dict)


def build_llm_client(options: CliOptions) -> UnifiedLLMClient:
    base = LLMClientConfig.from_env(current_env())
    cfg = replace(
        base,
        api_key=options.api_key or base.api_key,
        base_url=options.base_url or base.base_url,
        model=options.model or base.model,
    )
    if not cfg.api_key.strip():
        raise CliError(
            "MISSING_LLM_CONFIG",
            "LLM API key is required: set LLM_API_KEY or pass --api-key",
        )
    return UnifiedLLMClient(config=cfg)
