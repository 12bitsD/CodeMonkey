from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import pytest
from typer.testing import CliRunner

from concepttree.cli.main import app
from concepttree.render.renderer import render_artifact
from services.llm.providers import LLMResponse
from services.llm.providers.openai_compatible import OpenAICompatibleProvider

pytestmark = pytest.mark.no_db  # bits:allow(BCS011): pytest 模块级标记

PNG_MAGIC = b"\x89PNG\r\n\x1a\n"
_runner = CliRunner()
_ENV = {"LLM_API_KEY": "stub-key", "LLM_MODEL": "stub-model"}

_PLAN = {
    "title": "反向传播学习路径",
    "targetNodeId": "n2",
    "nodes": [
        {"id": "n1", "name": "导数基础", "status": "learned"},
        {
            "id": "n2",
            "name": "链式法则",
            "status": "unlearned",
            "isTarget": True,
        },
    ],
    "edges": [{"from_node": "n1", "to_node": "n2"}],
}
_DIAGRAM = {
    "version": 1,
    "title": "链式法则结构",
    "layout": "flow",
    "nodes": [
        {"id": "a", "title": "外层函数", "summary": "对 u 求导", "details": {}},
        {"id": "b", "title": "内层函数", "summary": "对 x 求导", "details": {}},
    ],
    "edges": [
        {"source": "a", "target": "b", "relation": "sequence", "label": "相乘"}
    ],
}
_NOTE = {"title": "导数笔记", "markdown": "## 核心\n\n瞬时变化率 $f'(x)$。"}


def _assert_png(path: Path) -> None:
    data = path.read_bytes()
    assert data.startswith(PNG_MAGIC)
    assert len(data) > 5000


@pytest.mark.asyncio
async def test_render_graph_diagram_and_note_to_png_and_html(
    tmp_path: Path,
) -> None:
    graph = await render_artifact("graph", _PLAN, tmp_path / "graph")
    _assert_png(Path(graph["png"]))
    assert "反向传播学习路径" in Path(graph["html"]).read_text(encoding="utf-8")

    diagram = await render_artifact("diagram", _DIAGRAM, tmp_path / "diagram")
    _assert_png(Path(diagram["png"]))

    note = await render_artifact("note", _NOTE, tmp_path / "note")
    _assert_png(Path(note["png"]))
    assert "导数笔记" in Path(note["html"]).read_text(encoding="utf-8")


@pytest.mark.asyncio
async def test_render_unknown_kind_raises_clear_error(tmp_path: Path) -> None:
    with pytest.raises(ValueError, match="unsupported artifact kind"):
        await render_artifact("video", _PLAN, tmp_path / "bad")


def test_cli_render_graph_command(tmp_path: Path) -> None:
    result = _runner.invoke(
        app,
        [
            "render",
            "graph",
            "--input",
            json.dumps(_PLAN),
            "--out-dir",
            str(tmp_path),
        ],
    )
    assert result.exit_code == 0, result.output
    body = json.loads(result.output)
    assert body["success"] is True
    _assert_png(Path(body["artifacts"]["png"]))


def test_cli_plan_generate_with_render_flag(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    payloads = [
        {
            "nodes": [{"id": "n1", "name": "导数", "domain": "数学"}],
            "edges": [],
            "targetNodeId": "n1",
        },
        {
            "why": "w",
            "what": ["定义"],
            "mastery": ["m"],
            "prompt": "p",
            "resources": [],
        },
        {"revised_nodes": []},
    ]
    queue = list(payloads)

    async def _fake_chat(self: Any, **kwargs: Any) -> LLMResponse:
        return LLMResponse(content=json.dumps(queue.pop(0)), usage={})

    monkeypatch.setattr(OpenAICompatibleProvider, "chat", _fake_chat)
    result = _runner.invoke(
        app,
        [
            "plan",
            "generate",
            "--render",
            "--out-dir",
            str(tmp_path),
            "--input",
            json.dumps(
                {"interpretation": "学会导数", "original_input": "学会导数"}
            ),
        ],
        env=_ENV,
    )
    assert result.exit_code == 0, result.output
    body = json.loads(result.output)
    assert body["success"] is True
    _assert_png(Path(body["artifacts"]["png"]))
