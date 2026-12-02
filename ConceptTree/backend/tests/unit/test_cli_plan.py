from __future__ import annotations

import json
from typing import Any

import pytest
from typer.testing import CliRunner

from concepttree.cli.main import app
from services.llm.providers import LLMResponse
from services.llm.providers.openai_compatible import (
    LLMProviderError,
    OpenAICompatibleProvider,
)

pytestmark = pytest.mark.no_db  # bits:allow(BCS011): pytest 模块级标记

_runner = CliRunner()
_ENV = {"LLM_API_KEY": "super-secret-key", "LLM_MODEL": "stub-model"}

_PARSE_GOAL_PAYLOAD = {
    "title": "反向传播入门",
    "interpretation": "理解反向传播的链式求导过程",
    "backgroundSummary": [
        {"text": "会 Python", "source": "input", "isStrength": True}
    ],
    "suggestedNodeCount": 5,
    "shouldSplit": False,
}
_SKELETON_PAYLOAD = {
    "nodes": [
        {"id": "n1", "name": "导数", "domain": "数学"},
        {"id": "n2", "name": "链式法则", "domain": "数学"},
    ],
    "edges": [
        {"from_node": "n1", "to_node": "n2"},
        {"from_node": "ghost", "to_node": "n2"},
    ],
    "targetNodeId": "n2",
}
_NODE_PAYLOAD = {
    "why": "前置基础",
    "what": ["导数定义", "常见求导公式"],
    "mastery": ["能求多项式导数"],
    "prompt": "请举例说明导数",
    "resources": [],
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


def _invoke_json(args: list[str]) -> tuple[int, dict]:
    result = _runner.invoke(app, args, env=_ENV)
    return result.exit_code, json.loads(result.output)


def test_schema_command_exports_input_and_output_json_schema() -> None:
    code, payload = _invoke_json(["schema", "plan-generate"])
    assert code == 0
    assert payload["success"] is True
    assert "interpretation" in payload["data"]["input"]["properties"]
    assert "skeleton" in payload["data"]["output"]["properties"]


def test_parse_goal_accepts_stdin_json(monkeypatch: pytest.MonkeyPatch) -> None:
    _stub_llm(monkeypatch, [_PARSE_GOAL_PAYLOAD])
    result = _runner.invoke(
        app,
        ["parse-goal", "--input", "-"],
        input=json.dumps(
            {"input": "我想学反向传播，会 Python", "language": "zh-CN"}
        ),
        env=_ENV,
    )
    assert result.exit_code == 0, result.output
    body = json.loads(result.output)
    assert body["success"] is True
    assert body["data"]["title"] == "反向传播入门"
    assert body["data"]["suggestedNodeCount"] == 5


def test_invalid_json_input_returns_structured_error() -> None:
    code, body = _invoke_json(["parse-goal", "--input", "{not-json"])
    assert code != 0
    assert body["success"] is False
    assert body["error"]["code"] == "INVALID_INPUT"


def test_llm_failure_does_not_leak_api_key(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    async def _fail(self: Any, **kwargs: Any) -> LLMResponse:
        raise LLMProviderError("upstream quota exceeded", status_code=429)

    monkeypatch.setattr(OpenAICompatibleProvider, "chat", _fail)
    code, body = _invoke_json(
        ["parse-goal", "--input", json.dumps({"input": "我想学反向传播"})]
    )
    assert code != 0
    assert body["success"] is False
    assert body["error"]["code"] == "AI_SERVICE_ERROR"
    assert "super-secret-key" not in json.dumps(body)


def test_plan_atomic_nodes(monkeypatch: pytest.MonkeyPatch) -> None:
    _stub_llm(
        monkeypatch, [_SKELETON_PAYLOAD, _NODE_PAYLOAD, {"revised_nodes": []}]
    )
    code, skeleton_body = _invoke_json(
        [
            "plan",
            "skeleton",
            "--input",
            json.dumps({"interpretation": "学会链式法则"}),
        ]
    )
    assert code == 0
    skeleton = skeleton_body["data"]
    assert skeleton["edges"] == [{"from_node": "n1", "to_node": "n2"}]

    node_input = {
        "interpretation": "学会链式法则",
        "node_id": "n1",
        "skeleton": skeleton,
    }
    code, node_body = _invoke_json(
        ["plan", "node", "--input", json.dumps(node_input)]
    )
    assert code == 0
    assert node_body["data"]["node_id"] == "n1"
    assert node_body["data"]["what"] == ["导数定义", "常见求导公式"]

    integrate_input = {
        "learning_goal": "学会链式法则",
        "contents": [node_body["data"]],
    }
    code, int_body = _invoke_json(
        ["plan", "integrate", "--input", json.dumps(integrate_input)]
    )
    assert code == 0
    assert int_body["data"] == {"revised_nodes": []}


def test_plan_generate_assembles_graph_and_streams_ndjson(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    payloads = [
        _SKELETON_PAYLOAD,
        _NODE_PAYLOAD,
        _NODE_PAYLOAD,
        {"revised_nodes": []},
    ]
    _stub_llm(monkeypatch, list(payloads))
    code, body = _invoke_json(
        [
            "plan",
            "generate",
            "--input",
            json.dumps({"interpretation": "学会链式法则"}),
        ]
    )
    assert code == 0
    assert len(body["data"]["nodes"]) == 2
    assert body["data"]["skeleton"]["targetNodeId"] == "n2"

    _stub_llm(monkeypatch, list(payloads))
    result = _runner.invoke(
        app,
        [
            "plan",
            "generate",
            "--stream",
            "--input",
            json.dumps({"interpretation": "学会链式法则"}),
        ],
        env=_ENV,
    )
    assert result.exit_code == 0
    lines = [
        json.loads(line) for line in result.output.splitlines() if line.strip()
    ]
    assert [line["type"] for line in lines] == [
        "skeleton",
        "node_ready",
        "node_ready",
        "integration_done",
        "done",
    ]


def test_recommend_next(monkeypatch: pytest.MonkeyPatch) -> None:
    _stub_llm(
        monkeypatch,
        [{"recommended_node_id": "n1", "reason": "前置未学"}],
    )
    payload = {
        "graph": {"nodes": [{"id": "n1", "status": "unlearned"}], "edges": []},
        "learning_goal": "学会链式法则",
    }
    code, body = _invoke_json(
        ["recommend-next", "--input", json.dumps(payload)]
    )
    assert code == 0
    assert body["data"]["recommendedNodeId"] == "n1"
    assert body["data"]["reason"] == "前置未学"
