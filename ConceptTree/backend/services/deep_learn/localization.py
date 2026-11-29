from __future__ import annotations

import json
import logging
import re
from typing import Any, Callable

from services.llm.client import LLMServiceError
from services.llm.language import ZH_CN

logger = logging.getLogger(__name__)

EN_US = "en-US"
_CJK_PATTERN = re.compile(r"[\u3400-\u9fff]")


def _source_node_meta(node_meta: dict) -> dict:
    return {
        "node_name": str(node_meta.get("node_name") or ""),
        "node_why": str(node_meta.get("node_why") or ""),
        "what_list": [str(item) for item in (node_meta.get("what_list") or [])],
    }


def _needs_translation(source: dict, target_language: str) -> bool:
    combined = " ".join(
        [source["node_name"], source["node_why"], *source["what_list"]]
    )
    has_cjk = bool(_CJK_PATTERN.search(combined))
    if target_language == EN_US:
        return has_cjk
    return not has_cjk


def _is_valid_translation(translated: dict, expected_count: int) -> bool:
    translated_list = translated.get("what_list")
    if not isinstance(translated.get("node_name"), str):
        return False
    if not isinstance(translated.get("node_why"), str):
        return False
    if not isinstance(translated_list, list):
        return False
    if len(translated_list) != expected_count:
        return False
    return all(
        isinstance(item, str) and item.strip() for item in translated_list
    )


async def _translate_node_meta(
    source: dict, target_language: str, get_client: Callable[[], Any]
) -> dict:
    target_name = (
        "natural English" if target_language == EN_US else "Simplified Chinese"
    )
    system_prompt = (
        f"Translate learning-map metadata into {target_name}. "
        "Preserve technical meaning, formulas, symbols, library names, "
        "and list order. Do not add explanations. Return only a JSON "
        "object with exactly these keys: node_name (string), "
        "node_why (string), what_list (array of strings)."
    )
    translated = await get_client().chat_json(
        system_prompt=system_prompt,
        user_prompt=json.dumps(source, ensure_ascii=False),
        temperature=0.0,
        max_tokens=1200,
        max_retries=2,
    )
    expected_count = len(source["what_list"])
    if not _is_valid_translation(translated, expected_count):
        raise ValueError("localized node metadata has an invalid shape")
    return {
        "node_name": translated["node_name"].strip(),
        "node_why": translated["node_why"].strip(),
        "what_list": [item.strip() for item in translated["what_list"]],
    }


class NodeLocalizer:
    """Owns the localized node-metadata cache for one service instance."""

    def __init__(self, get_client: Callable[[], Any]) -> None:
        self._get_client = get_client
        self._cache: dict[str, dict] = {}

    async def localize(self, node_meta: dict, language: str) -> dict:
        target_language = ZH_CN if language == ZH_CN else EN_US
        source = _source_node_meta(node_meta)
        if not _needs_translation(source, target_language):
            return source

        cache_key = json.dumps(
            {"language": target_language, "source": source},
            ensure_ascii=False,
            sort_keys=True,
        )
        cached = self._cache.get(cache_key)
        if cached:
            return dict(cached)

        try:
            result = await _translate_node_meta(
                source, target_language, self._get_client
            )
            self._cache[cache_key] = result
            return dict(result)
        except (LLMServiceError, ValueError, TypeError, KeyError) as error:
            logger.warning(
                "node metadata localization failed; using source text: %s",
                error,
            )
            return source
