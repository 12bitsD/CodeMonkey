from __future__ import annotations

from dataclasses import dataclass, field

from nextloop.contracts import TurnContext, TurnOutcome, TurnStatus
from nextloop.execute.tools import ToolRegistry
from nextloop.harness import MemoryDeliveryOwner
from nextloop.loop import AgentLoop
from nextloop.adapters.sqlite import SQLiteEventStore
from nextloop.contracts import LoopConfig


@dataclass(frozen=True)
class AgentExecutionRequest:
    session_id: str
    operation_id: str
    agent_role: str
    input: str
    system_prompt: str
    temperature: float | None = None
    max_tokens: int | None = None
    model: str | None = None
    json_mode: bool = True
    input_refs: dict = field(default_factory=dict)


@dataclass(frozen=True)
class AgentExecutionResult:
    session_id: str
    content: str
    final_message_id: str
    outcome: TurnOutcome


class AgentExecutionEngine:
    def __init__(self, store_path: str, provider, event_store=None) -> None:
        self.store = event_store or SQLiteEventStore(store_path)
        self.provider = provider
        self.loop = AgentLoop()

    async def committed_result(self, request: AgentExecutionRequest) -> AgentExecutionResult | None:
        events = await self.store.load_surface(request.session_id)
        accepted = any(
            event.event_type == "input/accepted"
            and event.payload.get("input_id") == request.operation_id
            and event.payload.get("content") == request.input
            for event in events
        )
        if not accepted:
            return None
        for event in reversed(events):
            if event.event_type != "assistant/message":
                continue
            message = event.payload["message"]
            return AgentExecutionResult(
                session_id=request.session_id,
                content=message["content"],
                final_message_id=event.event_id,
                outcome=TurnOutcome(
                    status=TurnStatus.SUCCEEDED,
                    session_id=request.session_id,
                    turn=event.turn,
                    step=event.step,
                    final_message_id=event.event_id,
                ),
            )
        return None

    async def execute(self, request: AgentExecutionRequest) -> AgentExecutionResult:
        committed = await self.committed_result(request)
        if committed is not None:
            return committed
        delivery = MemoryDeliveryOwner()
        provider = self.provider
        if hasattr(provider, "with_options"):
            provider = provider.with_options(
                temperature=request.temperature,
                max_tokens=request.max_tokens,
                model=request.model,
                json_mode=request.json_mode,
            )
        context = TurnContext(
            session_id=request.session_id,
            initial_input=request.input,
            config=LoopConfig(
                system_prompt=request.system_prompt,
                max_steps=1,
                max_model_calls=1,
                max_provider_attempts=1,
                max_tool_calls=0,
            ),
            store=self.store,
            provider=provider,
            tools=ToolRegistry(),
            delivery=delivery,
            input_id=request.operation_id,
        )
        outcome = await self.loop.run(context)
        if not delivery.messages:
            detail = f": {outcome.error}" if outcome.error else ""
            raise RuntimeError(f"Agent {request.agent_role} produced no final message{detail}")
        final = delivery.messages[-1]
        return AgentExecutionResult(
            session_id=request.session_id,
            content=final.content,
            final_message_id=final.final_message_id,
            outcome=outcome,
        )

    async def recover(self, session_id: str):
        return await self.loop.recover(
            session_id,
            self.store,
            MemoryDeliveryOwner(),
        )

    async def cancel(self, session_id: str, cause: str = "user_stop") -> bool:
        return await self.loop.cancel(session_id, cause=cause)
