from __future__ import annotations

import json


async def with_run_metadata(stream, run_id: str, after: int = 0):
    next_seq = after + 1
    async for chunk in stream:
        payload = json.loads(chunk.removeprefix("data:").strip())
        seq = payload.get("seq", next_seq)
        if seq <= after:
            continue
        payload["run_id"] = run_id
        payload["seq"] = seq
        next_seq = seq + 1
        yield f"data: {json.dumps(payload, ensure_ascii=False)}\n\n"
