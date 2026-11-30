"""MemoryContextBuilder — pure string assembly over guarded repo reads."""

from __future__ import annotations

from database import DbSession
from models_deep_learn import SessionState
from models_memory import EpisodicRecord, LongTermMemory, ProceduralPattern
from services.deep_learn.memory import repository as repo

MAX_MEMORY_CONTEXT_LENGTH = 800
_LONG_TERM_RECENT_LIMIT = 5
_PROCEDURAL_LIMIT = 3
_MIN_PROCEDURAL_CONFIDENCE = 0.6


def _format_long_term(lt: LongTermMemory | None) -> tuple[str, str]:
    if not lt:
        return "长期记忆：无偏好记录。已掌握跨节点概念：无。", "无偏好记录"
    style = lt.learning_style or {}
    style_summary = (
        "、".join(f"{k}={v}" for k, v in style.items())
        if style
        else "无偏好记录"
    )
    recent = (
        lt.mastered_concepts[-_LONG_TERM_RECENT_LIMIT:]
        if lt.mastered_concepts
        else []
    )
    mastered_str = (
        "、".join(c.get("concept", "") for c in recent) if recent else "无"
    )
    line = f"长期记忆：{style_summary}。已掌握跨节点概念：{mastered_str}。"
    return line, style_summary


def _format_episodic(records: list[EpisodicRecord]) -> str:
    if not records:
        return "情节记忆：首次学习此节点"
    summary = records[0].summary or "（无摘要）"
    return f"情节记忆：{summary}"


def _format_procedural(patterns: list[ProceduralPattern]) -> str:
    if not patterns:
        return "程序记忆：无。"
    parts = [f"{p.pattern_key}={p.pattern_value}" for p in patterns]
    return f"程序记忆：{'；'.join(parts)}。"


def _format_session_state(session: SessionState) -> str:
    idx = session.current_concept_index
    total = len(session.what_list)
    weak_str = "、".join(session.weak_points) if session.weak_points else "无"
    return (
        f"当前状态：本次进度 {idx + 1}/{total}；"
        f"已识别弱点：{weak_str}；难度 {session.difficulty_level}/5。"
    )


def build_memory_context(
    db: DbSession,
    *,
    user_id: str,
    node_id: str,
    session: SessionState,
) -> str:
    lt = repo.get_long_term(db, user_id=user_id)
    episodic = repo.get_recent_episodic_for_node(
        db, user_id=user_id, node_id=node_id, limit=1
    )
    procedural = repo.get_procedural_patterns(
        db, user_id=user_id, min_confidence=_MIN_PROCEDURAL_CONFIDENCE
    )[:_PROCEDURAL_LIMIT]

    lt_line, style_summary = _format_long_term(lt)
    ep_line = _format_episodic(episodic)
    proc_line = _format_procedural(procedural)
    state_line = _format_session_state(session)

    header = ["[Memory Context]"]
    full = "\n".join([*header, lt_line, ep_line, proc_line, state_line])
    if len(full) <= MAX_MEMORY_CONTEXT_LENGTH:
        return full

    without_proc = "\n".join([*header, lt_line, ep_line, state_line])
    if len(without_proc) <= MAX_MEMORY_CONTEXT_LENGTH:
        return without_proc

    short_lt = f"长期记忆：{style_summary}。已掌握跨节点概念：（省略）。"
    minimal = "\n".join([*header, short_lt, ep_line, state_line])
    return minimal[:MAX_MEMORY_CONTEXT_LENGTH]
