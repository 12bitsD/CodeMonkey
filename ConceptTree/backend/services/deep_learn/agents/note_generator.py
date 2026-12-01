from __future__ import annotations

import json
import logging
from pathlib import Path
from typing import Optional

from models_deep_learn import NoteGeneratorOutput, SessionState
from services.llm.client import UnifiedLLMClient, get_llm_client
from services.llm.language import ZH_CN, apply_response_language
from services.llm.providers import LLMMessage

logger = logging.getLogger(__name__)

_CONFIG_PATH = (
    Path(__file__).resolve().parents[2]
    / "llm"
    / "configs"
    / "deep_learn_note_gen.json"
)
_MAX_TURNS_FOR_NOTE = 20
_VISUAL_KINDS = {
    "mermaid",
    "diagram",
    "illustration_offer",
    "dalle_image",
    "dalle_pending",
}


def _load_system_prompt(node_name: str, node_why: str) -> tuple[dict, str]:
    """Load config and render system_prompt placeholders."""
    with open(_CONFIG_PATH, encoding="utf-8") as f:
        config = json.load(f)
    model_params = config.get("model_params", {})
    sys_prompt = config.get("system_prompt", "")
    sys_prompt = sys_prompt.replace("{{node_name}}", node_name)
    sys_prompt = sys_prompt.replace(
        "{{node_why}}", node_why or "深入理解该知识点"
    )
    return model_params, sys_prompt


def _summarize_turns(
    recent_turns: list[dict], max_turns: int = _MAX_TURNS_FOR_NOTE
) -> str:
    """Convert recent_turns to a compact text summary for the prompt."""
    if not recent_turns:
        return "（无对话记录）"
    lines: list[str] = []
    for turn in recent_turns[-max_turns:]:
        if turn.get("kind", "text") in _VISUAL_KINDS:
            continue
        role = turn.get("role", "unknown")
        content = turn.get("content", "")
        if isinstance(content, list):
            content = " / ".join(str(c) for c in content)
        prefix = "AI" if role == "assistant" else "用户"
        lines.append(f"{prefix}: {str(content)[:200]}")
    return "\n".join(lines) or "（无文字对话记录）"


class NoteGeneratorAgent:
    def __init__(self, llm_client: Optional[UnifiedLLMClient] = None) -> None:
        self._llm_client = llm_client

    @property
    def _llm(self) -> UnifiedLLMClient:
        return getattr(self, "_llm_client", None) or get_llm_client()

    async def generate(
        self,
        *,
        session: SessionState,
        node_name: str,
        node_why: str,
        language: str = ZH_CN,
    ) -> NoteGeneratorOutput:
        concepts_covered = [
            session.what_list[i]
            for i in range(len(session.what_list))
            if session.concepts_status.get(str(i)) in ("done", "skipped")
        ]
        covered_text = ", ".join(concepts_covered)
        turns_summary = _summarize_turns(session.recent_turns)
        user_prompt = (
            f"本次学习覆盖的概念：{covered_text or '（无记录）'}\n"
            f"弱点记录：{', '.join(session.weak_points) or '（无）'}\n"
            f"对话摘要：\n{turns_summary}"
        )
        model_params, sys_prompt = _load_system_prompt(node_name, node_why)
        sys_prompt = apply_response_language(sys_prompt, language)
        messages = [
            LLMMessage(role="system", content=sys_prompt),
            LLMMessage(role="user", content=user_prompt),
        ]
        response = await self._llm.chat(
            messages=messages,
            temperature=model_params.get("temperature", 0.7),
            max_tokens=model_params.get("max_tokens", 2000),
        )
        content = response.content.strip() if response.content else ""
        if content:
            return NoteGeneratorOutput(content=content)
        if language == ZH_CN:
            fallback = (
                f"# {node_name} 学习笔记\n\n本次深度学习已完成。\n\n"
                f"覆盖概念：{covered_text}"
            )
        else:
            fallback = (
                f"# {node_name} Learning Notes\n\n"
                "This Deep Learn session is complete.\n\n"
                f"Concepts covered: {covered_text}"
            )
        return NoteGeneratorOutput(content=fallback)
