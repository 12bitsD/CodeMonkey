from dataclasses import replace

import pytest

from services.graph_generation.workflow import GRAPH_WORKFLOW, validate_workflow


pytestmark = pytest.mark.no_db


def test_graph_workflow_has_valid_ordered_dependencies():
    steps = validate_workflow()

    assert list(steps) == ["planner", "node", "integration"]
    assert steps["node"].consumes == ("skeleton",)
    assert steps["integration"].consumes == ("node_content",)


def test_graph_workflow_rejects_duplicate_missing_handler_and_bad_dependency():
    with pytest.raises(ValueError, match="Duplicate"):
        validate_workflow((GRAPH_WORKFLOW[0], GRAPH_WORKFLOW[0]))
    with pytest.raises(ValueError, match="Missing prompt factory"):
        validate_workflow((replace(GRAPH_WORKFLOW[0], prompt_factory="missing"),))
    with pytest.raises(ValueError, match="Invalid dependencies"):
        validate_workflow(tuple(reversed(GRAPH_WORKFLOW)))
