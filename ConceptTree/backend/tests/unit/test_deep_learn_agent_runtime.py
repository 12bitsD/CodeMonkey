from __future__ import annotations

import json
from types import SimpleNamespace

import pytest

from services.deep_learn.agents.assessment_per_question import AssessmentPerQuestionAgent
from services.deep_learn.agents.note_generator import NoteGeneratorAgent
from services.deep_learn.notes_repo import save_user_note


pytestmark = pytest.mark.no_db


class FakeExecutor:
    def __init__(self, response: str):
        self.response = response
        self.requests = []

    async def __call__(self, request):
        self.requests.append(request)
        return self.response


@pytest.mark.asyncio
async def test_note_generator_uses_stable_text_operation():
    executor = FakeExecutor("# Completion note")
    session = SimpleNamespace(
        id="session-1",
        what_list=["Concept"],
        concepts_status={"0": "done"},
        weak_points=[],
        recent_turns=[],
    )

    output = await NoteGeneratorAgent(executor=executor).generate(
        session=session,
        node_name="Node",
        node_why="Why",
    )

    assert output.content == "# Completion note"
    request = executor.requests[0]
    assert request.operation_id == "session-1:completion-note"
    assert request.session_id == "deep-learn:session-1:completion-note"
    assert request.json_mode is False


@pytest.mark.asyncio
async def test_assessment_uses_stable_hashed_json_operation():
    executor = FakeExecutor(json.dumps({
        "is_correct": True,
        "quality_score": 0.9,
        "explanation": "Correct",
        "feedback": "Good",
        "wrong_count": 0,
    }))
    answer = "A detailed answer explaining the mechanism with reasoning and a concrete example."

    output = await AssessmentPerQuestionAgent(executor=executor).run(
        concept="Concept",
        question="Explain the mechanism",
        user_answer=answer,
        prev_wrong_count=0,
        weak_points=[],
        operation_id="session-1:assessment:0:0",
    )

    assert output.is_correct is True
    request = executor.requests[0]
    assert request.operation_id.startswith("session-1:assessment:0:0:")
    assert request.json_mode is True
    assert request.temperature == 0.3


class FakeDb:
    def __init__(self):
        self.calls = []

    def execute(self, query, params):
        self.calls.append((query, params))
        return SimpleNamespace(fetchone=lambda: None)

    def commit(self):
        pass


def test_user_note_operation_id_is_deterministic_and_insert_is_idempotent():
    first_db = FakeDb()
    second_db = FakeDb()
    kwargs = {
        "user_id": "u1",
        "plan_id": "p1",
        "node_id": "n1",
        "content": "note",
        "operation_id": "session-1:completion-note",
    }

    first = save_user_note(first_db, **kwargs)
    second = save_user_note(second_db, **kwargs)

    assert first == second
    assert "ON CONFLICT (id) DO NOTHING" in first_db.calls[0][0]


def test_local_image_upload_uses_stable_operation_path(tmp_path, monkeypatch):
    from services.deep_learn import image_storage

    monkeypatch.setattr(image_storage, "_LOCAL_IMAGE_ROOT", tmp_path)
    first = image_storage._save_local_image(
        user_id="u1", session_id="s1", image_bytes=b"first", file_ext="png",
        operation_id="s1:image:operation",
    )
    second = image_storage._save_local_image(
        user_id="u1", session_id="s1", image_bytes=b"second", file_ext="png",
        operation_id="s1:image:operation",
    )

    assert first == second
    files = list(tmp_path.rglob("*.png"))
    assert len(files) == 1
    assert files[0].read_bytes() == b"second"
