from __future__ import annotations

import base64
import io
import json
import re
import shutil
import zipfile
from pathlib import Path
from typing import Any, Callable

from pypdf import PdfReader, PdfWriter
from reportlab.lib.utils import ImageReader, simpleSplit
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfgen import canvas

from PIL import Image

from .errors import bad_request, unprocessable
from .imaging import open_image
from .pdf_ops import base_name, ensure_unlocked, page_size, visual_size
from .render import render_pages
from .store import get_file
from .tool_types import ToolContext, ToolOutput, ToolResult

FONT_MAP = {
    "helvetica": "Helvetica",
    "helvetica-bold": "Helvetica-Bold",
    "times": "Times-Roman",
    "times-bold": "Times-Bold",
    "courier": "Courier",
}


def _hex_to_rgb(value: str, fallback: tuple[float, float, float] = (0, 0, 0)) -> tuple[float, float, float]:
    match = re.fullmatch(r"#?([0-9a-fA-F]{3}|[0-9a-fA-F]{6})", value or "")
    if not match:
        return fallback
    digits = match.group(1)
    if len(digits) == 3:
        digits = "".join(char * 2 for char in digits)
    return tuple(int(digits[index : index + 2], 16) / 255 for index in (0, 2, 4))  # type: ignore[return-value]


def _hex(value: str, fallback: tuple[float, float, float] = (0, 0, 0)) -> tuple[float, float, float]:
    return _hex_to_rgb(value, fallback)


def _font_name(name: str, bold: bool = False) -> str:
    key = name or "helvetica"
    if bold and key in {"helvetica", "times"}:
        key += "-bold"
    return FONT_MAP.get(key, "Helvetica")


def _overlay_bytes(width: float, height: float, draw: Callable[[canvas.Canvas], None]) -> bytes:
    buffer = io.BytesIO()
    pdf = canvas.Canvas(buffer, pagesize=(width, height), pageCompression=1)
    draw(pdf)
    pdf.showPage()
    pdf.save()
    return buffer.getvalue()


def _merge_overlays(pdf_path: str, target: str, overlays: dict[int, bytes]) -> None:
    # pypdf 7 requires pages to belong to the writer before merge_page().
    writer = PdfWriter(clone_from=pdf_path)
    for index, payload in overlays.items():
        if index >= len(writer.pages):
            continue
        overlay_page = PdfReader(io.BytesIO(payload)).pages[0]
        writer.pages[index].merge_page(overlay_page, over=True)
    try:
        writer.add_metadata({"/Producer": "Dok-uments", "/Creator": "Dok-uments"})
        writer._root_object.pop("/Metadata", None)
    except Exception:
        pass
    with open(target, "wb") as handle:
        writer.write(handle)


def _draw_centered_text(
    pdf: canvas.Canvas,
    text: str,
    font: str,
    size: float,
    cx: float,
    cy: float,
    angle: float,
    color: tuple[float, float, float],
    opacity: float,
) -> None:
    pdf.saveState()
    pdf.translate(cx, cy)
    pdf.rotate(angle)
    pdf.setFillColorRGB(*color)
    pdf.setFillAlpha(opacity)
    pdf.setFont(font, size)
    width = pdfmetrics.stringWidth(text, font, size)
    pdf.drawString(-width / 2, -size * 0.35, text)
    pdf.restoreState()


def watermark(ctx: ToolContext) -> ToolResult:
    record = ctx.files[0]
    ensure_unlocked(record.path, record.name)
    mode = str(ctx.options.get("mode") or "text")
    text = str(ctx.options.get("text") or "CONFIDENTIEL")
    opacity = max(0.01, min(1.0, float(ctx.options.get("opacity") or 25) / 100))
    size = max(4.0, float(ctx.options.get("size") or 48))
    color = _hex(str(ctx.options.get("color") or "#e0342b"), (0.88, 0.2, 0.17))
    rotation = float(ctx.options.get("rotation") or 45)
    layout_mode = str(ctx.options.get("layout") or "center")
    selection = str(ctx.options.get("ranges") or "").strip()
    reader = PdfReader(record.path, strict=False)
    total = len(reader.pages)
    from .ranges import parse_ranges

    indexes = parse_ranges(selection, total, unique=True) if selection else list(range(total))
    logo_image = None
    if mode == "image":
        extra = ctx.extras.get("image")
        if not extra:
            raise bad_request("Ajoutez l'image du filigrane.", "missing_watermark")
        logo_image = open_image(extra.path, extra.ext, ctx.work_dir).convert("RGBA")

    overlays: dict[int, bytes] = {}
    for position, index in enumerate(indexes):
        width, height = visual_size(reader.pages[index])

        def draw(pdf: canvas.Canvas, width=width, height=height, index=index) -> None:
            if mode == "text":
                if layout_mode == "corner":
                    pdf.setFillColorRGB(*color)
                    pdf.setFillAlpha(opacity)
                    pdf.setFont("Helvetica-Bold", size)
                    pdf.drawRightString(width - 36, 36, text)
                elif layout_mode == "tile":
                    step_x = pdfmetrics.stringWidth(text, "Helvetica-Bold", size) + size * 3
                    step_y = size * 5
                    for row in range(-1, int(height / step_y) + 2):
                        for column in range(-1, int(width / step_x) + 2):
                            _draw_centered_text(
                                pdf,
                                text,
                                "Helvetica-Bold",
                                size,
                                column * step_x + (row % 2) * step_x / 2,
                                row * step_y,
                                rotation,
                                color,
                                opacity,
                            )
                else:
                    _draw_centered_text(pdf, text, "Helvetica-Bold", size, width / 2, height / 2, rotation, color, opacity)
            elif logo_image is not None:
                logo_width = min(width * 0.9, width * (size / 100))
                ratio = logo_image.height / max(1, logo_image.width)
                draw_width = logo_width
                draw_height = logo_width * ratio
                alpha = logo_image.getchannel("A").point(lambda value: int(value * opacity))
                logo = logo_image.copy()
                logo.putalpha(alpha)
                if layout_mode == "tile":
                    step_x = draw_width * 1.6
                    step_y = draw_height * 2.2
                    for row in range(-1, int(height / step_y) + 2):
                        for column in range(-1, int(width / step_x) + 2):
                            pdf.drawImage(
                                ImageReader(logo),
                                column * step_x,
                                row * step_y,
                                width=draw_width,
                                height=draw_height,
                                mask="auto",
                            )
                else:
                    x = (width - draw_width) / 2
                    y = (height - draw_height) / 2
                    if layout_mode == "corner":
                        x, y = width - draw_width - 24, 24
                    pdf.drawImage(ImageReader(logo), x, y, width=draw_width, height=draw_height, mask="auto")

        overlays[index] = _overlay_bytes(width, height, draw)
        ctx.progress(0.2 + 0.7 * (position + 1) / len(indexes), "watermarking")

    target = str(Path(ctx.work_dir) / f"{base_name(record.name)}-filigrane.pdf")
    _merge_overlays(record.path, target, overlays)
    return ToolResult([ToolOutput(target, Path(target).name)], summary=f"{len(indexes)} page(s) filigranées")


POSITIONS = {
    "bottom-left": ("left", "bottom"),
    "bottom-center": ("center", "bottom"),
    "bottom-right": ("right", "bottom"),
    "top-left": ("left", "top"),
    "top-center": ("center", "top"),
    "top-right": ("right", "top"),
}


def page_numbers(ctx: ToolContext) -> ToolResult:
    record = ctx.files[0]
    ensure_unlocked(record.path, record.name)
    reader = PdfReader(record.path, strict=False)
    pattern = str(ctx.options.get("pattern") or "{%p} / {%n}")
    start = int(float(ctx.options.get("startAt") or 1))
    size = float(ctx.options.get("size") or 10)
    color = _hex(str(ctx.options.get("color") or "#333333"), (0.2, 0.2, 0.2))
    font = {"helvetica": "Helvetica", "times": "Times-Roman", "courier": "Courier"}.get(
        str(ctx.options.get("font") or "helvetica"), "Helvetica"
    )
    margin = float(ctx.options.get("margin") or 24)
    horizontal, vertical = POSITIONS.get(str(ctx.options.get("position") or "bottom-center"), ("center", "bottom"))
    total = len(reader.pages)
    overlays: dict[int, bytes] = {}

    for index in range(total):
        width, height = visual_size(reader.pages[index])
        label = (
            pattern.replace("{%p}", str(start + index))
            .replace("{%n}", str(start + total - 1))
            .replace("{page}", str(start + index))
            .replace("{total}", str(start + total - 1))
        )

        def draw(pdf: canvas.Canvas, label=label, width=width, height=height) -> None:
            pdf.setFillColorRGB(*color)
            pdf.setFont(font, size)
            text_width = pdfmetrics.stringWidth(label, font, size)
            x = margin
            if horizontal == "center":
                x = (width - text_width) / 2
            elif horizontal == "right":
                x = width - text_width - margin
            y = margin if vertical == "bottom" else height - margin - size
            pdf.drawString(max(0, x), max(0, y), label)

        overlays[index] = _overlay_bytes(width, height, draw)
        ctx.progress(0.1 + 0.8 * (index + 1) / total, "numbering")

    target = str(Path(ctx.work_dir) / f"{base_name(record.name)}-numerote.pdf")
    _merge_overlays(record.path, target, overlays)
    return ToolResult([ToolOutput(target, Path(target).name)], summary=f"{total} page(s) numérotées")


def _image_for_op(src: str | None, file_id: str | None, work_dir: str) -> str | None:
    if src and src.startswith("data:"):
        match = re.match(r"data:([^;]+);base64,(.*)", src, re.S)
        if not match:
            return None
        extension = "jpg" if "jpeg" in match.group(1) else "png"
        target = Path(work_dir) / f"op-image-{abs(hash(src)) % 10**8}.{extension}"
        target.write_bytes(base64.b64decode(match.group(2)))
        return str(target)
    if file_id:
        record = get_file(file_id)
        if record.kind == "image":
            return record.path
    return None


def apply_edits(ctx: ToolContext) -> ToolResult:
    record = ctx.files[0]
    ensure_unlocked(record.path, record.name)
    reader = PdfReader(record.path, strict=False)
    raw_ops = ctx.options.get("ops")
    if not isinstance(raw_ops, list) or not raw_ops:
        raise bad_request("Aucune modification à appliquer.", "no_ops")
    ops = sorted(raw_ops, key=lambda item: int(item.get("page", 0)))
    overlays: dict[int, list[dict[str, Any]]] = {}
    for op in ops:
        page_index = max(0, min(len(reader.pages) - 1, int(op.get("page", 0))))
        overlays.setdefault(page_index, []).append(op)

    merged: dict[int, bytes] = {}
    for page_index, page_ops in overlays.items():
        width, height = visual_size(reader.pages[page_index])

        def draw(pdf: canvas.Canvas, page_ops=page_ops, width=width, height=height) -> None:
            for op in page_ops:
                kind = str(op.get("type", ""))
                x = float(op.get("x") or 0) * width
                y_top = float(op.get("y") or 0) * height
                box_w = float(op.get("width") or 0.2) * width
                box_h = float(op.get("height") or 0.05) * height
                opacity = max(0.0, min(1.0, float(op.get("opacity") or 1)))
                if kind == "text":
                    font = _font_name(str(op.get("font") or "helvetica"), bool(op.get("bold")))
                    size = max(4.0, min(200.0, float(op.get("size") or 14)))
                    color = _hex(str(op.get("color") or "#111111"), (0.07, 0.07, 0.09))
                    pdf.setFillColorRGB(*color)
                    pdf.setFillAlpha(opacity)
                    pdf.setFont(font, size)
                    max_width = max(1.0, box_w or width * 0.4)
                    lines = simpleSplit(str(op.get("text") or ""), font, size, max_width) or [""]
                    cursor = height - y_top - size * 0.82
                    for line in lines:
                        text_width = pdfmetrics.stringWidth(line, font, size)
                        draw_x = x
                        if op.get("align") == "center":
                            draw_x = x + max_width / 2 - text_width / 2
                        elif op.get("align") == "right":
                            draw_x = x + max_width - text_width
                        pdf.drawString(draw_x, cursor, line)
                        cursor -= size * 1.28
                elif kind in {"image", "signature"}:
                    path = _image_for_op(op.get("src"), op.get("fileId"), ctx.work_dir)
                    if not path:
                        continue
                    image = open_image(path, Path(path).suffix.lstrip("."), ctx.work_dir).convert("RGBA")
                    if opacity < 1:
                        image.putalpha(image.getchannel("A").point(lambda value: int(value * opacity)))
                    draw_w = max(8.0, box_w or width * 0.25)
                    draw_h = max(8.0, box_h or width * 0.1)
                    pdf.drawImage(
                        ImageReader(image),
                        x,
                        height - y_top - draw_h,
                        width=draw_w,
                        height=draw_h,
                        mask="auto",
                    )
                elif kind in {"rect", "whiteout", "highlight"}:
                    color = (
                        (1, 0.92, 0.35)
                        if kind == "highlight"
                        else _hex(
                            str(op.get("color") or ("#ffffff" if kind == "whiteout" else "#101014")),
                            (0, 0, 0),
                        )
                    )
                    pdf.setFillColorRGB(*color)
                    pdf.setFillAlpha(0.4 if kind == "highlight" else opacity)
                    pdf.rect(x, height - y_top - box_h, box_w, box_h, stroke=0, fill=1)
                elif kind == "line":
                    color = _hex(str(op.get("color") or "#e0342b"), (0.88, 0.2, 0.17))
                    pdf.setStrokeColorRGB(*color)
                    pdf.setLineWidth(float(op.get("thickness") or 2))
                    pdf.setStrokeAlpha(opacity)
                    pdf.line(
                        x,
                        height - y_top,
                        float(op.get("x2") or 0.4) * width,
                        height - float(op.get("y2") or 0.4) * height,
                    )
                elif kind == "ellipse":
                    color = _hex(str(op.get("color") or "#e0342b"), (0.88, 0.2, 0.17))
                    pdf.setFillColorRGB(*color)
                    pdf.setFillAlpha(opacity)
                    pdf.ellipse(
                        x,
                        height - y_top - box_h,
                        x + box_w,
                        height - y_top,
                        stroke=0,
                        fill=1,
                    )

        merged[page_index] = _overlay_bytes(width, height, draw)
        ctx.progress(0.1 + 0.8 * (len(merged) / len(overlays)), "editing")

    target = str(Path(ctx.work_dir) / f"{base_name(record.name)}-modifie.pdf")
    _merge_overlays(record.path, target, merged)
    return ToolResult([ToolOutput(target, Path(target).name)], summary=f"{len(ops)} élément(s) ajouté(s)")


def sign(ctx: ToolContext) -> ToolResult:
    record = ctx.files[0]
    ensure_unlocked(record.path, record.name)
    signature = ctx.extras.get("signature")
    if not signature:
        raise bad_request("Ajoutez une signature.", "missing_signature")
    page_index = max(0, int(float(ctx.options.get("page") or 1)) - 1)
    x = float(ctx.options.get("x") or 0.62)
    y = float(ctx.options.get("y") or 0.78)
    ratio = min(1.0, max(0.02, float(ctx.options.get("width") or 0.26)))
    reader = PdfReader(record.path, strict=False)
    page_index = min(page_index, len(reader.pages) - 1)
    width, height = visual_size(reader.pages[page_index])
    image = open_image(signature.path, signature.ext, ctx.work_dir).convert("RGBA")
    draw_width = width * ratio
    draw_height = draw_width * image.height / max(1, image.width)

    def draw(pdf: canvas.Canvas) -> None:
        pdf.drawImage(
            ImageReader(image),
            x * width,
            height - y * height - draw_height,
            width=draw_width,
            height=draw_height,
            mask="auto",
        )

    overlays = {page_index: _overlay_bytes(width, height, draw)}
    target = str(Path(ctx.work_dir) / f"{base_name(record.name)}-signe.pdf")
    _merge_overlays(record.path, target, overlays)
    return ToolResult([ToolOutput(target, Path(target).name)], summary="Signature apposée")


def redact(ctx: ToolContext) -> ToolResult:
    record = ctx.files[0]
    ensure_unlocked(record.path, record.name)
    raw_ops = ctx.options.get("ops")
    if not isinstance(raw_ops, list):
        raise bad_request("Dessinez au moins une zone à censurer.", "no_redactions")
    rects = [
        {
            "page": max(0, int(op.get("page", 0))),
            "x": max(0.0, min(1.0, float(op.get("x") or 0))),
            "y": max(0.0, min(1.0, float(op.get("y") or 0))),
            "w": max(0.0, min(1.0, float(op.get("width") or 0.1))),
            "h": max(0.0, min(1.0, float(op.get("height") or 0.05))),
        }
        for op in raw_ops
        if str(op.get("type")) in {"rect", "redact", "whiteout"}
    ]
    if not rects:
        raise bad_request("Dessinez au moins une zone à censurer.", "no_redactions")
    dpi = int(float(ctx.options.get("dpi") or 200))
    color = _hex(str(ctx.options.get("color") or "#101014"), (0.06, 0.06, 0.08))
    reader = PdfReader(record.path, strict=False)
    total = len(reader.pages)
    affected = sorted({min(total - 1, rect["page"]) for rect in rects})
    rendered = render_pages(record.path, Path(ctx.work_dir) / "redact", dpi=dpi, fmt="png", pages=[page + 1 for page in affected])
    rendered_by_page = {item["page"] - 1: item["path"] for item in rendered}

    writer = PdfWriter()
    for index in range(total):
        page_rects = [rect for rect in rects if min(total - 1, rect["page"]) == index]
        if not page_rects or index not in rendered_by_page:
            writer.add_page(reader.pages[index])
            continue
        with Image.open(rendered_by_page[index]) as image:
            image = image.convert("RGBA")
            from PIL import ImageDraw

            draw = ImageDraw.Draw(image)
            for rect in page_rects:
                x0 = int(rect["x"] * image.width)
                y0 = int(rect["y"] * image.height)
                x1 = int((rect["x"] + rect["w"]) * image.width)
                y1 = int((rect["y"] + rect["h"]) * image.height)
                draw.rectangle((x0, y0, x1, y1), fill=(int(color[0] * 255), int(color[1] * 255), int(color[2] * 255), 255))
            buffer = io.BytesIO()
            image.convert("RGB").save(buffer, "PNG")
            buffer.seek(0)
            width, height = visual_size(reader.pages[index])
            flat = canvas.Canvas(io.BytesIO(), pagesize=(width, height))
            # Draw the flattened page through reportlab for a clean PDF page.
            page_pdf = io.BytesIO()
            flat = canvas.Canvas(page_pdf, pagesize=(width, height), pageCompression=1)
            flat.drawImage(ImageReader(Image.open(io.BytesIO(buffer.getvalue()))), 0, 0, width=width, height=height)
            flat.showPage()
            flat.save()
            page_pdf.seek(0)
            writer.add_page(PdfReader(page_pdf).pages[0])
        ctx.progress(0.15 + 0.75 * (index + 1) / total, "redacting")
    target = str(Path(ctx.work_dir) / f"{base_name(record.name)}-censure.pdf")
    with open(target, "wb") as handle:
        writer.write(handle)
    return ToolResult([ToolOutput(target, Path(target).name)], summary=f"{len(rects)} zone(s) censurée(s) sur {len(affected)} page(s)")
