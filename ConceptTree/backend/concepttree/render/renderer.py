from __future__ import annotations

import base64
import json
from pathlib import Path
from typing import Any, Optional
from uuid import uuid4

ASSETS_DIR = Path(__file__).resolve().parent / "assets"
SUPPORTED_KINDS = frozenset({"graph", "diagram", "note"})
SUPPORTED_FORMATS = frozenset({"png", "html", "both"})
DEFAULT_RENDER_FORMAT = "both"
_VIEWPORT_WIDTH = 2000
_VIEWPORT_HEIGHT = 1600
_RENDER_TIMEOUT_MS = 30_000

_SHELL_TEMPLATE = """<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>ConceptTree Artifact</title>
  {head}
</head>
<body style="margin:0;background:#ffffff;">
  <div id="root"></div>
</body>
</html>
"""


def _read_bytes(name: str) -> bytes:
    path = ASSETS_DIR / name
    if not path.is_file():
        raise RuntimeError(
            f"renderer asset '{name}' is missing; "
            "run 'npm run build:render' in ConceptTree/frontend"
        )
    return path.read_bytes()


def build_standalone_html(
    kind: str,
    payload: dict[str, Any],
    *,
    language: str = "zh-CN",
) -> str:
    """Bundle the prebuilt IIFE renderer and payload into one HTML file."""
    if kind not in SUPPORTED_KINDS:
        raise ValueError(f"unsupported artifact kind: {kind}")
    css = (
        _read_bytes("render.css")
        .decode("utf-8")
        .replace("</style>", "<\\/style>")
    )
    js_b64 = base64.b64encode(_read_bytes("render.js")).decode("ascii")
    init = {"type": kind, "payload": payload, "language": language}
    init_json = json.dumps(init, ensure_ascii=False).replace("</", "<\\/")
    head = "\n".join(
        [
            f"<style>{css}</style>",
            f"<script>window.__INITIAL_ARTIFACT__ = {init_json};</script>",
            f'<script defer src="data:text/javascript;base64,{js_b64}"></script>',
        ]
    )
    return _SHELL_TEMPLATE.format(head=head)


def _missing_browser_message(error: Exception) -> Optional[str]:
    if "Executable doesn't exist" in str(error):
        return (
            "Chromium is required for PNG rendering. "
            "Install it once with: playwright install chromium"
        )
    return None


async def _screenshot_html(html: str, png_path: Path) -> None:
    try:
        from playwright.async_api import Error as PlaywrightError
        from playwright.async_api import async_playwright
    except ImportError as error:
        raise RuntimeError(
            "PNG rendering requires Playwright. Install it with: "
            "pip install 'concepttree-harness[render]' && "
            "playwright install chromium"
        ) from error

    page_errors: list[str] = []
    try:
        async with async_playwright() as p:
            browser = await p.chromium.launch()
            try:
                page = await browser.new_page(
                    viewport={
                        "width": _VIEWPORT_WIDTH,
                        "height": _VIEWPORT_HEIGHT,
                    },
                    device_scale_factor=2,
                )
                page.on("pageerror", lambda err: page_errors.append(str(err)))
                await page.set_content(html, wait_until="load")
                await page.wait_for_function(
                    "window.__ARTIFACT_READY__ === true",
                    timeout=_RENDER_TIMEOUT_MS,
                )
                await page.locator("#artifact-root").screenshot(
                    path=str(png_path)
                )
            finally:
                await browser.close()
    except PlaywrightError as error:
        hint = _missing_browser_message(error)
        if hint:
            raise RuntimeError(hint) from error
        detail = (
            f"; page errors: {'; '.join(page_errors)}" if page_errors else ""
        )
        raise RuntimeError(
            f"headless rendering failed: {error}{detail}"
        ) from error


async def render_artifact(
    kind: str,
    payload: dict[str, Any],
    out_dir: Path | str,
    *,
    language: str = "zh-CN",
    stem: Optional[str] = None,
    format: str = DEFAULT_RENDER_FORMAT,
) -> dict[str, str]:
    """Render a flow artifact to the requested HTML and/or PNG files."""
    if format not in SUPPORTED_FORMATS:
        raise ValueError(f"unsupported artifact format: {format}")
    html = build_standalone_html(kind, payload, language=language)
    base_path = Path(out_dir) / (stem or f"{kind}-{uuid4().hex[:8]}")
    base_path.parent.mkdir(parents=True, exist_ok=True)
    html_path = base_path.with_name(f"{base_path.name}.html")
    png_path = base_path.with_name(f"{base_path.name}.png")
    if format == "html":
        html_path.write_text(html, encoding="utf-8")
        return {"html": str(html_path)}
    if format == "png":
        await _screenshot_html(html, png_path)
        return {"png": str(png_path)}
    html_path.write_text(html, encoding="utf-8")
    await _screenshot_html(html, png_path)
    return {"png": str(png_path), "html": str(html_path)}
