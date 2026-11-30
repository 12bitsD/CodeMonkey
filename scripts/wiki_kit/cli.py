"""CLI commands: sync, check, export-md."""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

from .anchors import dump_json, load_context, sha256_text, write_text_if_changed
from .model import (
    ANNOTATIONS_PATH,
    AUTO_FIXABLE,
    FLOWS_PATH,
    MANIFEST_PATH,
    REPO_ROOT,
    SYNC_HINT,
    WikiContext,
    WikiError,
)
from .remap import remap_annotations, remap_flows, build_all_line_maps
from .render import build_payload, render_markdown, render_outputs
from .validate import validate_wiki


def _refresh_manifest(ctx: WikiContext) -> None:
    for key, snip in ctx.resolved.items():
        entry = ctx.manifest["snippets"][key]
        entry["lines"] = [snip.start, snip.end]
        entry["sha256"] = sha256_text(snip.text)
        entry["guard_sha256"] = sha256_text(snip.guard)


def _write_files(files: dict[Path, str]) -> list[str]:
    changed: list[str] = []
    for path, content in files.items():
        if write_text_if_changed(path, content):
            changed.append(str(path.relative_to(REPO_ROOT)))
    return changed


def cmd_sync(ctx: WikiContext) -> int:
    maps = build_all_line_maps(ctx)
    remap_annotations(ctx, maps)
    remap_flows(ctx, maps)
    errors = validate_wiki(ctx)
    fatal = [e for e in errors if not e.startswith(AUTO_FIXABLE)]
    if fatal:
        print("\n".join(fatal), file=sys.stderr)
        return 1
    _refresh_manifest(ctx)
    files = {
        MANIFEST_PATH: dump_json(ctx.manifest),
        ANNOTATIONS_PATH: dump_json(ctx.annotations),
        FLOWS_PATH: dump_json(ctx.flows),
    }
    payload = build_payload(ctx)
    files.update(render_outputs(payload))
    changed = _write_files(files)
    stale_count = sum(1 for e in errors if e.startswith("WIKI_STALE"))
    print(
        f"Wiki synced: {len(ctx.resolved)} snippets, "
        f"{len(payload['levels'])} levels, "
        f"{stale_count} stale anchor(s) refreshed; "
        f"{len(changed)} file(s) written."
    )
    return 0


def cmd_check(ctx: WikiContext) -> int:
    errors = validate_wiki(ctx)
    payload = build_payload(ctx)
    for path, expected in render_outputs(payload).items():
        if not path.exists() or path.read_text(encoding="utf-8") != expected:
            errors.append(
                f"WIKI_OUT_OF_DATE {path.relative_to(REPO_ROOT)} 已过期。{SYNC_HINT}"
            )
    if errors:
        print("Human-in-Code Wiki check FAILED:", file=sys.stderr)
        for err in errors:
            print(f"  - {err}", file=sys.stderr)
        return 1
    print(
        f"Human-in-Code Wiki check OK: {len(ctx.resolved)} anchors fresh, "
        f"{len(payload['levels'])} flows valid."
    )
    return 0


def cmd_export_md(ctx: WikiContext) -> int:
    sys.stdout.write(render_markdown(build_payload(ctx)))
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Human-in-Code Wiki sync & CI gate (stdlib only)."
    )
    sub = parser.add_subparsers(dest="command", required=True)
    sub.add_parser("sync", help="Re-anchor AST lines/hashes and rebuild dist")
    sub.add_parser("check", help="CI gate: fail if code or wiki dist is stale")
    sub.add_parser("export-md", help="Print Markdown walkthrough to stdout")
    args = parser.parse_args()
    handlers = {
        "sync": cmd_sync,
        "check": cmd_check,
        "export-md": cmd_export_md,
    }
    try:
        ctx = load_context()
    except WikiError as exc:
        print(str(exc), file=sys.stderr)
        return 1
    return handlers[args.command](ctx)
