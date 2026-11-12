from __future__ import annotations

import re
import subprocess
from pathlib import Path
from typing import Any

from .caps import get_caps, poppler_tool
from .errors import unprocessable


def run(command: list[str], *, timeout: float = 600, cwd: str | None = None) -> str:
    result = subprocess.run(
        command,
        capture_output=True,
        text=True,
        timeout=timeout,
        cwd=cwd,
        check=False,
    )
    if result.returncode != 0:
        detail = (result.stderr or result.stdout or "").strip().splitlines()[:6]
        raise unprocessable(
            f"{Path(command[0]).name} a échoué" + (f" : {' '.join(detail)}" if detail else ""),
            "render_failed",
        )
    return result.stdout


def read_pdf_info(path: str) -> dict[str, Any]:
    tool = poppler_tool("pdfinfo")
    result = subprocess.run(
        [tool, path], capture_output=True, text=True, timeout=120, check=False
    )
    text = (result.stdout or "") + "\n" + (result.stderr or "")
    pages = int(match.group(1)) if (match := re.search(r"^Pages:\s+(\d+)", text, re.M)) else 0
    version = match.group(1) if (match := re.search(r"^PDF version:\s+([\d.]+)", text, re.M)) else None
    title = match.group(1).strip() if (match := re.search(r"^Title:\s+(.*)$", text, re.M)) else None
    author = match.group(1).strip() if (match := re.search(r"^Author:\s+(.*)$", text, re.M)) else None
    encrypted = bool(re.search(r"^Encrypted:\s+yes", text, re.M | re.I))
    sizes: list[dict[str, Any]] = []
    for match in re.finditer(
        r"^Page\s+(\d+)\s+size:\s+([\d.]+)\s+x\s+([\d.]+)\s+pts(?:\s+\(rotated\s+(\d+)\s+degrees\))?",
        text,
        re.M,
    ):
        sizes.append(
            {
                "width": float(match.group(2)),
                "height": float(match.group(3)),
                "rotation": int(match.group(4) or 0),
            }
        )
    return {
        "pages": pages,
        "encrypted": encrypted,
        "title": title or None,
        "author": author or None,
        "page_sizes": sizes,
        "pdf_version": version,
    }


def pdf_page_count(path: str) -> int:
    try:
        return read_pdf_info(path)["pages"] or 1
    except Exception:
        from pypdf import PdfReader

        return len(PdfReader(path, strict=False).pages)


def _file_page(path: Path) -> int:
    match = re.search(r"-(\d+)\.(?:jpe?g|png)$", path.name, re.I)
    return int(match.group(1)) if match else 0


def _groups(pages: list[int]) -> list[tuple[int, int]]:
    if not pages:
        return []
    ordered = sorted(set(pages))
    groups: list[tuple[int, int]] = []
    start = previous = ordered[0]
    for page in ordered[1:]:
        if page == previous + 1:
            previous = page
            continue
        groups.append((start, previous))
        start = previous = page
    groups.append((start, previous))
    return groups


def render_pages(
    pdf_path: str,
    output_dir: str | Path,
    *,
    dpi: float = 150,
    fmt: str = "jpeg",
    quality: int = 90,
    transparent: bool = False,
    grayscale: bool = False,
    pages: list[int] | None = None,
    scale_to: int | None = None,
) -> list[dict[str, Any]]:
    directory = Path(output_dir)
    directory.mkdir(parents=True, exist_ok=True)
    tool = poppler_tool("pdftoppm")
    total = pdf_page_count(pdf_path)
    groups = _groups(pages or []) or [(1, max(1, total))]
    rendered: list[dict[str, Any]] = []

    for first, last in groups:
        prefix = directory / f"page-{first}-{last}"
        args = [tool]
        if fmt == "jpeg":
            args += ["-jpeg", "-jpegopt", f"quality={int(quality)},progressive=y,optimize=y"]
        else:
            args += ["-png"]
            if transparent:
                args.append("-transp")
        if grayscale:
            args.append("-gray")
        if scale_to:
            args += ["-scale-to", str(int(scale_to))]
        else:
            args += ["-r", str(max(10, int(dpi)))]
        args += ["-f", str(first), "-l", str(last), pdf_path, str(prefix)]
        run(args, timeout=900)
        for file in directory.iterdir():
            if file.name.startswith(prefix.name + "-") and file.suffix.lower() in {".jpg", ".jpeg", ".png"}:
                rendered.append({"page": _file_page(file), "path": str(file)})

    rendered.sort(key=lambda item: item["page"])
    return rendered


def render_thumbnail(pdf_path: str, output_dir: str | Path, page: int, width: int) -> str:
    rendered = render_pages(
        pdf_path,
        output_dir,
        dpi=72,
        fmt="jpeg",
        quality=82,
        pages=[page],
        scale_to=width,
    )
    if not rendered:
        raise unprocessable("Page introuvable dans ce PDF.", "page_not_found")
    return rendered[0]["path"]


def pdf_to_text(pdf_path: str, target: str, *, layout: bool = True) -> None:
    tool = poppler_tool("pdftotext")
    args = [tool, "-enc", "UTF-8"]
    if not layout:
        args.append("-raw")
    else:
        args.append("-layout")
    args += [pdf_path, target]
    run(args, timeout=600)


def pdf_unite(paths: list[str], target: str) -> None:
    tool = poppler_tool("pdfunite")
    run([tool, *paths, target], timeout=600)


def caps_summary() -> dict[str, Any]:
    return get_caps()
