from __future__ import annotations

import base64
import html
import shutil
import zipfile
from pathlib import Path
from typing import Any

from docx import Document
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.shared import Inches, Pt
from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter
from pptx import Presentation
from pptx.util import Inches as PptxInches
from PIL import Image

from .errors import unprocessable
from .layout import Line, PageLayout, analyze, body_size, build_blocks, line_cells
from .pdf_ops import base_name, ensure_unlocked, page_size, visual_size
from .ranges import parse_ranges
from .render import pdf_page_count, pdf_to_text, read_pdf_info, render_pages
from .tool_types import ToolContext, ToolOutput, ToolResult


def _pdf_pages(ctx: ToolContext) -> tuple[Any, PageLayouts]:
    file = ctx.files[0]
    ensure_unlocked(file.path, file.name)
    pages = analyze(
        file.path, ctx.work_dir, include_images=True, drop_page_numbers=True
    )
    body = body_size(pages)
    return file, {"pages": pages, "body": body}


class PageLayouts(dict):
    pass


def _ensure_text(pages: list[PageLayout], has_images: bool) -> None:
    length = sum(len(line.text) for page in pages for line in page.lines)
    if length < 5 and not (has_images and any(page.images for page in pages)):
        raise unprocessable(
            "Aucun texte sélectionnable n'a été détecté. Ce PDF semble être un scan : utilisez l'outil OCR.",
            "no_text_layer",
        )


def make_pdf_to_images(fmt: str | None = None):
    def handler(ctx: ToolContext) -> ToolResult:
        record = ctx.files[0]
        ensure_unlocked(record.path, record.name)
        output_format = fmt or str(ctx.options.get("format") or "jpg")
        dpi = float(ctx.options.get("dpi") or 150)
        quality = int(float(ctx.options.get("quality") or 90))
        total = pdf_page_count(record.path)
        raw_pages = str(ctx.options.get("ranges") or "").strip()
        pages = parse_ranges(raw_pages, total, unique=True) if raw_pages else None
        rendered = render_pages(
            record.path,
            Path(ctx.work_dir) / "render",
            dpi=dpi,
            fmt="png" if output_format == "png" else "jpeg",
            quality=quality,
            transparent=output_format == "png" and bool(ctx.options.get("transparent")),
            pages=pages,
        )
        if not rendered:
            raise unprocessable("Aucune page n'a pu être rendue.", "render_failed")
        images: list[dict[str, Any]] = []
        if output_format == "webp":
            for item in rendered:
                target = Path(ctx.work_dir) / f"webp-{item['page']}.webp"
                with Image.open(item["path"]) as image:
                    image.save(target, "WEBP", quality=quality)
                images.append({"page": item["page"], "path": str(target)})
        else:
            images = rendered
        extension = {"jpg": "jpg", "png": "png", "webp": "webp"}[output_format]
        pad = len(str(max(item["page"] for item in images)))
        outputs: list[ToolOutput] = []
        for item in images:
            name = f"{base_name(record.name)}-page-{str(item['page']).zfill(pad)}.{extension}"
            target = Path(ctx.work_dir) / name
            shutil.copyfile(item["path"], target)
            outputs.append(ToolOutput(str(target), name))
        ctx.progress(1.0, "done")
        if len(outputs) == 1:
            return ToolResult(outputs, summary=f"1 page exportée en {output_format.upper()}")
        return ToolResult(
            outputs,
            zip_name=f"{base_name(record.name)}-{output_format}.zip",
            summary=f"{len(outputs)} page(s) exportées en {output_format.upper()} ({int(dpi)} dpi)",
        )

    return handler


def pdf_to_text_tool(ctx: ToolContext) -> ToolResult:
    record = ctx.files[0]
    ensure_unlocked(record.path, record.name)
    target = Path(ctx.work_dir) / f"{base_name(record.name)}.txt"
    pdf_to_text(record.path, str(target), layout=str(ctx.options.get("layout") or "preserve") != "raw")
    ctx.progress(1.0, "done")
    return ToolResult([ToolOutput(str(target), target.name)])


def _docx_paragraph(document: Document, text: str, size: float, bold: bool, heading: bool) -> Any:
    paragraph = document.add_paragraph()
    run = paragraph.add_run(text)
    run.font.name = "Calibri"
    run.font.size = Pt(size)
    run.bold = bold
    paragraph.paragraph_format.space_after = Pt(8 if heading else 4)
    if heading:
        paragraph.paragraph_format.space_before = Pt(10)
    return paragraph


def _docx_table(document: Document, rows: list[list[str]], size: float) -> Any:
    table = document.add_table(rows=len(rows), cols=max(len(row) for row in rows))
    table.style = "Table Grid"
    for row_index, row in enumerate(rows):
        for column, cell in enumerate(row):
            target = table.cell(row_index, column)
            target.text = ""
            paragraph = target.paragraphs[0]
            run = paragraph.add_run(str(cell))
            run.font.name = "Calibri"
            run.font.size = Pt(size)
            run.bold = row_index == 0
    return table


def _add_docx_image(document: Document, path: str, width_pt: float) -> None:
    try:
        width = min(468.0, max(24.0, width_pt))
        document.add_picture(path, width=Inches(width / 72))
        document.paragraphs[-1].alignment = WD_ALIGN_PARAGRAPH.CENTER
    except Exception:
        pass


def pdf_to_docx_tool(ctx: ToolContext) -> ToolResult:
    record, analysed = _pdf_pages(ctx)
    pages: list[PageLayout] = analysed["pages"]
    body: float = analysed["body"]
    include_images = bool(ctx.options.get("images", True))
    page_breaks = bool(ctx.options.get("pageBreaks", True))
    _ensure_text(pages, include_images)

    document = Document()
    section = document.sections[0]
    section.page_width = Inches(8.267)
    section.page_height = Inches(11.692)
    section.top_margin = Inches(0.787)
    section.bottom_margin = Inches(0.787)
    section.left_margin = Inches(0.787)
    section.right_margin = Inches(0.787)
    normal = document.styles["Normal"]
    normal.font.name = "Calibri"
    normal.font.size = Pt(11)

    for page_index, page in enumerate(pages):
        if page_breaks and page_index > 0:
            document.add_page_break()
        items: list[tuple[float, str, Any]] = []
        for block in build_blocks(page, body):
            if block.kind == "table" and block.table:
                items.append((block.top, "table", block.table))
            elif block.paragraph:
                items.append((block.top, "paragraph", block.paragraph))
        if include_images:
            for image in page.images:
                items.append((image.top, "image", image))
        items.sort(key=lambda item: item[0])
        for _, kind, value in items:
            if kind == "paragraph":
                _docx_paragraph(
                    document,
                    value.text,
                    value.size,
                    value.bold,
                    value.is_heading,
                )
            elif kind == "table":
                _docx_table(document, value.rows, value.size)
                document.add_paragraph()
            else:
                _add_docx_image(document, value.path, value.width)
        ctx.progress(0.15 + 0.75 * (page_index + 1) / len(pages), "converting")

    target = Path(ctx.work_dir) / f"{base_name(record.name)}.docx"
    document.save(target)
    return ToolResult(
        [ToolOutput(str(target), target.name)],
        summary=f"{len(pages)} page(s) converties en Word",
    )


def _column_anchors(page: PageLayout) -> list[float]:
    xs = sorted(run.x for line in page.lines for run in line.runs)
    if not xs:
        return [0.0]
    tolerance = max(9.0, page.width * 0.02)
    anchors: list[float] = []
    total = xs[0]
    count = 1
    for previous, current in zip(xs, xs[1:]):
        if current - previous <= tolerance:
            total += current
            count += 1
        else:
            anchors.append(total / count)
            total = current
            count = 1
    anchors.append(total / count)
    return anchors


def _assign_columns(line: Line, anchors: list[float], tolerance: float) -> list[str]:
    cells = [""] * len(anchors)
    for run in line.runs:
        best = min(range(len(anchors)), key=lambda index: abs(anchors[index] - run.x)) if anchors else 0
        if anchors and abs(anchors[best] - run.x) > tolerance:
            best = len(anchors) - 1
        cells[best] = f"{cells[best]} {run.text}".strip()
    return cells


def pdf_to_xlsx_tool(ctx: ToolContext) -> ToolResult:
    record, analysed = _pdf_pages(ctx)
    pages: list[PageLayout] = analysed["pages"]
    body: float = analysed["body"]
    sheet_per_page = bool(ctx.options.get("sheetPerPage", True))
    style_headers = bool(ctx.options.get("headers", True))

    workbook = Workbook()
    if not sheet_per_page:
        sheet = workbook.active
        sheet.title = "PDF"
    else:
        sheet = None
    row_cursor = 0

    def write_page(page: PageLayout, worksheet: Any, start_row: int) -> int:
        rows: list[list[str]] = []
        for block in build_blocks(page, body):
            if block.kind == "table" and block.table:
                rows.extend(block.table.rows)
                continue
            if block.paragraph:
                line = block.paragraph.lines[0]
                anchors = _column_anchors(page)
                cells = _assign_columns(line, anchors, max(12.0, page.width * 0.03))
                if not any(cells):
                    cells = [block.paragraph.text]
                rows.append(cells)
        for offset, row in enumerate(rows):
            for column, value in enumerate(row, start=1):
                if value:
                    worksheet.cell(row=start_row + offset + 1, column=column, value=value)
        return start_row + len(rows)

    for index, page in enumerate(pages):
        if sheet_per_page:
            sheet = workbook.create_sheet(f"Page {index + 1}")
            last_row = write_page(page, sheet, 0)
            _style_xlsx(sheet, style_headers, last_row)
        else:
            row_cursor = write_page(page, sheet, row_cursor) + 1
        ctx.progress(0.15 + 0.75 * (index + 1) / len(pages), "converting")
    if not sheet_per_page:
        _style_xlsx(sheet, style_headers, row_cursor)
    if sheet_per_page and len(workbook.worksheets) > 1:
        workbook.remove(workbook.worksheets[0])

    target = Path(ctx.work_dir) / f"{base_name(record.name)}.xlsx"
    workbook.save(target)
    return ToolResult(
        [ToolOutput(str(target), target.name)],
        summary=f"{len(pages)} page(s) exportées en Excel",
    )


def _style_xlsx(sheet: Any, style_headers: bool, last_row: int) -> None:
    widths: dict[int, int] = {}
    for row in sheet.iter_rows(min_row=1, max_row=max(1, last_row)):
        for cell in row:
            if cell.value is not None:
                widths[cell.column] = max(widths.get(cell.column, 10), len(str(cell.value)) + 2)
    for column, width in widths.items():
        sheet.column_dimensions[get_column_letter(column)].width = min(60, max(10, width))
    if style_headers:
        for cell in sheet[1]:
            cell.font = Font(bold=True, color="FF221F2A")
            cell.fill = PatternFill("solid", fgColor="FFF3F1F6")
            cell.alignment = Alignment(vertical="top")
    sheet.freeze_panes = "A2" if style_headers else "A1"


def pdf_to_pptx_tool(ctx: ToolContext) -> ToolResult:
    record = ctx.files[0]
    ensure_unlocked(record.path, record.name)
    quality = str(ctx.options.get("quality") or "high")
    dpi = {"standard": 150, "high": 200, "max": 300}.get(quality, 200)
    info = read_pdf_info(record.path)
    rendered = render_pages(
        record.path,
        Path(ctx.work_dir) / "render",
        dpi=dpi,
        fmt="jpeg",
        quality=88,
    )
    if not rendered:
        raise unprocessable("Aucune page à exporter.", "render_failed")
    first = info["page_sizes"][0] if info["page_sizes"] else {"width": 595.28, "height": 841.89}
    width_in = max(1.0, min(56.0, first["width"] / 72))
    height_in = max(1.0, min(56.0, first["height"] / 72))
    presentation = Presentation()
    presentation.slide_width = PptxInches(width_in)
    presentation.slide_height = PptxInches(height_in)
    presentation.core_properties.author = "Dok-uments"
    presentation.core_properties.title = base_name(record.name)
    blank = presentation.slide_layouts[6]
    for index, item in enumerate(rendered):
        slide = presentation.slides.add_slide(blank)
        slide.shapes.add_picture(item["path"], 0, 0, width=presentation.slide_width, height=presentation.slide_height)
        ctx.progress(0.2 + 0.7 * (index + 1) / len(rendered), "converting")
    target = Path(ctx.work_dir) / f"{base_name(record.name)}.pptx"
    presentation.save(target)
    return ToolResult(
        [ToolOutput(str(target), target.name)],
        summary=f"{len(rendered)} diapositive(s) créée(s)",
    )


def _markdown_escape(text: str) -> str:
    import re

    return re.sub(r"([\\`*_{}\[\]()#+\-.!|>])", r"\\\1", text)


def pdf_to_markdown_tool(ctx: ToolContext) -> ToolResult:
    record, analysed = _pdf_pages(ctx)
    pages: list[PageLayout] = analysed["pages"]
    body: float = analysed["body"]
    page_markers = bool(ctx.options.get("pageMarkers"))
    assets: list[tuple[str, str]] = []
    lines: list[str] = [f"# {_markdown_escape(base_name(record.name))}", ""]

    for page in pages:
        if page_markers:
            lines += [f"<!-- page {page.index + 1} -->", ""]
        items: list[tuple[float, str]] = []
        for block in build_blocks(page, body):
            if block.kind == "table" and block.table:
                table = block.table
                header = "| " + " | ".join(table.rows[0]) + " |"
                divider = "| " + " | ".join("---" for _ in table.rows[0]) + " |"
                body_rows = ["| " + " | ".join(row) + " |" for row in table.rows[1:]]
                items.append((block.top, "\n".join([header, divider, *body_rows])))
            elif block.paragraph:
                paragraph = block.paragraph
                if paragraph.is_heading:
                    text = f"{'#' * max(1, paragraph.heading_level)} {_markdown_escape(paragraph.text)}"
                elif paragraph.text.startswith(("•", "·", "▪", "◦", "‣")):
                    text = f"- {_markdown_escape(paragraph.text[1:].strip())}"
                else:
                    text = _markdown_escape(paragraph.text)
                items.append((block.top, text))
        for index, image in enumerate(sorted(page.images, key=lambda item: item.top)):
            name = f"page-{page.index + 1}-image-{index + 1}.png"
            assets.append((image.path, name))
            items.append((image.top, f"![Illustration]({name})"))
        items.sort(key=lambda item: item[0])
        for _, text in items:
            lines += [text, ""]

    markdown_path = Path(ctx.work_dir) / f"{base_name(record.name)}.md"
    markdown_path.write_text("\n".join(lines), encoding="utf-8")
    if not assets:
        return ToolResult(
            [ToolOutput(str(markdown_path), markdown_path.name)],
            summary=f"{len(pages)} page(s) converties",
        )
    zip_path = Path(ctx.work_dir) / f"{base_name(record.name)}-markdown.zip"
    with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_DEFLATED) as archive:
        archive.write(markdown_path, markdown_path.name)
        for path, name in assets:
            archive.write(path, name)
    return ToolResult(
        [ToolOutput(str(zip_path), zip_path.name)],
        summary=f"{len(pages)} page(s), {len(assets)} image(s)",
    )


def pdf_to_html_tool(ctx: ToolContext) -> ToolResult:
    record, analysed = _pdf_pages(ctx)
    pages: list[PageLayout] = analysed["pages"]
    single_file = bool(ctx.options.get("singleFile", True))
    assets: list[tuple[str, str]] = []
    sections: list[str] = []
    for page in pages:
        pieces: list[str] = []
        for line in page.lines:
            if not line.text.strip():
                continue
            style = (
                f"position:absolute;left:{line.left:.2f}pt;top:{line.top:.2f}pt;"
                f"font-size:{line.size:.2f}pt;line-height:1.15;white-space:pre;"
            )
            if line.bold:
                style += "font-weight:600;"
            if line.italic:
                style += "font-style:italic;"
            pieces.append(f'<span style="{style}">{html.escape(line.text)}</span>')
        for index, image in enumerate(page.images):
            if single_file:
                data = base64.b64encode(Path(image.path).read_bytes()).decode("ascii")
                source = f"data:image/png;base64,{data}"
            else:
                name = f"assets/image-{page.index + 1}-{index + 1}.png"
                assets.append((image.path, name))
                source = name
            pieces.append(
                f'<img src="{source}" alt="Image {index + 1} page {page.index + 1}" '
                f'style="position:absolute;left:{image.x:.2f}pt;top:{image.top:.2f}pt;'
                f'width:{image.width:.2f}pt;height:{image.height:.2f}pt;" />'
            )
        sections.append(
            f'<section class="page" style="width:{page.width:.2f}pt;height:{page.height:.2f}pt;">'
            + "\n".join(pieces)
            + "</section>"
        )
        ctx.progress(0.15 + 0.75 * (page.index + 1) / len(pages), "converting")
    document = f"""<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>{html.escape(base_name(record.name))}</title>
<meta name="generator" content="Dok-uments" />
<style>
  :root {{ color-scheme: light; }}
  body {{ margin: 0; background: #f3f2f5; font-family: "Segoe UI", Arial, Helvetica, sans-serif; }}
  .page {{ position: relative; margin: 24px auto; background: #fff; box-shadow: 0 8px 30px rgba(20,18,30,.12); overflow: hidden; }}
  @media print {{ body {{ background: #fff; }} .page {{ margin: 0; box-shadow: none; page-break-after: always; }} }}
</style>
</head>
<body>
{chr(10).join(sections)}
</body>
</html>"""
    html_path = Path(ctx.work_dir) / f"{base_name(record.name)}.html"
    html_path.write_text(document, encoding="utf-8")
    if single_file or not assets:
        return ToolResult(
            [ToolOutput(str(html_path), html_path.name)],
            summary=f"{len(pages)} page(s) converties",
        )
    zip_path = Path(ctx.work_dir) / f"{base_name(record.name)}-html.zip"
    with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_DEFLATED) as archive:
        archive.write(html_path, html_path.name)
        for path, name in assets:
            archive.write(path, name)
    return ToolResult(
        [ToolOutput(str(zip_path), zip_path.name)],
        summary=f"{len(pages)} page(s), {len(assets)} image(s)",
    )
