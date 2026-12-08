from __future__ import annotations

import io
import shutil
from pathlib import Path
from typing import Any

from PIL import Image, ImageChops
from pypdf import PdfReader, PdfWriter, Transformation
from pypdf.generic import RectangleObject
from reportlab.lib.utils import ImageReader
from reportlab.pdfgen import canvas

from .errors import AppError, bad_request, unprocessable
from .ranges import parse_ranges
from .render import pdf_page_count, pdf_unite, read_pdf_info, render_pages
from .tool_types import ToolContext, ToolOutput, ToolResult


def base_name(name: str) -> str:
    stem = Path(name).stem
    return stem.strip() or "document"


def output_path(work_dir: str, name: str) -> str:
    return str(Path(work_dir) / name)


def _open(path: str, password: str | None = None) -> PdfReader:
    try:
        reader = PdfReader(path, strict=False)
    except Exception as error:
        raise unprocessable(f"Impossible de lire ce PDF : {error}", "pdf_unreadable") from error
    if reader.is_encrypted:
        if not password:
            raise unprocessable(
                "Ce PDF est protégé par un mot de passe. Utilisez « Déverrouiller PDF » pour le déverrouiller.",
                "pdf_password_required",
            )
        try:
            if not reader.decrypt(password):
                raise bad_request("Mot de passe incorrect.", "wrong_password")
        except AppError:
            raise
        except Exception as error:
            raise bad_request("Mot de passe incorrect.", "wrong_password") from error
    return reader


def ensure_unlocked(path: str, display_name: str) -> None:
    info = None
    try:
        info = read_pdf_info(path)
    except Exception:
        pass
    if info and info["encrypted"]:
        raise unprocessable(
            f"« {display_name} » est protégé par un mot de passe. Déverrouillez-le d'abord.",
            "pdf_encrypted",
        )


def page_count(path: str) -> int:
    try:
        return pdf_page_count(path)
    except Exception:
        return len(_open(path).pages)


def page_size(page: Any) -> tuple[float, float, int]:
    box = page.mediabox
    return float(box.width), float(box.height), int(page.rotation or 0)


def visual_size(page: Any) -> tuple[float, float]:
    width, height, rotation = page_size(page)
    if rotation % 180 == 90:
        return height, width
    return width, height


def _writer_for(reader: PdfReader) -> PdfWriter:
    writer = PdfWriter()
    writer.append(reader)
    return writer


def _strip_metadata(writer: PdfWriter) -> None:
    try:
        writer.add_metadata({"/Producer": "Dok-uments", "/Creator": "Dok-uments"})
        writer._root_object.pop("/Metadata", None)
    except Exception:
        pass


def _save(writer: PdfWriter, target: str) -> None:
    Path(target).parent.mkdir(parents=True, exist_ok=True)
    with open(target, "wb") as handle:
        writer.write(handle)


def _copy_page(writer: PdfWriter, reader: PdfReader, index: int, rotate: int = 0) -> Any:
    page = reader.pages[index]
    if rotate:
        page.rotate(int(rotate))
    writer.add_page(page)
    return page


def merge(ctx: ToolContext) -> ToolResult:
    if len(ctx.files) < 2:
        raise bad_request("Sélectionnez au moins deux PDF à fusionner.", "not_enough_files")
    writer = PdfWriter()
    bookmarks = str(ctx.options.get("bookmarks") or "none") == "file"
    total = 0
    for index, record in enumerate(ctx.files):
        ensure_unlocked(record.path, record.name)
        reader = _open(record.path)
        title = base_name(record.name) if bookmarks else None
        writer.append(reader, outline_item=title, import_outline=False)
        total += len(reader.pages)
        ctx.progress((index + 1) / len(ctx.files), "merging")
    _strip_metadata(writer)
    target = output_path(ctx.work_dir, f"{base_name(ctx.files[0].name)}-fusionne.pdf")
    _save(writer, target)
    return ToolResult(
        [ToolOutput(target, Path(target).name)],
        summary=f"{total} pages fusionnées depuis {len(ctx.files)} fichiers",
    )


def split(ctx: ToolContext) -> ToolResult:
    record = ctx.files[0]
    ensure_unlocked(record.path, record.name)
    reader = _open(record.path)
    total = len(reader.pages)
    mode = str(ctx.options.get("mode") or "ranges")
    base = base_name(record.name)
    groups: list[list[int]] = []

    if mode == "ranges":
        raw = str(ctx.options.get("ranges") or "1-")
        tokens = [token.strip() for token in raw.replace(";", ",").split(",") if token.strip()]
        for token in tokens or ["1-"]:
            groups.append(parse_ranges(token, total, unique=True))
    elif mode == "every":
        groups = [[index] for index in range(total)]
    else:
        chunk = max(1, int(ctx.options.get("chunkSize") or 2))
        groups = [list(range(index, min(index + chunk, total))) for index in range(0, total, chunk)]

    outputs: list[ToolOutput] = []
    for index, group in enumerate(groups):
        if not group:
            continue
        writer = PdfWriter()
        for page_index in group:
            writer.add_page(reader.pages[page_index])
        label = f"page-{group[0] + 1}" if len(group) == 1 else f"pages-{group[0] + 1}-{group[-1] + 1}"
        name = f"{base}-{label}.pdf"
        target = output_path(ctx.work_dir, name)
        _save(writer, target)
        outputs.append(ToolOutput(target, name))
        ctx.progress((index + 1) / len(groups), "splitting")
    if not outputs:
        raise bad_request("Aucune page sélectionnée.", "no_pages")
    return ToolResult(outputs, zip_name=f"{base}-divise.zip", summary=f"{len(outputs)} fichier(s) créé(s)")


def organize(ctx: ToolContext) -> ToolResult:
    record = ctx.files[0]
    ensure_unlocked(record.path, record.name)
    reader = _open(record.path)
    total = len(reader.pages)
    pages = ctx.options.get("pages")
    if not isinstance(pages, list) or not pages:
        raise bad_request("Aucune page à conserver.", "no_pages")
    writer = PdfWriter()
    count = 0
    for entry in pages:
        index = int(entry.get("index", entry.get("i", -1)))
        rotation = int(entry.get("rotate", 0)) % 360
        if not (0 <= index < total):
            continue
        _copy_page(writer, reader, index, rotation)
        count += 1
    if count == 0:
        raise bad_request("Aucune page valide.", "no_pages")
    _strip_metadata(writer)
    target = output_path(ctx.work_dir, f"{base_name(record.name)}-organise.pdf")
    _save(writer, target)
    return ToolResult([ToolOutput(target, Path(target).name)], summary=f"{count} page(s) réorganisée(s)")


def extract(ctx: ToolContext) -> ToolResult:
    record = ctx.files[0]
    ensure_unlocked(record.path, record.name)
    reader = _open(record.path)
    total = len(reader.pages)
    pages = parse_ranges(str(ctx.options.get("ranges") or "1"), total)
    separate = bool(ctx.options.get("separate"))
    base = base_name(record.name)
    outputs: list[ToolOutput] = []
    if separate:
        for index in pages:
            writer = PdfWriter()
            writer.add_page(reader.pages[index])
            name = f"{base}-page-{index + 1}.pdf"
            target = output_path(ctx.work_dir, name)
            _save(writer, target)
            outputs.append(ToolOutput(target, name))
        return ToolResult(outputs, zip_name=f"{base}-pages.zip", summary=f"{len(outputs)} page(s) extraite(s)")
    writer = PdfWriter()
    for index in pages:
        writer.add_page(reader.pages[index])
    _strip_metadata(writer)
    target = output_path(ctx.work_dir, f"{base}-extrait.pdf")
    _save(writer, target)
    return ToolResult([ToolOutput(target, Path(target).name)], summary=f"{len(pages)} page(s) extraite(s)")


def rotate(ctx: ToolContext) -> ToolResult:
    record = ctx.files[0]
    ensure_unlocked(record.path, record.name)
    reader = _open(record.path)
    total = len(reader.pages)
    raw_angle = str(ctx.options.get("angle") or "90")
    angle = 180 if raw_angle == "180-all" else int(float(raw_angle or 90))
    selection = str(ctx.options.get("ranges") or "").strip()
    indexes = parse_ranges(selection, total, unique=True) if selection else list(range(total))
    writer = PdfWriter()
    for index, page in enumerate(reader.pages):
        if index in indexes:
            page.rotate(angle)
        writer.add_page(page)
    _strip_metadata(writer)
    target = output_path(ctx.work_dir, f"{base_name(record.name)}-pivote.pdf")
    _save(writer, target)
    return ToolResult([ToolOutput(target, Path(target).name)], summary=f"{len(indexes)} page(s) pivotée(s) de {angle}°")


def _content_box(pdf_path: str, page_number: int, work_dir: str, page_width: float, page_height: float) -> tuple[float, float, float, float] | None:
    directory = Path(work_dir) / f"crop-probe-{page_number}"
    rendered = render_pages(pdf_path, directory, dpi=72, fmt="png", pages=[page_number])
    if not rendered:
        return None
    try:
        with Image.open(rendered[0]["path"]) as image:
            image = image.convert("RGB")
            background = Image.new("RGB", image.size, (255, 255, 255))
            difference = ImageChops.difference(image, background)
            bbox = difference.getbbox()
            if not bbox:
                return None
            left, top, right, bottom = bbox
            scale_x = page_width / image.width
            scale_y = page_height / image.height
            return (
                max(0.0, left * scale_x),
                max(0.0, top * scale_y),
                max(0.0, (image.width - right) * scale_x),
                max(0.0, (image.height - bottom) * scale_y),
            )
    except Exception:
        return None


def crop(ctx: ToolContext) -> ToolResult:
    record = ctx.files[0]
    ensure_unlocked(record.path, record.name)
    reader = _open(record.path)
    mm = 72 / 25.4
    insets = {
        "top": float(ctx.options.get("top") or 0) * mm,
        "right": float(ctx.options.get("right") or 0) * mm,
        "bottom": float(ctx.options.get("bottom") or 0) * mm,
        "left": float(ctx.options.get("left") or 0) * mm,
    }
    auto_trim = bool(ctx.options.get("autoTrim"))
    writer = PdfWriter()
    for index, page in enumerate(reader.pages):
        width, height, _ = page_size(page)
        left = insets["left"]
        top = insets["top"]
        right = insets["right"]
        bottom = insets["bottom"]
        if auto_trim:
            box = _content_box(record.path, index + 1, ctx.work_dir, width, height)
            if box:
                left = max(left, box[0])
                top = max(top, box[1])
                right = max(right, box[2])
                bottom = max(bottom, box[3])
        new_width = width - left - right
        new_height = height - top - bottom
        if new_width > 24 and new_height > 24:
            box = page.mediabox
            page.cropbox = RectangleObject(
                (float(box.left) + left, float(box.bottom) + bottom, float(box.left) + left + new_width, float(box.bottom) + bottom + new_height)
            )
            page.mediabox = RectangleObject(
                (float(box.left) + left, float(box.bottom) + bottom, float(box.left) + left + new_width, float(box.bottom) + bottom + new_height)
            )
        writer.add_page(page)
        ctx.progress((index + 1) / len(reader.pages), "cropping")
    _strip_metadata(writer)
    target = output_path(ctx.work_dir, f"{base_name(record.name)}-rogne.pdf")
    _save(writer, target)
    return ToolResult([ToolOutput(target, Path(target).name)], summary=f"{len(reader.pages)} page(s) rognée(s)")


def nup(ctx: ToolContext) -> ToolResult:
    record = ctx.files[0]
    ensure_unlocked(record.path, record.name)
    reader = _open(record.path)
    total = len(reader.pages)
    per_sheet = int(ctx.options.get("perSheet") or 2)
    paper = str(ctx.options.get("pageSize") or "a4")
    landscape = bool(ctx.options.get("landscape"))
    borders = bool(ctx.options.get("borders"))
    gap = float(ctx.options.get("gap") or 4)
    grids = {2: (2, 1), 4: (2, 2), 6: (2, 3), 9: (3, 3)}
    cols, rows = grids.get(per_sheet, (2, 1))
    papers = {"a4": (595.28, 841.89), "letter": (612.0, 792.0)}
    if paper == "auto":
        sheet_width, sheet_height = visual_size(reader.pages[0])
    else:
        sheet_width, sheet_height = papers.get(paper, papers["a4"])
    if landscape:
        sheet_width, sheet_height = sheet_height, sheet_width

    writer = PdfWriter()
    cell_width = sheet_width / cols
    cell_height = sheet_height / rows
    padding = gap / 2
    for start in range(0, total, per_sheet):
        sheet = writer.add_blank_page(width=sheet_width, height=sheet_height)
        for slot in range(per_sheet):
            index = start + slot
            if index >= total:
                break
            column = slot % cols
            row = slot // cols
            box = {
                "x": column * cell_width + padding,
                "y": sheet_height - (row + 1) * cell_height + padding,
                "w": max(1.0, cell_width - gap),
                "h": max(1.0, cell_height - gap),
            }
            source = reader.pages[index]
            width, height, rotation = page_size(source)
            visual_w, visual_h = (height, width) if rotation % 180 == 90 else (width, height)
            scale = min(box["w"] / visual_w, box["h"] / visual_h)
            draw_w, draw_h = width * scale, height * scale
            offset_x = box["x"] + (box["w"] - visual_w * scale) / 2
            offset_y = box["y"] + (box["h"] - visual_h * scale) / 2
            if rotation % 360 == 90:
                transform = Transformation().rotate(-90).scale(scale).translate(offset_x + draw_h, offset_y)
            elif rotation % 360 == 270:
                transform = Transformation().rotate(90).scale(scale).translate(offset_x, offset_y + draw_w)
            elif rotation % 360 == 180:
                transform = Transformation().rotate(180).scale(scale).translate(offset_x + draw_w, offset_y + draw_h)
            else:
                transform = Transformation().scale(scale).translate(offset_x, offset_y)
            sheet.merge_transformed_page(source, transform, over=True)
            if borders:
                sheet.merge_transformed_page(
                    _border_page(box["w"], box["h"]),
                    Transformation().translate(box["x"], box["y"]),
                )
        ctx.progress((start + per_sheet) / total, "laying-out")
    _strip_metadata(writer)
    target = output_path(ctx.work_dir, f"{base_name(record.name)}-{per_sheet}up.pdf")
    _save(writer, target)
    return ToolResult(
        [ToolOutput(target, Path(target).name)],
        summary=f"{total} pages sur {((total + per_sheet - 1) // per_sheet)} feuille(s)",
    )


def _border_page(width: float, height: float) -> Any:
    buffer = io.BytesIO()
    pdf = canvas.Canvas(buffer, pagesize=(width, height))
    pdf.setStrokeColorRGB(0.79, 0.78, 0.82)
    pdf.setLineWidth(0.5)
    pdf.rect(0, 0, width, height, stroke=1, fill=0)
    pdf.showPage()
    pdf.save()
    buffer.seek(0)
    return PdfReader(buffer).pages[0]


def _raster_rebuild(pdf_path: str, target: str, work_dir: str, dpi: int, quality: int, grayscale: bool = False) -> None:
    info = read_pdf_info(pdf_path)
    pages = info["pages"] or page_count(pdf_path)
    directory = Path(work_dir) / "render"
    rendered = render_pages(
        pdf_path, directory, dpi=dpi, fmt="jpeg", quality=quality, grayscale=grayscale
    )
    if not rendered:
        raise unprocessable("Aucune page n'a pu être rendue.", "render_failed")
    pdf = canvas.Canvas(target, pageCompression=1)
    for index, item in enumerate(rendered):
        source = _open(pdf_path).pages[min(index, pages - 1)]
        width, height = visual_size(source)
        pdf.setPageSize((width, height))
        pdf.drawImage(ImageReader(item["path"]), 0, 0, width=width, height=height)
        pdf.showPage()
    pdf.setTitle("Dok-uments")
    pdf.save()


def _mutool_clean(pdf_path: str, target: str, level: str, quality: int) -> str | None:
    """Lossless/near-lossless cleanup with MuPDF; keeps text selectable."""
    from .caps import find_binary
    from .render import run

    mutool = find_binary("mutool")
    if not mutool:
        return None
    base_args = [mutool, "clean", "-gggg", "-z", "-f", "-i", "-s"]
    advanced: list[str] = []
    if level != "light":
        # Newer MuPDF builds support object streams and font subsetting.
        advanced += ["-Z", "-S"]
    if level == "extreme":
        # Downsample/re-encode only embedded raster images; text stays text.
        jpeg_quality = max(25, min(85, quality))
        advanced += [
            "--color-image-subsample-dpi", "72",
            "--gray-image-subsample-dpi", "72",
            "--color-image-recompress-method", f"jpeg:{jpeg_quality}",
            "--gray-image-recompress-method", f"jpeg:{jpeg_quality}",
        ]
    elif level == "recommended":
        jpeg_quality = max(25, min(95, quality))
        advanced += [
            "--color-image-recompress-method", f"jpeg:{jpeg_quality}",
            "--gray-image-recompress-method", f"jpeg:{jpeg_quality}",
        ]
    source = str(Path(pdf_path).resolve())
    output = str(Path(target).resolve())
    attempts = []
    if advanced:
        attempts.append(base_args + advanced + [source, output])
    attempts.append(base_args + [source, output])
    for args in attempts:
        try:
            run(args, timeout=600)
        except Exception:
            continue
        if Path(target).exists() and _valid_pdf(target) and Path(target).stat().st_size > 800:
            return target
    return None


def _recompress_images(source: str, target: str, quality: int, max_px: int, grayscale: bool = False) -> str | None:
    """Refresh embedded images (keeps text/forms) after the mutool pass."""
    try:
        writer = PdfWriter(clone_from=source)
        for page in writer.pages:
            try:
                images = list(page.images)
            except Exception:
                continue
            for item in images:
                try:
                    image = item.image
                    if max(image.size) < 180:
                        continue  # leave QR codes / tiny logos untouched
                    if max(image.size) > max_px:
                        image.thumbnail((max_px, max_px), Image.Resampling.LANCZOS)
                    if grayscale:
                        image = image.convert("L")
                    elif image.mode not in ("RGB", "L"):
                        background = Image.new("RGB", image.size, (255, 255, 255))
                        background.paste(
                            image,
                            mask=image.getchannel("A") if "A" in image.getbands() else None,
                        )
                        image = background
                    item.replace(image, quality=quality)
                except Exception:
                    continue
        with open(target, "wb") as handle:
            writer.write(handle)
        if Path(target).exists() and _valid_pdf(target):
            return target
    except Exception:
        return None
    return None


def _format_bytes(size: int) -> str:
    if size >= 1024 * 1024:
        return f"{size / (1024 * 1024):.1f} Mo"
    if size >= 1024:
        return f"{round(size / 1024)} Ko"
    return f"{size} o"


def compress(ctx: ToolContext) -> ToolResult:
    record = ctx.files[0]
    ensure_unlocked(record.path, record.name)
    level = str(ctx.options.get("level") or "recommended")
    presets = {"extreme": (96, 35), "recommended": (144, 55), "light": (200, 82)}
    dpi, default_quality = presets.get(level, presets["recommended"])
    quality_option = str(ctx.options.get("quality") or "auto")
    quality = default_quality if quality_option == "auto" else int(float(quality_option))
    grayscale = bool(ctx.options.get("grayscale"))
    before = Path(record.path).stat().st_size
    base = base_name(record.name)
    candidates: list[tuple[int, str, str]] = []
    grayscale_candidates: list[tuple[int, str, str]] = []

    # 1. Pure structural rewrite (works without any external compressor).
    structure_target = output_path(ctx.work_dir, f"{base}-structure.pdf")
    try:
        reader = _open(record.path)
        writer = PdfWriter()
        writer.append(reader)
        _strip_metadata(writer)
        _save(writer, structure_target)
        if not grayscale:
            candidates.append((Path(structure_target).stat().st_size, structure_target, "structure"))
    except Exception:
        pass

    # 2. MuPDF cleanup: preserves selectable text and form fields, unlike raster.
    mutool_target = output_path(ctx.work_dir, f"{base}-mutool.pdf")
    mutool_result = _mutool_clean(record.path, mutool_target, level, quality)
    if mutool_result:
        if not grayscale:
            candidates.append((Path(mutool_result).stat().st_size, mutool_result, "mutool"))
        if level in {"recommended", "extreme"} or grayscale or quality_option != "auto":
            image_target = output_path(ctx.work_dir, f"{base}-images.pdf")
            max_px = 1200 if level == "light" else (900 if level == "recommended" else 400)
            image_result = _recompress_images(
                mutool_result, image_target, quality, max_px, grayscale=grayscale
            )
            if image_result:
                bucket = grayscale_candidates if grayscale else candidates
                bucket.append((Path(image_result).stat().st_size, image_result, "images"))

    # 3. Raster fallback only for extreme / grayscale, or when mutool is absent.
    should_raster = level == "extreme" or grayscale or not mutool_result
    if should_raster:
        raster_target = output_path(ctx.work_dir, f"{base}-raster.pdf")
        try:
            _raster_rebuild(record.path, raster_target, ctx.work_dir, dpi, quality, grayscale)
            bucket = grayscale_candidates if grayscale else candidates
            bucket.append((Path(raster_target).stat().st_size, raster_target, "raster"))
        except Exception:
            pass

    if grayscale:
        candidates = grayscale_candidates
    if not candidates:
        raise unprocessable("Ce PDF n'a pas pu être compressé.", "compress_failed")

    candidates.sort(key=lambda item: item[0])
    size, source, _engine = candidates[0]
    target = output_path(ctx.work_dir, f"{base}-compresse.pdf")
    if size >= before:
        shutil.copyfile(record.path, target)
        return ToolResult(
            [ToolOutput(target, Path(target).name)],
            summary=f"Déjà optimisé — {_format_bytes(before)} (aucun gain sans perte).",
        )
    shutil.copyfile(source, target)
    saved = round((1 - size / before) * 100)
    return ToolResult(
        [ToolOutput(target, Path(target).name)],
        summary=f"{_format_bytes(before)} → {_format_bytes(size)} (−{saved} %)",
    )


def _valid_pdf(path: str) -> bool:
    try:
        return read_pdf_info(path)["pages"] > 0
    except Exception:
        return False


def repair(ctx: ToolContext) -> ToolResult:
    record = ctx.files[0]
    base = base_name(record.name)
    target = output_path(ctx.work_dir, f"{base}-repare.pdf")
    force = bool(ctx.options.get("rebuild"))
    if not force:
        try:
            reader = _open(record.path)
            writer = PdfWriter()
            writer.append(reader)
            _strip_metadata(writer)
            _save(writer, target)
            if _valid_pdf(target):
                return ToolResult([ToolOutput(target, Path(target).name)], summary="Structure du PDF réenregistrée.")
        except Exception:
            pass
        try:
            pdf_unite([record.path], target)
            if _valid_pdf(target):
                return ToolResult([ToolOutput(target, Path(target).name)], summary="Structure du PDF reconstruite.")
        except Exception:
            pass
    try:
        _raster_rebuild(record.path, target, ctx.work_dir, 150, 85)
    except Exception as error:
        raise unprocessable(f"Ce fichier est trop endommagé pour être réparé : {error}", "repair_failed") from error
    pages = read_pdf_info(target)["pages"]
    return ToolResult([ToolOutput(target, Path(target).name)], summary=f"{pages} page(s) reconstruite(s) à partir du rendu.")
