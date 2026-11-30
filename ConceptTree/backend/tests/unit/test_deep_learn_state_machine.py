"""Unit tests for deep_learn state machine — no DB, no LLM."""

import pytest

from services.deep_learn.state_machine import (
    decide_on_assessment_done,
    decide_on_command,
    decide_on_final_judge,
    decide_on_init,
    decide_on_readiness_done,
    decide_on_user_message,
)


def test_init_starts_teaching():
    d = decide_on_init()
    assert d.next_state == "TEACHING"
    assert d.action == "teach"
    assert d.teach_mode == "normal"


def test_user_message_in_questioning_goes_evaluating():
    d = decide_on_user_message("QUESTIONING")
    assert d.next_state == "EVALUATING"
    assert d.action == "assess_per_question"


def test_user_message_in_testing_goes_evaluating_test():
    d = decide_on_user_message("TESTING")
    assert d.next_state == "EVALUATING_TEST"
    assert d.action == "assess_per_question"


def test_user_message_unexpected_state_returns_wait():
    d = decide_on_user_message("TEACHING")
    assert d.next_state == "TEACHING"
    assert d.action == "wait_user"


def test_assessment_correct_goes_awaiting_command():
    d = decide_on_assessment_done(
        "EVALUATING", is_correct=True, new_wrong_count=0
    )
    assert d.next_state == "AWAITING_COMMAND"
    assert d.action == "show_commands"


def test_assessment_wrong_once_goes_awaiting_command():
    d = decide_on_assessment_done(
        "EVALUATING", is_correct=False, new_wrong_count=1
    )
    assert d.next_state == "AWAITING_COMMAND"
    assert d.action == "show_commands"


def test_assessment_wrong_twice_triggers_probe_stuck():
    d = decide_on_assessment_done(
        "EVALUATING", is_correct=False, new_wrong_count=2
    )
    assert d.next_state == "TEACHING"
    assert d.action == "teach"
    assert d.teach_mode == "probe_stuck"


def test_evaluating_test_not_last_advances():
    d = decide_on_assessment_done(
        "EVALUATING_TEST",
        is_correct=True,
        new_wrong_count=0,
        test_current_index=0,
        test_total=3,
    )
    assert d.next_state == "TESTING"
    assert d.action == "emit_next_test_q"


def test_evaluating_test_last_goes_final_judge():
    d = decide_on_assessment_done(
        "EVALUATING_TEST",
        is_correct=True,
        new_wrong_count=0,
        test_current_index=2,
        test_total=3,
    )
    assert d.next_state == "TESTING"
    assert d.action == "final_judge"


def test_readiness_ready_goes_confirming_test():
    d = decide_on_readiness_done(ready_for_test=True)
    assert d.next_state == "CONFIRMING_TEST"
    assert d.action == "show_test_confirm"


def test_readiness_not_ready_goes_review_weak():
    d = decide_on_readiness_done(ready_for_test=False)
    assert d.next_state == "TEACHING"
    assert d.teach_mode == "review_weak"


def test_cmd_continue_has_next():
    d = decide_on_command(
        "AWAITING_COMMAND", "continue", current_concept_index=0, what_list_len=3
    )
    assert d.next_state == "TEACHING"
    assert d.advance_concept is True
    assert d.teach_mode == "normal"


@pytest.mark.parametrize("command", ["continue", "skip"])
def test_cmd_at_last_concept_checks_readiness(command):
    d = decide_on_command(
        "AWAITING_COMMAND", command, current_concept_index=2, what_list_len=3
    )
    assert d.next_state == "AI_ASSESSING_READINESS"
    assert d.action == "check_readiness"
    assert d.mark_skipped is (command == "skip")


def test_cmd_expand():
    d = decide_on_command(
        "AWAITING_COMMAND", "expand", current_concept_index=0, what_list_len=3
    )
    assert d.next_state == "TEACHING"
    assert d.teach_mode == "expand"


def test_cmd_skip_has_next():
    d = decide_on_command(
        "AWAITING_COMMAND", "skip", current_concept_index=0, what_list_len=3
    )
    assert d.next_state == "TEACHING"
    assert d.mark_skipped is True
    assert d.advance_concept is True


def test_cmd_reteach():
    d = decide_on_command(
        "AWAITING_COMMAND", "reteach", current_concept_index=0, what_list_len=3
    )
    assert d.next_state == "TEACHING"
    assert d.teach_mode == "reteach"


def test_cmd_confirm_test():
    d = decide_on_command(
        "CONFIRMING_TEST",
        "confirm_test",
        current_concept_index=0,
        what_list_len=3,
    )
    assert d.next_state == "TESTING"
    assert d.action == "generate_test_questions"


@pytest.mark.parametrize("state", ["CONFIRMING_TEST", "CHOOSING_AFTER_FAIL"])
def test_cmd_not_ready_goes_review_weak(state):
    d = decide_on_command(
        state, "not_ready", current_concept_index=0, what_list_len=3
    )
    assert d.next_state == "TEACHING"
    assert d.teach_mode == "review_weak"


def test_cmd_restart_any_state():
    for state in [
        "TEACHING",
        "QUESTIONING",
        "AWAITING_COMMAND",
        "CHOOSING_AFTER_FAIL",
    ]:
        d = decide_on_command(
            state, "restart", current_concept_index=0, what_list_len=3
        )
        assert d.next_state == "INITIALIZING"
        assert d.action == "abandon_and_restart"


def test_final_judge_passed():
    d = decide_on_final_judge(passed=True)
    assert d.next_state == "GENERATING_NOTE"
    assert d.action == "generate_note"


def test_final_judge_failed():
    d = decide_on_final_judge(passed=False)
    assert d.next_state == "CHOOSING_AFTER_FAIL"
    assert d.action == "show_fail_options"
