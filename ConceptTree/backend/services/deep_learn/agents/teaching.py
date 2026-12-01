from __future__ import annotations

import json
import logging
from dataclasses import dataclass
from pathlib import Path
from typing import AsyncGenerator, Optional

from models_deep_learn import TeachingMode, TeachingOutput
from services.llm.client import (
    LLMServiceError,
    UnifiedLLMClient,
    get_llm_client,
)
from services.llm.language import ZH_CN, apply_response_language
from services.llm.providers import LLMMessage

logger = logging.getLogger(__name__)

_CONFIG_PATH = (
    Path(__file__).resolve().parents[2]
    / "llm"
    / "configs"
    / "deep_learn_teaching.json"
)

_MODE_INSTRUCTIONS: dict[str, str] = {
    "normal": "按标准节奏讲解当前概念，然后出 3 道题。",
    "expand": "对当前概念进行更深入展开，补充细节和边界情况，然后出 3 道更深的题。",
    "reteach": "换一个全新的角度或类比重新讲解当前概念，不要重复之前的表述。",
    "probe_stuck": (
        "用户连续答错。不要继续给答案。只问一个澄清问题（你在哪一步卡住？），"
        "questions 字段返回空数组。"
    ),
    "review_weak": "用户还没准备好测试。重点复习弱点概念，出题侧重弱点。",
}

_JSON_ESCAPES = {
    '"': '"',
    "\\": "\\",
    "/": "/",
    "b": "\b",
    "f": "\f",
    "n": "\n",
    "r": "\r",
    "t": "\t",
}


@dataclass(frozen=True)
class TeachingContext:
    node_name: str
    node_why: str
    current_concept: str
    concept_index: int
    total_concepts: int
    difficulty_level: int
    weak_points: list[str]
    recent_turns: list[dict]
    mode: TeachingMode
    memory_context: str = ""
    language: str = ZH_CN


def _load_system_prompt() -> str:
    with open(_CONFIG_PATH, "r", encoding="utf-8") as f:
        return json.load(f)["system_prompt"]


def _format_turn_content(kind: str, content: object) -> str:
    if kind == "diagram" and isinstance(content, dict):
        title = str(content.get("title") or "未命名")
        node_count = len(content.get("nodes") or [])
        return f"[知识关系图：{title}，{node_count} 个节点]"
    if kind == "mermaid":
        return "[旧版知识关系图]"
    if kind in ("illustration_offer", "dalle_pending", "dalle_image"):
        return "[演示图]"
    if kind == "questions" and isinstance(content, list):
        return "；".join(str(item) for item in content)
    return str(content)


def _format_recent_turns(turns: list[dict]) -> str:
    if not turns:
        return "（无）"
    lines = []
    for turn in turns:
        role = "用户" if turn.get("role") == "user" else "AI"
        content = _format_turn_content(
            turn.get("kind", "text"), turn.get("content", "")
        )
        lines.append(f"{role}：{content}")
    return "\n".join(lines)


def _strip_json_fence(text: str) -> str:
    stripped = text.strip()
    if not stripped.startswith("```"):
        return stripped
    lines = stripped.splitlines()
    if lines and lines[0].startswith("```"):
        lines = lines[1:]
    if lines and lines[-1].strip() == "```":
        lines = lines[:-1]
    return "\n".join(lines).strip()


def _decode_json_escape(sequence: str) -> str:
    if sequence.startswith("u") and len(sequence) == 5:
        try:
            return chr(int(sequence[1:], 16))
        except ValueError:
            return ""
    return _JSON_ESCAPES.get(sequence, sequence)


def _find_string_value_start(buffer: str, key: str) -> int:
    marker = f'"{key}"'
    start = buffer.find(marker)
    if start < 0:
        return -1
    colon = buffer.find(":", start + len(marker))
    if colon < 0:
        return -1
    pos = colon + 1
    while pos < len(buffer) and buffer[pos].isspace():
        pos += 1
    if pos >= len(buffer) or buffer[pos] != '"':
        return -1
    return pos + 1


def _consume_escape(buffer: str, pos: int, chars: list[str]) -> int:
    if pos + 1 >= len(buffer):
        return -1
    if buffer[pos + 1] == "u":
        if pos + 6 > len(buffer):
            return -1
        chars.append(_decode_json_escape(buffer[pos + 1 : pos + 6]))
        return pos + 6
    chars.append(_decode_json_escape(buffer[pos + 1]))
    return pos + 2


def _extract_json_string_value(buffer: str, key: str) -> tuple[str, bool]:
    pos = _find_string_value_start(buffer, key)
    if pos < 0:
        return "", False
    chars: list[str] = []
    while pos < len(buffer):
        char = buffer[pos]
        if char == '"':
            return "".join(chars), True
        if char == "\\":
            pos = _consume_escape(buffer, pos, chars)
            if pos < 0:
                break
            continue
        chars.append(char)
        pos += 1
    return "".join(chars), False


class TeachingAgent:
    def __init__(self, llm_client: Optional[UnifiedLLMClient] = None) -> None:
        self._llm_client = llm_client
        self._system_prompt: Optional[str] = None

    @property
    def _llm(self) -> UnifiedLLMClient:
        return getattr(self, "_llm_client", None) or get_llm_client()

    def _get_system_prompt(self) -> str:
        if self._system_prompt is None:
            self._system_prompt = _load_system_prompt()
        return self._system_prompt

    def _build_prompts(self, ctx: TeachingContext) -> tuple[str, str]:
        system_prompt = apply_response_language(
            self._get_system_prompt(),
            ctx.language,
            json_mode=True,
        )
        mode_instr = _MODE_INSTRUCTIONS.get(
            ctx.mode, _MODE_INSTRUCTIONS["normal"]
        )
        if ctx.mode == "review_weak":
            weak_str = "、".join(ctx.weak_points) if ctx.weak_points else "无"
            mode_instr = f"用户还没准备好测试。重点复习以下弱点：{weak_str}。出题侧重弱点。"
        memory_block = f"{ctx.memory_context}\n\n" if ctx.memory_context else ""
        weak_csv = ", ".join(ctx.weak_points) or "无"
        turns_text = _format_recent_turns(ctx.recent_turns[-8:])
        user_prompt = (
            f"[节点] {ctx.node_name}\n"
            f"[学习目的] {ctx.node_why}\n"
            f"[当前概念] {ctx.current_concept}"
            f"（第 {ctx.concept_index + 1} 个，共 {ctx.total_concepts} 个）\n"
            f"[当前难度] {ctx.difficulty_level}/5\n"
            f"[已识别弱点] {weak_csv}\n"
            f"{memory_block}"
            f"[最近对话]\n{turns_text}\n\n"
            f"[本次模式] {mode_instr}"
        )
        return system_prompt, user_prompt

    async def _run_context(self, ctx: TeachingContext) -> TeachingOutput:
        system_prompt, user_prompt = self._build_prompts(ctx)
        for attempt in range(2):
            try:
                raw = await self._llm.chat_json(
                    system_prompt=system_prompt,
                    user_prompt=user_prompt,
                    temperature=0.6,
                    max_tokens=2048,
                )
                output = TeachingOutput(**raw)
                if not output.content:
                    raise ValueError("content is empty")
                return output
            except (LLMServiceError, ValueError, TypeError) as e:
                if attempt == 0:
                    logger.warning(
                        "TeachingAgent attempt 1 failed: %s — retrying", e
                    )
                else:
                    logger.error("TeachingAgent failed after 2 attempts: %s", e)
        content = (
            "抱歉，AI 生成内容时遇到问题，请稍后重试。"
            if ctx.language == ZH_CN
            else "The AI could not create this lesson. Please try again in a moment."
        )
        return TeachingOutput(content=content, questions=[])

    async def run(self, **kwargs) -> TeachingOutput:
        return await self._run_context(TeachingContext(**kwargs))

    async def stream_run(self, **kwargs) -> AsyncGenerator[dict, None]:
        ctx = TeachingContext(**kwargs)
        system_prompt, user_prompt = self._build_prompts(ctx)
        buffer = ""
        emitted_content = ""
        try:
            messages = [
                LLMMessage(role="system", content=system_prompt),
                LLMMessage(role="user", content=user_prompt),
            ]
            async for chunk in self._llm.chat_stream(
                messages,
                temperature=0.6,
                max_tokens=2048,
            ):
                buffer += chunk
                partial, _done = _extract_json_string_value(buffer, "content")
                if len(partial) > len(emitted_content):
                    delta = partial[len(emitted_content) :]
                    emitted_content = partial
                    if delta:
                        yield {"type": "content", "text": delta}

            raw = json.loads(_strip_json_fence(buffer))
            output = TeachingOutput(**raw)
            if not output.content:
                raise ValueError("content is empty")
            if len(output.content) > len(emitted_content):
                tail = output.content[len(emitted_content) :]
                yield {"type": "content", "text": tail}
            yield {"type": "done", "output": output}
        except (LLMServiceError, ValueError, TypeError, KeyError) as e:
            logger.warning(
                "TeachingAgent.stream_run failed, "
                "falling back to non-stream JSON: %s",
                e,
            )
            output = await self._run_context(ctx)
            if not emitted_content and output.content:
                yield {"type": "content", "text": output.content}
            yield {"type": "done", "output": output}
