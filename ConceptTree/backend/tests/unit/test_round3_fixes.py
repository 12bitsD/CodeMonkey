from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import pytest
from mcp.types import ImageContent, TextContent
from typer.testing import CliRunner

from concepttree.cli.context import CommandContext
from concepttree.cli.io import CliError
from concepttree.cli.learn_commands import (
    _assess_answer,
    _check_readiness,
    _judge_quiz,
    _teach,
)
from concepttree.cli.learn_schemas import (
    AssessAnswerInput,
    CheckReadinessInput,
    JudgeQuizInput,
    SessionInitInput,
    TeachInput,
)
from concepttree.cli.main import app
from concepttree.cli.plan_commands import (
    command_registry as plan_command_registry,
)
from concepttree.cli.registry import CommandRegistry
from concepttree.cli.render_commands import (
    command_specs as render_command_specs,
)
from concepttree.core.session import create_initial_session, decide_session_step
from concepttree.core.session_models import SessionEvent
from concepttree.mcp_server import _guarded_invoke, _success_blocks
from concepttree.render.renderer import render_artifact
from models_deep_learn import (
    AssessmentPerQuestionOutput,
    SessionState,
    TeachingOutput,
)
from services.deep_learn.agents.assessment_overall import (
    AssessmentOverallAgent,
)
from services.ai_service import AIService
from services.deep_learn.agents.assessment_per_question import (
    AssessmentPerQuestionAgent,
)
from services.llm.client import LLMServiceError, UnifiedLLMClient
from services.llm.providers import LLMResponse
from services.llm.providers.openai_compatible import OpenAICompatibleProvider

pytestmark = pytest.mark.no_db  # bits:allow(BCS011): pytest 模块级标记

_runner = CliRunner()
_ENV = {"LLM_API_KEY": "test-key", "LLM_MODEL": "stub-model"}
_LONG_ANSWER = "导数描述函数在某一点的瞬时变化率，可以通过差商极限来理解。"
_PLAN_PAYLOADS = [
    {
        "nodes": [{"id": "n1", "name": "导数", "domain": "数学"}],
        "edges": [],
        "targetNodeId": "n1",
    },
    {
        "why": "前置",
        "what": ["定义"],
        "mastery": ["理解"],
        "prompt": "举例",
        "resources": [],
    },
    {"revised_nodes": []},
]


class _FailingLLM:
    async def chat_json(self, **_kwargs: Any) -> dict:
        raise LLMServiceError("upstream 429")


def _session(**overrides: Any) -> SessionState:
    session = create_initial_session(
        user_id="u1",
        node_id="n1",
        plan_id="p1",
        what_list=["导数定义"],
    )
    return session.model_copy(update=overrides, deep=True)


def _assessment() -> AssessmentPerQuestionOutput:
    return AssessmentPerQuestionOutput(
        is_correct=True,
        quality_score=0.9,
        explanation="正确",
        feedback="很好",
        wrong_count=0,
    )


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("state", "status", "is_test"),
    [
        ("TEACHING", "in_progress", False),
        ("QUESTIONING", "completed", False),
        ("QUESTIONING", "in_progress", True),
    ],
)
async def test_assess_answer_guards_state_before_llm(
    monkeypatch: pytest.MonkeyPatch,
    *,
    state: str,
    status: str,
    is_test: bool,
) -> None:
    async def _fail_run(*_args: Any, **_kwargs: Any) -> Any:
        raise AssertionError("agent must not run for an invalid session")

    monkeypatch.setattr(AssessmentPerQuestionAgent, "run", _fail_run)
    data = AssessAnswerInput(
        user_answer=_LONG_ANSWER,
        is_test=is_test,
        session=_session(state=state, status=status),
    )
    with pytest.raises(CliError) as caught:
        await _assess_answer(data, CommandContext())
    assert caught.value.code == "INVALID_STATE"


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("state", "status"),
    [("QUESTIONING", "in_progress"), ("INITIALIZING", "completed")],
)
async def test_teach_guards_state_before_llm(
    monkeypatch: pytest.MonkeyPatch, state: str, status: str
) -> None:
    async def _fail_run(*_args: Any, **_kwargs: Any) -> Any:
        raise AssertionError("agent must not run for an invalid session")

    monkeypatch.setattr(
        "concepttree.cli.learn_commands.TeachingAgent.run", _fail_run
    )
    data = TeachInput(session=_session(state=state, status=status))
    with pytest.raises(CliError) as caught:
        await _teach(data, CommandContext())
    assert caught.value.code == "INVALID_STATE"


def test_assessment_records_and_trims_user_answer_turn() -> None:
    turns = [
        {"role": "assistant", "content": f"turn-{index}"} for index in range(8)
    ]
    session = _session(state="EVALUATING", recent_turns=turns)
    event = SessionEvent(
        kind="assessment_done",
        result=_assessment(),
        user_answer="我的理解",
    )

    step = decide_session_step(session, event)

    assert len(step.session.recent_turns) == 8
    assert step.session.recent_turns[0]["content"] == "turn-1"
    assert step.session.recent_turns[-1] == {
        "role": "user",
        "content": "我的理解",
    }
    assert len(session.recent_turns) == 8
    assert session.recent_turns[-1]["content"] == "turn-7"


@pytest.mark.asyncio
async def test_per_question_strict_errors_reraise_llm_failure() -> None:
    agent = AssessmentPerQuestionAgent(
        llm_client=_FailingLLM(), strict_errors=True
    )
    with pytest.raises(LLMServiceError, match="429"):
        await agent.run(
            concept="导数",
            question="什么是导数？",
            user_answer=_LONG_ANSWER,
            prev_wrong_count=0,
            weak_points=[],
        )


@pytest.mark.asyncio
async def test_overall_strict_errors_reraise_llm_failure() -> None:
    agent = AssessmentOverallAgent(llm_client=_FailingLLM(), strict_errors=True)
    with pytest.raises(LLMServiceError, match="429"):
        await agent.run_readiness(
            node_name="导数",
            concepts_done=["定义"],
            concepts_skipped=[],
            weak_points=[],
        )


@pytest.mark.asyncio
async def test_headless_overall_checks_use_strict_errors() -> None:
    ctx = CommandContext(llm_client=_FailingLLM())
    with pytest.raises(LLMServiceError, match="429"):
        await _check_readiness(CheckReadinessInput(node_name="导数"), ctx)
    with pytest.raises(LLMServiceError, match="429"):
        await _judge_quiz(JudgeQuizInput(node_name="导数"), ctx)


def test_headless_assessment_failure_does_not_mutate_state(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    state_path = tmp_path / "session.json"
    session = _session(state="QUESTIONING")
    state_path.write_text(
        json.dumps(session.model_dump(mode="json")), encoding="utf-8"
    )
    original = state_path.read_bytes()

    async def _fail_chat(*_args: Any, **_kwargs: Any) -> dict:
        raise LLMServiceError("upstream 429")

    monkeypatch.setattr(UnifiedLLMClient, "chat_json", _fail_chat)
    result = _runner.invoke(
        app,
        [
            "assess-answer",
            "--state",
            str(state_path),
            "--input",
            json.dumps({"user_answer": _LONG_ANSWER}),
        ],
        env=_ENV,
    )

    assert result.exit_code == 1
    body = json.loads(result.output)
    assert body["success"] is False
    assert body["error"]["code"] == "AI_SERVICE_ERROR"
    assert state_path.read_bytes() == original


@pytest.mark.asyncio
async def test_teach_render_uses_unique_default_artifact_names(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    async def _fake_teach(*_args: Any, **_kwargs: Any) -> TeachingOutput:
        return TeachingOutput(content="讲解", questions=[])

    render_calls: list[dict[str, Any]] = []

    async def _fake_render(*_args: Any, **kwargs: Any) -> dict[str, str]:
        render_calls.append(kwargs)
        return {"html": str(tmp_path / "lesson.html")}

    monkeypatch.setattr(
        "concepttree.cli.learn_commands.TeachingAgent.run", _fake_teach
    )
    monkeypatch.setattr(
        "concepttree.render.renderer.render_artifact", _fake_render
    )
    data = TeachInput(session=_session(state="TEACHING"))
    ctx = CommandContext(render=True, output_dir=tmp_path)

    await _teach(data, ctx)
    await _teach(data, ctx)

    assert len(render_calls) == 2
    assert all(call.get("stem") is None for call in render_calls)


def test_session_init_requires_at_least_one_concept() -> None:
    with pytest.raises(ValueError):
        SessionInitInput(node_id="n1", what_list=[])


def _ndjson_lines(result: Any) -> list[dict]:
    return [
        json.loads(line) for line in result.output.splitlines() if line.strip()
    ]


def test_stream_pipeline_error_emits_one_frame_and_stops(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    error = {
        "type": "error",
        "data": {"code": "PHASE1_FAILED", "message": "bad goal"},
    }

    async def _events(*_args: Any, **_kwargs: Any):
        yield error
        yield {"type": "done"}

    monkeypatch.setattr(AIService, "generate_graph_v2_events", _events)
    result = _runner.invoke(
        app,
        [
            "plan",
            "generate",
            "--stream",
            "--input",
            json.dumps({"interpretation": "学会导数"}),
        ],
        env=_ENV,
    )

    assert result.exit_code == 1
    assert _ndjson_lines(result) == [error]


def test_stream_input_error_uses_the_same_data_schema() -> None:
    result = _runner.invoke(
        app,
        ["plan", "generate", "--stream", "--input", "{bad-json"],
        env=_ENV,
    )

    assert result.exit_code == 1
    frames = _ndjson_lines(result)
    assert len(frames) == 1
    assert frames[0]["type"] == "error"
    assert frames[0]["data"]["code"] == "INVALID_INPUT"
    assert "error" not in frames[0]


def test_stream_generate_renders_artifacts_before_done(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    queue = list(_PLAN_PAYLOADS)

    async def _fake_chat(*_args: Any, **_kwargs: Any) -> LLMResponse:
        return LLMResponse(content=json.dumps(queue.pop(0)), usage={})

    render_dirs: list[Path] = []

    async def _fake_render(
        _kind: str, _payload: dict, out_dir: Path, **_kwargs: Any
    ) -> dict[str, str]:
        render_dirs.append(out_dir)
        return {
            "png": str(tmp_path / "graph.png"),
            "html": str(tmp_path / "graph.html"),
        }

    monkeypatch.setattr(OpenAICompatibleProvider, "chat", _fake_chat)
    monkeypatch.setattr(
        "concepttree.render.renderer.render_artifact", _fake_render
    )
    result = _runner.invoke(
        app,
        [
            "plan",
            "generate",
            "--stream",
            "--render",
            "--out-dir",
            str(tmp_path),
            "--input",
            json.dumps({"interpretation": "学会导数"}),
        ],
        env=_ENV,
    )

    assert result.exit_code == 0, result.output
    frames = _ndjson_lines(result)
    assert [frame["type"] for frame in frames[-2:]] == ["artifacts", "done"]
    assert set(frames[-2]["data"]) == {"png", "html"}
    assert render_dirs == [tmp_path]


@pytest.mark.asyncio
async def test_render_html_format_skips_screenshot(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    async def _fail_screenshot(*_args: Any, **_kwargs: Any) -> None:
        raise AssertionError("HTML-only rendering must not use Playwright")

    monkeypatch.setattr(
        "concepttree.render.renderer._screenshot_html", _fail_screenshot
    )
    artifacts = await render_artifact(
        "note", {"title": "笔记", "markdown": "正文"}, tmp_path, format="html"
    )

    assert set(artifacts) == {"html"}
    assert Path(artifacts["html"]).is_file()
    assert not list(tmp_path.glob("*.png"))


@pytest.mark.asyncio
async def test_render_png_format_skips_html_file(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    async def _fake_screenshot(_html: str, png_path: Path) -> None:
        png_path.write_bytes(b"\x89PNG\r\n\x1a\n")

    monkeypatch.setattr(
        "concepttree.render.renderer._screenshot_html", _fake_screenshot
    )
    artifacts = await render_artifact(
        "note", {"title": "笔记", "markdown": "正文"}, tmp_path, format="png"
    )

    assert set(artifacts) == {"png"}
    assert Path(artifacts["png"]).read_bytes().startswith(b"\x89PNG")
    assert not list(tmp_path.glob("*.html"))


@pytest.mark.asyncio
async def test_render_rejects_unknown_format(tmp_path: Path) -> None:
    with pytest.raises(ValueError, match="unsupported artifact format"):
        await render_artifact("note", {"title": "笔记"}, tmp_path, format="gif")


@pytest.mark.parametrize(
    ("kind", "payload"),
    [
        (
            "graph",
            {"title": "图谱", "nodes": [{"id": "n1", "name": "导数"}]},
        ),
        (
            "diagram",
            {
                "title": "结构",
                "layout": "flow",
                "nodes": [{"id": "n1", "title": "导数"}],
                "edges": [],
            },
        ),
        ("note", {"title": "笔记", "markdown": "正文"}),
    ],
)
def test_render_commands_accept_html_format(
    kind: str,
    payload: dict,
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    calls: list[tuple[dict, dict]] = []

    async def _fake_render(
        _kind: str, render_payload: dict, _out_dir: Path, **kwargs: Any
    ) -> dict[str, str]:
        calls.append((render_payload, kwargs))
        return {"html": str(tmp_path / f"{kind}.html")}

    monkeypatch.setattr(
        "concepttree.cli.render_commands.render_artifact", _fake_render
    )
    result = _runner.invoke(
        app,
        [
            "render",
            kind,
            "--format",
            "html",
            "--input",
            json.dumps(payload),
            "--out-dir",
            str(tmp_path),
        ],
    )

    assert result.exit_code == 0, result.output
    body = json.loads(result.output)
    assert body["data"]["png"] is None
    assert body["data"]["html"].endswith(f"{kind}.html")
    render_payload, kwargs = calls[0]
    assert "format" not in render_payload
    assert "language" not in render_payload
    assert kwargs["format"] == "html"


@pytest.mark.parametrize("artifact_format", ["html", "png"])
def test_mcp_success_blocks_respect_available_formats(
    tmp_path: Path, artifact_format: str
) -> None:
    path = tmp_path / f"artifact.{artifact_format}"
    if artifact_format == "html":
        path.write_text("<!doctype html>", encoding="utf-8")
    else:
        path.write_bytes(b"\x89PNG\r\n\x1a\n")
    spec = CommandRegistry(render_command_specs()).get("render note")
    ctx = CommandContext(artifacts={artifact_format: str(path)})

    blocks = _success_blocks(spec, {"kind": "note"}, ctx, include_paths=False)

    text = next(block for block in blocks if isinstance(block, TextContent))
    data = json.loads(text.text)["data"]
    images = [block for block in blocks if isinstance(block, ImageContent)]
    if artifact_format == "html":
        assert data["html"] == "<!doctype html>"
        assert images == []
    else:
        assert "html" not in data
        assert len(images) == 1


def test_cli_unexpected_exception_returns_redacted_internal_error(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    async def _fail(*_args: Any, **_kwargs: Any) -> Any:
        raise Exception("unexpected super-secret-key")

    monkeypatch.setattr("concepttree.cli.runner.run_registered_command", _fail)
    result = _runner.invoke(
        app,
        ["parse-goal", "--input", json.dumps({"input": "学习导数"})],
        env={"LLM_API_KEY": "super-secret-key", "LLM_MODEL": "stub-model"},
    )

    assert result.exit_code == 1
    body = json.loads(result.output)
    assert body["success"] is False
    assert body["error"]["code"] == "INTERNAL_ERROR"
    assert "super-secret-key" not in result.output
    assert "Traceback" not in result.output


@pytest.mark.asyncio
async def test_mcp_unexpected_exception_returns_redacted_internal_error(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    async def _fail(*_args: Any, **_kwargs: Any) -> Any:
        raise Exception("unexpected mcp-secret-key")

    monkeypatch.setenv("LLM_API_KEY", "mcp-secret-key")
    monkeypatch.setenv("LLM_MODEL", "stub-model")
    monkeypatch.setattr("concepttree.mcp_server.run_registered_command", _fail)
    spec = plan_command_registry().get("parse-goal")

    blocks = await _guarded_invoke(
        spec, {"input": "学习导数"}, None, include_paths=False
    )

    assert len(blocks) == 1
    assert isinstance(blocks[0], TextContent)
    body = json.loads(blocks[0].text)
    assert body["success"] is False
    assert body["error"]["code"] == "INTERNAL_ERROR"
    assert "mcp-secret-key" not in blocks[0].text
    assert "Traceback" not in blocks[0].text


def test_render_command_honors_json_format_without_flag(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    calls: list[dict] = []

    async def _fake_render(*_args: Any, **kwargs: Any) -> dict[str, str]:
        calls.append(kwargs)
        return {"html": str(tmp_path / "note.html")}

    monkeypatch.setattr(
        "concepttree.cli.render_commands.render_artifact", _fake_render
    )
    result = _runner.invoke(
        app,
        [
            "render",
            "note",
            "--input",
            json.dumps({"title": "笔记", "format": "html"}),
            "--out-dir",
            str(tmp_path),
        ],
    )

    assert result.exit_code == 0, result.output
    assert calls[0]["format"] == "html"


def test_cli_success_emission_is_guarded(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    async def _output(*_args: Any, **_kwargs: Any) -> dict:
        return {"title": "导数"}

    def _fail_emit(*_args: Any, **_kwargs: Any) -> None:
        raise Exception("emit super-secret-key")

    monkeypatch.setattr(
        "concepttree.cli.runner.run_registered_command", _output
    )
    monkeypatch.setattr("concepttree.cli.runner.emit_success", _fail_emit)
    result = _runner.invoke(
        app,
        ["parse-goal", "--input", json.dumps({"input": "学习导数"})],
        env={"LLM_API_KEY": "super-secret-key", "LLM_MODEL": "stub-model"},
    )

    assert result.exit_code == 1
    body = json.loads(result.output)
    assert body["error"]["code"] == "INTERNAL_ERROR"
    assert "super-secret-key" not in result.output


@pytest.mark.asyncio
async def test_mcp_success_conversion_is_guarded(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    async def _output(*_args: Any, **_kwargs: Any) -> dict:
        return {"title": "导数"}

    def _fail_blocks(*_args: Any, **_kwargs: Any) -> list:
        raise Exception("convert mcp-secret-key")

    monkeypatch.setenv("LLM_API_KEY", "mcp-secret-key")
    monkeypatch.setenv("LLM_MODEL", "stub-model")
    monkeypatch.setattr(
        "concepttree.mcp_server.run_registered_command", _output
    )
    monkeypatch.setattr("concepttree.mcp_server._success_blocks", _fail_blocks)
    spec = plan_command_registry().get("parse-goal")

    blocks = await _guarded_invoke(
        spec, {"input": "学习导数"}, None, include_paths=False
    )

    body = json.loads(blocks[0].text)
    assert body["error"]["code"] == "INTERNAL_ERROR"
    assert "mcp-secret-key" not in blocks[0].text


@pytest.mark.asyncio
async def test_render_preserves_dotted_custom_stem(tmp_path: Path) -> None:
    artifacts = await render_artifact(
        "note",
        {"title": "笔记"},
        tmp_path,
        stem="lesson.v1",
        format="html",
    )

    assert Path(artifacts["html"]).name == "lesson.v1.html"


_STREAM_SECRET = "stream-secret-key"
_STREAM_ENV = {"LLM_API_KEY": _STREAM_SECRET, "LLM_MODEL": "stub-model"}


async def _successful_plan_events(*_args: Any, **_kwargs: Any):
    yield {
        "type": "skeleton",
        "data": {
            "nodes": [{"id": "n1", "name": "导数", "domain": "数学"}],
            "edges": [],
            "targetNodeId": "n1",
            "total_nodes": 1,
        },
    }
    yield {
        "type": "node_ready",
        "data": {
            "node_id": "n1",
            "why": "前置",
            "what": ["定义"],
            "mastery": ["理解"],
            "prompt": "举例",
            "resources": [],
        },
    }
    yield {"type": "integration_done", "data": {"revised_nodes": []}}
    yield {"type": "done"}


@pytest.mark.parametrize(
    ("error_type", "expected_code"),
    [
        (RuntimeError, "RENDER_ERROR"),
        (OSError, "IO_ERROR"),
        (Exception, "INTERNAL_ERROR"),
    ],
)
def test_stream_render_errors_are_single_redacted_frames(
    monkeypatch: pytest.MonkeyPatch,
    error_type: type[Exception],
    expected_code: str,
) -> None:
    async def _fail_render(*_args: Any, **_kwargs: Any) -> dict:
        raise error_type(
            f"render failed; Authorization: Bearer {_STREAM_SECRET}"
        )

    monkeypatch.setattr(
        AIService, "generate_graph_v2_events", _successful_plan_events
    )
    monkeypatch.setattr(
        "concepttree.render.renderer.render_artifact", _fail_render
    )
    result = _runner.invoke(
        app,
        [
            "plan",
            "generate",
            "--stream",
            "--render",
            "--input",
            json.dumps({"interpretation": "学会导数"}),
        ],
        env=_STREAM_ENV,
    )

    assert result.exit_code == 1
    frames = _ndjson_lines(result)
    error_frames = [frame for frame in frames if frame["type"] == "error"]
    assert len(error_frames) == 1
    assert error_frames[0]["data"]["code"] == expected_code
    assert "[REDACTED]" in error_frames[0]["data"]["message"]
    assert _STREAM_SECRET not in result.output
    assert "Traceback" not in result.output
    assert "done" not in [frame["type"] for frame in frames]


def test_stream_pipeline_and_node_errors_are_redacted_once(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    async def _events(*_args: Any, **_kwargs: Any):
        yield {
            "type": "node_error",
            "data": {"message": f"node failed; Bearer {_STREAM_SECRET}"},
        }
        yield {
            "type": "error",
            "data": {
                "code": "PHASE1_FAILED",
                "message": f"Authorization: Bearer {_STREAM_SECRET}",
            },
        }
        yield {"type": "done"}

    monkeypatch.setattr(AIService, "generate_graph_v2_events", _events)
    result = _runner.invoke(
        app,
        [
            "plan",
            "generate",
            "--stream",
            "--input",
            json.dumps({"interpretation": "学会导数"}),
        ],
        env=_STREAM_ENV,
    )

    assert result.exit_code == 1
    frames = _ndjson_lines(result)
    assert [frame["type"] for frame in frames] == ["node_error", "error"]
    assert frames[0]["data"]["message"] == "node failed; [REDACTED]"
    assert frames[1]["data"]["message"] == "Authorization: [REDACTED]"
    assert _STREAM_SECRET not in result.output


def test_non_stream_cli_error_is_redacted(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    async def _fail(*_args: Any, **_kwargs: Any) -> Any:
        raise CliError(
            "PHASE1_FAILED", f"Authorization: Bearer {_STREAM_SECRET}"
        )

    monkeypatch.setattr("concepttree.cli.runner.run_registered_command", _fail)
    result = _runner.invoke(
        app,
        [
            "plan",
            "generate",
            "--input",
            json.dumps({"interpretation": "学会导数"}),
        ],
        env=_STREAM_ENV,
    )

    assert result.exit_code == 1
    body = json.loads(result.output)
    assert body["success"] is False
    assert body["error"]["code"] == "PHASE1_FAILED"
    assert body["error"]["message"] == "Authorization: [REDACTED]"
    assert _STREAM_SECRET not in result.output
