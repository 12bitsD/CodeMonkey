"""MemoryUpdateAgent — LLM session summarization and pattern aggregation."""

from __future__ import annotations

import json
import logging
from datetime import datetime, timezone
from pathlib import Path
from typing import Optional

from models_memory import (
    EpisodicRecord,
    ProceduralPattern,
    VALID_PROCEDURAL_KEYS,
)
from services.llm.client import (
    LLMServiceError,
    UnifiedLLMClient,
    get_llm_client,
)

logger = logging.getLogger(__name__)

_CONFIG_PATH = (
    Path(__file__).resolve().parents[2]
    / "llm"
    / "configs"
    / "deep_learn_memory_update.json"
)
_SUMMARY_FALLBACK = "（自动摘要生成失败，请人工查看 conversation_history）"
_AGENT_ERRORS = (LLMServiceError, ValueError, TypeError, KeyError, OSError)

_VALID_VALUES: dict[str, Optional[set[str]]] = {
    "effective_analogy_type": {"code", "math", "daily", "visual"},
    "optimal_question_density": {"1", "2", "3"},
    "preferred_explanation_order": {"concrete_first", "abstract_first"},
    "common_misconception_pattern": None,
    "ideal_pace": {"slow", "normal", "fast"},
}


def _load_config() -> dict:
    with open(_CONFIG_PATH, "r", encoding="utf-8") as f:
        return json.load(f)


def _parse_pattern_item(item: dict, *, now: str) -> Optional[ProceduralPattern]:
    key = item.get("key", "")
    value = str(item.get("value", ""))
    confidence = float(item.get("confidence", 0.5))
    if key not in VALID_PROCEDURAL_KEYS:
        logger.warning("aggregate_procedural: unknown key '%s', skipping", key)
        return None
    allowed = _VALID_VALUES.get(key)
    if allowed is not None and value not in allowed:
        logger.warning(
            "aggregate_procedural: invalid value '%s' for key '%s', skipping",
            value,
            key,
        )
        return None
    return ProceduralPattern(
        user_id="",
        pattern_key=key,
        pattern_value=value,
        confidence=max(0.0, min(1.0, confidence)),
        sample_count=1,
        updated_at=now,
    )


def _parse_patterns(items: list[dict]) -> list[ProceduralPattern]:
    now = datetime.now(timezone.utc).isoformat()
    result: list[ProceduralPattern] = []
    seen_keys: set[str] = set()
    for item in items:
        pattern = _parse_pattern_item(item, now=now)
        if pattern is None or pattern.pattern_key in seen_keys:
            continue
        seen_keys.add(pattern.pattern_key)
        result.append(pattern)
    return result


class MemoryUpdateAgent:
    def __init__(self, llm_client: Optional[UnifiedLLMClient] = None) -> None:
        self._llm_client = llm_client
        self._config: Optional[dict] = None

    @property
    def _llm(self) -> UnifiedLLMClient:
        return getattr(self, "_llm_client", None) or get_llm_client()

    def _get_config(self) -> dict:
        if self._config is None:
            self._config = _load_config()
        return self._config

    async def _run_prompt(self, *, user: str) -> dict:
        cfg = self._get_config()
        params = cfg.get("model_params", {})
        return await self._llm.chat_json(
            system_prompt=cfg["system_prompt"],
            user_prompt=user,
            temperature=params.get("temperature", 0.4),
            max_tokens=params.get("max_tokens", 1200),
        )

    async def summarize(
        self,
        *,
        session_data: dict,
        concepts_covered: list[str],
        test_results: list[dict],
    ) -> str:
        try:
            user = (
                "【场景 A · summarize】\n"
                f"concepts_covered: {concepts_covered}\n"
                f"test_results: {json.dumps(test_results, ensure_ascii=False)}\n"
                f"session_data: {json.dumps(session_data, ensure_ascii=False)}"
            )
            raw = await self._run_prompt(user=user)
            return raw.get("summary", _SUMMARY_FALLBACK)
        except _AGENT_ERRORS as e:
            logger.error("MemoryUpdateAgent.summarize failed: %s", e)
            return _SUMMARY_FALLBACK

    async def aggregate_procedural(
        self, *, recent_records: list[EpisodicRecord]
    ) -> list[ProceduralPattern]:
        try:
            summaries = [
                f"- session {i + 1}: {r.summary}"
                for i, r in enumerate(recent_records)
            ]
            user = (
                "【场景 B · aggregate_procedural】\n最近 session 摘要：\n"
                + "\n".join(summaries)
            )
            raw = await self._run_prompt(user=user)
            return _parse_patterns(raw.get("patterns", []))
        except _AGENT_ERRORS as e:
            logger.error("MemoryUpdateAgent.aggregate_procedural failed: %s", e)
            return []
