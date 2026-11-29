from __future__ import annotations

import logging
from dataclasses import dataclass
from typing import Literal, Optional

from models_deep_learn import DeepLearnCommand, DeepLearnState, TeachingMode

logger = logging.getLogger(__name__)

INITIALIZING: DeepLearnState = "INITIALIZING"
TEACHING: DeepLearnState = "TEACHING"
QUESTIONING: DeepLearnState = "QUESTIONING"
EVALUATING: DeepLearnState = "EVALUATING"
AWAITING_COMMAND: DeepLearnState = "AWAITING_COMMAND"
AI_ASSESSING_READINESS: DeepLearnState = "AI_ASSESSING_READINESS"
CONFIRMING_TEST: DeepLearnState = "CONFIRMING_TEST"
TESTING: DeepLearnState = "TESTING"
EVALUATING_TEST: DeepLearnState = "EVALUATING_TEST"
CHOOSING_AFTER_FAIL: DeepLearnState = "CHOOSING_AFTER_FAIL"
GENERATING_NOTE: DeepLearnState = "GENERATING_NOTE"
COMPLETED: DeepLearnState = "COMPLETED"

CONCEPT_PENDING = "pending"
CONCEPT_CURRENT = "current"
CONCEPT_DONE = "done"
CONCEPT_FAILED = "failed"
CONCEPT_SKIPPED = "skipped"
SETTLED_CONCEPT_STATUSES = frozenset({CONCEPT_DONE, CONCEPT_SKIPPED})

DEFAULT_TEST_TOTAL = 3
PROBE_STUCK_WRONG_COUNT = 2

_WAIT_USER = "wait_user"
_REVIEW_WEAK: TeachingMode = "review_weak"


@dataclass(frozen=True)
class Decision:
    next_state: DeepLearnState
    action: Literal[
        "teach",
        "wait_user",
        "emit_questions",
        "assess_per_question",
        "show_commands",
        "check_readiness",
        "show_test_confirm",
        "generate_test_questions",
        "emit_next_test_q",
        "final_judge",
        "generate_note",
        "show_fail_options",
        "abandon_and_restart",
    ]
    teach_mode: Optional[TeachingMode] = None
    advance_concept: bool = False
    mark_skipped: bool = False


_SIMPLE_COMMAND_DECISIONS: dict[
    tuple[DeepLearnState, DeepLearnCommand], Decision
] = {
    (AWAITING_COMMAND, "expand"): Decision(
        next_state=TEACHING, action="teach", teach_mode="expand"
    ),
    (AWAITING_COMMAND, "reteach"): Decision(
        next_state=TEACHING, action="teach", teach_mode="reteach"
    ),
    (CONFIRMING_TEST, "confirm_test"): Decision(
        next_state=TESTING, action="generate_test_questions"
    ),
    (CONFIRMING_TEST, "not_ready"): Decision(
        next_state=TEACHING, action="teach", teach_mode=_REVIEW_WEAK
    ),
    (CHOOSING_AFTER_FAIL, "not_ready"): Decision(
        next_state=TEACHING, action="teach", teach_mode=_REVIEW_WEAK
    ),
}


def decide_on_init() -> Decision:
    return Decision(next_state=TEACHING, action="teach", teach_mode="normal")


def decide_on_user_message(state: DeepLearnState) -> Decision:
    if state == QUESTIONING:
        return Decision(next_state=EVALUATING, action="assess_per_question")
    if state == TESTING:
        return Decision(
            next_state=EVALUATING_TEST, action="assess_per_question"
        )
    logger.warning(
        "decide_on_user_message called in unexpected state: %s", state
    )
    return Decision(next_state=state, action=_WAIT_USER)


def decide_on_assessment_done(
    state: DeepLearnState,
    *,
    is_correct: bool,
    new_wrong_count: int,
    test_current_index: int = 0,
    test_total: int = DEFAULT_TEST_TOTAL,
) -> Decision:
    if state == EVALUATING:
        if not is_correct and new_wrong_count >= PROBE_STUCK_WRONG_COUNT:
            return Decision(
                next_state=TEACHING,
                action="teach",
                teach_mode="probe_stuck",
            )
        return Decision(next_state=AWAITING_COMMAND, action="show_commands")

    if state == EVALUATING_TEST:
        if test_current_index < test_total - 1:
            return Decision(next_state=TESTING, action="emit_next_test_q")
        return Decision(next_state=TESTING, action="final_judge")

    logger.warning(
        "decide_on_assessment_done called in unexpected state: %s", state
    )
    return Decision(next_state=state, action=_WAIT_USER)


def decide_on_readiness_done(*, ready_for_test: bool) -> Decision:
    if ready_for_test:
        return Decision(next_state=CONFIRMING_TEST, action="show_test_confirm")
    return Decision(
        next_state=TEACHING, action="teach", teach_mode=_REVIEW_WEAK
    )


def _decide_advance(*, skip: bool, has_next: bool) -> Decision:
    if has_next:
        return Decision(
            next_state=TEACHING,
            action="teach",
            teach_mode="normal",
            advance_concept=True,
            mark_skipped=skip,
        )
    return Decision(
        next_state=AI_ASSESSING_READINESS,
        action="check_readiness",
        mark_skipped=skip,
    )


def decide_on_command(
    state: DeepLearnState,
    command: DeepLearnCommand,
    *,
    current_concept_index: int,
    what_list_len: int,
) -> Decision:
    if command == "restart":
        return Decision(next_state=INITIALIZING, action="abandon_and_restart")

    if state == AWAITING_COMMAND and command in ("continue", "skip"):
        has_next = current_concept_index + 1 < what_list_len
        return _decide_advance(skip=command == "skip", has_next=has_next)

    simple = _SIMPLE_COMMAND_DECISIONS.get((state, command))
    if simple is not None:
        return simple

    logger.warning(
        "decide_on_command: unhandled (state=%s, command=%s)", state, command
    )
    return Decision(next_state=state, action=_WAIT_USER)


def decide_on_final_judge(*, passed: bool) -> Decision:
    if passed:
        return Decision(next_state=GENERATING_NOTE, action="generate_note")
    return Decision(next_state=CHOOSING_AFTER_FAIL, action="show_fail_options")
