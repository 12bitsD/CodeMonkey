from __future__ import annotations

from models_deep_learn import SessionState

from .io import CliError

INVALID_STATE = "INVALID_STATE"


def require_llm_state(
    session: SessionState, expected_states: tuple[str, ...]
) -> None:
    if session.status == "in_progress" and session.state in expected_states:
        return
    expected = ", ".join(expected_states)
    raise CliError(
        INVALID_STATE,
        f"session must be in_progress with state {expected}; "
        f"got {session.status}/{session.state}",
    )
