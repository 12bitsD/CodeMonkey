from __future__ import annotations

from typing import Any, Optional

from concepttree.core.session import (
    CONCEPT_DONE,
    CONCEPT_SKIPPED,
    INITIALIZING,
    QUESTIONING,
    TEACHING,
    TESTING,
    create_initial_session,
    decide_session_step,
)
from concepttree.core.session_models import SessionEvent
from models_deep_learn import SessionState
from models_memory import EpisodicRecord
from services.deep_learn.agents.assessment_overall import AssessmentOverallAgent
from services.deep_learn.agents.assessment_per_question import (
    AssessmentPerQuestionAgent,
)
from services.deep_learn.agents.note_generator import NoteGeneratorAgent
from services.deep_learn.agents.teaching import TeachingAgent
from services.deep_learn.quiz import QuizSpec, _generate_test_questions
from services.deep_learn.memory.update_agent import MemoryUpdateAgent

from .context import CommandContext
from .io import INVALID_INPUT, CliError, read_json_input
from .learn_schemas import (
    AssessAnswerInput,
    AssessAnswerOutput,
    CheckReadinessInput,
    CheckReadinessOutput,
    DecisionPayload,
    GenerateNoteInput,
    GenerateNoteOutput,
    GenerateQuizInput,
    GenerateQuizOutput,
    JudgeQuizInput,
    JudgeQuizOutput,
    SessionDecideInput,
    SessionDecideOutput,
    SessionInitInput,
    TeachInput,
    TeachOutput,
    UpdateMemoryInput,
    UpdateMemoryOutput,
)
from .learn_guards import require_llm_state
from .registry import CommandSpec


def _resolve_session(data: Any, ctx: CommandContext) -> Optional[SessionState]:
    inline = getattr(data, "session", None)
    if inline is not None:
        return inline
    if ctx.state_path and ctx.state_path.is_file():
        return SessionState(**read_json_input(str(ctx.state_path)))
    return None


def _require_session(data: Any, ctx: CommandContext) -> SessionState:
    session = _resolve_session(data, ctx)
    if session is None:
        raise CliError(
            INVALID_INPUT,
            "session is required: pass --state session.json or 'session' in JSON",
        )
    return session


def _current_concept(session: SessionState) -> str:
    idx = session.current_concept_index
    return session.what_list[idx] if idx < len(session.what_list) else ""


def _concepts_by_status(session: SessionState, status: str) -> list[str]:
    return [
        concept
        for i, concept in enumerate(session.what_list)
        if session.concepts_status.get(str(i)) == status
    ]


async def _session_init(data: SessionInitInput, _ctx: CommandContext) -> Any:
    return create_initial_session(
        user_id=data.user_id,
        node_id=data.node_id,
        plan_id=data.plan_id,
        what_list=data.what_list,
        session_id=data.session_id,
    )


async def _session_decide(data: SessionDecideInput, ctx: CommandContext) -> Any:
    session = _require_session(data, ctx)
    step = decide_session_step(session, data.event.to_domain())
    return SessionDecideOutput(
        session=step.session,
        decision=DecisionPayload.from_domain(step.decision),
    )


async def _teach(data: TeachInput, ctx: CommandContext) -> Any:
    session = _require_session(data, ctx)
    require_llm_state(session, (INITIALIZING, TEACHING))
    idx = session.current_concept_index
    output = await TeachingAgent(llm_client=ctx.llm_client).run(
        node_name=data.node_name,
        node_why=data.node_why,
        current_concept=_current_concept(session),
        concept_index=idx,
        total_concepts=len(session.what_list),
        difficulty_level=session.difficulty_level,
        weak_points=session.weak_points,
        recent_turns=session.recent_turns,
        mode=data.mode,
        memory_context=data.memory_context,
        language=data.language,
    )
    step = decide_session_step(
        session, SessionEvent(kind="teaching_done", teaching=output)
    )
    if ctx.render:
        from pathlib import Path

        from concepttree.render.renderer import render_artifact

        paths = await render_artifact(
            "note",
            {"title": data.node_name, "markdown": output.content},
            ctx.output_dir or Path.cwd(),
            language=data.language,
        )
        ctx.artifacts.update(paths)
    return TeachOutput(teaching=output, session=step.session)


async def _assess_answer(data: AssessAnswerInput, ctx: CommandContext) -> Any:
    session = _require_session(data, ctx)
    require_llm_state(session, (TESTING if data.is_test else QUESTIONING,))
    concept = data.concept or _current_concept(session)
    q_idx = session.test_current_index
    test_q = (
        session.test_questions[q_idx]
        if data.is_test and q_idx < len(session.test_questions)
        else ""
    )
    question = data.question or test_q or concept
    weak_points = session.weak_points or data.weak_points
    result = await AssessmentPerQuestionAgent(
        llm_client=ctx.llm_client, strict_errors=True
    ).run(
        concept=concept,
        question=question,
        user_answer=data.user_answer,
        prev_wrong_count=session.wrong_count_current,
        weak_points=weak_points,
        language=data.language,
    )
    event = SessionEvent(
        kind="assessment_done",
        result=result,
        is_test=data.is_test,
        question=question,
        user_answer=data.user_answer,
    )
    step = decide_session_step(session, event)
    return AssessAnswerOutput(
        result=result,
        session=step.session,
        decision=DecisionPayload.from_domain(step.decision),
    )


async def _check_readiness(
    data: CheckReadinessInput, ctx: CommandContext
) -> Any:
    session = _resolve_session(data, ctx)
    done = (
        _concepts_by_status(session, CONCEPT_DONE)
        if session
        else data.concepts_done
    )
    skipped = (
        _concepts_by_status(session, CONCEPT_SKIPPED)
        if session
        else data.concepts_skipped
    )
    weak = session.weak_points if session else data.weak_points
    result = await AssessmentOverallAgent(
        llm_client=ctx.llm_client, strict_errors=True
    ).run_readiness(
        node_name=data.node_name,
        concepts_done=done,
        concepts_skipped=skipped,
        weak_points=weak,
        language=data.language,
    )
    next_session = (
        decide_session_step(
            session,
            SessionEvent(
                kind="readiness_done", ready_for_test=result.ready_for_test
            ),
        ).session
        if session
        else None
    )
    return CheckReadinessOutput(result=result, session=next_session)


async def _generate_quiz(data: GenerateQuizInput, ctx: CommandContext) -> Any:
    session = _resolve_session(data, ctx)
    spec = QuizSpec(
        node_name=data.node_name,
        what_list=session.what_list if session else data.what_list,
        weak_points=session.weak_points if session else data.weak_points,
        language=data.language,
    )
    questions = await _generate_test_questions(spec, llm_client=ctx.llm_client)
    next_session = (
        session.model_copy(
            update={
                "state": TESTING,
                "test_questions": questions,
                "test_current_index": 0,
                "test_results": [],
            },
            deep=True,
        )
        if session
        else None
    )
    return GenerateQuizOutput(questions=questions, session=next_session)


async def _judge_quiz(data: JudgeQuizInput, ctx: CommandContext) -> Any:
    session = _resolve_session(data, ctx)
    pairs = session.test_results if session else data.test_qa_pairs
    weak = session.weak_points if session else data.weak_points
    result = await AssessmentOverallAgent(
        llm_client=ctx.llm_client, strict_errors=True
    ).run_final_judge(
        node_name=data.node_name,
        test_qa_pairs=pairs,
        weak_points=weak,
        language=data.language,
    )
    next_session = (
        decide_session_step(
            session, SessionEvent(kind="final_judge_done", passed=result.passed)
        ).session
        if session
        else None
    )
    return JudgeQuizOutput(result=result, session=next_session)


async def _generate_note(data: GenerateNoteInput, ctx: CommandContext) -> Any:
    session = _require_session(data, ctx)
    note = await NoteGeneratorAgent(llm_client=ctx.llm_client).generate(
        session=session,
        node_name=data.node_name,
        node_why=data.node_why,
        language=data.language,
    )
    completed = session.model_copy(
        update={"state": "COMPLETED", "status": "completed"}, deep=True
    )
    return GenerateNoteOutput(note=note, session=completed)


def _episodic_from_dict(item: dict) -> EpisodicRecord:
    return EpisodicRecord(
        id=str(item.get("id", "")),
        user_id=str(item.get("user_id", "")),
        node_id=str(item.get("node_id", "")),
        plan_id=str(item.get("plan_id", "")),
        session_id=str(item.get("session_id", "")),
        summary=str(item.get("summary", "")),
        concepts_covered=item.get("concepts_covered", []),
        weak_points=item.get("weak_points", []),
        strong_points=item.get("strong_points", []),
        test_score=item.get("test_score"),
        passed=bool(item.get("passed", False)),
        conversation_turns=int(item.get("conversation_turns", 0)),
        created_at=str(item.get("created_at", "")),
    )


async def _update_memory(data: UpdateMemoryInput, ctx: CommandContext) -> Any:
    agent = MemoryUpdateAgent(llm_client=ctx.llm_client)
    summary = await agent.summarize(
        session_data=data.session_data,
        concepts_covered=data.concepts_covered,
        test_results=data.test_results,
    )
    patterns = []
    if data.recent_records:
        records = [_episodic_from_dict(r) for r in data.recent_records]
        patterns = await agent.aggregate_procedural(recent_records=records)
    return UpdateMemoryOutput(summary=summary, patterns=patterns)


def _policy_specs() -> list[CommandSpec]:
    return [
        CommandSpec(
            "session init",
            "Create an initial deep-learn session state",
            SessionInitInput,
            SessionState,
            _session_init,
            requires_llm=False,
        ),
        CommandSpec(
            "session decide",
            "Advance pedagogical state without calling an LLM",
            SessionDecideInput,
            SessionDecideOutput,
            _session_decide,
            requires_llm=False,
        ),
    ]


def _lesson_specs() -> list[CommandSpec]:
    return [
        CommandSpec(
            "teach",
            "Teach the current concept and emit probe questions",
            TeachInput,
            TeachOutput,
            _teach,
        ),
        CommandSpec(
            "assess-answer",
            "Grade an answer with heuristics + LLM and update state",
            AssessAnswerInput,
            AssessAnswerOutput,
            _assess_answer,
        ),
        CommandSpec(
            "check-readiness",
            "Check whether the learner is ready for the quiz",
            CheckReadinessInput,
            CheckReadinessOutput,
            _check_readiness,
        ),
    ]


def _completion_specs() -> list[CommandSpec]:
    return [
        CommandSpec(
            "generate-quiz",
            "Generate comprehensive quiz questions",
            GenerateQuizInput,
            GenerateQuizOutput,
            _generate_quiz,
        ),
        CommandSpec(
            "judge-quiz",
            "Judge overall mastery from quiz Q&A pairs",
            JudgeQuizInput,
            JudgeQuizOutput,
            _judge_quiz,
        ),
        CommandSpec(
            "generate-note",
            "Summarize a completed session into a Markdown note",
            GenerateNoteInput,
            GenerateNoteOutput,
            _generate_note,
        ),
        CommandSpec(
            "update-memory",
            "Summarize episodic memory and procedural patterns",
            UpdateMemoryInput,
            UpdateMemoryOutput,
            _update_memory,
        ),
    ]


def command_specs() -> list[CommandSpec]:
    return [*_policy_specs(), *_lesson_specs(), *_completion_specs()]
