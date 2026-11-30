from __future__ import annotations

import json

from database import get_db_context, transaction


class PostgresCheckpointStore:
    def __init__(self, context_factory=get_db_context) -> None:
        self._context_factory = context_factory

    def claim_run(self, run_id: str, user_id: str, *, create: bool) -> None:
        with self._context_factory() as db, transaction(db):
            if create:
                db.execute(
                    """INSERT INTO graph_generation_runs (run_id, user_id)
                       VALUES (?, ?) ON CONFLICT (run_id) DO NOTHING""",
                    (run_id, user_id),
                )
            row = db.execute(
                "SELECT user_id FROM graph_generation_runs WHERE run_id=?",
                (run_id,),
            ).fetchone()
            if row is None:
                raise LookupError("Graph generation run not found")
            if row["user_id"] != user_id:
                raise PermissionError("Graph generation run belongs to another user")

    def get(self, run_id: str, stage: str) -> dict | None:
        with self._context_factory() as db:
            row = db.execute(
                "SELECT payload FROM graph_generation_checkpoints WHERE run_id=? AND stage=?",
                (run_id, stage),
            ).fetchone()
            return row["payload"] if row else None

    def save(self, run_id: str, stage: str, payload: dict) -> None:
        with self._context_factory() as db:
            db.execute(
                """INSERT INTO graph_generation_checkpoints (run_id, stage, payload)
                   VALUES (?, ?, ?::jsonb)
                   ON CONFLICT (run_id, stage) DO UPDATE SET
                   payload=excluded.payload, updated_at=NOW()""",
                (run_id, stage, json.dumps(payload, ensure_ascii=False)),
            )
            db.commit()

    def append_event_once(self, run_id: str, event_key: str, event_type: str, payload: dict) -> dict | None:
        def work():
            with self._context_factory() as db, transaction(db):
                cursor = db.execute(
                    """INSERT INTO graph_generation_events (run_id, event_key, type, payload, seq)
                       SELECT ?, ?, ?, ?::jsonb,
                       (SELECT COALESCE((SELECT MAX(seq)+1 FROM graph_generation_events WHERE run_id=?), 1))
                       ON CONFLICT (run_id, event_key) DO NOTHING
                       RETURNING seq""",
                    (run_id, event_key, event_type, json.dumps(payload, ensure_ascii=False), run_id),
                ).fetchone()
                if not cursor:
                    return None
                return {
                    "type": event_type,
                    "data": payload,
                    "run_id": run_id,
                    "seq": cursor["seq"],
                }
        return work()

    def events_after(self, run_id: str, after: int = 0) -> list[dict]:
        with self._context_factory() as db:
            rows = db.execute(
                """SELECT type, payload, seq FROM graph_generation_events
                   WHERE run_id=? AND seq>? ORDER BY seq""",
                (run_id, after),
            ).fetchall()
        return [
            {"type": row["type"], "data": row["payload"], "run_id": run_id, "seq": row["seq"]}
            for row in rows
        ]
