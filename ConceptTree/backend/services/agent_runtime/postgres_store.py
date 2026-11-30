from __future__ import annotations

import asyncio
import json
from datetime import UTC, datetime

from nextloop.contracts import (
    EVENT_SCHEMA_VERSION,
    Event,
    EventType,
    InvariantViolation,
    NewEvent,
    SessionDeletedError,
    SurfaceOp,
)

from database import get_db_context, transaction


class PostgresEventStore:
    lease_seconds = None

    def __init__(self, context_factory=get_db_context) -> None:
        self._context_factory = context_factory

    @staticmethod
    def _ensure_live(db, session_id: str) -> None:
        row = db.execute(
            "SELECT session_id FROM agent_event_tombstones WHERE session_id=?",
            (session_id,),
        ).fetchone()
        if row:
            raise SessionDeletedError(session_id)

    @staticmethod
    def _writer(db, session_id: str, writer_epoch: int):
        row = db.execute(
            "SELECT writer_epoch, last_seq, last_turn FROM agent_event_writers WHERE session_id=?",
            (session_id,),
        ).fetchone()
        if not row or row["writer_epoch"] != writer_epoch:
            raise InvariantViolation("Stale writer_epoch")
        return row

    def _check_writer(self, db, session_id: str, writer_epoch: int) -> None:
        self._ensure_live(db, session_id)
        self._writer(db, session_id, writer_epoch)

    @staticmethod
    def _event_from_row(row) -> Event:
        if row["schema_version"] != EVENT_SCHEMA_VERSION:
            raise InvariantViolation(f"Unsupported event schema: {row['schema_version']}")
        payload = row["payload"]
        if isinstance(payload, str):
            payload = json.loads(payload)
        return Event(
            session_id=row["session_id"],
            seq=row["seq"],
            turn=row["turn"],
            step=row["step"],
            attempt=row["attempt"],
            writer_epoch=row["writer_epoch"],
            event_id=row["event_id"],
            event_type=EventType(row["event_type"]),
            surface_op=SurfaceOp(row["surface_op"]),
            payload=payload,
            occurred_at=row["occurred_at"],
            schema_version=row["schema_version"],
        )

    async def session_ids(self) -> tuple[str, ...]:
        def work():
            with self._context_factory() as db:
                rows = db.execute(
                    "SELECT DISTINCT session_id FROM agent_events "
                    "WHERE session_id NOT IN (SELECT session_id FROM agent_event_tombstones) "
                    "ORDER BY session_id"
                ).fetchall()
                return tuple(row["session_id"] for row in rows)
        return await asyncio.to_thread(work)

    async def delete_session(self, session_id: str) -> None:
        def work():
            with self._context_factory() as db:
                db.execute(
                    "INSERT INTO agent_event_tombstones (session_id) VALUES (?) "
                    "ON CONFLICT (session_id) DO NOTHING",
                    (session_id,),
                )
                db.commit()
        await asyncio.to_thread(work)

    async def attach_writer(self, session_id: str, *, force: bool = False):
        def work():
            with self._context_factory() as db, transaction(db):
                self._ensure_live(db, session_id)
                row = db.execute(
                    "SELECT writer_epoch, last_seq, last_turn FROM agent_event_writers "
                    "WHERE session_id=? FOR UPDATE",
                    (session_id,),
                ).fetchone()
                if row is None:
                    db.execute(
                        "INSERT INTO agent_event_writers "
                        "(session_id, writer_epoch, last_seq, last_turn) VALUES (?, 1, 0, 0)",
                        (session_id,),
                    )
                    return 1, 0, 0
                epoch = row["writer_epoch"] + 1
                db.execute(
                    "UPDATE agent_event_writers SET writer_epoch=?, updated_at=NOW() WHERE session_id=?",
                    (epoch, session_id),
                )
                return epoch, row["last_seq"], row["last_turn"]
        return await asyncio.to_thread(work)

    async def check_writer(self, session_id: str, writer_epoch: int) -> None:
        def work():
            with self._context_factory() as db:
                self._check_writer(db, session_id, writer_epoch)
        await asyncio.to_thread(work)

    async def renew_writer(self, session_id: str, writer_epoch: int) -> None:
        await self.check_writer(session_id, writer_epoch)

    async def has_writer(self, session_id: str) -> bool:
        def work():
            with self._context_factory() as db:
                self._ensure_live(db, session_id)
                return db.execute(
                    "SELECT session_id FROM agent_event_writers WHERE session_id=?",
                    (session_id,),
                ).fetchone() is not None
        return await asyncio.to_thread(work)

    async def append(self, session_id: str, writer_epoch: int, expected_seq: int, events):
        drafts = list(events)
        serialized = [json.dumps(event.payload, ensure_ascii=False) for event in drafts]

        def work():
            with self._context_factory() as db, transaction(db):
                self._check_writer(db, session_id, writer_epoch)
                if not drafts:
                    return []
                placeholders = ", ".join("?" for _ in drafts)
                existing_rows = db.execute(
                    f"SELECT * FROM agent_events WHERE event_id IN ({placeholders})",
                    tuple(event.event_id for event in drafts),
                ).fetchall()
                if existing_rows:
                    if len(existing_rows) != len(drafts):
                        raise InvariantViolation("Event batch partially exists")
                    existing_by_id = {row["event_id"]: row for row in existing_rows}
                    for draft in drafts:
                        row = existing_by_id[draft.event_id]
                        if (
                            row["event_type"] != draft.event_type.value
                            or row["turn"] != draft.turn
                            or row["step"] != draft.step
                            or row["attempt"] != draft.attempt
                            or row["surface_op"] != draft.surface_op.value
                            or row["payload"] != draft.payload
                        ):
                            raise InvariantViolation("Event ID reused with changed content")
                    return [self._event_from_row(row) for row in existing_rows]

                writer = self._writer(db, session_id, writer_epoch)
                if expected_seq != writer["last_seq"] + 1:
                    raise InvariantViolation("Non-contiguous event sequence")
                occurred_at = datetime.now(UTC).isoformat()
                committed = []
                for index, (draft, payload_json) in enumerate(zip(drafts, serialized, strict=True)):
                    seq = expected_seq + index
                    db.execute(
                        """INSERT INTO agent_events
                           (session_id, seq, event_id, event_type, surface_op,
                            turn, step, attempt, writer_epoch, payload, occurred_at, schema_version)
                           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?::jsonb, ?, ?)""",
                        (
                            session_id,
                            seq,
                            draft.event_id,
                            draft.event_type.value,
                            draft.surface_op.value,
                            draft.turn,
                            draft.step,
                            draft.attempt,
                            writer_epoch,
                            payload_json,
                            occurred_at,
                            EVENT_SCHEMA_VERSION,
                        ),
                    )
                    committed.append(Event(
                        session_id=session_id,
                        seq=seq,
                        turn=draft.turn,
                        step=draft.step,
                        attempt=draft.attempt,
                        writer_epoch=writer_epoch,
                        event_id=draft.event_id,
                        event_type=draft.event_type,
                        surface_op=draft.surface_op,
                        payload=draft.payload,
                        occurred_at=occurred_at,
                    ))
                last_turn = max(writer["last_turn"], max(draft.turn for draft in drafts))
                db.execute(
                    "UPDATE agent_event_writers SET last_seq=?, last_turn=?, updated_at=NOW() WHERE session_id=?",
                    (expected_seq + len(drafts) - 1, last_turn, session_id),
                )
                return committed
        return await asyncio.to_thread(work)

    async def load_surface(self, session_id: str):
        def work():
            with self._context_factory() as db:
                self._ensure_live(db, session_id)
                rows = db.execute(
                    """SELECT * FROM agent_events
                       WHERE session_id=? AND (
                         (surface_op IN ('append', 'epoch') AND seq >= COALESCE(
                           (SELECT MAX(seq) FROM agent_events
                            WHERE session_id=? AND surface_op='epoch'), 0))
                         OR event_type IN ('input/accepted', 'tool/batch-rejected')
                       ) ORDER BY seq""",
                    (session_id, session_id),
                ).fetchall()
                return [self._event_from_row(row) for row in rows]
        return await asyncio.to_thread(work)

    async def load_recovery(self, session_id: str):
        def work():
            with self._context_factory() as db:
                self._ensure_live(db, session_id)
                rows = db.execute(
                    "SELECT * FROM agent_events WHERE session_id=? ORDER BY seq",
                    (session_id,),
                ).fetchall()
                return [self._event_from_row(row) for row in rows]
        return await asyncio.to_thread(work)
