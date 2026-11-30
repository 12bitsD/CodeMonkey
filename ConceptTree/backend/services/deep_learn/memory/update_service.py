"""MemoryUpdateService — event dispatcher per §0.5 trigger table."""

from __future__ import annotations

import asyncio
import logging
from datetime import datetime, timezone
from typing import Optional
from uuid import uuid4

import psycopg2
from fastapi import BackgroundTasks

from database import DbSession, get_db_context
from models_memory import EpisodicRecord, MemoryEvent
from services.deep_learn.memory import repository as repo
from services.llm.client import LLMServiceError

logger = logging.getLogger(__name__)

PROCEDURAL_AGGREGATION_MIN_SESSIONS = 3
PROCEDURAL_AGGREGATION_INTERVAL = 5
_UPDATE_ERRORS = (
    psycopg2.Error,
    LLMServiceError,
    RuntimeError,
    ValueError,
    TypeError,
    KeyError,
)


def _should_aggregate_procedural(session_count: int) -> bool:
    if session_count < PROCEDURAL_AGGREGATION_MIN_SESSIONS:
        return False
    return (
        session_count == PROCEDURAL_AGGREGATION_MIN_SESSIONS
        or session_count % PROCEDURAL_AGGREGATION_INTERVAL == 0
    )


def _running_loop() -> Optional[asyncio.AbstractEventLoop]:
    try:
        return asyncio.get_running_loop()
    except RuntimeError:
        return None


def _dispatch_background(
    task_func,
    *args,
    background_tasks: Optional[BackgroundTasks] = None,
) -> None:
    if background_tasks is not None:
        background_tasks.add_task(task_func, *args)
        return
    loop = _running_loop()
    if loop is None:
        asyncio.run(task_func(*args))
        return
    loop.create_task(task_func(*args))


def _mark_concept_event(db: DbSession, event: MemoryEvent) -> None:
    concept = event.payload.get("concept", "")
    if not concept:
        return
    if event.event_type == "concept_passed":
        repo.add_mastered_concept(
            db, user_id=event.user_id, concept=concept, node_id=event.node_id
        )
    elif event.event_type == "concept_failed_twice":
        repo.upsert_weak_concept(
            db, user_id=event.user_id, concept=concept, node_id=event.node_id
        )


def _persist_session_record(
    db: DbSession, event: MemoryEvent, record: EpisodicRecord
) -> int:
    repo.write_episodic_record(db, record)
    if event.event_type == "test_passed":
        for concept in record.concepts_covered:
            repo.add_mastered_concept(
                db,
                user_id=event.user_id,
                concept=concept,
                node_id=event.node_id,
            )
    return repo.count_completed_sessions(db, user_id=event.user_id)


class MemoryUpdateService:
    def fire(
        self,
        event: MemoryEvent,
        background_tasks: Optional[BackgroundTasks] = None,
    ) -> None:
        try:
            with get_db_context() as db:
                if event.event_type in (
                    "concept_passed",
                    "concept_failed_twice",
                ):
                    _mark_concept_event(db, event)
                elif event.event_type == "concept_skipped":
                    logger.info(
                        "concept skipped: %s (user=%s)",
                        event.payload.get("concept"),
                        event.user_id,
                    )
                elif event.event_type in ("test_passed", "test_failed"):
                    _dispatch_background(
                        self._run_session_memory_update,
                        event,
                        background_tasks=background_tasks,
                    )
                elif event.event_type == "session_completed":
                    if not repo.has_episodic_record(
                        db, session_id=event.session_id
                    ):
                        _dispatch_background(
                            self._run_session_memory_update,
                            event,
                            background_tasks=background_tasks,
                        )
        except _UPDATE_ERRORS as e:
            logger.error(
                "MemoryUpdateService.fire failed: %s", e, exc_info=True
            )

    def _build_episodic_record(self, event: MemoryEvent) -> EpisodicRecord:
        payload = event.payload
        now = datetime.now(timezone.utc).isoformat()
        return EpisodicRecord(
            id=str(uuid4()),
            user_id=event.user_id,
            node_id=event.node_id,
            plan_id=payload.get("plan_id", ""),
            session_id=event.session_id,
            summary="",
            concepts_covered=payload.get("concepts_covered", []),
            weak_points=payload.get("weak_points", []),
            strong_points=payload.get("strong_points", []),
            test_score=payload.get("test_score"),
            passed=(event.event_type == "test_passed"),
            conversation_turns=payload.get("conversation_turns", 0),
            created_at=now,
        )

    async def _run_session_memory_update(self, event: MemoryEvent) -> None:
        try:
            from services.deep_learn.memory.update_agent import (
                MemoryUpdateAgent,
            )

            record = self._build_episodic_record(event)
            agent = MemoryUpdateAgent()
            record.summary = await agent.summarize(
                session_data=event.payload,
                concepts_covered=record.concepts_covered,
                test_results=event.payload.get("test_results", []),
            )
            with get_db_context() as db:
                session_count = _persist_session_record(db, event, record)

            if _should_aggregate_procedural(session_count):
                await self._run_procedural_aggregation(
                    event.user_id, session_count
                )
        except _UPDATE_ERRORS as e:
            logger.error(
                "_run_session_memory_update failed: %s", e, exc_info=True
            )

    async def _run_procedural_aggregation(
        self, user_id: str, session_count: int
    ) -> None:
        try:
            from services.deep_learn.memory.update_agent import (
                MemoryUpdateAgent,
            )

            agent = MemoryUpdateAgent()
            with get_db_context() as db:
                records = repo.get_all_episodic_since(
                    db,
                    user_id=user_id,
                    since_count=PROCEDURAL_AGGREGATION_INTERVAL,
                )
                if not records:
                    return
                patterns = await agent.aggregate_procedural(
                    recent_records=records
                )
                for p in patterns:
                    repo.upsert_procedural_pattern(
                        db,
                        user_id=user_id,
                        key=p.pattern_key,
                        value=p.pattern_value,
                        new_confidence=p.confidence,
                    )
        except _UPDATE_ERRORS as e:
            logger.error(
                "_run_procedural_aggregation failed: %s", e, exc_info=True
            )
