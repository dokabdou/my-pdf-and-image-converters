from __future__ import annotations

import io
import math
import subprocess
import tempfile
from pathlib import Path
from typing import Any

from PIL import Image, ImageDraw, ImageFont, ImageOps

from .caps import find_magick
from .errors import bad_request, unprocessable

JPEG_QUALITY = 90


def _magick_binary() -> str:
    binary = find_magick()
    if not binary:
        raise unprocessable(
            "ImageMagick est requis pour ce format. Installez imagemagick.",
            "magick_missing",
        )
    return binary


def _run_magick(args: list[str], timeout: int = 180) -> None:
    result = subprocess.run(
        [_magick_binary(), *args],
        capture_output=True,
        text=True,
        timeout=timeout,
        check=False,
    )
    if result.returncode != 0:
        detail = (result.stderr or result.stdout or "").strip().splitlines()[:4]
        raise unprocessable(
            "Conversion d'image échouée" + (f" : {' '.join(detail)}" if detail else ""),
            "image_conversion_failed",
        )


def _normalise_with_magick(path: str, ext: str, work_dir: str) -> str:
    target = Path(work_dir) / f"source-{Path(path).stem}.png"
    if ext == "svg":
        import shutil

        rsvg = shutil.which("rsvg-convert")
        if rsvg:
            result = subprocess.run(
                [rsvg, "-o", str(target), path],
                capture_output=True,
                text=True,
                timeout=180,
                check=False,
            )
            if result.returncode == 0 and target.exists():
                return str(target)
    frame = path + "[0]" if ext in {"psd", "gif", "ico", "tiff", "tif", "heic", "heif"} else path
    args = [frame, "-auto-orient", "-colorspace", "sRGB", "-background", "none", "-alpha", "on"]
    if ext in {"svg", "eps", "psd"}:
        args += ["-density", "300"]
    args.append(str(target))
    try:
        _run_magick(args)
    except Exception:
        if ext in {"heic", "heif"}:
            import shutil

            heif = shutil.which("heif-convert")
            if heif:
                result = subprocess.run(
                    [heif, path, str(target)],
                    capture_output=True,
                    text=True,
                    timeout=180,
                    check=False,
                )
                if result.returncode == 0 and target.exists():
                    return str(target)
        raise
    return str(target)


def open_image(path: str, ext: str, work_dir: str) -> Image.Image:
    try:
        image = Image.open(path)
        image.load()
        return ImageOps.exif_transpose(image)
    except Exception:
        normalised = _normalise_with_magick(path, ext, work_dir)
        image = Image.open(normalised)
        image.load()
        return image


def probe_image(path: str, ext: str, work_dir: str) -> dict[str, Any]:
    try:
        image = open_image(path, ext, work_dir)
        return {
            "width": image.width,
            "height": image.height,
            "has_alpha": image.mode in ("RGBA", "LA") or "transparency" in image.info,
        }
    except Exception as error:
        raise bad_request("Image illisible ou corrompue.", "image_unreadable") from error


def _rgb(image: Image.Image, background: str = "#ffffff") -> Image.Image:
    if image.mode in ("RGBA", "LA"):
        from PIL import ImageColor

        base = Image.new("RGB", image.size, ImageColor.getrgb(background))
        alpha = image.convert("RGBA")
        base.paste(alpha, mask=alpha.getchannel("A"))
        return base
    return image.convert("RGB")


def _fit(image: Image.Image, width: int | None, height: int | None, fit: str = "inside") -> Image.Image:
    if not width and not height:
        return image
    if fit == "cover":
        return ImageOps.fit(image, (max(1, width or image.width), max(1, height or image.height)), Image.Resampling.LANCZOS)
    if fit == "fill":
        return image.resize((max(1, width or image.width), max(1, height or image.height)), Image.Resampling.LANCZOS)
    copy = image.copy()
    copy.thumbnail((max(1, width or image.width), max(1, height or image.height)), Image.Resampling.LANCZOS)
    return copy


def convert_image(
    input_path: str,
    ext: str,
    output_path: str,
    *,
    fmt: str,
    quality: int = 90,
    background: str = "#ffffff",
    width: int | None = None,
    height: int | None = None,
    fit: str = "inside",
    rotate: float = 0,
    flip_h: bool = False,
    flip_v: bool = False,
    ico_sizes: str = "16,32,48,256",
    work_dir: str,
) -> Path:
    fmt = "jpg" if fmt == "jpeg" else ("tiff" if fmt == "tif" else fmt)
    image = open_image(input_path, ext, work_dir)
    if width or height:
        image = _fit(image, width, height, fit)
    if rotate:
        image = image.rotate(-rotate, expand=True, resample=Image.Resampling.BICUBIC)
    if flip_h:
        image = ImageOps.mirror(image)
    if flip_v:
        image = ImageOps.flip(image)

    target = Path(output_path)
    target.parent.mkdir(parents=True, exist_ok=True)
    quality = max(10, min(100, int(quality)))

    try:
        if fmt == "jpg":
            _rgb(image, background).save(target, "JPEG", quality=quality, optimize=True, progressive=True)
        elif fmt == "png":
            image.save(target, "PNG", optimize=True)
        elif fmt == "webp":
            image.save(target, "WEBP", quality=quality, method=4)
        elif fmt == "avif":
            image.save(target, "AVIF", quality=quality)
        elif fmt == "tiff":
            rgb = _rgb(image, background) if image.mode not in ("RGB", "L") else image
            rgb.save(target, "TIFF", compression="tiff_lzw")
        elif fmt == "gif":
            image.convert("P", palette=Image.Palette.ADAPTIVE).save(target, "GIF", optimize=True)
        elif fmt == "bmp":
            _rgb(image, background).save(target, "BMP")
        elif fmt == "ico":
            sizes = [int(value) for value in ico_sizes.replace(";", ",").split(",") if value.strip().isdigit()]
            sizes = sorted(set(size for size in sizes if 8 <= size <= 512), reverse=True) or [256]
            master = _rgb(image, background)
            master.thumbnail((sizes[0], sizes[0]), Image.Resampling.LANCZOS)
            square = Image.new("RGBA", (sizes[0], sizes[0]), background)
            square.paste(master.convert("RGBA"), ((sizes[0] - master.width) // 2, (sizes[0] - master.height) // 2))
            square.save(target, "ICO", sizes=[(size, size) for size in sizes])
        else:
            raise ValueError(f"unsupported {fmt}")
    except Exception:
        source = _normalise_with_magick(input_path, ext, work_dir)
        args = [source]
        if width:
            args += ["-resize", f"{int(width)}x"]
        if fmt == "jpg":
            args += ["-background", background, "-alpha", "remove", "-alpha", "off", "-quality", str(quality)]
        elif fmt == "ico":
            args += ["-define", f"icon:auto-resize={ico_sizes}"]
        elif fmt in {"webp", "avif", "tiff", "gif", "bmp"}:
            args += ["-quality", str(quality)]
        args.append(str(target))
        _run_magick(args)
    return target


def compress_image(
    input_path: str,
    ext: str,
    output_path: str,
    *,
    fmt: str,
    quality: int = 75,
    target_bytes: int | None = None,
    max_width: int | None = None,
    background: str = "#ffffff",
    work_dir: str,
) -> tuple[Path, int]:
    image = open_image(input_path, ext, work_dir)
    if max_width and image.width > max_width:
        image = _fit(image, max_width, None, "inside")
    fmt = "jpg" if fmt in {"jpeg", "jpg"} else fmt
    target = Path(output_path)
    target.parent.mkdir(parents=True, exist_ok=True)

    def encode(candidate: Image.Image, q: int) -> int:
        buffer = io.BytesIO()
        if fmt == "png":
            candidate.save(buffer, "PNG", optimize=True)
        elif fmt == "webp":
            candidate.save(buffer, "WEBP", quality=q, method=4)
        elif fmt == "avif":
            candidate.save(buffer, "AVIF", quality=q)
        elif fmt in {"tif", "tiff"}:
            candidate.convert("RGB").save(buffer, "TIFF", compression="tiff_lzw")
        else:
            _rgb(candidate, background).save(buffer, "JPEG", quality=q, optimize=True)
        target.write_bytes(buffer.getvalue())
        return len(buffer.getvalue())

    if not target_bytes:
        encode(image, quality)
        return target, quality

    best: tuple[int, int] | None = None
    current = image
    for _ in range(4):
        low, high = 18, 96
        for _ in range(7):
            middle = (low + high) // 2
            size = encode(current, middle)
            if size <= target_bytes:
                best = (size, middle)
                low = middle + 1
            else:
                high = middle - 1
        if best:
            break
        current = _fit(current, int(current.width * 0.8), None, "inside")
    if not best:
        best = (encode(current, 30), 30)
    encode(current, best[1])
    return target, best[1]


def crop_image(
    input_path: str,
    ext: str,
    output_path: str,
    *,
    fmt: str,
    ratio: str = "free",
    focus: str = "center",
    top: float = 0,
    bottom: float = 0,
    left: float = 0,
    right: float = 0,
    quality: int = 92,
    background: str = "#ffffff",
    work_dir: str,
) -> Path:
    image = open_image(input_path, ext, work_dir)
    width, height = image.size
    if ratio != "free" and ":" in ratio:
        try:
            numerator, denominator = (float(part) for part in ratio.split(":", 1))
            aspect = numerator / denominator
        except (ValueError, ZeroDivisionError):
            aspect = 1.0
        target_width = width
        target_height = round(width / aspect)
        if target_height > height:
            target_height = height
            target_width = round(height * aspect)
        offset_x = (width - target_width) // 2
        offset_y = (height - target_height) // 2
        if focus == "top":
            offset_y = 0
        elif focus == "bottom":
            offset_y = height - target_height
        elif focus == "left":
            offset_x = 0
        elif focus == "right":
            offset_x = width - target_width
        box = (offset_x, offset_y, offset_x + target_width, offset_y + target_height)
    else:
        box = (
            int(width * left),
            int(height * top),
            width - int(width * right),
            height - int(height * bottom),
        )
    cropped = image.crop(box)
    cropped.save(Path(output_path).with_suffix(".tmp.png"), "PNG")
    convert_image(
        str(Path(output_path).with_suffix(".tmp.png")),
        "png",
        output_path,
        fmt=fmt,
        quality=quality,
        background=background,
        work_dir=work_dir,
    )
    Path(output_path).with_suffix(".tmp.png").unlink(missing_ok=True)
    return Path(output_path)


def _font(size: int) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    candidates = [
        r"C:\Windows\Fonts\arialbd.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
    ]
    for candidate in candidates:
        try:
            return ImageFont.truetype(candidate, size)
        except OSError:
            continue
    return ImageFont.load_default()


def watermark_image(
    input_path: str,
    ext: str,
    output_path: str,
    *,
    mode: str,
    text: str,
    logo_path: str | None,
    position: str,
    opacity: int,
    size_percent: float,
    color: str,
    fmt: str,
    quality: int = 90,
    work_dir: str,
) -> Path:
    image = open_image(input_path, ext, work_dir).convert("RGBA")
    width, height = image.size
    overlay = Image.new("RGBA", image.size, (0, 0, 0, 0))
    alpha = max(0.02, min(1.0, opacity / 100))

    if mode == "image" and logo_path:
        logo = open_image(logo_path, Path(logo_path).suffix.lstrip("."), work_dir).convert("RGBA")
        logo_width = max(24, int(width * size_percent / 100))
        ratio = logo.height / max(1, logo.width)
        logo = logo.resize((logo_width, max(1, int(logo_width * ratio))), Image.Resampling.LANCZOS)
        logo.putalpha(logo.getchannel("A").point(lambda value: int(value * alpha)))
        positions = {
            "top-left": (24, 24),
            "top-right": (width - logo.width - 24, 24),
            "bottom-left": (24, height - logo.height - 24),
            "bottom-right": (width - logo.width - 24, height - logo.height - 24),
            "center": ((width - logo.width) // 2, (height - logo.height) // 2),
        }
        if position == "tile":
            step_x = logo.width + max(24, logo.width // 3)
            step_y = logo.height + max(24, logo.height)
            for y in range(-logo.height, height + logo.height, step_y):
                for x in range(-logo.width, width + logo.width, step_x):
                    overlay.alpha_composite(logo, (x, y))
        else:
            overlay.alpha_composite(logo, positions.get(position, positions["bottom-right"]))
    else:
        font_size = max(12, int(min(width, height) * size_percent / 100))
        font = _font(font_size)
        from PIL import ImageColor

        rgb = ImageColor.getrgb(color)
        draw = ImageDraw.Draw(overlay)
        box = draw.textbbox((0, 0), text or "©", font=font)
        tw, th = box[2] - box[0], box[3] - box[1]
        fill = (*rgb, int(255 * alpha))
        if position == "tile":
            step_x = tw + font_size * 3
            step_y = th + font_size * 4
            for y in range(-th, height + th, step_y):
                for x in range(-tw, width + tw, step_x):
                    draw.text((x, y), text or "©", font=font, fill=fill)
        else:
            points = {
                "top-left": (24, 24),
                "top-right": (width - tw - 24, 24),
                "bottom-left": (24, height - th - 24),
                "bottom-right": (width - tw - 24, height - th - 24),
                "center": ((width - tw) // 2, (height - th) // 2),
            }
            draw.text(points.get(position, points["bottom-right"]), text or "©", font=font, fill=fill)
    composited = Image.alpha_composite(image, overlay)
    temp = Path(output_path).with_suffix(".wm.png")
    composited.save(temp, "PNG")
    convert_image(str(temp), "png", output_path, fmt=fmt, quality=quality, work_dir=work_dir)
    temp.unlink(missing_ok=True)
    return Path(output_path)


def make_icon_master(input_path: str, ext: str, work_dir: str, size: int = 512) -> Image.Image:
    image = open_image(input_path, ext, work_dir).convert("RGBA")
    image = _fit(image, size, size, "inside")
    square = Image.new("RGBA", (size, size), (255, 255, 255, 0))
    square.paste(image, ((size - image.width) // 2, (size - image.height) // 2), image)
    return square
