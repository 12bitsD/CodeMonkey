from __future__ import annotations

import json
import logging
import re
from difflib import SequenceMatcher
from pathlib import Path
from typing import Optional

from models_deep_learn import AssessmentPerQuestionOutput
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
    / "deep_learn_assessment_per_question.json"
)


def _load_system_prompt() -> str:
    with open(_CONFIG_PATH, "r", encoding="utf-8") as f:
        return json.load(f)["system_prompt"]


def _normalize_for_similarity(value: str) -> str:
    return re.sub(r"[\W_]+", "", value or "", flags=re.UNICODE).lower()


def _looks_like_question_copy(question: str, answer: str) -> bool:
    q = _normalize_for_similarity(question)
    a = _normalize_for_similarity(answer)
    if len(q) < 16 or len(a) < 16:
        return False
    if q in a and len(a) <= int(len(q) * 1.35):
        return True
    return SequenceMatcher(None, q, a).ratio() >= 0.82


def _looks_too_thin(answer: str) -> bool:
    normalized = _normalize_for_similarity(answer)
    return len(normalized) < 24


def _heuristic_rejection(
    *, is_chinese: bool, is_copy: bool, prev_wrong_count: int
) -> AssessmentPerQuestionOutput:
    if is_copy:
        explanation = (
            "这更像是在复述题目，还不能证明你已经理解。"
            if is_chinese
            else "This mostly repeats the question and does not yet "
            "demonstrate understanding."
        )
        feedback = (
            "请用自己的话回答：给出核心原理、关键判断依据，并补一个具体例子或推理过程。"
            if is_chinese
            else "Answer in your own words: state the core principle, explain "
            "the deciding evidence, and add one concrete example or reasoning path."
        )
        weakness = (
            "机械复述题目"
            if is_chinese
            else "Repeated the question mechanically"
        )
    else:
        explanation = (
            "回答太短，还看不出完整理解。"
            if is_chinese
            else "The answer is too short to demonstrate a complete understanding."
        )
        feedback = (
            "请补充核心机制、你的判断依据，以及一个具体例子或推理过程。"
            if is_chinese
            else "Add the core mechanism, the basis for your judgment, "
            "and one concrete example or reasoning path."
        )
        weakness = (
            "回答缺少推理证据"
            if is_chinese
            else "Answer lacks supporting reasoning"
        )
    return AssessmentPerQuestionOutput(
        is_correct=False,
        quality_score=0.0,
        explanation=explanation,
        feedback=feedback,
        update_weak_points=[weakness],
        difficulty_delta=0,
        wrong_count=prev_wrong_count + 1,
    )


class AssessmentPerQuestionAgent:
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

    def _get_system_prompt(self, language: str) -> str:
        if self._system_prompt is None:
            self._system_prompt = _load_system_prompt()
        return apply_response_language(
            self._system_prompt, language, json_mode=True
        )

    async def run(
        self,
        *,
        concept: str,
        question: str,
        user_answer: str,
        prev_wrong_count: int,
        weak_points: list[str],
        language: str = ZH_CN,
    ) -> AssessmentPerQuestionOutput:
        is_chinese = language == ZH_CN
        if _looks_too_thin(user_answer) or _looks_like_question_copy(
            question, user_answer
        ):
            return _heuristic_rejection(
                is_chinese=is_chinese,
                is_copy=not _looks_too_thin(user_answer),
                prev_wrong_count=prev_wrong_count,
            )

        system_prompt = self._get_system_prompt(language)
        user_prompt = (
            f"[概念] {concept}\n[题目] {question}\n"
            f"[用户回答] {user_answer}\n[当前累计错误次数] {prev_wrong_count}\n"
            f"[已记录弱点] {weak_points}"
        )
        try:
            raw = await self._llm.chat_json(
                system_prompt=system_prompt,
                user_prompt=user_prompt,
                temperature=0.3,
                max_tokens=800,
            )
            output = AssessmentPerQuestionOutput(**raw)
            return output.normalize(prev_wrong_count=prev_wrong_count)
        except (LLMServiceError, ValueError, TypeError) as e:
            if self._strict_errors and isinstance(e, LLMServiceError):
                raise
            logger.error("AssessmentPerQuestionAgent failed: %s", e)
            explanation = (
                "评估暂不可用"
                if is_chinese
                else "Assessment is temporarily unavailable."
            )
            return AssessmentPerQuestionOutput(
                is_correct=False,
                quality_score=0.0,
                explanation=explanation,
                feedback="",
                wrong_count=prev_wrong_count + 1,
            )
