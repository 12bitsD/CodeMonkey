from __future__ import annotations

from dataclasses import dataclass

from services.graph_generation.prompts import GraphPromptFactory


@dataclass(frozen=True)
class WorkflowStep:
    step_id: str
    output_kind: str
    consumes: tuple[str, ...]
    prompt_factory: str
    agent_role: str
    gate_before: str | None = None
    gate_after: str | None = None


GRAPH_WORKFLOW = (
    WorkflowStep("planner", "skeleton", (), "planner", "curriculum_architect"),
    WorkflowStep("node", "node_content", ("skeleton",), "content", "content_generator"),
    WorkflowStep("integration", "integration", ("node_content",), "integration", "integration_agent"),
)


def validate_workflow(steps=GRAPH_WORKFLOW) -> dict[str, WorkflowStep]:
    by_id = {}
    produced = set()
    for step in steps:
        if step.step_id in by_id:
            raise ValueError(f"Duplicate workflow step: {step.step_id}")
        if not hasattr(GraphPromptFactory, step.prompt_factory):
            raise ValueError(f"Missing prompt factory: {step.prompt_factory}")
        missing = set(step.consumes) - produced
        if missing:
            raise ValueError(f"Invalid dependencies for {step.step_id}: {sorted(missing)}")
        by_id[step.step_id] = step
        produced.add(step.output_kind)
    return by_id
