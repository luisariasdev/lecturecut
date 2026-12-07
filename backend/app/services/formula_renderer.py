from __future__ import annotations

import hashlib
import json
import struct
from dataclasses import dataclass
from pathlib import Path

from app.config import ROOT_DIR
from app.models.project import FormulaOverlay

KATEX_DIST_DIR = ROOT_DIR / "frontend" / "node_modules" / "katex" / "dist"


@dataclass
class RenderedFormula:
    overlay: FormulaOverlay
    png_path: Path
    width: int
    height: int


def _read_png_dimensions(png_path: Path) -> tuple[int, int]:
    with png_path.open("rb") as fh:
        header = fh.read(24)
    if len(header) < 24 or header[:8] != b"\x89PNG\r\n\x1a\n":
        raise ValueError(f"Invalid PNG file: {png_path}")
    width, height = struct.unpack(">II", header[16:24])
    return width, height


def _cache_key(overlay: FormulaOverlay, video_height: int) -> str:
    payload = json.dumps(
        {
            "latex": overlay.latex,
            "scale": round(overlay.scale, 3),
            "color": overlay.color,
            "bg_color": overlay.bg_color,
            "display_mode": overlay.display_mode,
            "video_height": video_height,
        },
        sort_keys=True,
    )
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()[:16]


def render_formulas_to_png(
    overlays: list[FormulaOverlay],
    cache_dir: Path,
    video_height: int = 1080,
) -> list[RenderedFormula]:
    """Render all FormulaOverlay items to transparent PNGs using Playwright + local KaTeX."""
    if not overlays:
        return []

    cache_dir.mkdir(parents=True, exist_ok=True)
    results: list[RenderedFormula | None] = [None] * len(overlays)
    pending: list[tuple[int, FormulaOverlay, Path]] = []

    for idx, ov in enumerate(overlays):
        png_path = cache_dir / f"formula_{_cache_key(ov, video_height)}.png"
        if png_path.exists():
            w, h = _read_png_dimensions(png_path)
            results[idx] = RenderedFormula(overlay=ov, png_path=png_path, width=w, height=h)
        else:
            pending.append((idx, ov, png_path))

    if pending:
        katex_css = KATEX_DIST_DIR / "katex.min.css"
        katex_js = KATEX_DIST_DIR / "katex.min.js"
        if not katex_css.exists() or not katex_js.exists():
            raise FileNotFoundError(
                f"Local KaTeX dist files not found in {KATEX_DIST_DIR}. Run 'npm install' in frontend/."
            )

        from playwright.sync_api import sync_playwright

        # Load a local HTML shell referencing KaTeX via file:// so KaTeX fonts load cleanly offline
        html_path = cache_dir / "_katex_shell.html"
        html_content = f"""<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <link rel="stylesheet" href="{katex_css.resolve().as_uri()}" />
  <style>
    html, body {{
      margin: 0;
      padding: 0;
      background: transparent !important;
      overflow: visible;
    }}
    #box {{
      display: inline-block;
      border-radius: 12px;
      padding: 14px 24px;
      line-height: 1.2;
      white-space: nowrap;
      box-sizing: border-box;
    }}
    .katex-display {{
      margin: 0 !important;
    }}
  </style>
</head>
<body>
  <div id="box"></div>
  <script src="{katex_js.resolve().as_uri()}"></script>
</body>
</html>
"""
        html_path.write_text(html_content, encoding="utf-8")

        base_font_px = max(18.0, (video_height / 720.0) * 26.0)

        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)
            try:
                page = browser.new_page(viewport={"width": 2400, "height": 1200}, device_scale_factor=1)
                page.goto(html_path.resolve().as_uri(), wait_until="load")
                page.evaluate("() => document.fonts.ready")

                for idx, ov, png_path in pending:
                    font_px = round(base_font_px * ov.scale, 1)
                    pad_y = max(8, int(round(font_px * 0.42)))
                    pad_x = max(14, int(round(font_px * 0.72)))
                    radius = max(6, int(round(font_px * 0.35)))

                    page.evaluate(
                        """([latex, displayMode, color, bgColor, fontPx, padY, padX, radius]) => {
                            const box = document.getElementById('box');
                            box.style.color = color;
                            box.style.backgroundColor = bgColor;
                            box.style.fontSize = fontPx + 'px';
                            box.style.padding = padY + 'px ' + padX + 'px';
                            box.style.borderRadius = radius + 'px';
                            box.innerHTML = '';
                            window.katex.render(latex || '\\\\text{ }', box, {
                                displayMode: Boolean(displayMode),
                                throwOnError: false,
                                strict: false
                            });
                        }""",
                        [ov.latex, ov.display_mode, ov.color, ov.bg_color, font_px, pad_y, pad_x, radius],
                    )
                    page.evaluate("() => document.fonts.ready")

                    tmp_png = png_path.with_suffix(".tmp.png")
                    page.locator("#box").screenshot(path=str(tmp_png), omit_background=True)
                    tmp_png.replace(png_path)
                    w, h = _read_png_dimensions(png_path)
                    results[idx] = RenderedFormula(overlay=ov, png_path=png_path, width=w, height=h)
            finally:
                browser.close()

    return [r for r in results if r is not None]
