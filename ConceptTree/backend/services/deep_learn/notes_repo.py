from __future__ import annotations

import logging
from typing import Optional

import psycopg2

logger = logging.getLogger(__name__)

_NOTE_COLUMNS = "id, user_id, node_id, session_id, content, created_at"


def _row_to_note(row: Optional[dict]) -> Optional[dict]:
    if not row:
        return None
    return {
        "id": str(row["id"]),
        "user_id": str(row["user_id"]),
        "node_id": row["node_id"],
        "session_id": str(row["session_id"]),
        "content": row["content"],
        "created_at": str(row["created_at"]),
    }


def save_completion_note(
    db,
    *,
    user_id: str,
    node_id: str,
    session_id: str,
    content: str,
) -> Optional[str]:
    """Insert a completion note. Returns the new note UUID, or None."""
    try:
        db.execute(
            """
            INSERT INTO completion_notes (user_id, node_id, session_id, content)
            VALUES (?, ?, ?, ?)
            """,
            (user_id, node_id, session_id, content),
        )
        db.commit()
        row = db.execute(
            "SELECT id FROM completion_notes "
            "WHERE session_id=? ORDER BY created_at DESC LIMIT 1",
            (session_id,),
        ).fetchone()
        return str(row["id"]) if row else None
    except (psycopg2.Error, RuntimeError):
        logger.exception("save_completion_note failed (non-fatal)")
        return None


def get_completion_note_by_id(db, note_id: str) -> Optional[dict]:
    """Fetch a completion note by its UUID. Returns None if not found."""
    try:
        row = db.execute(
            f"SELECT {_NOTE_COLUMNS} FROM completion_notes WHERE id=?",
            (note_id,),
        ).fetchone()
        return _row_to_note(row)
    except (psycopg2.Error, RuntimeError):
        logger.exception("get_completion_note_by_id failed")
        return None
