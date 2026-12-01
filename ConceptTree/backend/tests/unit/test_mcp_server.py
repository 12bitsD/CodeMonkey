from __future__ import annotations

import base64
import json
from typing import Any

import pytest
from mcp.types import ImageContent, TextContent

from concepttree.mcp_server import create_mcp_server
from services.llm.providers import LLMResponse
from services.llm.providers.openai_compatible import OpenAICompatibleProvider

pytestmark = pytest.mark.no_db  # bits:allow(BCS011): pytest 模块级标记

PNG_MAGIC = b"\x89PNG\r\n\x1a\n"
_SESSION = {
    "id": "s1",
    "user_id": "u1",
    "node_id": "n1",
    "plan_id": "p1",
    "state": "INITIALIZING",
    "current_concept_index": 0,
    "difficulty_level": 3,
    "wrong_count_current": 0,
    "concepts_status": {"0": "pending"},
    "weak_points": [],
    "recent_turns": [],
    "what_list": ["导数定义"],
    "test_questions": [],
    "test_current_index": 0,
    "test_results": [],
    "status": "in_progress",
}


def _text_payload(result: Any) -> dict:
    text_blocks = [b for b in result.content if isinstance(b, TextContent)]
    assert text_blocks, "expected at least one TextContent block"
    return json.loads(text_blocks[0].text)


@pytest.mark.asyncio
async def test_list_tools_exposes_full_catalog() -> None:
    server = create_mcp_server()
    tools = await server.list_tools()
    names = {tool.name for tool in tools}
    assert {
        "parse-goal",
        "plan-generate",
        "session-decide",
        "teach",
        "assess-answer",
        "render-graph",
        "render-diagram",
        "render-note",
    } <= names
    decide = next(t for t in tools if t.name == "session-decide")
    assert "event" in decide.input_schema["properties"]


@pytest.mark.asyncio
async def test_call_session_decide_returns_structured_json() -> None:
    server = create_mcp_server()
    result = await server.call_tool(
        "session-decide",
        {
            "session": _SESSION,
            "event": {"kind": "command", "command": "continue"},
        },
    )
    assert result.is_error is False
    body = _text_payload(result)
    assert body["success"] is True
    assert body["data"]["decision"]["action"] == "teach"
    assert body["data"]["session"]["state"] == "TEACHING"


@pytest.mark.asyncio
async def test_call_render_graph_returns_png_image_content(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Any
) -> None:
    monkeypatch.setenv("CONCEPTTREE_RENDER_DIR", str(tmp_path))
    server = create_mcp_server()
    result = await server.call_tool(
        "render-graph",
        {
            "title": "测试图谱",
            "nodes": [{"id": "n1", "name": "导数", "status": "unlearned"}],
            "edges": [],
        },
    )
    assert result.is_error is False
    body = _text_payload(result)
    assert body["success"] is True
    assert "<!doctype html>" in body["data"]["html"]

    images = [b for b in result.content if isinstance(b, ImageContent)]
    assert len(images) == 1
    assert images[0].mime_type == "image/png"
    assert base64.b64decode(images[0].data).startswith(PNG_MAGIC)


@pytest.mark.asyncio
async def test_call_parse_goal_and_invalid_input(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    async def _fake_chat(self: Any, **kwargs: Any) -> LLMResponse:
        return LLMResponse(
            content=json.dumps(
                {
                    "title": "导数",
                    "interpretation": "学会导数",
                    "backgroundSummary": [],
                    "suggestedNodeCount": 4,
                    "shouldSplit": False,
                }
            ),
            usage={},
        )

    monkeypatch.setattr(OpenAICompatibleProvider, "chat", _fake_chat)
    monkeypatch.setenv("LLM_API_KEY", "mcp-test-key")
    server = create_mcp_server()

    ok = await server.call_tool("parse-goal", {"input": "我想学导数"})
    assert _text_payload(ok)["data"]["title"] == "导数"

    bad = await server.call_tool("parse-goal", {"input": ""})
    bad_body = _text_payload(bad)
    assert bad_body["success"] is False
    assert bad_body["error"]["code"] == "INVALID_INPUT"
