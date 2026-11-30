from __future__ import annotations

import json
from dataclasses import dataclass

from services.llm.configs import load_ai_config
from services.llm.language import apply_response_language


@dataclass(frozen=True)
class GraphPrompt:
    system: str
    user: str
    params: dict


class GraphPromptFactory:
    @staticmethod
    def planner(*, interpretation, original_input, user_background, learning_purpose, language):
        params, system, user = load_ai_config(
            "curriculum_architect",
            interpretation,
            original_input=original_input,
            background=json.dumps(user_background, ensure_ascii=False) if user_background else "无",
            learning_purpose=learning_purpose,
        )
        return GraphPrompt(
            system=apply_response_language(system, language, json_mode=True),
            user=user,
            params=params,
        )

    @staticmethod
    def content(*, node, all_nodes, edges, interpretation, learning_purpose, language):
        neighbor_names = ", ".join(n.name for n in all_nodes if n.id != node.id)
        prerequisite_ids = {e.from_node for e in edges if e.to_node == node.id}
        prerequisite_names = ", ".join(n.name for n in all_nodes if n.id in prerequisite_ids)
        params, system, user = load_ai_config(
            "content_generator",
            f"{node.id}: {node.name}（领域：{node.domain or '通用'}）",
            learning_goal=interpretation,
            learning_purpose=learning_purpose,
            neighbor_names=neighbor_names,
            prerequisite_names=prerequisite_names or "无",
        )
        return GraphPrompt(
            system=apply_response_language(system, language, json_mode=True),
            user=user,
            params=params,
        )

    @staticmethod
    def integration(*, contents, interpretation, language):
        nodes_payload = [
            {"node_id": item.node_id, "name_hint": item.node_id, "what": item.what}
            for item in contents
        ]
        params, system, user = load_ai_config(
            "integration_agent",
            json.dumps(nodes_payload, ensure_ascii=False),
            learning_goal=interpretation,
        )
        return GraphPrompt(
            system=apply_response_language(system, language, json_mode=True),
            user=user,
            params=params,
        )
