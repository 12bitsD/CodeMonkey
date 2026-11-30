from __future__ import annotations

import json
import sqlite3
from pathlib import Path


class CheckpointStore:
    def __init__(self, path: Path) -> None:
        self.db = sqlite3.connect(path, check_same_thread=False)
        self.db.execute(
            "CREATE TABLE IF NOT EXISTS runs ("
            "run_id TEXT PRIMARY KEY, user_id TEXT NOT NULL)"
        )
        self.db.execute(
            "CREATE TABLE IF NOT EXISTS checkpoints ("
            "run_id TEXT NOT NULL, stage TEXT NOT NULL, payload TEXT NOT NULL, "
            "PRIMARY KEY (run_id, stage))"
        )
        self.db.execute(
            "CREATE TABLE IF NOT EXISTS events ("
            "run_id TEXT NOT NULL, event_key TEXT NOT NULL, type TEXT NOT NULL, "
            "payload TEXT NOT NULL, seq INTEGER NOT NULL, "
            "PRIMARY KEY (run_id, event_key))"
        )
        self.db.commit()

    def claim_run(self, run_id: str, user_id: str, *, create: bool) -> None:
        if create:
            self.db.execute(
                "INSERT OR IGNORE INTO runs (run_id, user_id) VALUES (?, ?)",
                (run_id, user_id),
            )
            self.db.commit()
        row = self.db.execute(
            "SELECT user_id FROM runs WHERE run_id=?", (run_id,)
        ).fetchone()
        if row is None:
            raise LookupError("Graph generation run not found")
        if row[0] != user_id:
            raise PermissionError("Graph generation run belongs to another user")

    def get(self, run_id: str, stage: str) -> dict | None:
        row = self.db.execute(
            "SELECT payload FROM checkpoints WHERE run_id=? AND stage=?",
            (run_id, stage),
        ).fetchone()
        return json.loads(row[0]) if row else None

    def save(self, run_id: str, stage: str, payload: dict) -> None:
        self.db.execute(
            "INSERT INTO checkpoints (run_id, stage, payload) VALUES (?, ?, ?) "
            "ON CONFLICT(run_id, stage) DO UPDATE SET payload=excluded.payload",
            (run_id, stage, json.dumps(payload, ensure_ascii=False)),
        )
        self.db.commit()

    def append_event_once(self, run_id: str, event_key: str, event_type: str, payload: dict) -> dict | None:
        cursor = self.db.execute(
            "INSERT OR IGNORE INTO events (run_id, event_key, type, payload, seq) "
            "SELECT ?, ?, ?, ?, (SELECT COALESCE((SELECT MAX(seq)+1 FROM events WHERE run_id=?), 1))",
            (run_id, event_key, event_type, json.dumps(payload, ensure_ascii=False), run_id),
        )
        self.db.commit()
        if cursor.rowcount == 0:
            return None
        seq = self.db.execute(
            "SELECT seq FROM events WHERE run_id=? AND event_key=?",
            (run_id, event_key),
        ).fetchone()[0]
        return {"type": event_type, "data": payload, "run_id": run_id, "seq": seq}

    def events_after(self, run_id: str, after: int = 0) -> list[dict]:
        rows = self.db.execute(
            "SELECT type, payload, seq FROM events WHERE run_id=? AND seq>? ORDER BY seq",
            (run_id, after),
        ).fetchall()
        return [
            {"type": row[0], "data": json.loads(row[1]), "run_id": run_id, "seq": row[2]}
            for row in rows
        ]
