from __future__ import annotations

from typing import Optional
from uuid import uuid4

from models_deep_learn import SessionState
from models_memory import VisualDecision
from .stream_events import ASSISTANT_ROLE


def _find_turn(
    turns: list[dict], *, kind: str, **criteria: str
) -> Optional[dict]:
    return next(
        (
            turn
            for turn in turns
            if turn.get("kind") == kind
            and all(turn.get(k) == v for k, v in criteria.items())
        ),
        None,
    )


def _extract_offer_prompt(session: SessionState, offer_id: str) -> str:
    offer = _find_turn(
        session.recent_turns, kind="illustration_offer", id=offer_id
    )
    if not offer:
        raise ValueError("illustration offer not found")
    already_generated = _find_turn(session.recent_turns, kind="dalle_image")
    summary = session.conversation_summary or ""
    if already_generated or "[illustration_generated]" in summary:
        raise ValueError("illustration limit reached for this session")
    offer_content = offer.get("content")
    prompt = (
        offer_content.get("prompt") if isinstance(offer_content, dict) else None
    )
    if not isinstance(prompt, str) or not prompt.strip():
        raise ValueError("illustration offer has no valid prompt")
    return prompt


def _build_diagram_turn(decision: VisualDecision) -> tuple[dict, dict]:
    diagram_id = str(uuid4())
    spec = decision.diagram.model_dump(mode="json")
    turn = {
        "id": diagram_id,
        "role": ASSISTANT_ROLE,
        "kind": "diagram",
        "content": spec,
        "reason": decision.reason,
    }
    event = {"id": diagram_id, "spec": spec, "reason": decision.reason}
    return turn, event


def _build_illustration_turn(decision: VisualDecision) -> tuple[dict, dict]:
    offer_id = str(uuid4())
    caption = decision.caption or ""
    turn = {
        "id": offer_id,
        "role": ASSISTANT_ROLE,
        "kind": "illustration_offer",
        "content": {
            "caption": caption,
            "prompt": decision.illustration_prompt,
        },
        "reason": decision.reason,
    }
    event = {"id": offer_id, "caption": caption, "reason": decision.reason}
    return turn, event


def _build_visual_turn(
    decision: VisualDecision,
) -> Optional[tuple[dict, dict]]:
    if decision.visual_type == "diagram" and decision.diagram:
        return _build_diagram_turn(decision)
    if decision.visual_type == "illustration" and decision.illustration_prompt:
        return _build_illustration_turn(decision)
    return None
