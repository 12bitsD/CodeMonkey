from __future__ import annotations

import json
import logging
from typing import Any, AsyncGenerator, Optional
from uuid import uuid4

from fastapi import BackgroundTasks

from database import DbSession, get_db_context
from config import settings
from services.agent_runtime.executor import execute_nextloop_agent
from models_deep_learn import (
    DeepLearnCommand,
    DeepLearnState,
    SessionState,
    TeachingMode,
)
from services.deep_learn import image_storage
from services.deep_learn.agents.assessment_overall import AssessmentOverallAgent
from services.deep_learn.agents.assessment_per_question import (
    AssessmentPerQuestionAgent,
)
from services.deep_learn.agents.note_generator import NoteGeneratorAgent
from services.deep_learn.agents.teaching import TeachingAgent
from services.deep_learn.agents.visual_decision import VisualDecisionAgent
from services.deep_learn.assessment_flow import AssessmentFlow
from services.deep_learn.lesson_context import (
    _generate_test_stream,
    _LessonContext,
)
from services.deep_learn.localization import NodeLocalizer
from services.deep_learn.memory.context_builder import build_memory_context
from services.deep_learn.memory.update_service import MemoryUpdateService
from services.deep_learn.notes_repo import save_completion_note, save_user_note
from services.deep_learn.session_repo import (
    abandon_session,
    append_recent_turn,
    create_session,
    get_active_session,
    update_session,
)
from services.deep_learn.state_machine import (
    CONCEPT_CURRENT,
    CONCEPT_SKIPPED,
    CONFIRMING_TEST,
    INITIALIZING,
    TESTING,
    Decision,
    decide_on_command,
    decide_on_user_message,
)
from services.deep_learn.stream_events import (
    ASSISTANT_ROLE,
    INTERNAL_ERROR,
    RECENT_TURNS_WINDOW,
    _error_sse,
    _sse,
    _state_change_sse,
)
from services.deep_learn.teaching_flow import TeachingFlow
from services.deep_learn.test_flow import TestFlow
from services.deep_learn.visuals import _extract_offer_prompt, _find_turn
from services.llm.client import get_llm_client
from services.llm.language import ZH_CN

logger = logging.getLogger(__name__)

_TEST_CONFIRM_COMMANDS = ["confirm_test", "not_ready"]


def _persist_session(session: SessionState, **fields: Any) -> None:
    """Write session fields atomically to DB, then mirror onto memory."""
    with get_db_context() as db:
        update_session(db, session.id, **fields)
    for key, value in fields.items():
        setattr(session, key, value)


def fetch_node_meta(db: DbSession, node_id: str) -> dict:
    row = db.execute(
        "SELECT name, why, what FROM nodes WHERE id=?", (node_id,)
    ).fetchone()
    if not row:
        return {"node_name": "", "node_why": "", "what_list": []}
    what = row["what"] or []
    if isinstance(what, str):
        try:
            what = json.loads(what)
        except ValueError:
            what = []
    return {
        "node_name": row["name"] or "",
        "node_why": row["why"] or "",
        "what_list": what,
    }


def _enter_session_state(
    session: SessionState, new_state: DeepLearnState
) -> str:
    prev_state = session.state
    _persist_session(session, state=new_state)
    return _state_change_sse(prev_state, new_state)


class DeepLearnService:
    """Facade coordinating localization, teaching, assessment, and commands."""

    def __init__(self, agent_executor=None) -> None:
        if agent_executor is None and settings.AGENT_RUNTIME == "nextloop":
            agent_executor = execute_nextloop_agent
        self.teaching_agent = TeachingAgent()
        self.visual_decision = VisualDecisionAgent()
        self.assessment_per_q = AssessmentPerQuestionAgent(
            executor=agent_executor
        )
        self.assessment_overall = AssessmentOverallAgent(
            executor=agent_executor
        )
        self.note_generator = NoteGeneratorAgent(executor=agent_executor)
        self.memory_builder = build_memory_context
        self.memory_updater = MemoryUpdateService()
        self._localizer = NodeLocalizer(lambda: get_llm_client())
        self._teaching = TeachingFlow(
            self,
            persist=_persist_session,
            enter_state=_enter_session_state,
            build_memory=self._build_memory_context,
        )
        self._test_flow = TestFlow(
            self,
            persist=_persist_session,
            enter_state=_enter_session_state,
            teach=self._teach_delegate,
            store_note=self._store_note,
            mark_node_learned=self._complete_node_and_session,
        )
        self._assessment = AssessmentFlow(
            self,
            self._test_flow,
            persist=_persist_session,
            enter_state=_enter_session_state,
            teach=self._teach_delegate,
        )

    def _teach_delegate(self, *args: Any, **kwargs: Any):
        return self._run_teach(*args, **kwargs)

    def _build_memory_context(self, session: SessionState) -> str:
        with get_db_context() as db:
            return self.memory_builder(
                db,
                user_id=session.user_id,
                node_id=session.node_id,
                session=session,
            )

    def _store_note(self, ctx: _LessonContext, content: str) -> Optional[str]:
        with get_db_context() as db:
            note_id = save_completion_note(
                db,
                user_id=ctx.session.user_id,
                node_id=ctx.session.node_id,
                session_id=ctx.session.id,
                content=content,
            )
            if note_id:
                save_user_note(
                    db,
                    user_id=ctx.session.user_id,
                    plan_id=ctx.session.plan_id,
                    node_id=ctx.session.node_id,
                    content=content,
                    operation_id=f"{ctx.session.id}:completion-note",
                )
            return note_id

    def _complete_node_and_session(self, node_id: str) -> None:
        with get_db_context() as db:
            db.execute(
                "UPDATE nodes SET status='learned' WHERE id=?", (node_id,)
            )
            db.commit()

    async def localize_node_meta(self, node_meta: dict, language: str) -> dict:
        return await self._localizer.localize(node_meta, language)

    async def get_or_create_session(
        self, *, db: DbSession, user_id: str, node_id: str, plan_id: str
    ) -> tuple[SessionState, dict]:
        existing = get_active_session(db, user_id=user_id, node_id=node_id)
        if existing:
            return existing, fetch_node_meta(db, node_id)

        node_meta = fetch_node_meta(db, node_id)
        session = create_session(
            db,
            user_id=user_id,
            node_id=node_id,
            plan_id=plan_id,
            what_list=node_meta.get("what_list", []),
        )
        return session, node_meta

    @staticmethod
    async def generate_illustration(
        session: SessionState, offer_id: str
    ) -> dict:
        existing = _find_turn(
            session.recent_turns, kind="dalle_image", source_offer_id=offer_id
        )
        if existing:
            return {
                "id": existing.get("id"),
                "url": existing.get("content"),
                "source_offer_id": offer_id,
            }

        prompt = _extract_offer_prompt(session, offer_id)
        offer = _find_turn(
            session.recent_turns, kind="illustration_offer", id=offer_id
        )
        image_bytes = await get_llm_client().generate_image(prompt=prompt)
        url = await image_storage.upload_image(
            user_id=session.user_id,
            session_id=session.id,
            image_bytes=image_bytes,
            operation_id=f"{session.id}:image:{offer_id}",
        )
        if not url:
            raise RuntimeError("illustration storage returned no URL")

        turn = {
            "id": str(uuid4()),
            "role": ASSISTANT_ROLE,
            "kind": "dalle_image",
            "content": url,
            "reason": offer.get("reason", "") if offer else "",
            "source_offer_id": offer_id,
        }
        with get_db_context() as db:
            append_recent_turn(
                db,
                session_id=session.id,
                user_id=session.user_id,
                turn=turn,
                mark_illustration_generated=True,
            )
        session.recent_turns = (session.recent_turns + [turn])[
            -RECENT_TURNS_WINDOW:
        ]
        session.conversation_summary = (
            session.conversation_summary or ""
        ) + "[illustration_generated]"
        return {"id": turn["id"], "url": url, "source_offer_id": offer_id}

    @staticmethod
    def _context(
        session: SessionState,
        node_meta: dict,
        background_tasks: Optional[BackgroundTasks],
        language: str,
    ) -> _LessonContext:
        return _LessonContext(
            session,
            node_meta,
            language=language,
            background_tasks=background_tasks,
        )

    async def _run_teach(
        self,
        session: SessionState,
        node_meta: dict,
        mode: TeachingMode,
        background_tasks: Optional[BackgroundTasks] = None,
        language: str = ZH_CN,
    ) -> AsyncGenerator[str, None]:
        ctx = self._context(session, node_meta, background_tasks, language)
        async for event in self._teaching.run(ctx, mode):
            yield event

    async def _run_assessment(
        self,
        session: SessionState,
        node_meta: dict,
        user_answer: str,
        *,
        is_test: bool,
        background_tasks: Optional[BackgroundTasks] = None,
        language: str = ZH_CN,
    ) -> AsyncGenerator[str, None]:
        ctx = self._context(session, node_meta, background_tasks, language)
        async for event in self._assessment.run(
            ctx, user_answer, is_test=is_test
        ):
            yield event

    async def stream_initialize(
        self,
        session: SessionState,
        node_meta: dict,
        background_tasks: Optional[BackgroundTasks] = None,
        language: str = ZH_CN,
    ) -> AsyncGenerator[str, None]:
        try:
            if session.state != INITIALIZING:
                yield _error_sse(
                    "INVALID_STATE",
                    f"session state is {session.state}, not INITIALIZING",
                )
                return
            teach_kwargs: dict[str, Any] = {
                "mode": "normal",
                "background_tasks": background_tasks,
            }
            if language != ZH_CN:
                teach_kwargs["language"] = language
            async for event in self._run_teach(
                session, node_meta, **teach_kwargs
            ):
                yield event
        except Exception as error:
            logger.exception("stream_initialize error")
            yield _error_sse(INTERNAL_ERROR, error)
        finally:
            yield _sse("done")

    async def stream_message(
        self,
        session: SessionState,
        node_meta: dict,
        content: str,
        background_tasks: Optional[BackgroundTasks] = None,
        language: str = ZH_CN,
    ) -> AsyncGenerator[str, None]:
        try:
            decision = decide_on_user_message(session.state)
            if decision.action == "assess_per_question":
                new_turns = (
                    session.recent_turns
                    + [{"role": "user", "content": content}]
                )[-RECENT_TURNS_WINDOW:]
                _persist_session(session, recent_turns=new_turns)
                async for event in self._run_assessment(
                    session,
                    node_meta,
                    content,
                    is_test=session.state == TESTING,
                    background_tasks=background_tasks,
                    language=language,
                ):
                    yield event
            else:
                yield _error_sse(
                    "INVALID_STATE",
                    f"cannot handle message in state {session.state}",
                )
        except Exception as error:
            logger.exception("stream_message error")
            yield _error_sse(INTERNAL_ERROR, error)
        finally:
            yield _sse("done")

    def _mark_current_skipped(
        self, session: SessionState, background_tasks: Optional[BackgroundTasks]
    ) -> str:
        ctx = _LessonContext(session, {}, background_tasks=background_tasks)
        idx = session.current_concept_index
        concepts_status = {**session.concepts_status, str(idx): CONCEPT_SKIPPED}
        _persist_session(session, concepts_status=concepts_status)
        self.memory_updater.fire(
            ctx.memory_event(
                "concept_skipped", {"concept": ctx.current_concept()}
            ),
            background_tasks,
        )
        return _sse("concept_update", index=idx, status=CONCEPT_SKIPPED)

    def _advance_concept(self, session: SessionState) -> str:
        session.current_concept_index += 1
        idx = session.current_concept_index
        concepts_status = {**session.concepts_status, str(idx): CONCEPT_CURRENT}
        _persist_session(
            session,
            current_concept_index=idx,
            concepts_status=concepts_status,
        )
        return _sse("concept_update", index=idx, status=CONCEPT_CURRENT)

    @staticmethod
    def _enter_test_confirm(session: SessionState, language: str) -> list[str]:
        state_event = _enter_session_state(session, CONFIRMING_TEST)
        message = (
            "你已完成所有概念的学习！准备好进行综合测试了吗？"
            if language == ZH_CN
            else "You have completed every concept. "
            "Ready for the comprehensive quiz?"
        )
        return [
            state_event,
            _sse(
                "test_confirm_prompt",
                message=message,
                commands=_TEST_CONFIRM_COMMANDS,
            ),
        ]

    def _command_stream(
        self, ctx: _LessonContext, decision: Decision
    ) -> Optional[AsyncGenerator[str, None]]:
        if decision.action == "teach":
            return self._run_teach(
                ctx.session,
                ctx.node_meta,
                mode=decision.teach_mode or "normal",
                background_tasks=ctx.background_tasks,
                language=ctx.language,
            )
        if decision.action == "check_readiness":
            return self._test_flow.readiness(ctx)
        if decision.action == "generate_test_questions":
            return _generate_test_stream(
                ctx, _persist_session, _enter_session_state
            )
        return None

    async def _execute_command(
        self, ctx: _LessonContext, command: DeepLearnCommand
    ) -> AsyncGenerator[str, None]:
        session = ctx.session
        decision = decide_on_command(
            session.state,
            command,
            current_concept_index=session.current_concept_index,
            what_list_len=len(session.what_list),
        )
        if decision.action == "abandon_and_restart":
            async for event in self._run_restart(session):
                yield event
            return
        if decision.mark_skipped:
            yield self._mark_current_skipped(session, ctx.background_tasks)
        if decision.advance_concept:
            yield self._advance_concept(session)
        if decision.action == "show_test_confirm":
            for event in self._enter_test_confirm(session, ctx.language):
                yield event
            return
        stream = self._command_stream(ctx, decision)
        if stream is not None:
            async for event in stream:
                yield event
        elif decision.action != "wait_user":
            yield _error_sse("UNKNOWN_ACTION", decision.action)

    async def stream_command(
        self,
        session: SessionState,
        node_meta: dict,
        command: DeepLearnCommand,
        background_tasks: Optional[BackgroundTasks] = None,
        language: str = ZH_CN,
    ) -> AsyncGenerator[str, None]:
        ctx = self._context(session, node_meta, background_tasks, language)
        try:
            async for event in self._execute_command(ctx, command):
                yield event
        except Exception as error:
            logger.exception("stream_command error")
            yield _error_sse(INTERNAL_ERROR, error)
        finally:
            yield _sse("done")

    async def _run_restart(
        self, session: SessionState
    ) -> AsyncGenerator[str, None]:
        with get_db_context() as db:
            abandon_session(db, session.id)
            new_session = create_session(
                db,
                user_id=session.user_id,
                node_id=session.node_id,
                plan_id=session.plan_id,
                what_list=session.what_list,
            )
        yield _sse("restart", new_session_id=new_session.id)


class _DeepLearnServiceRegistry:
    def __init__(self) -> None:
        self._service: Optional[DeepLearnService] = None

    def get(self) -> DeepLearnService:
        if self._service is None:
            self._service = DeepLearnService()
        return self._service


_service_registry = _DeepLearnServiceRegistry()


def get_deep_learn_service() -> DeepLearnService:
    return _service_registry.get()
