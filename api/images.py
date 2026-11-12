from __future__ import annotations

import json
import zipfile
from pathlib import Path
from typing import Any

from PIL import Image, ImageDraw

from .errors import bad_request
from .imaging import (
    compress_image,
    convert_image,
    crop_image,
    make_icon_master,
    open_image,
    probe_image,
    watermark_image,
)
from .pdf_ops import base_name
from .render import render_pages
from .tool_types import ToolContext, ToolOutput, ToolResult

FORMAT_EXT = {
    "jpg": "jpg", "jpeg": "jpg", "png": "png", "webp": "webp", "avif": "avif",
    "tiff": "tif", "tif": "tif", "gif": "gif", "bmp": "bmp", "ico": "ico", "pdf": "pdf",
}
KEEP_FORMAT = {
    "jpg": "jpg", "jpeg": "jpg", "png": "png", "webp": "webp", "avif": "avif",
    "tif": "tiff", "tiff": "tiff", "gif": "gif", "bmp": "bmp", "heic": "jpg",
    "heif": "jpg", "ico": "png", "svg": "png", "psd": "png", "eps": "png", "tga": "png",
}


def _extension(fmt: str) -> str:
    return FORMAT_EXT.get(fmt.lower(), "jpg")


def _keep_format(ext: str) -> str:
    return KEEP_FORMAT.get(ext.lower(), "png")


def _finish(outputs: list[ToolOutput], zip_name: str, summary: str | None = None) -> ToolResult:
    if len(outputs) == 1:
        return ToolResult(outputs, summary=summary)
    return ToolResult(outputs, zip_name=zip_name, summary=summary or f"{len(outputs)} fichiers")


def _pdf_conversion(ctx: ToolContext) -> ToolResult:
    if any(record.kind != "image" for record in ctx.files):
        raise bad_request("Le format PDF ne peut recevoir que des images.", "unsupported_format")
    from .office_to_pdf import image_to_pdf_handler

    options = dict(ctx.options)
    options.update({"pageSize": "fit", "orientation": "auto", "fit": "contain", "margin": 0, "separate": False})
    ctx.options = options
    return image_to_pdf_handler(ctx)


def _unique_output_name(stem: str, extension: str, used: set[str]) -> str:
    name = f"{stem}.{extension}"
    index = 2
    while name in used:
        name = f"{stem}-{index}.{extension}"
        index += 1
    used.add(name)
    return name


def _source_pages(record: Any, work_dir: str) -> list[tuple[int, str, str]]:
    if record.kind != "pdf":
        return [(1, record.path, record.ext)]
    rendered = render_pages(record.path, Path(work_dir) / f"pdf-{record.id}", dpi=150, fmt="png")
    return [(item["page"], item["path"], "png") for item in rendered]


def _convert_record_pages(
    record: Any,
    work_dir: str,
    fmt: str,
    extension: str,
    quality: int,
    background: str,
    width: int | None,
    ico_sizes: str,
    used: set[str],
) -> list[ToolOutput]:
    outputs = []
    for page, source, ext in _source_pages(record, work_dir):
        stem = base_name(record.name) + (f"-p{page}" if record.kind == "pdf" else "")
        name = _unique_output_name(stem, extension, used)
        target = Path(work_dir) / name
        convert_image(
            source,
            ext,
            str(target),
            fmt=fmt,
            quality=quality,
            background=background,
            width=width,
            fit="inside",
            ico_sizes=ico_sizes,
            work_dir=work_dir,
        )
        outputs.append(ToolOutput(str(target), name))
    return outputs


def image_convert(ctx: ToolContext) -> ToolResult:
    fmt = str(ctx.options.get("format") or "jpg").lower()
    quality = int(float(ctx.options.get("quality") or 90))
    background = str(ctx.options.get("background") or "#ffffff")
    resize_enabled = bool(ctx.options.get("resize"))
    width = int(float(ctx.options.get("width") or 1920))
    ico_sizes = str(ctx.options.get("icoSizes") or "16,32,48,256")
    base = base_name(ctx.files[0].name)

    if fmt == "pdf":
        return _pdf_conversion(ctx)

    outputs: list[ToolOutput] = []
    used: set[str] = set()
    extension = _extension(fmt)
    for record in ctx.files:
        outputs.extend(
            _convert_record_pages(
                record,
                ctx.work_dir,
                fmt,
                extension,
                quality,
                background,
                width if resize_enabled else None,
                ico_sizes,
                used,
            )
        )
        ctx.progress(0.1 + 0.8 * (len(outputs) / max(1, len(ctx.files))), "converting")
    if not outputs:
        raise bad_request("Aucune image à convertir.", "no_input")
    return _finish(outputs, f"{base}-{fmt}.zip", f"Converti en {fmt.upper()}")


def image_compress(ctx: ToolContext) -> ToolResult:
    mode = str(ctx.options.get("mode") or "quality")
    quality = int(float(ctx.options.get("quality") or 75))
    target_kb = float(ctx.options.get("targetKb") or 200)
    max_width = int(float(ctx.options.get("maxWidth") or 0))
    keep_format = bool(ctx.options.get("keepFormat", True))
    base = base_name(ctx.files[0].name)
    outputs: list[ToolOutput] = []
    used: set[str] = set()
    for record in ctx.files:
        if record.kind != "image":
            raise bad_request(f"« {record.name} » n'est pas une image.", "not_an_image")
        fmt = _keep_format(record.ext) if keep_format else "jpg"
        name = f"{base_name(record.name)}-compressed.{_extension(fmt)}"
        index = 2
        while name in used:
            name = f"{base_name(record.name)}-compressed-{index}.{_extension(fmt)}"
            index += 1
        used.add(name)
        target = Path(ctx.work_dir) / name
        compress_image(
            record.path,
            record.ext,
            str(target),
            fmt=fmt,
            quality=quality,
            target_bytes=int(target_kb * 1024) if mode == "target" else None,
            max_width=max_width or None,
            work_dir=ctx.work_dir,
        )
        outputs.append(ToolOutput(str(target), name))
        ctx.progress(0.1 + 0.8 * (len(outputs) / len(ctx.files)), "compressing")
    return _finish(outputs, f"{base}-compressed.zip", f"{len(outputs)} image(s) compressée(s)")


def image_resize(ctx: ToolContext) -> ToolResult:
    unit = str(ctx.options.get("unit") or "pixels")
    width = int(float(ctx.options.get("width") or 1280))
    height = int(float(ctx.options.get("height") or 0))
    percent = float(ctx.options.get("percent") or 50)
    fit = str(ctx.options.get("fit") or "inside")
    background = str(ctx.options.get("background") or "#ffffff")
    base = base_name(ctx.files[0].name)
    outputs: list[ToolOutput] = []
    for record in ctx.files:
        meta = probe_image(record.path, record.ext, ctx.work_dir)
        if unit == "percent":
            target_width = max(1, round(meta["width"] * percent / 100))
            target_height = None
        else:
            target_width = max(1, width)
            target_height = max(1, height) if height > 0 else None
        fmt = _keep_format(record.ext)
        name = f"{base_name(record.name)}-{target_width}px.{_extension(fmt)}"
        target = Path(ctx.work_dir) / name
        convert_image(
            record.path,
            record.ext,
            str(target),
            fmt=fmt,
            quality=92,
            background=background,
            width=target_width,
            height=target_height,
            fit=fit,
            work_dir=ctx.work_dir,
        )
        outputs.append(ToolOutput(str(target), name))
        ctx.progress(0.1 + 0.8 * (len(outputs) / len(ctx.files)), "resizing")
    return _finish(outputs, f"{base}-resized.zip")


def image_crop(ctx: ToolContext) -> ToolResult:
    ratio = str(ctx.options.get("ratio") or "1:1")
    focus = str(ctx.options.get("focus") or "center")
    top = float(ctx.options.get("top") or 0) / 100
    bottom = float(ctx.options.get("bottom") or 0) / 100
    left = float(ctx.options.get("left") or 0) / 100
    right = float(ctx.options.get("right") or 0) / 100
    base = base_name(ctx.files[0].name)
    outputs: list[ToolOutput] = []
    for record in ctx.files:
        fmt = _keep_format(record.ext)
        name = f"{base_name(record.name)}-cropped.{_extension(fmt)}"
        target = Path(ctx.work_dir) / name
        crop_image(
            record.path,
            record.ext,
            str(target),
            fmt=fmt,
            ratio=ratio,
            focus=focus,
            top=top,
            bottom=bottom,
            left=left,
            right=right,
            work_dir=ctx.work_dir,
        )
        outputs.append(ToolOutput(str(target), name))
        ctx.progress(0.1 + 0.8 * (len(outputs) / len(ctx.files)), "cropping")
    return _finish(outputs, f"{base}-cropped.zip")


def image_rotate(ctx: ToolContext) -> ToolResult:
    angle_option = str(ctx.options.get("angle") or "90")
    angle = float(ctx.options.get("customAngle") or 15) if angle_option == "custom" else float(angle_option)
    flip_h = bool(ctx.options.get("flipH"))
    flip_v = bool(ctx.options.get("flipV"))
    base = base_name(ctx.files[0].name)
    outputs: list[ToolOutput] = []
    for record in ctx.files:
        fmt = _keep_format(record.ext)
        name = f"{base_name(record.name)}-rotated.{_extension(fmt)}"
        target = Path(ctx.work_dir) / name
        convert_image(
            record.path,
            record.ext,
            str(target),
            fmt=fmt,
            quality=92,
            rotate=angle,
            flip_h=flip_h,
            flip_v=flip_v,
            work_dir=ctx.work_dir,
        )
        outputs.append(ToolOutput(str(target), name))
        ctx.progress(0.1 + 0.8 * (len(outputs) / len(ctx.files)), "rotating")
    return _finish(outputs, f"{base}-rotated.zip")


def image_watermark(ctx: ToolContext) -> ToolResult:
    mode = str(ctx.options.get("mode") or "text")
    text = str(ctx.options.get("text") or "©")
    position = str(ctx.options.get("position") or "bottom-right")
    opacity = int(float(ctx.options.get("opacity") or 40))
    size = float(ctx.options.get("size") or 15)
    color = str(ctx.options.get("color") or "#ffffff")
    logo = ctx.extras.get("image")
    if mode == "image" and not logo:
        raise bad_request("Ajoutez l'image du filigrane.", "missing_watermark")
    base = base_name(ctx.files[0].name)
    outputs: list[ToolOutput] = []
    for record in ctx.files:
        fmt = _keep_format(record.ext)
        name = f"{base_name(record.name)}-watermark.{_extension(fmt)}"
        target = Path(ctx.work_dir) / name
        watermark_image(
            record.path,
            record.ext,
            str(target),
            mode=mode,
            text=text,
            logo_path=logo.path if logo else None,
            position=position,
            opacity=opacity,
            size_percent=size,
            color=color,
            fmt=fmt,
            work_dir=ctx.work_dir,
        )
        outputs.append(ToolOutput(str(target), name))
        ctx.progress(0.1 + 0.8 * (len(outputs) / len(ctx.files)), "watermarking")
    return _finish(outputs, f"{base}-watermarked.zip")


def favicon(ctx: ToolContext) -> ToolResult:
    background = str(ctx.options.get("background") or "#ffffff")
    rounded = bool(ctx.options.get("round"))
    record = ctx.files[0]
    base = base_name(record.name)
    directory = Path(ctx.work_dir) / "favicon"
    directory.mkdir(parents=True, exist_ok=True)
    master = make_icon_master(record.path, record.ext, ctx.work_dir, 512)
    canvas_image = Image.new("RGB", (512, 512), background)
    canvas_image.paste(master, mask=master.getchannel("A"))
    master = canvas_image.convert("RGBA")
    if rounded:
        mask = Image.new("L", (512, 512), 0)
        ImageDraw.Draw(mask).rounded_rectangle((0, 0, 511, 511), radius=96, fill=255)
        master.putalpha(mask)
    master_path = directory / "master.png"
    master.save(master_path, "PNG")

    sizes = [16, 32, 48, 64, 96, 180, 192, 512]
    outputs: list[ToolOutput] = []
    for size in sizes:
        name = "apple-touch-icon.png" if size == 180 else f"icon-{size}.png"
        target = directory / name
        master.resize((size, size), Image.Resampling.LANCZOS).save(target, "PNG")
        outputs.append(ToolOutput(str(target), name))
        ctx.progress(0.1 + 0.5 * len(outputs) / len(sizes), "rendering")
    ico_path = directory / "favicon.ico"
    master.resize((256, 256), Image.Resampling.LANCZOS).save(
        ico_path, "ICO", sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64)]
    )
    outputs.append(ToolOutput(str(ico_path), "favicon.ico"))
    manifest = {
        "name": base,
        "short_name": base[:12],
        "icons": [
            {"src": "/icon-192.png", "sizes": "192x192", "type": "image/png"},
            {"src": "/icon-512.png", "sizes": "512x512", "type": "image/png"},
            {"src": "/apple-touch-icon.png", "sizes": "180x180", "type": "image/png"},
        ],
        "theme_color": background,
        "background_color": background,
        "display": "standalone",
    }
    manifest_path = directory / "site.webmanifest"
    manifest_path.write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    outputs.append(ToolOutput(str(manifest_path), "site.webmanifest"))
    snippet_path = directory / "head-snippet.html"
    snippet_path.write_text(
        "\n".join(
            [
                '<link rel="icon" href="/favicon.ico" sizes="any" />',
                '<link rel="icon" type="image/png" href="/icon-32.png" />',
                '<link rel="apple-touch-icon" href="/apple-touch-icon.png" />',
                '<link rel="manifest" href="/site.webmanifest" />',
                "",
            ]
        ),
        encoding="utf-8",
    )
    outputs.append(ToolOutput(str(snippet_path), "head-snippet.html"))
    return _finish(outputs, f"{base}-favicon.zip", f"{len(outputs)} fichiers favicon générés")
