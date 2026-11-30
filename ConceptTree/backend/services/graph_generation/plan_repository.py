from __future__ import annotations


class InMemoryPlanRepository:
    def __init__(self) -> None:
        self.plans: dict[str, dict] = {}
        self.create_count = 0

    def create_once(self, run_id: str, goal: str, contents: dict, integration: dict) -> str:
        if run_id not in self.plans:
            self.create_count += 1
            self.plans[run_id] = {
                "id": f"plan-{run_id}",
                "goal": goal,
                "contents": contents,
                "integration": integration,
            }
        return self.plans[run_id]["id"]
