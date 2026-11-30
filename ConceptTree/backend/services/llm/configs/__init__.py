import json
from pathlib import Path
from typing import Any, Dict, Tuple


class ConfigLoadError(Exception):
    pass


def _read_config(config_name: str) -> Dict[str, Any]:
    config_file = Path(__file__).parent / f"{config_name}.json"
    if not config_file.exists():
        raise ConfigLoadError(f"Configuration file not found: {config_file}")
    try:
        with open(config_file, "r", encoding="utf-8") as f:
            return json.load(f)
    except json.JSONDecodeError as e:
        raise ConfigLoadError(f"Invalid JSON in {config_file}: {e}") from e


def _render_system_prompt(template: str, variables: Dict[str, Any]) -> str:
    rendered = template
    for key, value in variables.items():
        placeholder = f"{{{{{key}}}}}"
        if placeholder in rendered:
            rendered = rendered.replace(placeholder, str(value))
    return rendered


def _format_example(example: Dict[str, Any]) -> list[str]:
    lines = [f"Input: {example.get('input', '')}"]
    if "output" in example:
        output = example["output"]
        if isinstance(output, (dict, list)):
            rendered = json.dumps(output, ensure_ascii=False)
        else:
            rendered = str(output)
        lines.append(f"Output: {rendered}")
    lines.append("")
    return lines


def _build_user_prompt(
    config: Dict[str, Any],
    user_input: str,
    variables: Dict[str, Any],
) -> str:
    raw_system = config.get("system_prompt", "")
    parts = ["## Input", f"User input: {user_input}"]

    for key, value in variables.items():
        if f"{{{{{key}}}}}" not in raw_system:
            parts.append(f"{key}: {value}")

    if "output_format" in config:
        parts.append("\n## Output Format")
        parts.append("Return ONLY a JSON object with this exact structure:")
        schema_text = json.dumps(
            config["output_format"], indent=2, ensure_ascii=False
        )
        parts.append(schema_text)

    if config.get("rules"):
        parts.append("\n## Rules")
        parts.extend(f"- {rule}" for rule in config["rules"])

    if config.get("examples"):
        parts.append("\n## Examples")
        for example in config["examples"]:
            parts.extend(_format_example(example))

    parts.append(
        "\nRespond ONLY with the JSON object, no markdown formatting, "
        "no explanation."
    )
    return "\n".join(parts)


def load_ai_config(
    config_name: str, user_input: str, **kwargs
) -> Tuple[Dict[str, Any], str, str]:
    """Load a JSON prompt config and return (model_params, system, user)."""
    config = _read_config(config_name)
    model_params = config.get("model_params", {})
    default_system = "You are a helpful AI assistant."
    raw_system = config.get("system_prompt", default_system)
    system_prompt = _render_system_prompt(raw_system, kwargs)
    user_prompt = _build_user_prompt(config, user_input, kwargs)
    return model_params, system_prompt, user_prompt


__all__ = ["load_ai_config", "ConfigLoadError"]
