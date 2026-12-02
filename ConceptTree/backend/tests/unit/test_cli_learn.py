from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import pytest
from typer.testing import CliRunner

from concepttree.cli.main import app
from services.llm.providers import LLMResponse
from services.llm.providers.openai_compatible import OpenAICompatibleProvider

pytestmark = pytest.mark.no_db  # bits:allow(BCS011): pytest 模块级标记

_runner = CliRunner()
_ENV = {"LLM_API_KEY": "test-key", "LLM_MODEL": "stub-model"}
_WRONG_RESULT = {
    "is_correct": False,
    "quality_score": 0.2,
    "explanation": "混淆了增量与导数",
    "feedback": "需要补充极限定义",
    "update_weak_points": ["极限定义"],
    "difficulty_delta": -1,
    "wrong_count": 1,
}
_ANSWER_ONE = "就是增量除以时间然后取一个极限的过程表示变化快慢"
_ANSWER_TWO = "函数值的变化量除以自变量变化量再令变化量趋近于零"
_QUIZ_PAYLOAD = {
    "questions": ["解释导数定义", "求 x^2 的导数", "导数的几何意义"]
}
_JUDGE_PAYLOAD = {
    "passed": True,
    "confidence": 0.9,
    "ready_for_test": True,
    "reason": "掌握",
}
_PATTERN_PAYLOAD = {
    "patterns": [
        {"key": "effective_analogy_type", "value": "visual", "confidence": 0.8}
    ]
}


def _stub_llm(
    monkeypatch: pytest.MonkeyPatch, payloads: list[dict | str]
) -> None:
    queue = list(payloads)

    async def _fake_chat(self: Any, **kwargs: Any) -> LLMResponse:
        payload = queue.pop(0)
        text = payload if isinstance(payload, str) else json.dumps(payload)
        return LLMResponse(content=text, usage={"prompt_tokens": 1})

    monkeypatch.setattr(OpenAICompatibleProvider, "chat", _fake_chat)


def _run(args: list[str], env: dict | None = None) -> dict:
    result = _runner.invoke(app, args, env=env or _ENV)
    assert result.exit_code == 0, result.output
    return json.loads(result.output)


def _state_cmd(cmd: list[str], state_file: Path, payload: dict) -> dict:
    return _run(
        [*cmd, "--state", str(state_file), "--input", json.dumps(payload)]
    )


def _read_state(path: Path) -> dict:
    return json.loads(path.read_text(encoding="utf-8"))


def _start_session(state_file: Path, env: dict | None = None) -> None:
    init_payload = {"node_id": "n1", "what_list": ["导数定义"]}
    decide_payload = {"event": {"kind": "command", "command": "continue"}}
    for cmd, payload in [
        (["session", "init"], init_payload),
        (["session", "decide"], decide_payload),
    ]:
        result = _runner.invoke(
            app,
            [*cmd, "--state", str(state_file), "--input", json.dumps(payload)],
            env=env or _ENV,
        )
        assert result.exit_code == 0, result.output


def test_session_decide_runs_without_llm_key(tmp_path: Path) -> None:
    state_file = tmp_path / "session.json"
    _start_session(state_file, env={"LLM_API_KEY": ""})
    assert _read_state(state_file)["state"] == "TEACHING"


def test_teach_and_two_wrong_answers_update_session(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    state_file = tmp_path / "session.json"
    _start_session(state_file)
    wrong_twice = {**_WRONG_RESULT, "wrong_count": 2}
    _stub_llm(
        monkeypatch,
        [
            {"content": "导数是瞬时变化率。", "questions": ["什么是导数？"]},
            _WRONG_RESULT,
            {"content": "再讲一次导数。", "questions": ["什么是导数？"]},
            wrong_twice,
        ],
    )

    teach = _state_cmd(
        ["teach"], state_file, {"node_name": "导数", "mode": "normal"}
    )
    assert teach["data"]["teaching"]["questions"] == ["什么是导数？"]
    assert _read_state(state_file)["state"] == "QUESTIONING"

    first = _state_cmd(
        ["assess-answer"],
        state_file,
        {"question": "什么是导数？", "user_answer": _ANSWER_ONE},
    )
    assert first["data"]["result"]["is_correct"] is False
    assert _read_state(state_file)["wrong_count_current"] == 1

    _state_cmd(
        ["session", "decide"],
        state_file,
        {"event": {"kind": "command", "command": "reteach"}},
    )
    _state_cmd(["teach"], state_file, {"node_name": "导数", "mode": "reteach"})
    second = _state_cmd(
        ["assess-answer"],
        state_file,
        {"question": "什么是导数？", "user_answer": _ANSWER_TWO},
    )
    assert second["data"]["decision"]["teach_mode"] == "probe_stuck"
    assert second["data"]["session"]["state"] == "TEACHING"
    assert _read_state(state_file)["difficulty_level"] == 1


def test_quiz_judge_and_note_complete_session(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    state_file = tmp_path / "session.json"
    _start_session(state_file)
    _stub_llm(
        monkeypatch,
        [
            _QUIZ_PAYLOAD,
            _JUDGE_PAYLOAD,
            "# 导数结课笔记\n重点：极限与切线斜率。",
        ],
    )

    quiz = _state_cmd(["generate-quiz"], state_file, {"node_name": "导数"})
    assert len(quiz["data"]["questions"]) == 3
    assert _read_state(state_file)["state"] == "TESTING"

    judged = _state_cmd(["judge-quiz"], state_file, {"node_name": "导数"})
    assert judged["data"]["result"]["passed"] is True
    assert _read_state(state_file)["state"] == "GENERATING_NOTE"

    note = _state_cmd(["generate-note"], state_file, {"node_name": "导数"})
    assert "极限与切线斜率" in note["data"]["note"]["content"]
    assert _read_state(state_file)["state"] == "COMPLETED"
    assert _read_state(state_file)["status"] == "completed"


def test_check_readiness_and_update_memory(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    not_ready = {
        "passed": False,
        "confidence": 0.7,
        "ready_for_test": False,
        "reason": "需复习",
    }
    _stub_llm(
        monkeypatch,
        [not_ready, {"summary": "对几何意义理解较弱"}, _PATTERN_PAYLOAD],
    )

    ready = _run(
        [
            "check-readiness",
            "--input",
            json.dumps({"node_name": "导数", "concepts_done": ["定义"]}),
        ]
    )
    assert ready["data"]["result"]["ready_for_test"] is False

    memory_input = {
        "session_data": {"state": "COMPLETED"},
        "concepts_covered": ["定义"],
        "recent_records": [{"summary": "第一次学导数"}],
    }
    memory = _run(["update-memory", "--input", json.dumps(memory_input)])
    assert memory["data"]["summary"] == "对几何意义理解较弱"
    assert (
        memory["data"]["patterns"][0]["pattern_key"] == "effective_analogy_type"
    )
    assert memory["data"]["patterns"][0]["pattern_value"] == "visual"
