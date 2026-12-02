import pytest

from models_deep_learn import SessionState
from models_deep_learn import (
    AssessmentOverallOutput,
    AssessmentPerQuestionOutput,
    TeachingOutput,
)
from models_memory import DiagramSpec, VisualDecision
import services.deep_learn.lesson_context as lesson_context_module
import services.deep_learn.service as service_module
from services.deep_learn.service import DeepLearnService
from services.deep_learn.stream_events import _split_text_for_streaming, _sse

pytestmark = pytest.mark.no_db  # bits:allow(BCS011): pytest 模块级标记


def _session(state="INITIALIZING"):
    return SessionState(
        id="session-1",
        user_id="user-1",
        node_id="node-1",
        plan_id="plan-1",
        state=state,
        current_concept_index=0,
        difficulty_level=3,
        wrong_count_current=0,
        concepts_status={},
        weak_points=[],
        recent_turns=[],
        what_list=["概念一"],
        test_questions=[],
        test_current_index=0,
        test_results=[],
        status="in_progress",
    )


class _EmptyCursor:
    def fetchone(self):
        return None

    def fetchall(self):
        return []


class _FakeDb:
    def execute(self, *_args, **_kwargs):
        return _EmptyCursor()


class FakeDbContext:
    def __enter__(self):
        return _FakeDb()

    def __exit__(self, *_args):
        return False


async def _collect(generator):
    return [event async for event in generator]


@pytest.mark.asyncio
async def test_localize_node_meta_translates_historical_chinese_for_english(
    monkeypatch,
):
    calls = []

    class FakeLlm:
        async def chat_json(self, *, system_prompt, user_prompt, **kwargs):
            calls.append((system_prompt, user_prompt, kwargs))
            return {
                "node_name": "Numerical gradient checking",
                "node_why": "Verify analytical gradients before training.",
                "what_list": [
                    "Finite-difference derivative approximation",
                    "Centered versus one-sided differences",
                ],
            }

    monkeypatch.setattr(service_module, "get_llm_client", lambda: FakeLlm())
    service = DeepLearnService()
    source = {
        "node_name": "梯度数值检验",
        "node_why": "验证解析梯度",
        "what_list": ["有限差分近似导数", "中心差分与单边差分"],
    }

    localized = await service.localize_node_meta(source, "en-US")
    cached = await service.localize_node_meta(source, "en-US")

    assert localized["node_name"] == "Numerical gradient checking"
    assert localized["what_list"] == [
        "Finite-difference derivative approximation",
        "Centered versus one-sided differences",
    ]
    assert cached == localized
    assert len(calls) == 1


def test_split_text_for_streaming_returns_multiple_chunks():
    chunks = _split_text_for_streaming(
        "第一句很短。第二句也会独立推送。第三句继续用于验证。", chunk_size=12
    )

    assert len(chunks) > 1
    assert (
        "".join(chunks)
        == "第一句很短。第二句也会独立推送。第三句继续用于验证。"
    )


@pytest.mark.asyncio
async def test_initialize_stream_always_ends_with_done():
    service = DeepLearnService()

    async def fake_run_teach(_session, _node_meta, mode, background_tasks=None):
        yield _sse("chunk", text="hello")

    service._run_teach = fake_run_teach

    events = await _collect(
        service.stream_initialize(_session(), {"node_name": "n"})
    )

    assert events[0] == _sse("chunk", text="hello")
    assert events[-1] == _sse("done")


@pytest.mark.asyncio
async def test_initialize_invalid_state_still_ends_with_done():
    service = DeepLearnService()

    events = await _collect(
        service.stream_initialize(_session("QUESTIONING"), {})
    )

    assert any('"type": "error"' in event for event in events)
    assert events[-1] == _sse("done")


@pytest.mark.asyncio
async def test_run_teach_streams_content_in_multiple_chunks(monkeypatch):
    service = DeepLearnService()

    async def fake_stream_run(**_kwargs):
        yield {"type": "content", "text": "第一段内容"}
        yield {"type": "content", "text": "继续流式输出"}
        yield {
            "type": "done",
            "output": TeachingOutput(
                content="第一段内容继续流式输出", questions=[]
            ),
        }

    monkeypatch.setattr(
        service_module, "get_db_context", lambda: FakeDbContext()
    )
    monkeypatch.setattr(
        service_module, "update_session", lambda *_args, **_kwargs: None
    )
    service.teaching_agent.stream_run = fake_stream_run

    events = await _collect(
        service._run_teach(
            _session(),
            {"node_name": "节点", "node_why": "", "what_list": ["概念"]},
            mode="normal",
        ),
    )

    chunk_events = [event for event in events if '"type": "chunk"' in event]
    assert any('"type": "assistant_start"' in event for event in events)
    assert len(chunk_events) > 1


@pytest.mark.asyncio
async def test_run_teach_persists_questions_for_session_resume(monkeypatch):
    updated = {}
    service = DeepLearnService()

    async def fake_stream_run(**_kwargs):
        yield {"type": "content", "text": "核心讲解"}
        yield {
            "type": "done",
            "output": TeachingOutput(
                content="核心讲解", questions=["诊断题", "应用题", "变式题"]
            ),
        }

    def fake_update(_db, _session_id, **fields):
        updated.update(fields)

    monkeypatch.setattr(
        service_module, "get_db_context", lambda: FakeDbContext()
    )
    monkeypatch.setattr(service_module, "update_session", fake_update)
    service.teaching_agent.stream_run = fake_stream_run

    session = _session()
    events = await _collect(
        service._run_teach(
            session,
            {"node_name": "节点", "node_why": "", "what_list": ["概念"]},
            mode="normal",
        ),
    )

    assert any('"type": "questions"' in event for event in events)
    assert updated["recent_turns"][-1] == {
        "role": "assistant",
        "kind": "questions",
        "content": ["诊断题", "应用题", "变式题"],
    }


@pytest.mark.asyncio
async def test_run_teach_skips_visual_agent_when_hint_is_none(monkeypatch):
    class FailIfCalled:
        async def decide(self, **_kwargs):
            raise AssertionError("visual agent must not run for a none hint")

    service = DeepLearnService()

    async def fake_stream_run(**_kwargs):
        yield {
            "type": "done",
            "output": TeachingOutput(
                content="纯文字讲解", questions=[], visual_hint="none"
            ),
        }

    monkeypatch.setattr(
        service_module, "get_db_context", lambda: FakeDbContext()
    )
    monkeypatch.setattr(
        service_module, "update_session", lambda *_args, **_kwargs: None
    )
    service.teaching_agent.stream_run = fake_stream_run
    service.visual_decision = FailIfCalled()

    events = await _collect(
        service._run_teach(
            _session(),
            {"node_name": "节点", "node_why": "", "what_list": ["概念"]},
            mode="normal",
        ),
    )

    assert not any('"type": "visual_diagram"' in event for event in events)


@pytest.mark.asyncio
async def test_run_teach_emits_and_persists_valid_diagram_spec(monkeypatch):
    diagram = DiagramSpec(
        version=1,
        title="概念关系",
        layout="flow",
        nodes=[
            {
                "id": "input",
                "title": "输入",
                "summary": "接收信息",
                "details": {},
            },
            {
                "id": "output",
                "title": "输出",
                "summary": "产生结果",
                "role": "core",
                "details": {},
            },
        ],
        edges=[
            {
                "source": "input",
                "target": "output",
                "relation": "causes",
                "label": "处理",
            }
        ],
    )

    class FakeVisualAgent:
        async def decide(self, **kwargs):
            assert kwargs["language"] == "zh-CN"
            return VisualDecision(
                visual_type="diagram", diagram=diagram, reason="有因果关系"
            )

    service = DeepLearnService()

    async def fake_stream_run(**_kwargs):
        yield {
            "type": "done",
            "output": TeachingOutput(
                content="关系讲解",
                questions=["先回答问题"],
                visual_hint="relationship",
            ),
        }

    monkeypatch.setattr(
        service_module, "get_db_context", lambda: FakeDbContext()
    )
    monkeypatch.setattr(
        service_module, "update_session", lambda *_args, **_kwargs: None
    )
    service.teaching_agent.stream_run = fake_stream_run
    service.visual_decision = FakeVisualAgent()
    session = _session()

    events = await _collect(
        service._run_teach(
            session,
            {"node_name": "节点", "node_why": "", "what_list": ["概念"]},
            mode="normal",
            language="zh-CN",
        ),
    )

    assert any(
        '"type": "visual_diagram"' in event and '"title": "概念关系"' in event
        for event in events
    )
    question_index = next(
        index
        for index, event in enumerate(events)
        if '"type": "questions"' in event
    )
    state_index = next(
        index
        for index, event in enumerate(events)
        if '"type": "state_change"' in event and '"to": "QUESTIONING"' in event
    )
    diagram_index = next(
        index
        for index, event in enumerate(events)
        if '"type": "visual_diagram"' in event
    )
    assert question_index < diagram_index
    assert state_index < diagram_index
    diagram_turn = next(
        turn for turn in session.recent_turns if turn.get("kind") == "diagram"
    )
    assert diagram_turn["content"]["version"] == 1


@pytest.mark.asyncio
async def test_failed_concept_emits_failed_status(monkeypatch):
    updated = {}
    service = DeepLearnService()

    async def fake_assessment_run(**_kwargs):
        return AssessmentPerQuestionOutput(
            is_correct=False,
            quality_score=0.2,
            explanation="还没通过",
            feedback="需要复习",
            update_weak_points=["薄弱点"],
            wrong_count=1,
        )

    def fake_update(_db, _session_id, **fields):
        updated.update(fields)

    monkeypatch.setattr(
        service_module, "get_db_context", lambda: FakeDbContext()
    )
    monkeypatch.setattr(service_module, "update_session", fake_update)
    service.assessment_per_q.run = fake_assessment_run

    session = _session("QUESTIONING")
    session.concepts_status = {"0": "current"}
    events = await _collect(
        service._run_assessment(
            session,
            {"node_name": "节点", "node_why": "", "what_list": ["概念"]},
            "错误回答",
            is_test=False,
        ),
    )

    assert updated["concepts_status"] == {"0": "failed"}
    assert any(
        '"type": "concept_update"' in event and '"status": "failed"' in event
        for event in events
    )


@pytest.mark.asyncio
async def test_last_concept_correct_enters_test_confirmation_without_gate(
    monkeypatch,
):
    updates = []
    service = DeepLearnService()

    async def fake_assessment_run(**_kwargs):
        return AssessmentPerQuestionOutput(
            is_correct=True,
            quality_score=0.95,
            explanation="correct",
            feedback="ready",
            update_weak_points=[],
            difficulty_delta=0,
            wrong_count=0,
        )

    async def fake_readiness_run(**_kwargs):
        return AssessmentOverallOutput(
            passed=True,
            confidence=0.9,
            ready_for_test=True,
            reason="all concepts are covered",
            strong_areas=["concepts"],
            weak_areas=[],
            suggest_review_concepts=[],
        )

    def fake_update(_db, _session_id, **fields):
        updates.append(fields)

    monkeypatch.setattr(
        service_module, "get_db_context", lambda: FakeDbContext()
    )
    monkeypatch.setattr(service_module, "update_session", fake_update)
    service.assessment_per_q.run = fake_assessment_run
    service.assessment_overall.run_readiness = fake_readiness_run

    session = _session("QUESTIONING")
    session.what_list = ["concept one", "concept two"]
    session.current_concept_index = 1
    session.concepts_status = {"0": "done", "1": "current"}

    events = await _collect(
        service._run_assessment(
            session,
            {
                "node_name": "node",
                "node_why": "",
                "what_list": session.what_list,
            },
            "correct answer",
            is_test=False,
        ),
    )

    assert any(
        '"type": "concept_update"' in event
        and '"index": 1' in event
        and '"status": "done"' in event
        for event in events
    )
    assert any(
        '"type": "state_change"' in event
        and '"to": "AI_ASSESSING_READINESS"' in event
        for event in events
    )
    assert any(
        '"type": "state_change"' in event and '"to": "CONFIRMING_TEST"' in event
        for event in events
    )
    assert any(
        '"type": "test_confirm_prompt"' in event and '"confirm_test"' in event
        for event in events
    )
    assert not any('"type": "show_commands"' in event for event in events)
    assert any(update.get("state") == "CONFIRMING_TEST" for update in updates)


@pytest.mark.asyncio
async def test_question_events_include_learning_and_quiz_progress(monkeypatch):
    class FakeDbContext:
        def __enter__(self):
            return object()

        def __exit__(self, *_args):
            return False

    service = DeepLearnService()
    service.memory_builder = lambda *_args, **_kwargs: ""

    async def fake_stream_run(**_kwargs):
        yield {"type": "content", "text": "核心讲解"}
        yield {
            "type": "done",
            "output": TeachingOutput(content="核心讲解", questions=["诊断题"]),
        }

    monkeypatch.setattr(service_module, "get_db_context", lambda: FakeDbContext())
    monkeypatch.setattr(service_module, "update_session", lambda *_args, **_kwargs: None)
    service.teaching_agent.stream_run = fake_stream_run
    session = _session()
    concept_events = await _collect(service._run_teach(
        session,
        {"node_name": "节点", "node_why": "", "what_list": ["概念"]},
        mode="normal",
    ))
    concept_question = next(event for event in concept_events if '"type": "questions"' in event)
    assert '"stage": "concept"' in concept_question
    assert '"index": 0' in concept_question
    assert '"total": 1' in concept_question

    async def fake_questions(*_args, **_kwargs):
        return ["题一", "题二", "题三"]

    monkeypatch.setattr(
        lesson_context_module, "_generate_test_questions", fake_questions
    )
    quiz_events = await _collect(service.stream_command(
        _session("CONFIRMING_TEST"),
        {"node_name": "节点", "node_why": "", "what_list": ["概念"]},
        "confirm_test",
    ))
    quiz_question = next(event for event in quiz_events if '"type": "questions"' in event)
    assert '"stage": "test"' in quiz_question
    assert '"index": 0' in quiz_question
    assert '"total": 3' in quiz_question


def test_persist_session_stores_completion_timestamp(monkeypatch):
    from datetime import datetime, timezone

    class FakeDbContext:
        def __enter__(self):
            return object()

        def __exit__(self, *_args):
            return False

    updates = {}
    monkeypatch.setattr(
        service_module, "get_db_context", lambda: FakeDbContext()
    )
    monkeypatch.setattr(
        service_module,
        "update_session",
        lambda _db, _session_id, **fields: updates.update(fields),
    )
    session = _session("GENERATING_NOTE")
    ended_at = datetime.now(timezone.utc)

    service_module._persist_session(
        session,
        state="COMPLETED",
        status="completed",
        ended_at=ended_at,
    )

    assert session.ended_at == ended_at
    assert updates["ended_at"] == ended_at


@pytest.mark.asyncio
async def test_assessment_persists_incrementing_feedback_sequence(monkeypatch):
    service = DeepLearnService()

    async def fake_assessment_run(**_kwargs):
        return AssessmentPerQuestionOutput(
            is_correct=True,
            quality_score=0.9,
            explanation="correct",
            feedback="well done",
            update_weak_points=[],
            wrong_count=0,
        )

    monkeypatch.setattr(
        service_module, "get_db_context", lambda: FakeDbContext()
    )
    monkeypatch.setattr(
        service_module, "update_session", lambda *_args, **_kwargs: None
    )
    service.assessment_per_q.run = fake_assessment_run

    async def fake_readiness_run(**_kwargs):
        return AssessmentOverallOutput(
            passed=True,
            confidence=0.9,
            ready_for_test=True,
            reason="ready",
            strong_areas=["concept"],
            weak_areas=[],
            suggest_review_concepts=[],
        )

    service.assessment_overall.run_readiness = fake_readiness_run
    service.memory_updater.fire = lambda *_args, **_kwargs: None
    session = _session("QUESTIONING")
    session.recent_turns = [
        {
            "role": "assistant",
            "kind": "assessment",
            "content": {
                "is_correct": True,
                "explanation": "old",
                "feedback": "old",
                "sequence": 4,
            },
        }
    ]

    events = await _collect(
        service._run_assessment(
            session,
            {"node_name": "node", "node_why": "", "what_list": ["concept"]},
            "correct answer",
            is_test=False,
        )
    )

    assessment = session.recent_turns[-1]
    assert assessment["kind"] == "assessment"
    assert assessment["content"]["sequence"] == 5
    assert any('"type": "assessment"' in event and '"sequence": 5' in event for event in events)
