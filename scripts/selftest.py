#!/usr/bin/env python3
"""Runtime self-test used by the Docker build and by auto_deploy.sh."""
from __future__ import annotations

import argparse
import json
import os
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from api.caps import get_caps  # noqa: E402
from api.config import DATA_DIR  # noqa: E402
from api.htmlpdf import html_to_pdf  # noqa: E402
from api.render import read_pdf_info, render_pages  # noqa: E402


def check(label: str, function) -> None:
    try:
        detail = function()
    except Exception as error:  # noqa: BLE001 - a self-test reports every failure
        print(f"FAIL {label}: {error}", flush=True)
        raise SystemExit(1)
    print(f"OK   {label}" + (f" ({detail})" if detail else ""), flush=True)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--require-chrome", action="store_true")
    parser.add_argument("--json", action="store_true")
    args = parser.parse_args()
    caps = get_caps()

    def poppler() -> str:
        assert caps["poppler"]["available"], "poppler absent"
        return f"pdftoppm {caps['poppler']['version']}"

    def imagick() -> str:
        assert caps["magick"]["available"], "ImageMagick absent"
        return str(caps["magick"]["version"] or "ok")

    def data_dir() -> str:
        DATA_DIR.mkdir(parents=True, exist_ok=True)
        probe = DATA_DIR / ".selftest"
        probe.write_text("ok", encoding="utf-8")
        probe.unlink(missing_ok=True)
        return str(DATA_DIR)

    with tempfile.TemporaryDirectory(prefix="dokuments-selftest-") as temporary:
        work = Path(temporary)
        pdf_path = work / "test.pdf"

        def make_pdf() -> str:
            from reportlab.pdfgen import canvas

            pdf = canvas.Canvas(str(pdf_path), pagesize=(595.28, 841.89))
            pdf.setFont("Helvetica-Bold", 24)
            pdf.drawString(56, 760, "Dok-uments")
            pdf.setFont("Helvetica", 12)
            pdf.drawString(56, 730, "Self-test OK — accents éàü")
            pdf.showPage()
            pdf.save()
            return f"{pdf_path.stat().st_size} o"

        def pdf_info() -> str:
            info = read_pdf_info(str(pdf_path))
            assert info["pages"] == 1, f"pages={info['pages']}"
            return "1 page"

        def render() -> str:
            pages = render_pages(str(pdf_path), work / "render", dpi=72, fmt="jpeg")
            assert pages and Path(pages[0]["path"]).stat().st_size > 1000, "render too small"
            return f"{Path(pages[0]['path']).stat().st_size} o"

        def ico() -> str:
            from PIL import Image

            icon = Image.new("RGBA", (256, 256), (224, 52, 43, 255))
            target = work / "favicon.ico"
            icon.save(target, "ICO", sizes=[(16, 16), (32, 32), (48, 48), (256, 256)])
            assert target.stat().st_size > 1000
            return f"{target.stat().st_size} o"

        check("poppler", poppler)
        check("imagemagick", imagick)
        check("data directory", data_dir)
        check("pdf generation", make_pdf)
        check("pdfinfo", pdf_info)
        check("pdftoppm", render)
        check("ico encoding", ico)
        if args.require_chrome:
            assert caps["chrome"]["available"], "chromium absent"
            assert caps["mutool"]["available"], "mutool absent"

            def mutool_check() -> str:
                return str(caps["mutool"]["version"] or "ok")

            check("mutool", mutool_check)

            def chrome() -> str:
                target = work / "chrome.pdf"
                html_to_pdf(
                    "<h1>Dok-uments</h1><p>Chromium print self-test.</p>",
                    str(target),
                    page_size="a5",
                )
                assert target.stat().st_size > 1000, "chromium produced no PDF"
                return f"{target.stat().st_size} o"

            check("chromium html->pdf", chrome)
        if caps["tesseract"]["available"]:
            check("tesseract", lambda: str(caps["tesseract"]["version"] or "ok"))
    print("Self-test passed.", flush=True)
    if args.json:
        print(json.dumps({"ok": True, "caps": caps}, ensure_ascii=False), flush=True)


if __name__ == "__main__":
    main()
