from __future__ import annotations

import re
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from PIL import Image
from pypdf import PdfReader

from .errors import unprocessable

BOLD_RE = re.compile(r"bold|black|heavy|semibold|demi|extrabold|ultra", re.I)
ITALIC_RE = re.compile(r"italic|oblique", re.I)


@dataclass
class Run:
    text: str
    x: float
    top: float
    baseline: float
    width: float
    size: float
    bold: bool = False
    italic: bool = False


@dataclass
class Line:
    top: float
    bottom: float
    left: float
    right: float
    size: float
    runs: list[Run]
    text: str
    bold: bool
    italic: bool

    @property
    def baseline(self) -> float:
        return self.runs[0].baseline if self.runs else self.top


@dataclass
class ImageBox:
    x: float
    top: float
    width: float
    height: float
    path: str


@dataclass
class PageLayout:
    index: int
    width: float
    height: float
    lines: list[Line] = field(default_factory=list)
    images: list[ImageBox] = field(default_factory=list)


@dataclass
class Paragraph:
    lines: list[Line]
    text: str
    size: float
    bold: bool
    top: float
    bottom: float
    left: float
    is_heading: bool
    heading_level: int


@dataclass
class TableBlock:
    rows: list[list[str]]
    columns: list[float]
    size: float


@dataclass
class Block:
    kind: str  # paragraph | table
    top: float
    paragraph: Paragraph | None = None
    table: TableBlock | None = None


def _normalise(text: str) -> str:
    return re.sub(r"\s+", " ", text).strip()


def _build_lines(words: list[dict[str, Any]], page_width: float) -> list[Line]:
    if not words:
        return []
    ordered = sorted(words, key=lambda word: (float(word["top"]), float(word["x0"])))
    groups: list[list[dict[str, Any]]] = []
    for word in ordered:
        if groups:
            reference = groups[-1][-1]
            tolerance = max(1.6, max(float(reference.get("size", 10)), float(word.get("size", 10))) * 0.42)
            if abs(float(word["top"]) - float(reference["top"])) <= tolerance:
                groups[-1].append(word)
                continue
        groups.append([word])

    lines: list[Line] = []
    for group in groups:
        items = sorted(group, key=lambda word: float(word["x0"]))
        runs: list[Run] = []
        for word in items:
            text = str(word.get("text", ""))
            if not text:
                continue
            size = float(word.get("size") or word.get("height") or 10)
            font = str(word.get("fontname") or "")
            run = Run(
                text=text,
                x=float(word["x0"]),
                top=float(word["top"]),
                baseline=float(word.get("bottom", word["top"])),
                width=float(word.get("width") or (float(word["x1"]) - float(word["x0"]))),
                size=size,
                bold=bool(BOLD_RE.search(font)),
                italic=bool(ITALIC_RE.search(font)),
            )
            if runs:
                previous = runs[-1]
                gap = run.x - (previous.x + previous.width)
                if (
                    gap <= max(0.8, size * 0.18)
                    and abs(previous.size - run.size) < 0.5
                    and previous.bold == run.bold
                    and previous.italic == run.italic
                ):
                    previous.text = f"{previous.text} {run.text}" if gap > size * 0.12 else previous.text + run.text
                    previous.width = run.x + run.width - previous.x
                    previous.top = min(previous.top, run.top)
                    previous.baseline = max(previous.baseline, run.baseline)
                    continue
            runs.append(run)

        text_parts: list[str] = []
        cursor: float | None = None
        for run in runs:
            if cursor is not None and run.x - cursor > max(0.8, run.size * 0.16):
                text_parts.append(" ")
            text_parts.append(run.text)
            cursor = run.x + run.width
        text = _normalise("".join(text_parts))
        if not text:
            continue
        lines.append(
            Line(
                top=min(run.top for run in runs),
                bottom=max(run.top + run.size for run in runs),
                left=runs[0].x,
                right=max(run.x + run.width for run in runs),
                size=max(run.size for run in runs),
                runs=runs,
                text=text,
                bold=any(run.bold for run in runs),
                italic=all(run.italic for run in runs),
            )
        )
    return sorted(lines, key=lambda line: line.top)


def _drop_page_numbers(lines: list[Line], page_height: float) -> list[Line]:
    kept: list[Line] = []
    for line in lines:
        in_margin = line.top < page_height * 0.07 or line.bottom > page_height * 0.93
        if in_margin and line.size <= 10.5 and re.fullmatch(
            r"(page\s*)?\d+(\s*(/|sur|of)\s*\d+)?", line.text.strip(), re.I
        ):
            continue
        kept.append(line)
    return kept


def _extract_images(
    pdf_path: str,
    page_index: int,
    boxes: list[dict[str, Any]],
    image_dir: Path,
    reader: PdfReader | None,
) -> list[ImageBox]:
    if not boxes or reader is None:
        return []
    try:
        page_images = list(reader.pages[page_index].images)
    except Exception:
        page_images = []
    image_dir.mkdir(parents=True, exist_ok=True)
    extracted: list[ImageBox] = []
    for index, box in enumerate(boxes):
        source = page_images[index] if index < len(page_images) else None
        if source is None:
            continue
        target = image_dir / f"page-{page_index + 1}-img-{index + 1}.png"
        try:
            image = source.image
            if image.mode not in ("RGB", "RGBA"):
                image = image.convert("RGBA" if "A" in image.getbands() else "RGB")
            image.save(target, "PNG")
        except Exception:
            try:
                Image.open(__import__("io").BytesIO(source.data)).save(target, "PNG")
            except Exception:
                continue
        extracted.append(
            ImageBox(
                x=float(box.get("x0", 0)),
                top=float(box.get("top", 0)),
                width=float(box.get("width", 0)),
                height=float(box.get("height", 0)),
                path=str(target),
            )
        )
    return extracted


def analyze(
    pdf_path: str,
    work_dir: str | Path,
    *,
    include_images: bool = True,
    drop_page_numbers: bool = True,
) -> list[PageLayout]:
    import pdfplumber

    reader: PdfReader | None = None
    if include_images:
        try:
            reader = PdfReader(pdf_path, strict=False)
        except Exception:
            reader = None

    pages: list[PageLayout] = []
    try:
        with pdfplumber.open(pdf_path) as pdf:
            for index, page in enumerate(pdf.pages):
                words = page.extract_words(
                    extra_attrs=["fontname", "size", "non_stroking_color"],
                    keep_blank_chars=False,
                    use_text_flow=False,
                )
                lines = _build_lines(words, float(page.width))
                if drop_page_numbers:
                    lines = _drop_page_numbers(lines, float(page.height))
                images = (
                    _extract_images(
                        pdf_path,
                        index,
                        page.images,
                        Path(work_dir) / "layout-images",
                        reader,
                    )
                    if include_images
                    else []
                )
                pages.append(
                    PageLayout(
                        index=index,
                        width=float(page.width),
                        height=float(page.height),
                        lines=lines,
                        images=images,
                    )
                )
    except Exception as error:
        raise unprocessable(
            f"Le texte de ce PDF n'a pas pu être analysé : {error}", "text_extraction_failed"
        ) from error
    return pages


def body_size(pages: list[PageLayout]) -> float:
    histogram: dict[float, int] = {}
    for page in pages:
        for line in page.lines:
            key = round(line.size * 2) / 2
            histogram[key] = histogram.get(key, 0) + max(1, len(line.text))
    if not histogram:
        return 11.0
    return max(histogram.items(), key=lambda item: item[1])[0]


def heading_level(size: float, body: float) -> int:
    ratio = size / body if body else 1
    if ratio >= 1.75:
        return 1
    if ratio >= 1.4:
        return 2
    if ratio >= 1.16:
        return 3
    return 0


def line_cells(line: Line, page_width: float) -> list[str]:
    if len(line.runs) < 2:
        return [line.text]
    threshold = max(page_width * 0.035, line.size * 1.8)
    cells: list[str] = []
    current = ""
    cursor: float | None = None
    for run in line.runs:
        if cursor is not None and run.x - cursor > threshold:
            cells.append(_normalise(current))
            current = ""
        elif cursor is not None and current and not current.endswith(" "):
            current += " "
        current += run.text
        cursor = run.x + run.width
    if current.strip():
        cells.append(_normalise(current))
    return cells or [line.text]


def _is_table_row(line: Line, page_width: float) -> bool:
    cells = line_cells(line, page_width)
    return len(cells) >= 2 and len([cell for cell in cells if cell]) >= 2


def build_blocks(page: PageLayout, body: float) -> list[Block]:
    blocks: list[Block] = []
    paragraphs: list[Paragraph] = []
    table_rows: list[Line] = []

    def flush_table() -> None:
        if not table_rows:
            return
        rows = [line_cells(line, page.width) for line in table_rows]
        width = max(len(row) for row in rows)
        normalised = [row + [""] * (width - len(row)) for row in rows]
        blocks.append(
            Block(
                kind="table",
                top=table_rows[0].top,
                table=TableBlock(
                    rows=normalised,
                    columns=[run.x for run in table_rows[0].runs],
                    size=table_rows[0].size,
                ),
            )
        )
        table_rows.clear()

    def flush_paragraphs() -> None:
        while paragraphs:
            paragraph = paragraphs.pop(0)
            blocks.append(Block(kind="paragraph", top=paragraph.top, paragraph=paragraph))

    for line in page.lines:
        if _is_table_row(line, page.width) and len(line.text) < page.width * 1.2:
            flush_paragraphs()
            table_rows.append(line)
            continue
        if table_rows:
            flush_table()

        level = heading_level(line.size, body)
        is_heading = level > 0 and len(line.text) < 160
        previous = paragraphs[-1] if paragraphs else None
        if (
            not is_heading
            and previous is not None
            and not previous.is_heading
            and abs(previous.size - line.size) < max(0.8, body * 0.08)
            and line.top - previous.bottom < line.size * 1.35
            and abs(line.left - previous.left) < line.size * 1.5
        ):
            previous.lines.append(line)
            previous.text = _join_text(previous.text, line.text)
            previous.bottom = line.bottom
            continue
        paragraphs.append(
            Paragraph(
                lines=[line],
                text=line.text,
                size=line.size,
                bold=line.bold or is_heading,
                top=line.top,
                bottom=line.bottom,
                left=line.left,
                is_heading=is_heading,
                heading_level=level,
            )
        )

    if table_rows:
        flush_table()
    flush_paragraphs()
    blocks.sort(key=lambda block: block.top)
    return blocks


def _join_text(left: str, right: str) -> str:
    if not left:
        return right
    if not right:
        return left
    if left.endswith(("-", "–", "—")):
        return left + right
    return f"{left} {right}"
