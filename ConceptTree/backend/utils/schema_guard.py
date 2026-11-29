"""Thread-safe one-shot schema column verification."""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from threading import Lock

from database import DbSession, ensure_schema_columns


class LazySchemaGuard:
    def __init__(self, required_columns: Mapping[str, Sequence[str]]) -> None:
        self._required_columns = dict(required_columns)
        self._ready = False
        self._lock = Lock()

    def ensure(self, db: DbSession) -> None:
        if self._ready:
            return
        with self._lock:
            if self._ready:
                return
            ensure_schema_columns(db, self._required_columns)
            self._ready = True
