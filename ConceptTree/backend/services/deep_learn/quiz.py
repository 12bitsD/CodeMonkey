from __future__ import annotations

from dataclasses import dataclass
import logging
from typing import Optional

from services.llm.client import (
    LLMServiceError,
    UnifiedLLMClient,
    get_llm_client,
)
from services.llm.language import ZH_CN, apply_response_language

from .state_machine import DEFAULT_TEST_TOTAL

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class QuizSpec:
    node_name: str
    what_list: list[str]
    weak_points: list[str]
    language: str = ZH_CN


def _fallback_test_questions(
    node_name: str, what_list: list[str], language: str
) -> list[str]:
    first_concept = what_list[0] if what_list else node_name
    if language == ZH_CN:
        return [
            f"请用自己的话解释 {first_concept} 的核心原理。",
            f"举一个 {node_name} 在实际场景中的应用例子。",
            f"列举学习 {node_name} 时常见的误区或陷阱。",
        ]
    return [
        f"Explain the core principle of {first_concept} in your own words.",
        f"Give one practical example of {node_name}.",
        f"Identify common misconceptions or pitfalls when learning {node_name}.",
    ]


async def _generate_test_questions(
    spec: QuizSpec,
    llm_client: Optional[UnifiedLLMClient] = None,
) -> list[str]:
    system = (
        f"你是出题专家。根据节点内容生成 {DEFAULT_TEST_TOTAL} 道综合测试题，"
        "测试用户对整个节点的掌握程度。仅返回 JSON："
        '{"questions": ["题1","题2","题3"]}'
    )
    system = apply_response_language(system, spec.language, json_mode=True)
    weak_str = "、".join(spec.weak_points) if spec.weak_points else "无"
    user = (
        f"节点：{spec.node_name}\n"
        f"概念列表：{spec.what_list}\n"
        f"已知弱点：{weak_str}\n"
        f"请出 {DEFAULT_TEST_TOTAL} 道综合测试题，覆盖核心概念，兼顾弱点。"
    )
    client = llm_client or get_llm_client()
    try:
        raw = await client.chat_json(
            system_prompt=system,
            user_prompt=user,
            temperature=0.4,
            max_tokens=800,
        )
        questions = raw.get("questions", [])
        if len(questions) >= DEFAULT_TEST_TOTAL:
            return questions[:DEFAULT_TEST_TOTAL]
    except LLMServiceError as error:
        logger.error("_generate_test_questions failed: %s", error)
    return _fallback_test_questions(
        spec.node_name, spec.what_list, spec.language
    )
