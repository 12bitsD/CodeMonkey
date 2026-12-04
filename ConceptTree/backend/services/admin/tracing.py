from __future__ import annotations

import base64
import binascii
from contextlib import contextmanager
from contextvars import ContextVar
from dataclasses import dataclass
import logging
from queue import Empty, Full, Queue
from threading import Event, Lock, Thread
from typing import Any, Iterator

import psycopg2
from fastapi import HTTPException

from config import settings
from database import DbSession, get_db_context
from utils.errors import ErrorCode

logger = logging.getLogger(__name__)

_QUEUE_MAXSIZE = 1000
_BATCH_MAXSIZE = 50
_POLL_TIMEOUT_SECONDS = 0.25
_MAX_EVENT_TYPE_LEN = 64
_MAX_EVENT_NAME_LEN = 128
_MAX_STATUS_LEN = 32
_MAX_PAYLOAD_TEXT_LEN = 500


@dataclass(frozen=True)
class TraceIdentity:
    """Caller/session identity propagated through request ContextVar."""

    session_id: str = ""
    user_id: str = ""
    request_id: str | None = None

    def merge(self, fallback: TraceIdentity | None) -> TraceIdentity | None:
        context = fallback or TraceIdentity()
        session_id = self.session_id or context.session_id
        user_id = self.user_id or context.user_id
        if not session_id or not user_id:
            return None
        return TraceIdentity(
            session_id=session_id,
            user_id=user_id,
            request_id=self.request_id or context.request_id or None,
        )


def _clean_optional_text(value: str | None) -> str | None:
    return (value or "")[:_MAX_PAYLOAD_TEXT_LEN] or None


@dataclass(frozen=True)
class TraceEventInput:
    """Domain payload of a single diagnostic event; owns row invariants."""

    event_type: str
    event_name: str
    status: str = "ok"
    duration_ms: float | None = None
    provider: str | None = None
    model: str | None = None
    input_tokens: int | None = None
    output_tokens: int | None = None
    estimated_cost_usd: float | None = None
    retry_count: int = 0
    error_code: str | None = None
    attributes: dict[str, Any] | None = None
    redacted_input: str | None = None
    redacted_output: str | None = None

    def to_row(self, identity: TraceIdentity) -> dict[str, Any]:
        return {
            "session_id": identity.session_id,
            "user_id": identity.user_id,
            "request_id": identity.request_id,
            "event_type": self.event_type[:_MAX_EVENT_TYPE_LEN],
            "event_name": self.event_name[:_MAX_EVENT_NAME_LEN],
            "status": self.status[:_MAX_STATUS_LEN],
            "duration_ms": self.duration_ms,
            "provider": self.provider,
            "model": self.model,
            "input_tokens": self.input_tokens,
            "output_tokens": self.output_tokens,
            "estimated_cost_usd": self.estimated_cost_usd,
            "retry_count": max(self.retry_count, 0),
            "error_code": self.error_code,
            "attributes": dict(self.attributes) if self.attributes else {},
            "redacted_input": _clean_optional_text(self.redacted_input),
            "redacted_output": _clean_optional_text(self.redacted_output),
        }


_TRACE_CONTEXT: ContextVar[TraceIdentity | None] = ContextVar(
    "admin_trace_context", default=None
)
_QUEUE: Queue[dict[str, Any]] = Queue(maxsize=_QUEUE_MAXSIZE)


@contextmanager
def trace_scope(
    *, session_id: str, user_id: str, request_id: str | None = None
) -> Iterator[None]:
    token = _TRACE_CONTEXT.set(
        TraceIdentity(
            session_id=session_id,
            user_id=user_id,
            request_id=request_id or None,
        )
    )
    try:
        yield
    finally:
        _TRACE_CONTEXT.reset(token)


def _evict_oldest_and_enqueue(event: dict[str, Any]) -> bool:
    try:
        _QUEUE.get_nowait()
        _QUEUE.task_done()
        _QUEUE.put_nowait(event)
        return True
    except (Empty, Full):
        return False


def emit_trace_event(
    *,
    event_type: str,
    event_name: str,
    status: str = "ok",
    session_id: str | None = None,
    user_id: str | None = None,
    request_id: str | None = None,
    duration_ms: float | None = None,
    provider: str | None = None,
    model: str | None = None,
    input_tokens: int | None = None,
    output_tokens: int | None = None,
    estimated_cost_usd: float | None = None,
    retry_count: int = 0,
    error_code: str | None = None,
    attributes: dict[str, Any] | None = None,
    redacted_input: str | None = None,
    redacted_output: str | None = None,
) -> bool:
    caller = TraceIdentity(
        session_id=session_id or "",
        user_id=user_id or "",
        request_id=request_id,
    )
    identity = caller.merge(_TRACE_CONTEXT.get())
    if identity is None:
        return False
    payload = TraceEventInput(
        event_type=event_type,
        event_name=event_name,
        status=status,
        duration_ms=duration_ms,
        provider=provider,
        model=model,
        input_tokens=input_tokens,
        output_tokens=output_tokens,
        estimated_cost_usd=estimated_cost_usd,
        retry_count=retry_count,
        error_code=error_code,
        attributes=attributes,
        redacted_input=redacted_input,
        redacted_output=redacted_output,
    )
    event = payload.to_row(identity)
    start_trace_buffer()
    try:
        _QUEUE.put_nowait(event)
        return True
    except Full:
        if payload.status == "error" and _evict_oldest_and_enqueue(event):
            return True
        logger.warning("Trace buffer full; dropping event type=%s", event_type)
        return False


def _insert_event(db: DbSession, event: dict[str, Any]) -> None:
    db.execute(
        """
        INSERT INTO session_trace_events (
          session_id, user_id, request_id, event_type, event_name, status,
          duration_ms, provider, model, input_tokens, output_tokens,
          estimated_cost_usd, retry_count, error_code, attributes,
          redacted_input, redacted_output
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            event["session_id"],
            event["user_id"],
            event["request_id"],
            event["event_type"],
            event["event_name"],
            event["status"],
            event["duration_ms"],
            event["provider"],
            event["model"],
            event["input_tokens"],
            event["output_tokens"],
            event["estimated_cost_usd"],
            event["retry_count"],
            event["error_code"],
            event["attributes"],
            event["redacted_input"],
            event["redacted_output"],
        ),
    )


class _TraceWorker:
    """Owns the background writer thread and retention-prune lifecycle."""

    def __init__(self) -> None:
        self._stop = Event()
        self._lock = Lock()
        self._worker: Thread | None = None
        self._retention_pruned = False

    def _prune_retention(self) -> None:
        if self._retention_pruned:
            return
        try:
            with get_db_context() as db:
                db.execute(
                    """
                    DELETE FROM session_trace_events
                    WHERE created_at < NOW() - (? * INTERVAL '1 day')
                    """,
                    (max(settings.ADMIN_TRACE_RETENTION_DAYS, 1),),
                )
                db.commit()
            self._retention_pruned = True
        except (psycopg2.Error, RuntimeError) as error:
            logger.warning("Trace retention cleanup failed: %s", error)

    def persist_batch(self, batch: list[dict[str, Any]]) -> None:
        try:
            with get_db_context() as db:
                for event in batch:
                    _insert_event(db, event)
                db.commit()
        except (psycopg2.Error, RuntimeError, KeyError) as error:
            logger.warning(
                "Trace persistence failed; dropping %d events: %s",
                len(batch),
                error,
            )
        else:
            self._prune_retention()

    def _drain_batch(self, first: dict[str, Any]) -> list[dict[str, Any]]:
        batch = [first]
        while len(batch) < _BATCH_MAXSIZE:
            try:
                batch.append(_QUEUE.get_nowait())
            except Empty:
                break
        return batch

    def _loop(self) -> None:
        while not self._stop.is_set() or not _QUEUE.empty():
            try:
                first = _QUEUE.get(timeout=_POLL_TIMEOUT_SECONDS)
            except Empty:
                continue
            batch = self._drain_batch(first)
            self.persist_batch(batch)
            for _ in batch:
                _QUEUE.task_done()

    def start(self) -> None:
        with self._lock:
            if self._worker and self._worker.is_alive():
                return
            self._stop.clear()
            self._worker = Thread(
                target=self._loop, name="admin-trace-writer", daemon=True
            )
            self._worker.start()

    def stop(self, timeout: float = 2.0) -> None:
        with self._lock:
            worker = self._worker
            if not worker:
                return
            self._stop.set()
        worker.join(timeout=timeout)
        with self._lock:
            if self._worker is worker and not worker.is_alive():
                self._worker = None


_trace_worker = _TraceWorker()


def start_trace_buffer() -> None:
    _trace_worker.start()


def stop_trace_buffer(timeout: float = 2.0) -> None:
    _trace_worker.stop(timeout=timeout)


def _encode_trace_cursor(created_at: Any, event_id: str) -> str:
    raw = f"{created_at}|{event_id}".encode("utf-8")
    return base64.urlsafe_b64encode(raw).decode("ascii").rstrip("=")


def _decode_trace_cursor(cursor: str | None) -> tuple[str, str] | None:
    if not cursor:
        return None
    try:
        padded = cursor + "=" * (-len(cursor) % 4)
        raw = base64.urlsafe_b64decode(padded).decode("utf-8")
        created_at, event_id = raw.rsplit("|", 1)
        if not created_at or not event_id:
            raise ValueError
        return created_at, event_id
    except (binascii.Error, UnicodeDecodeError, ValueError):
        raise HTTPException(
            status_code=400,
            detail={
                "code": ErrorCode.INVALID_CURSOR,
                "message": "分页游标无效",
            },
        )


def _trace_item(row: dict) -> dict[str, Any]:
    return {
        "id": str(row["id"]),
        "sessionId": str(row["session_id"]),
        "requestId": row["request_id"],
        "eventType": row["event_type"],
        "eventName": row["event_name"],
        "status": row["status"],
        "durationMs": row["duration_ms"],
        "provider": row["provider"],
        "model": row["model"],
        "inputTokens": row["input_tokens"],
        "outputTokens": row["output_tokens"],
        "estimatedCostUsd": float(row["estimated_cost_usd"] or 0),
        "retryCount": row["retry_count"],
        "errorCode": row["error_code"],
        "attributes": row["attributes"] or {},
        "redactedInput": row["redacted_input"],
        "redactedOutput": row["redacted_output"],
        "createdAt": row["created_at"],
    }


def list_session_trace(
    db: DbSession,
    session_id: str,
    *,
    limit: int,
    cursor: str | None,
) -> dict[str, Any]:
    decoded = _decode_trace_cursor(cursor)
    cursor_time, cursor_id = decoded if decoded else (None, None)
    rows = db.execute(
        """
        SELECT id, session_id, request_id, event_type, event_name, status,
               duration_ms, provider, model, input_tokens, output_tokens,
               estimated_cost_usd, retry_count, error_code, attributes,
               redacted_input, redacted_output, created_at
        FROM session_trace_events
        WHERE session_id = ?
          AND (? IS NULL OR (created_at, id) > (?::timestamptz, ?::uuid))
        ORDER BY created_at ASC, id ASC
        LIMIT ?
        """,
        (session_id, cursor_time, cursor_time, cursor_id, limit + 1),
    ).fetchall()
    visible = rows[:limit]
    items = [_trace_item(row) for row in visible]
    next_cursor = None
    if len(rows) > limit and visible:
        last = visible[-1]
        next_cursor = _encode_trace_cursor(last["created_at"], str(last["id"]))
    return {"items": items, "nextCursor": next_cursor}
