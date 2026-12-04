"""Export the live FastAPI OpenAPI schema (replaces hand-written route tables)."""

from __future__ import annotations

import argparse
import json
from pathlib import Path
import sys

_BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(_BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(_BACKEND_DIR))


def build_openapi_payload() -> dict:
    from main import app

    return app.openapi()


def main() -> None:
    parser = argparse.ArgumentParser(description="Export backend OpenAPI JSON")
    parser.add_argument(
        "-o",
        "--output",
        type=Path,
        default=None,
        help="Output file path (defaults to stdout)",
    )
    args = parser.parse_args()
    rendered = json.dumps(build_openapi_payload(), ensure_ascii=False, indent=2)
    if args.output is None:
        print(rendered)
        return
    args.output.write_text(rendered + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
