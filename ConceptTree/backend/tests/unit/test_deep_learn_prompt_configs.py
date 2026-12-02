import json

import pytest

from services.deep_learn.agents.note_generator import (
    _CONFIG_PATH as NOTE_CONFIG_PATH,
)
from services.deep_learn.memory.update_agent import (
    _CONFIG_PATH as MEMORY_CONFIG_PATH,
)

pytestmark = pytest.mark.no_db  # bits:allow(BCS011): pytest 模块级标记


@pytest.mark.parametrize("config_path", [NOTE_CONFIG_PATH, MEMORY_CONFIG_PATH])
def test_deep_learn_prompt_config_exists_and_is_valid_json(config_path):
    with open(config_path, encoding="utf-8") as config_file:
        config = json.load(config_file)

    assert config["system_prompt"]
    assert config["model_params"]


def test_teaching_and_assessment_use_canonical_assignment_order():
    from pathlib import Path

    config_dir = Path(__file__).resolve().parents[2] / "services" / "llm" / "configs"
    for filename in (
        "deep_learn_teaching.json",
        "deep_learn_assessment_per_question.json",
    ):
        prompt = json.loads(
            (config_dir / filename).read_text(encoding="utf-8")
        )["system_prompt"]
        assert "left-to-right" in prompt
        assert "x = y = value" in prompt


def test_quiz_prompt_requires_complete_code_blocks_and_canonical_order():
    import inspect

    from services.deep_learn import lesson_context

    source = inspect.getsource(lesson_context._generate_test_questions)
    assert "fenced code block" in source
    assert "left-to-right" in source
