from __future__ import annotations

import json
from typing import Literal


class GraphGenerationFacade:
    def __init__(self, *, runtime: Literal["legacy", "nextloop"] = "legacy", nextloop_factory=None) -> None:
        self.runtime = runtime
        self.nextloop_factory = nextloop_factory

    def prepare_run(self, run_id: str, user_id: str, *, create: bool) -> None:
        if self.runtime == "legacy":
            return
        if self.nextloop_factory is None:
            raise RuntimeError("nextloop graph generation is not configured")
        self.nextloop_factory().prepare_run(run_id, user_id, create=create)

    async def generate_graph_v2_stream(
        self,
        *,
        legacy_generate,
        goal: str,
        run_id: str,
        original_input: str | None = None,
        user_background: dict | None = None,
        learning_purpose: str = "apply",
        language: str = "en-US",
        resume: bool = False,
        last_event_id: int = 0,
    ):
        if self.runtime == "legacy":
            async for event in legacy_generate():
                yield event
            return
        if self.nextloop_factory is None:
            raise RuntimeError("nextloop graph generation is not configured")
        orchestrator = self.nextloop_factory()
        kwargs = {
            "original_input": original_input,
            "user_background": user_background,
            "learning_purpose": learning_purpose,
            "language": language,
        }
        if resume:
            stream = orchestrator.resume(goal, run_id, after=last_event_id, **kwargs)
        else:
            stream = orchestrator.generate(goal, run_id=run_id, **kwargs)
        async for event in stream:
            yield f"data: {json.dumps(event, ensure_ascii=False)}\n\n"
