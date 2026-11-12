from __future__ import annotations

import base64
import csv
import html as html_module
import io
import shutil
import zipfile
from pathlib import Path
from typing import Any

import mammoth
from markdown_it import MarkdownIt
from openpyxl import load_workbook
from PIL import Image, ImageOps
from pptx import Presentation
from reportlab.lib.utils import ImageReader
from reportlab.pdfgen import canvas

from .config import TMP_DIR
from .errors import bad_request, unprocessable
from .htmlpdf import assert_public_url, html_to_pdf, print_css, url_to_pdf, wrap_document
from .imaging import open_image
from .pdf_ops import base_name, ensure_unlocked, visual_size
from .render import read_pdf_info
from .tool_types import ToolContext, ToolOutput, ToolResult

DOCUMENT_CSS = """
  html, body { background: #ffffff; }
  body { font-family: "Segoe UI", Calibri, Arial, sans-serif; font-size: 11pt; line-height: 1.55; color: #1a1822; margin: 0; }
  h1, h2, h3, h4 { line-height: 1.22; color: #14121c; margin: 1.4em 0 0.5em; break-after: avoid; }
  h1 { font-size: 24pt; margin-top: 0; } h2 { font-size: 17pt; } h3 { font-size: 13.5pt; }
  p { margin: 0 0 0.7em; orphans: 2; widows: 2; }
  ul, ol { margin: 0 0 0.8em 1.2em; }
  table { border-collapse: collapse; width: 100%; font-size: 10pt; margin: 0.8em 0 1.2em; }
  th, td { border: 1px solid #d8d3e0; padding: 6px 9px; text-align: left; vertical-align: top; }
  th { background: #f4f1f7; font-weight: 600; }
  img { max-width: 100%; height: auto; }
  blockquote { margin: 0.8em 0; padding: 0.4em 1em; border-left: 3px solid #e0342b; color: #4c4957; background: #faf8fb; }
  pre { background: #f5f3f7; border: 1px solid #e6e1ec; border-radius: 6px; padding: 10px 12px; font-size: 9.5pt; white-space: pre-wrap; }
  code { font-family: Consolas, monospace; font-size: 9.5pt; }
  .sheet { margin-bottom: 18pt; } .sheet-title { font-size: 13pt; font-weight: 700; margin-bottom: 6pt; }
  .page-break { break-before: page; }
  .slide { position: relative; overflow: hidden; background: #fff; break-after: page; }
"""


def _settings(ctx: ToolContext) -> dict[str, Any]:
    return {
        "page_size": str(ctx.options.get("pageSize") or "a4"),
        "orientation": str(ctx.options.get("orientation") or "portrait"),
        "margin_mm": float(ctx.options.get("margin") or 18),
        "print_background": bool(ctx.options.get("printBackground", True)),
    }


def _print_document(html: str, target: str, settings: dict[str, Any], *, css: str | None = None) -> None:
    head = f"<style>{css or print_css(**settings)}{DOCUMENT_CSS}</style>"
    html_to_pdf(wrap_document(html, head), target, **settings)


def _docx_html(path: str) -> str:
    with open(path, "rb") as handle:
        result = mammoth.convert_to_html(handle)
    value = (result.value or "").strip()
    if not value:
        raise unprocessable("Ce document Word ne contient aucun contenu convertible.", "empty_document")
    return value


def _legacy_word_html(path: str, ext: str) -> str:
    import subprocess
    import zipfile
    import xml.etree.ElementTree as ET

    if ext == "odt":
        try:
            with zipfile.ZipFile(path) as archive:
                root = ET.fromstring(archive.read("content.xml"))
        except Exception as error:
            raise unprocessable("Ce document ODT est illisible.", "empty_document") from error
        paragraphs = []
        for element in root.iter():
            if element.tag.endswith("}p"):
                text = "".join(element.itertext()).strip()
                if text:
                    paragraphs.append(text)
        if not paragraphs:
            raise unprocessable("Ce document ODT ne contient aucun texte.", "empty_document")
        return f"<pre>{html_module.escape(chr(10).join(paragraphs))}</pre>"

    command = ["antiword", "-m", "UTF-8.txt", path] if ext == "doc" else ["unrtf", "--text", path]
    try:
        result = subprocess.run(command, capture_output=True, text=True, timeout=120, check=False)
    except FileNotFoundError as error:
        raise unprocessable(
            "La conversion des anciens formats Word nécessite antiword/unrtf. "
            "Convertissez le fichier en .docx ou utilisez l'image Docker.",
            "legacy_converter_missing",
        ) from error
    if result.returncode != 0 or not (result.stdout or "").strip():
        raise unprocessable(
            f"Ce document .{ext} n'a pas pu être converti : {(result.stderr or '').strip()[:200]}",
            "empty_document",
        )
    return f"<pre>{html_module.escape(result.stdout)}</pre>"



def _xlsx_html(path: str, ext: str, all_sheets: bool, grid: bool) -> str:
    sheets: list[tuple[str, list[list[str]]]] = []
    if ext == "csv":
        with open(path, newline="", encoding="utf-8-sig") as handle:
            rows = [row for row in csv.reader(handle)]
        sheets.append(("Feuille 1", rows))
    elif ext == "tsv":
        with open(path, newline="", encoding="utf-8-sig") as handle:
            rows = [line.rstrip("\n").split("\t") for line in handle]
        sheets.append(("Feuille 1", rows))
    else:
        workbook = load_workbook(path, data_only=True)
        selected = workbook.worksheets if all_sheets else workbook.worksheets[:1]
        for sheet in selected:
            rows = []
            for row in sheet.iter_rows(values_only=True):
                if any(value is not None for value in row):
                    rows.append(["" if value is None else str(value) for value in row])
            sheets.append((sheet.title, rows))
    if not sheets:
        raise unprocessable("Ce classeur ne contient aucune feuille.", "empty_sheet")
    sections = []
    for index, (title, rows) in enumerate(sheets):
        if not rows:
            continue
        body = "".join(
            "<tr>" + "".join(f"<td>{html_module.escape(cell)}</td>" for cell in row) + "</tr>"
            for row in rows
        )
        heading = f'<div class="sheet-title">{html_module.escape(title)}</div>' if len(sheets) > 1 else ""
        classes = "sheet grid" if grid else "sheet plain"
        if index > 0:
            classes += " page-break"
        sections.append(f'<section class="{classes}">{heading}<table>{body}</table></section>')
    style = """
    .sheet table { border-collapse: collapse; width: 100%; font-size: 9.5pt; }
    .sheet td { padding: 5px 8px; vertical-align: top; }
    .sheet.grid td { border: 1px solid #d8d3e0; }
    .sheet.plain tr { border-bottom: 1px solid #ece8f2; }
    .sheet.plain tr:first-child td { border-top: 1px solid #d8d3e0; font-weight: 600; background: #f6f3f9; }
    """
    return f"<style>{style}</style>" + "".join(sections)


def _pptx_html(path: str) -> tuple[str, str]:
    presentation = Presentation(path)
    width = int(presentation.slide_width or 12192000)
    height = int(presentation.slide_height or 6858000)
    width_px = width / 914400 * 96
    height_px = height / 914400 * 96
    slides: list[str] = []

    def emu_to_px(value: int | None) -> float:
        return (value or 0) / 914400 * 96

    for slide in presentation.slides:
        pieces: list[str] = []
        try:
            background = slide.background.fill
            if background.type == 1 and background.fore_color and background.fore_color.rgb:
                pieces.append(
                    f'<div style="position:absolute;inset:0;background:#{background.fore_color.rgb}"></div>'
                )
        except Exception:
            pass
        for shape in slide.shapes:
            left, top = emu_to_px(shape.left), emu_to_px(shape.top)
            box_w, box_h = emu_to_px(shape.width), emu_to_px(shape.height)
            if getattr(shape, "has_text_frame", False) and shape.text_frame:
                paragraphs: list[str] = []
                for paragraph in shape.text_frame.paragraphs:
                    runs: list[str] = []
                    for run in paragraph.runs:
                        if not run.text:
                            continue
                        size = (run.font.size.pt if run.font.size else 18) * 96 / 72
                        color = "#1a1822"
                        try:
                            if run.font.color and run.font.color.rgb:
                                color = f"#{run.font.color.rgb}"
                        except Exception:
                            pass
                        weight = "font-weight:700;" if run.font.bold else ""
                        italic = "font-style:italic;" if run.font.italic else ""
                        runs.append(
                            f'<span style="font-size:{size:.1f}px;color:{color};{weight}{italic}">'
                            f"{html_module.escape(run.text)}</span>"
                        )
                    if runs:
                        align = paragraph.alignment
                        text_align = "center" if align == 2 else "right" if align == 3 else "left"
                        paragraphs.append(
                            f'<p style="margin:0 0 6px;text-align:{text_align};">{"".join(runs)}</p>'
                        )
                if paragraphs:
                    pieces.append(
                        f'<div style="position:absolute;left:{left:.1f}px;top:{top:.1f}px;'
                        f'width:{max(10, box_w):.1f}px;height:{max(10, box_h):.1f}px;overflow:hidden;">'
                        f'{"".join(paragraphs)}</div>'
                    )
            elif hasattr(shape, "image"):
                try:
                    blob = shape.image.blob
                    mime = shape.image.content_type or "image/png"
                    data = base64.b64encode(blob).decode("ascii")
                    pieces.append(
                        f'<img src="data:{mime};base64,{data}" style="position:absolute;'
                        f'left:{left:.1f}px;top:{top:.1f}px;width:{box_w:.1f}px;height:{box_h:.1f}px;object-fit:contain;" />'
                    )
                except Exception:
                    pass
        slides.append(
            f'<div class="slide" style="width:{width_px:.1f}px;height:{height_px:.1f}px;position:relative;">'
            + "".join(pieces)
            + "</div>"
        )
    css = (
        "@page { size: %.2fpt %.2fpt; margin: 0; } "
        "html, body { margin: 0; background: #fff; } "
        "body { font-family: 'Segoe UI', Arial, sans-serif; } "
        "img { max-width: none; }"
        % (width / 12700, height / 12700)
    )
    return "".join(slides), css


def _image_page(
    image: Image.Image,
    page_size: str,
    orientation: str,
    fit: str,
    margin_mm: float,
    background: str,
) -> tuple[float, float, tuple[float, float, float, float]]:
    from .htmlpdf import PAPER_MM

    if page_size == "fit":
        width = min(14400.0, image.width * 0.75)
        height = min(14400.0, image.height * 0.75)
        page_w, page_h = width, height
    else:
        paper_w, paper_h = PAPER_MM.get(page_size, PAPER_MM["a4"])
        landscape = orientation == "landscape" or (
            orientation == "auto" and image.width > image.height
        )
        page_w = (paper_h if landscape else paper_w) / 25.4 * 72
        page_h = (paper_w if landscape else paper_h) / 25.4 * 72
    margin = margin_mm / 25.4 * 72
    content_w = max(1.0, page_w - margin * 2)
    content_h = max(1.0, page_h - margin * 2)
    if fit == "cover":
        target_ratio = content_w / content_h
        source_ratio = image.width / image.height
        if source_ratio > target_ratio:
            new_width = int(image.height * target_ratio)
            offset = (image.width - new_width) // 2
            image = image.crop((offset, 0, offset + new_width, image.height))
        else:
            new_height = int(image.width / target_ratio)
            offset = (image.height - new_height) // 2
            image = image.crop((0, offset, image.width, offset + new_height))
        return page_w, page_h, (margin, margin, content_w, content_h)
    if fit == "stretch":
        return page_w, page_h, (margin, margin, content_w, content_h)
    ratio = min(content_w / image.width, content_h / image.height)
    draw_w, draw_h = image.width * ratio, image.height * ratio
    return page_w, page_h, ((page_w - draw_w) / 2, (page_h - draw_h) / 2, draw_w, draw_h)


def image_to_pdf_handler(ctx: ToolContext) -> ToolResult:
    page_size = str(ctx.options.get("pageSize") or "a4")
    orientation = str(ctx.options.get("orientation") or "auto")
    fit = str(ctx.options.get("fit") or "contain")
    margin = float(ctx.options.get("margin") or 0)
    separate = bool(ctx.options.get("separate"))
    background = "#ffffff"
    prepared: list[tuple[Image.Image, str]] = []
    for record in ctx.files:
        try:
            image = open_image(record.path, record.ext, ctx.work_dir)
        except Exception as error:
            raise bad_request(f"« {record.name} » n'a pas pu être lu comme une image.", "image_unreadable") from error
        if image.mode not in ("RGB", "RGBA"):
            image = image.convert("RGBA" if "A" in image.getbands() else "RGB")
        prepared.append((image, record.name))

    outputs: list[ToolOutput] = []
    used: set[str] = set()

    def render_pdf(images: list[tuple[Image.Image, str]], name: str) -> Path:
        target = Path(ctx.work_dir) / name
        pdf = canvas.Canvas(str(target), pageCompression=1)
        for image, _ in images:
            page_w, page_h, (x, y, draw_w, draw_h) = _image_page(image, page_size, orientation, fit, margin, background)
            pdf.setPageSize((page_w, page_h))
            pdf.setFillColorRGB(1, 1, 1)
            pdf.rect(0, 0, page_w, page_h, stroke=0, fill=1)
            if image.mode == "RGBA":
                background_image = Image.new("RGB", image.size, (255, 255, 255))
                background_image.paste(image, mask=image.getchannel("A"))
                image = background_image
            pdf.drawImage(ImageReader(image), x, y, width=draw_w, height=draw_h, mask="auto")
            pdf.showPage()
        pdf.setTitle("Dok-uments")
        pdf.save()
        return target

    if separate:
        for image, original in prepared:
            stem = base_name(original)
            name = f"{stem}.pdf"
            index = 2
            while name in used:
                name = f"{stem}-{index}.pdf"
                index += 1
            used.add(name)
            target = render_pdf([(image, original)], name)
            outputs.append(ToolOutput(str(target), target.name))
        return ToolResult(outputs, zip_name=f"{base_name(ctx.files[0].name)}-pdf.zip", summary=f"{len(outputs)} PDF créé(s)")

    target = render_pdf(prepared, f"{base_name(ctx.files[0].name)}.pdf")
    return ToolResult(
        [ToolOutput(str(target), target.name)],
        summary=f"{len(prepared)} image(s) → {len(prepared)} page(s)",
    )


def word_to_pdf_handler(ctx: ToolContext) -> ToolResult:
    settings = _settings(ctx)
    base = base_name(ctx.files[0].name)
    outputs: list[ToolOutput] = []
    for record in ctx.files:
        ext = record.ext
        if ext == "docx":
            body = _docx_html(record.path)
        elif ext in {"doc", "rtf", "odt"}:
            body = _legacy_word_html(record.path, ext)
        elif ext == "txt":
            body = f'<pre style="white-space:pre-wrap;font-family:inherit;font-size:11pt;border:none;background:none;padding:0;">{html_module.escape(Path(record.path).read_text(encoding="utf-8", errors="replace"))}</pre>'
        elif ext in {"md", "markdown"}:
            body = MarkdownIt("commonmark", {"html": True}).enable("table").render(
                Path(record.path).read_text(encoding="utf-8", errors="replace")
            )
        elif ext in {"html", "htm"}:
            body = Path(record.path).read_text(encoding="utf-8", errors="replace")
        else:
            raise unprocessable(
                f"Le format .{ext} n'est pas pris en charge. Convertissez d'abord le fichier en .docx.",
                "unsupported_format",
            )
        name = f"{base_name(record.name)}.pdf"
        target = str(Path(ctx.work_dir) / name)
        _print_document(body, target, settings)
        outputs.append(ToolOutput(target, name))
    if len(outputs) == 1:
        return ToolResult(outputs)
    zip_path = Path(ctx.work_dir) / f"{base}.zip"
    with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_DEFLATED) as archive:
        for output in outputs:
            archive.write(output.path, output.name)
    return ToolResult([ToolOutput(str(zip_path), zip_path.name)], summary=f"{len(outputs)} PDF générés")


def excel_to_pdf_handler(ctx: ToolContext) -> ToolResult:
    settings = _settings(ctx)
    base = base_name(ctx.files[0].name)
    all_sheets = bool(ctx.options.get("allSheets", True))
    grid = bool(ctx.options.get("grid", True))
    outputs: list[ToolOutput] = []
    for record in ctx.files:
        body = _xlsx_html(record.path, record.ext, all_sheets, grid)
        name = f"{base_name(record.name)}.pdf"
        target = str(Path(ctx.work_dir) / name)
        _print_document(body, target, settings)
        outputs.append(ToolOutput(target, name))
    if len(outputs) == 1:
        return ToolResult(outputs)
    zip_path = Path(ctx.work_dir) / f"{base}.zip"
    with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_DEFLATED) as archive:
        for output in outputs:
            archive.write(output.path, output.name)
    return ToolResult([ToolOutput(str(zip_path), zip_path.name)], summary=f"{len(outputs)} PDF générés")


def ppt_to_pdf_handler(ctx: ToolContext) -> ToolResult:
    base = base_name(ctx.files[0].name)
    outputs: list[ToolOutput] = []
    for record in ctx.files:
        body, css = _pptx_html(record.path)
        name = f"{base_name(record.name)}.pdf"
        target = str(Path(ctx.work_dir) / name)
        html_to_pdf(wrap_document(body, f"<style>{css}{DOCUMENT_CSS}</style>"), target)
        outputs.append(ToolOutput(target, name))
    if len(outputs) == 1:
        return ToolResult(outputs)
    zip_path = Path(ctx.work_dir) / f"{base}.zip"
    with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_DEFLATED) as archive:
        for output in outputs:
            archive.write(output.path, output.name)
    return ToolResult([ToolOutput(str(zip_path), zip_path.name)], summary=f"{len(outputs)} PDF générés")


def markdown_to_pdf_handler(ctx: ToolContext) -> ToolResult:
    settings = _settings(ctx)
    record = ctx.files[0]
    source = Path(record.path).read_text(encoding="utf-8", errors="replace")
    markdown = MarkdownIt("commonmark", {"html": True}).enable("table")
    body = markdown.render(source)
    toc = ""
    if bool(ctx.options.get("toc", True)):
        headings: list[tuple[int, str]] = []
        for line in source.splitlines():
            match = __import__("re").match(r"^(#{1,3})\s+(.+)$", line)
            if match:
                headings.append((len(match.group(1)), match.group(2).strip()))
        if len(headings) > 2:
            toc = '<div style="margin-bottom:18pt;padding:10pt 14pt;background:#faf8fb;border:1px solid #ece7f1;border-radius:8px;">'
            toc += '<div style="font-weight:700;font-size:11pt;margin-bottom:6pt;">Sommaire</div>'
            for level, text in headings:
                toc += (
                    f'<div style="font-size:{10.5 - level * 0.5}pt;margin-left:{(level - 1) * 12}px;color:#4c4957;">'
                    f"{html_module.escape(text)}</div>"
                )
            toc += "</div>"
    body = f"<h1>{html_module.escape(base_name(record.name))}</h1>{toc}{body}"
    name = f"{base_name(record.name)}.pdf"
    target = str(Path(ctx.work_dir) / name)
    _print_document(body, target, settings)
    return ToolResult([ToolOutput(target, name)], summary="Markdown mis en page en PDF")


def html_to_pdf_handler(ctx: ToolContext) -> ToolResult:
    settings = _settings(ctx)
    record = ctx.files[0] if ctx.files else None
    base = base_name(record.name) if record else "page-web"
    target = str(Path(ctx.work_dir) / f"{base}.pdf")
    if record:
        html = Path(record.path).read_text(encoding="utf-8", errors="replace")
        _print_document(html, target, settings)
    elif str(ctx.options.get("source") or "url") == "url":
        url = str(ctx.options.get("url") or "").strip()
        if not url:
            raise bad_request("Indiquez l'adresse de la page à convertir.", "missing_url")
        url_to_pdf(assert_public_url(url), target)
    else:
        html = str(ctx.options.get("html") or "")
        if not html.strip():
            raise bad_request("Collez du code HTML à convertir.", "missing_html")
        _print_document(html, target, settings)
    return ToolResult([ToolOutput(target, Path(target).name)], summary="Page imprimée en PDF")
