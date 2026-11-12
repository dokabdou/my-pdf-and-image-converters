from __future__ import annotations

import os
from pathlib import Path

ROOT = Path(os.environ.get("DOKUMENTS_ROOT") or Path(__file__).resolve().parent.parent)
CLIENT_DIST = Path(os.environ.get("DOKUMENTS_CLIENT_DIR") or (ROOT / "dist"))

DATA_DIR = Path(os.environ.get("DOKUMENTS_DATA_DIR") or (ROOT / ".data"))
UPLOAD_DIR = DATA_DIR / "uploads"
RESULT_DIR = DATA_DIR / "results"
TMP_DIR = DATA_DIR / "tmp"
CACHE_DIR = DATA_DIR / "cache"

HOST = os.environ.get("DOKUMENTS_HOST", "127.0.0.1")
PORT = int(os.environ.get("DOKUMENTS_PORT", os.environ.get("PORT", "8787")))
VERSION = os.environ.get("DOKUMENTS_VERSION", "dev")
TRUST_PROXY = os.environ.get("DOKUMENTS_TRUST_PROXY", "1") != "0"

MAX_FILE_BYTES = int(os.environ.get("DOKUMENTS_MAX_FILE_BYTES", str(250 * 1024 * 1024)))
MAX_TOTAL_BYTES = int(os.environ.get("DOKUMENTS_MAX_TOTAL_BYTES", str(1024 * 1024 * 1024)))
MAX_FILES_PER_UPLOAD = int(os.environ.get("DOKUMENTS_MAX_FILES", "60"))
RETENTION_MS = int(os.environ.get("DOKUMENTS_RETENTION_MS", str(3 * 60 * 60 * 1000)))
JOB_CONCURRENCY = max(1, int(os.environ.get("DOKUMENTS_JOB_CONCURRENCY", "2")))
SWEEP_INTERVAL_SECONDS = 600

PDF_EXTENSIONS = {"pdf"}
IMAGE_EXTENSIONS = {
    "jpg", "jpeg", "jfif", "pjpeg", "png", "webp", "avif", "gif", "bmp",
    "tif", "tiff", "ico", "heic", "heif", "svg", "jxl", "ppm", "pgm",
    "tga", "eps", "psd",
}
DOC_EXTENSIONS = {"docx", "doc", "rtf", "odt", "txt", "md", "markdown", "html", "htm"}
SHEET_EXTENSIONS = {"xlsx", "xlsm", "xls", "csv", "tsv"}
SLIDES_EXTENSIONS = {"pptx", "ppt"}

BLOCKED_EXTENSIONS = {
    "exe", "msi", "bat", "cmd", "com", "scr", "ps1", "psm1", "vbs", "vbe",
    "js", "mjs", "cjs", "jar", "dll", "so", "dylib", "sh", "php", "py",
    "rb", "lnk", "reg", "hta", "wsf", "apk", "iso",
}


def ensure_data_dirs() -> None:
    for directory in (DATA_DIR, UPLOAD_DIR, RESULT_DIR, TMP_DIR, CACHE_DIR):
        directory.mkdir(parents=True, exist_ok=True)


def kind_of(ext: str) -> str:
    ext = ext.lower()
    if ext in PDF_EXTENSIONS:
        return "pdf"
    if ext in IMAGE_EXTENSIONS:
        return "image"
    if ext in SHEET_EXTENSIONS:
        return "sheet"
    if ext in SLIDES_EXTENSIONS:
        return "slides"
    if ext in DOC_EXTENSIONS:
        return "html" if ext in {"html", "htm"} else "doc"
    return "other"
