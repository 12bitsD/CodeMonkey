from __future__ import annotations

import hashlib
import json
from dataclasses import dataclass

from database import get_db_context, transaction
from services.agent_runtime.engine import AgentExecutionRequest


class ExecutionConflictError(RuntimeError):
    pass


@dataclass(frozen=True)
class ArtifactClaim:
    operation_id: str
    input_hash: str
    config_hash: str


def _digest(payload: dict) -> str:
    serialized = json.dumps(payload, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(serialized.encode("utf-8")).hexdigest()


class PostgresArtifactStore:
    def __init__(self, context_factory=get_db_context) -> None:
        self._context_factory = context_factory

    def begin(self, request: AgentExecutionRequest) -> ArtifactClaim:
        input_hash = _digest({"input": request.input, "refs": request.input_refs})
        config_hash = _digest({
            "system_prompt": request.system_prompt,
            "temperature": request.temperature,
            "max_tokens": request.max_tokens,
            "model": request.model,
            "json_mode": request.json_mode,
        })
        snapshot = {
            "input": request.input,
            "input_refs": request.input_refs,
            "system_prompt": request.system_prompt,
            "temperature": request.temperature,
            "max_tokens": request.max_tokens,
            "model": request.model,
            "json_mode": request.json_mode,
        }
        with self._context_factory() as db, transaction(db):
            db.execute(
                """INSERT INTO agent_artifacts (
                       operation_id, artifact_kind, input_hash, config_hash,
                       input_refs, request_snapshot, status
                   ) VALUES (?, ?, ?, ?, ?::jsonb, ?::jsonb, 'pending')
                   ON CONFLICT (operation_id) DO NOTHING""",
                (
                    request.operation_id,
                    request.agent_role,
                    input_hash,
                    config_hash,
                    json.dumps(request.input_refs, ensure_ascii=False),
                    json.dumps(snapshot, ensure_ascii=False),
                ),
            )
            row = db.execute(
                "SELECT input_hash, config_hash FROM agent_artifacts WHERE operation_id=?",
                (request.operation_id,),
            ).fetchone()
            if row["input_hash"] != input_hash or row["config_hash"] != config_hash:
                raise ExecutionConflictError(
                    f"Operation {request.operation_id} already exists with different input or configuration"
                )
        return ArtifactClaim(request.operation_id, input_hash, config_hash)

    def complete(self, claim: ArtifactClaim, response: str) -> None:
        with self._context_factory() as db, transaction(db):
            cursor = db.execute(
                """UPDATE agent_artifacts
                   SET response=?, status='complete', completed_at=NOW()
                   WHERE operation_id=? AND input_hash=? AND config_hash=? AND status='pending'""",
                (response, claim.operation_id, claim.input_hash, claim.config_hash),
            )
            if cursor.rowcount:
                return
            row = db.execute(
                "SELECT status, input_hash, config_hash FROM agent_artifacts WHERE operation_id=?",
                (claim.operation_id,),
            ).fetchone()
            if (
                row is None
                or row["status"] != "complete"
                or row["input_hash"] != claim.input_hash
                or row["config_hash"] != claim.config_hash
            ):
                raise ExecutionConflictError(f"Artifact completion conflict for {claim.operation_id}")

    def get(self, operation_id: str) -> dict | None:
        with self._context_factory() as db:
            row = db.execute(
                "SELECT * FROM agent_artifacts WHERE operation_id=?", (operation_id,)
            ).fetchone()
            return dict(row) if row else None
