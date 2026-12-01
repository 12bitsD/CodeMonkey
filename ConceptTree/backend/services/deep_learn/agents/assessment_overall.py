from __future__ import annotations

import json
import logging
from pathlib import Path
from typing import Optional

from models_deep_learn import AssessmentOverallOutput
from services.llm.client import (
    LLMServiceError,
    UnifiedLLMClient,
    get_llm_client,
)
from services.llm.language import ZH_CN, apply_response_language

logger = logging.getLogger(__name__)

_CONFIG_PATH = (
    Path(__file__).resolve().parents[2]
    / "llm"
    / "configs"
    / "deep_learn_assessment_overall.json"
)


def _load_system_prompt() -> str:
    with open(_CONFIG_PATH, "r", encoding="utf-8") as f:
        return json.load(f)["system_prompt"]


def _fallback(language: str) -> AssessmentOverallOutput:
    reason = (
        "评估服务暂不可用"
        if language == ZH_CN
        else "Assessment is temporarily unavailable."
    )
    return AssessmentOverallOutput(
        passed=False,
        confidence=0.0,
        ready_for_test=False,
        reason=reason,
    )


class AssessmentOverallAgent:
    def __init__(
        self,
        llm_client: Optional[UnifiedLLMClient] = None,
        *,
        strict_errors: bool = False,
    ) -> None:
        self._llm_client = llm_client
        self._strict_errors = strict_errors
        self._system_prompt: str | None = None

    @property
    def _llm(self) -> UnifiedLLMClient:
        return getattr(self, "_llm_client", None) or get_llm_client()

    def _get_system_prompt(self) -> str:
        if self._system_prompt is None:
            self._system_prompt = _load_system_prompt()
        return self._system_prompt

    async def _evaluate(
        self, *, user_prompt: str, language: str, operation: str
    ) -> AssessmentOverallOutput:
        system_prompt = apply_response_language(
            self._get_system_prompt(),
            language,
            json_mode=True,
        )
        try:
            raw = await self._llm.chat_json(
                system_prompt=system_prompt,
                user_prompt=user_prompt,
                temperature=0.3,
                max_tokens=1024,
            )
            return AssessmentOverallOutput(**raw)
        except (LLMServiceError, ValueError, TypeError) as e:
            if self._strict_errors and isinstance(e, LLMServiceError):
                raise
            logger.error("AssessmentOverallAgent.%s failed: %s", operation, e)
            return _fallback(language)

    async def run_readiness(
        self,
        *,
        node_name: str,
        concepts_done: list[str],
        concepts_skipped: list[str],
        weak_points: list[str],
        language: str = ZH_CN,
    ) -> AssessmentOverallOutput:
        user_prompt = (
            f"[场景标识] A（readiness — 判断是否准备好测试）\n"
            f"[节点] {node_name}\n"
            f"[已完成概念] {concepts_done}\n"
            f"[已跳过概念] {concepts_skipped}\n"
            f"[已记录弱点] {weak_points}\n"
            "请判断用户是否准备好进行综合测试，填写 ready_for_test 字段。"
        )
        return await self._evaluate(
            user_prompt=user_prompt,
            language=language,
            operation="run_readiness",
        )

    async def run_final_judge(
        self,
        *,
        node_name: str,
        test_qa_pairs: list[dict],
        weak_points: list[str],
        language: str = ZH_CN,
    ) -> AssessmentOverallOutput:
        qa_json = json.dumps(test_qa_pairs, ensure_ascii=False)
        user_prompt = (
            f"[场景标识] B（test — 判断综合测试是否通过）\n"
            f"[节点] {node_name}\n"
            f"[测试问答记录] {qa_json}\n"
            f"[已记录弱点] {weak_points}\n"
            "请判断用户是否真正掌握该节点，填写 passed 字段；"
            "ready_for_test 直接等于 passed。"
        )
        return await self._evaluate(
            user_prompt=user_prompt,
            language=language,
            operation="run_final_judge",
        )
