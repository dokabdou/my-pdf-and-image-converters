from __future__ import annotations

import subprocess
import zipfile
from pathlib import Path

from pypdf import PdfReader, PdfWriter

from .caps import get_caps
from .errors import bad_request
from .pdf_ops import base_name
from .render import render_pages
from .tool_types import ToolContext, ToolOutput, ToolResult


def ocr(ctx: ToolContext) -> ToolResult:
    caps = get_caps()
    tesseract = caps["tesseract"].get("path")
    if not tesseract:
        raise bad_request(
            "Tesseract OCR n'est pas installé. Installez-le avec « apt install tesseract-ocr tesseract-ocr-fra » puis relancez l'API.",
            "tesseract_missing",
        )
    language = "+".join(
        code
        for code in str(ctx.options.get("lang") or "fra+eng").replace(",", "+").replace(" ", "+").split("+")
        if len(code) == 3 and code.isalpha()
    ) or "eng"
    output = str(ctx.options.get("output") or "pdf")
    record = ctx.files[0]
    base = base_name(record.name)
    directory = Path(ctx.work_dir) / "ocr"
    directory.mkdir(parents=True, exist_ok=True)

    sources: list[tuple[int, str]] = []
    if record.kind == "pdf":
        rendered = render_pages(record.path, directory / "pages", dpi=300, fmt="png")
        sources = [(item["page"], item["path"]) for item in rendered]
    else:
        sources = [(1, record.path)]
    if not sources:
        raise bad_request("Aucune page à analyser.", "empty_input")

    page_pdfs: list[str] = []
    texts: list[str] = []
    for index, (page, source) in enumerate(sources):
        stem = directory / f"ocr-{page}"
        result = subprocess.run(
            [tesseract, source, str(stem), "-l", language, "--psm", "3", "pdf", "txt"],
            capture_output=True,
            text=True,
            timeout=600,
            check=False,
        )
        if result.returncode != 0:
            raise bad_request(
                f"Tesseract a échoué : {(result.stderr or result.stdout or '').strip()[:300]}",
                "ocr_failed",
            )
        page_pdfs.append(str(stem) + ".pdf")
        text_file = Path(str(stem) + ".txt")
        texts.append(text_file.read_text(encoding="utf-8", errors="replace") if text_file.exists() else "")
        ctx.progress(0.1 + 0.8 * (index + 1) / len(sources), "recognising")

    text_path = Path(ctx.work_dir) / f"{base}.txt"
    text_path.write_text(
        "\n\n".join(f"--- Page {index + 1} ---\n{text.strip()}" for index, text in enumerate(texts))
        or "(aucun texte reconnu)",
        encoding="utf-8",
    )

    pdf_path: Path | None = None
    if output != "text":
        writer = PdfWriter()
        for page_pdf in page_pdfs:
            writer.append(PdfReader(page_pdf, strict=False))
        try:
            writer.add_metadata({"/Producer": "Dok-uments", "/Creator": "Dok-uments"})
            writer._root_object.pop("/Metadata", None)
        except Exception:
            pass
        pdf_path = Path(ctx.work_dir) / f"{base}-ocr.pdf"
        with open(pdf_path, "wb") as handle:
            writer.write(handle)

    summary = f"{len(sources)} page(s) analysée(s) en {language}"
    if output == "text":
        return ToolResult([ToolOutput(str(text_path), text_path.name)], summary=summary)
    if output == "pdf" and pdf_path:
        return ToolResult([ToolOutput(str(pdf_path), pdf_path.name)], summary=summary)
    zip_path = Path(ctx.work_dir) / f"{base}-ocr.zip"
    with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_DEFLATED) as archive:
        if pdf_path:
            archive.write(pdf_path, pdf_path.name)
        archive.write(text_path, text_path.name)
    return ToolResult([ToolOutput(str(zip_path), zip_path.name)], summary=summary)
