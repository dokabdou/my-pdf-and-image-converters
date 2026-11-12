from __future__ import annotations

from pathlib import Path
from typing import Any

from PIL import Image, ImageChops, ImageOps
from reportlab.lib.utils import ImageReader
from reportlab.pdfgen import canvas

from .errors import unprocessable
from .pdf_ops import base_name, ensure_unlocked
from .render import read_pdf_info, render_pages
from .tool_types import ToolContext, ToolOutput, ToolResult

PANEL_W = 842
PANEL_H = 595
MARGIN = 36


def _panel_pdf(
    target: str,
    panels: list[dict[str, Any]],
    layout: str,
    left_name: str,
    right_name: str,
) -> None:
    pdf = canvas.Canvas(target, pagesize=(PANEL_W, PANEL_H))
    for panel in panels:
        pdf.setFillColorRGB(0.88, 0.2, 0.17)
        pdf.rect(0, PANEL_H - 6, PANEL_W, 6, stroke=0, fill=1)
        pdf.setFillColorRGB(0.09, 0.08, 0.12)
        pdf.setFont("Helvetica-Bold", 16)
        pdf.drawString(MARGIN, PANEL_H - MARGIN - 14, f"Comparaison — page {panel['page']}")
        pdf.setFont("Helvetica", 10)
        pdf.setFillColorRGB(0.42, 0.41, 0.48)
        ratio = panel["ratio"]
        text = (
            "Aucune différence détectée"
            if ratio < 0.0005
            else f"{ratio * 100:.2f} % de la page modifiée"
        )
        pdf.drawString(MARGIN, PANEL_H - MARGIN - 32, text)
        panel_top = PANEL_H - MARGIN - 52
        panel_h = panel_top - MARGIN
        if layout == "side":
            slots = [
                (panel["left"], left_name),
                (panel["overlay"], "Différences"),
                (panel["right"], right_name),
            ]
            col_w = (PANEL_W - MARGIN * 2 - 32) / 3
            for column, (path, label) in enumerate(slots):
                _draw_panel(pdf, path, MARGIN + column * (col_w + 16), panel_top, panel_h, col_w)
                pdf.setFont("Helvetica-Bold", 9)
                pdf.setFillColorRGB(0.42, 0.41, 0.48)
                pdf.drawString(MARGIN + column * (col_w + 16), panel_top + 8, label)
        else:
            _draw_panel(pdf, panel["left"], MARGIN, panel_top, panel_h, PANEL_W - MARGIN * 2)
            overlay = Image.open(panel["overlay"]).convert("RGBA")
            overlay.putalpha(140)
            image_path = Path(panel["overlay"]).with_name(f"alpha-{panel['page']}.png")
            overlay.save(image_path)
            _draw_panel(pdf, str(image_path), MARGIN, panel_top, panel_h, PANEL_W - MARGIN * 2, opacity=True)
            pdf.setFont("Helvetica-Bold", 9)
            pdf.drawString(MARGIN, panel_top + 8, "Superposition")
        pdf.showPage()
    pdf.save()


def _draw_panel(
    pdf: canvas.Canvas,
    path: str,
    x: float,
    top: float,
    height: float,
    width: float,
    opacity: bool = False,
) -> None:
    with Image.open(path) as image:
        image_w, image_h = image.size
    scale = min(width / image_w, height / image_h)
    draw_w, draw_h = image_w * scale, image_h * scale
    draw_x = x + (width - draw_w) / 2
    draw_y = top - height + (height - draw_h) / 2
    pdf.drawImage(ImageReader(path), draw_x, draw_y, width=draw_w, height=draw_h, mask="auto")
    pdf.setStrokeColorRGB(0.87, 0.85, 0.9)
    pdf.setLineWidth(1)
    pdf.rect(draw_x - 1, draw_y - 1, draw_w + 2, draw_h + 2, stroke=1, fill=0)


def compare(ctx: ToolContext) -> ToolResult:
    if len(ctx.files) < 2:
        raise bad_request("Sélectionnez exactement deux PDF à comparer.", "not_enough_files")
    left, right = ctx.files[0], ctx.files[1]
    for record in (left, right):
        ensure_unlocked(record.path, record.name)
    dpi = int(float(ctx.options.get("dpi") or 110))
    layout = str(ctx.options.get("layout") or "side")
    left_info = read_pdf_info(left.path)
    right_info = read_pdf_info(right.path)
    max_pages = max(left_info["pages"], right_info["pages"])
    if max_pages == 0:
        raise unprocessable("Les PDF ne contiennent aucune page.", "empty_pdf")

    work = Path(ctx.work_dir) / "compare"
    left_images = render_pages(left.path, work / "left", dpi=dpi, fmt="png")
    right_images = render_pages(right.path, work / "right", dpi=dpi, fmt="png")
    left_by_page = {item["page"]: item["path"] for item in left_images}
    right_by_page = {item["page"]: item["path"] for item in right_images}
    panels: list[dict[str, Any]] = []
    diffs: list[dict[str, Any]] = []

    for page in range(1, max_pages + 1):
        left_path = left_by_page.get(page)
        right_path = right_by_page.get(page)
        if not left_path or not right_path:
            existing = left_path or right_path
            if existing:
                panels.append(
                    {
                        "page": page,
                        "left": existing,
                        "right": existing,
                        "overlay": existing,
                        "ratio": 1.0,
                    }
                )
            diffs.append({"page": page, "ratio": 1.0})
            continue
        with Image.open(left_path) as image:
            target_size = image.size
        with Image.open(right_path) as image:
            right_resized = image.convert("RGB").resize(target_size, Image.Resampling.LANCZOS)
        with Image.open(left_path) as image:
            left_rgb = image.convert("RGB")
        difference = ImageChops.difference(left_rgb, right_resized)
        grey = difference.convert("L")
        mask = grey.point(lambda value: 255 if value > 28 else 0)
        changed = sum(1 for value in mask.getdata() if value)
        ratio = changed / max(1, target_size[0] * target_size[1])
        overlay = Image.new("RGB", target_size, (235, 235, 235))
        source_grey = ImageOps.grayscale(left_rgb).point(lambda value: int(140 + value * 0.35))
        overlay.paste(source_grey.convert("RGB"), (0, 0))
        red = Image.new("RGB", target_size, (224, 46, 40))
        overlay.paste(red, (0, 0), mask)
        overlay_path = work / f"overlay-{page}.png"
        overlay.save(overlay_path)
        panels.append(
            {
                "page": page,
                "left": left_path,
                "right": right_path,
                "overlay": str(overlay_path),
                "ratio": ratio,
            }
        )
        diffs.append({"page": page, "ratio": ratio})
        ctx.progress(0.1 + 0.6 * page / max_pages, "comparing")

    changed_pages = sum(1 for diff in diffs if diff["ratio"] > 0.0005)
    target = str(Path(ctx.work_dir) / f"{base_name(left.name)}-vs-{base_name(right.name)}.pdf")
    _panel_pdf(target, panels, layout, base_name(left.name), base_name(right.name))
    return ToolResult(
        [ToolOutput(target, Path(target).name)],
        summary=f"{changed_pages} page(s) sur {max_pages} présentent des différences",
        meta={
            "pages": max_pages,
            "changedPages": changed_pages,
            "diffs": diffs,
            "leftPages": left_info["pages"],
            "rightPages": right_info["pages"],
        },
    )
