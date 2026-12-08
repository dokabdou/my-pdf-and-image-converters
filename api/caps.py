from __future__ import annotations

import os
import platform
import shutil
import subprocess
import sys
from pathlib import Path
from typing import Any

from PIL import Image

from .config import (
    MAX_FILE_BYTES,
    MAX_TOTAL_BYTES,
    RETENTION_MS,
    VERSION,
)

POPPLER_TOOLS = (
    "pdftoppm",
    "pdftocairo",
    "pdftohtml",
    "pdftotext",
    "pdfinfo",
    "pdfimages",
    "pdfunite",
    "pdfseparate",
)

_BINARY_CACHE: dict[str, str | None] = {}
_CAPS: dict[str, Any] | None = None


def _path_dirs() -> list[str]:
    dirs: list[str] = []
    for value in (os.environ.get("PATH") or "").split(os.pathsep):
        if value:
            dirs.append(value)
    for value in (os.environ.get("DOKUMENTS_BIN_DIRS") or "").split(os.pathsep):
        if value:
            dirs.append(value)
    if sys.platform == "win32":
        local = os.environ.get("LOCALAPPDATA") or ""
        candidates = [
            r"C:\Program Files\poppler\bin",
            r"C:\Program Files\poppler\Library\bin",
            r"C:\poppler\bin",
            r"C:\Program Files\Tesseract-OCR",
            r"C:\Program Files\ImageMagick-7.1.2-Q16-HDRI",
            os.path.join(local, "Microsoft", "WinGet", "Links"),
            os.path.join(os.path.expanduser("~"), "scoop", "shims"),
        ]
        for base in (r"C:\Program Files", r"C:\Program Files (x86)"):
            try:
                for entry in os.scandir(base):
                    if entry.is_dir() and entry.name.lower().startswith("imagemagick"):
                        candidates.append(entry.path)
            except OSError:
                pass
        try:
            winget = Path(local) / "Microsoft" / "WinGet" / "Packages"
            for package in winget.iterdir():
                if not package.is_dir():
                    continue
                for candidate in (package / "Library" / "bin", package / "bin"):
                    if candidate.is_dir():
                        candidates.append(str(candidate))
        except OSError:
            pass
        dirs.extend(candidates)
    else:
        dirs.extend(["/usr/local/bin", "/usr/bin", "/opt/homebrew/bin", "/snap/bin", "/bin"])
    return dirs


def find_binary(name: str, override: str | None = None) -> str | None:
    if override and Path(override).is_file():
        return override
    if name in _BINARY_CACHE:
        return _BINARY_CACHE[name]
    names = [name + ".exe", name] if sys.platform == "win32" else [name]
    resolved: str | None = None
    for directory in _path_dirs():
        for filename in names:
            candidate = Path(directory) / filename
            try:
                if candidate.is_file():
                    resolved = str(candidate)
                    break
            except OSError:
                continue
        if resolved:
            break
    if not resolved:
        found = shutil.which(name)
        if found:
            resolved = found
    _BINARY_CACHE[name] = resolved
    return resolved


def find_magick() -> str | None:
    magick = find_binary("magick")
    if magick:
        return magick
    candidate = find_binary("convert")
    if candidate and "system32" not in candidate.lower():
        return candidate
    return None


def _run_version(command: str, args: list[str]) -> str | None:
    try:
        result = subprocess.run(
            [command, *args],
            capture_output=True,
            text=True,
            timeout=15,
            check=False,
        )
    except (OSError, subprocess.SubprocessError):
        return None
    text = (result.stdout or "") + "\n" + (result.stderr or "")
    import re

    match = re.search(r"version\s+([\w.\-+]+)", text, re.IGNORECASE) or re.search(
        r"(\d+\.\d+(?:\.\d+)?)", text
    )
    return match.group(1) if match else None


def _chrome_candidates() -> list[str]:
    override = os.environ.get("DOKUMENTS_CHROME")
    if sys.platform == "win32":
        local = os.environ.get("LOCALAPPDATA") or ""
        candidates = [
            override or "",
            r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
            r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
            r"C:\Program Files\Google\Chrome\Application\chrome.exe",
            r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
            os.path.join(local, "Google", "Chrome", "Application", "chrome.exe"),
            os.path.join(local, "Microsoft", "Edge", "Application", "msedge.exe"),
        ]
    else:
        candidates = [
            override or "",
            "/usr/bin/chromium",
            "/usr/bin/chromium-browser",
            "/usr/bin/google-chrome",
            "/usr/bin/google-chrome-stable",
            "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
            "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
        ]
    return [candidate for candidate in candidates if candidate and Path(candidate).is_file()]


def detect() -> dict[str, Any]:
    global _CAPS
    if _CAPS is not None:
        return _CAPS

    poppler_dir = os.environ.get("DOKUMENTS_POPPLER_DIR")
    tools: dict[str, str] = {}
    for tool in POPPLER_TOOLS:
        explicit = str(Path(poppler_dir) / (tool + (".exe" if sys.platform == "win32" else ""))) if poppler_dir else None
        found = find_binary(tool, explicit)
        if found:
            tools[tool] = found
    poppler_ok = bool(tools.get("pdftoppm") and tools.get("pdfinfo"))
    poppler_version = _run_version(tools["pdftoppm"], ["-v"]) if poppler_ok else None

    magick = find_magick()
    chrome = next(iter(_chrome_candidates()), None)
    tesseract = find_binary("tesseract", os.environ.get("DOKUMENTS_TESSERACT"))
    mutool = find_binary("mutool")

    _CAPS = {
        "poppler": {
            "available": poppler_ok,
            "version": poppler_version,
            "path": str(Path(tools["pdftoppm"]).parent) if poppler_ok else None,
            "tools": tools,
            "hint": "Installez Poppler (pdftoppm, pdfinfo) : apt install poppler-utils",
        },
        "magick": {
            "available": bool(magick),
            "version": _run_version(magick, ["-version"]) if magick else None,
            "path": magick,
            "hint": "Installez ImageMagick : apt install imagemagick",
        },
        "chrome": {
            "available": bool(chrome),
            "path": chrome,
            "hint": "Installez Chromium/Edge/Chrome pour la conversion HTML et Office vers PDF.",
        },
        "tesseract": {
            "available": bool(tesseract),
            "version": _run_version(tesseract, ["--version"]) if tesseract else None,
            "path": tesseract,
            "hint": "Installez Tesseract OCR : apt install tesseract-ocr tesseract-ocr-fra",
        },
        "mutool": {
            "available": bool(mutool),
            "version": _run_version(mutool, ["-v"]) if mutool else None,
            "path": mutool,
            "hint": "Installez MuPDF (mutool) : apt install mupdf-tools",
        },
        "sharp": {
            "available": True,
            "version": Image.__version__,
        },
        "platform": f"{sys.platform}-{platform.machine()}",
        "version": VERSION,
        "limits": {
            "maxFileBytes": MAX_FILE_BYTES,
            "maxTotalBytes": MAX_TOTAL_BYTES,
            "retentionMs": RETENTION_MS,
        },
    }
    return _CAPS


def get_caps() -> dict[str, Any]:
    return detect()


def poppler_tool(name: str) -> str:
    from .errors import unprocessable

    caps = get_caps()
    tool = caps["poppler"]["tools"].get(name)
    if not tool:
        raise unprocessable(
            f"Poppler ({name}) est introuvable. {caps['poppler'].get('hint', '')}".strip(),
            "poppler_missing",
        )
    return tool
