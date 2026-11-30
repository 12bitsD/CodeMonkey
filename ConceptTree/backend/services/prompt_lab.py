from __future__ import annotations

import json
from typing import Literal
from uuid import uuid4

from pydantic import BaseModel, Field

from config import settings
from services.agent_runtime.artifact_store import PostgresArtifactStore
from services.agent_runtime.engine import AgentExecutionRequest
from services.agent_runtime.executor import execute_nextloop_agent
from services.llm import get_llm_client
from services.llm.configs import load_ai_config
from services.llm.language import apply_response_language
from services.llm.providers import LLMMessage


class PromptLabRunRequest(BaseModel):
    config_name: Literal["curriculum_architect", "content_generator", "integration_agent"]
    user_input: str = Field(min_length=1, max_length=20000)
    variables: dict = Field(default_factory=dict)
    language: Literal["en-US", "zh-CN"] = "zh-CN"
    operation_id: str | None = Field(default=None, max_length=200)


class PromptLabService:
    def __init__(self, artifact_store=None, executor=None) -> None:
        self.artifact_store = artifact_store or PostgresArtifactStore()
        self.executor = executor

    async def run(self, request: PromptLabRunRequest) -> dict:
        params, system, user = load_ai_config(
            request.config_name,
            request.user_input,
            **request.variables,
        )
        system = apply_response_language(system, request.language, json_mode=True)
        operation_id = f"prompt-lab:{request.operation_id or uuid4().hex}"
        execution = AgentExecutionRequest(
            session_id=f"prompt-lab:{operation_id}",
            operation_id=operation_id,
            agent_role=request.config_name,
            input=user,
            system_prompt=system,
            temperature=params.get("temperature"),
            max_tokens=params.get("max_tokens"),
            model=params.get("model"),
            input_refs={"kind": "prompt_lab", "id": operation_id, "version": 1},
        )
        claim = self.artifact_store.begin(execution)
        if self.executor is not None:
            output = await self.executor(execution)
        elif settings.AGENT_RUNTIME == "nextloop":
            output = await execute_nextloop_agent(execution)
        else:
            response = await get_llm_client().chat(
                messages=[
                    LLMMessage(role="system", content=system),
                    LLMMessage(role="user", content=user),
                ],
                temperature=params.get("temperature"),
                max_tokens=params.get("max_tokens", 4096),
                model=params.get("model"),
                response_format={"type": "json_object"},
                max_retries=1,
            )
            output = response.content
        self.artifact_store.complete(claim, output)
        return {
            "operationId": operation_id,
            "configName": request.config_name,
            "systemPrompt": system,
            "userPrompt": user,
            "modelParams": params,
            "output": output,
            "jsonOutput": json.loads(output),
        }
