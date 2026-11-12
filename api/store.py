from __future__ import annotations

import json
import mimetypes
import os
import re
import secrets
import shutil
import subprocess
import threading
import time
from dataclasses import asdict, dataclass, field
from pathlib import Path
from typing import Any

from PIL import Image

from .config import (
    CACHE_DIR,
    RETENTION_MS,
    RESULT_DIR,
    TMP_DIR,
    UPLOAD_DIR,
    ensure_data_dirs,
    kind_of,
)
from .errors import not_found

_SAFE_NAME = re.compile(r"[^\w .()\-+@]", re.UNICODE)
_FILES: dict[str, StoredFile] = {}
_LOCK = threading.RLock()


def new_id(length: int = 14) -> str:
    return secrets.token_urlsafe(length)[:length]


def sanitize_name(name: str, fallback: str = "fichier") -> str:
    base = os.path.basename(name)
    base = re.sub(r'[<>:"/\\|?*\x00-\x1f]', "", base).strip()
    safe = _SAFE_NAME.sub("_", base)
    safe = re.sub(r"\s+", " ", safe).strip()[:120]
    return safe or fallback


def mime_for(ext: str) -> str:
    guessed = mimetypes.guess_type(f"file.{ext}")[0] if ext else None
    return guessed or "application/octet-stream"


@dataclass
class StoredFile:
    id: str
    name: str
    ext: str
    size: int
    mime: str
    kind: str
    path: str
    pages: int | None = None
    width: int | None = None
    height: int | None = None
    created_at: float = field(default_factory=lambda: time.time() * 1000)

    def public(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "name": self.name,
            "ext": self.ext,
            "size": self.size,
            "mime": self.mime,
            "kind": self.kind,
            "pages": self.pages,
            "width": self.width,
            "height": self.height,
        }


def create_batch_dir() -> Path:
    ensure_data_dirs()
    directory = UPLOAD_DIR / new_id(12)
    directory.mkdir(parents=True, exist_ok=True)
    return directory


def _persist(file: StoredFile) -> None:
    try:
        meta = {key: value for key, value in asdict(file).items() if key != "path"}
        Path(file.path).parent.mkdir(parents=True, exist_ok=True)
        (Path(file.path).parent / "meta.json").write_text(
            json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf-8"
        )
    except OSError:
        pass


def register_file(
    *,
    batch_dir: Path,
    file_id: str,
    original_name: str,
    ext: str,
    path: Path,
    size: int,
) -> StoredFile:
    record = StoredFile(
        id=file_id,
        name=sanitize_name(original_name, "document"),
        ext=ext.lower(),
        size=size,
        mime=mime_for(ext.lower()),
        kind=kind_of(ext),
        path=str(path),
    )
    with _LOCK:
        _FILES[record.id] = record
    _persist(record)
    return record


def load_uploads() -> None:
    ensure_data_dirs()
    try:
        batches = list(UPLOAD_DIR.iterdir())
    except OSError:
        return
    for batch in batches:
        if not batch.is_dir():
            continue
        for entry in batch.iterdir():
            if not entry.is_dir():
                continue
            meta_path = entry / "meta.json"
            uses = list(entry.glob("source.*"))
            if not meta_path.exists() or not uses:
                continue
            try:
                meta = json.loads(meta_path.read_text(encoding="utf-8"))
                meta["path"] = str(uses[0])
                record = StoredFile(**{key: meta[key] for key in StoredFile.__dataclass_fields__})
            except (OSError, ValueError, KeyError, TypeError):
                continue
            with _LOCK:
                _FILES[record.id] = record


def get_file(file_id: str) -> StoredFile:
    with _LOCK:
        record = _FILES.get(file_id)
    if record is None:
        raise not_found("Fichier expiré ou introuvable. Merci de le téléverser à nouveau.")
    return record


def list_files(ids: list[str]) -> list[StoredFile]:
    return [get_file(file_id) for file_id in ids]


def update_file(file_id: str, **patch: Any) -> None:
    with _LOCK:
        record = _FILES.get(file_id)
        if record is None:
            return
        for key, value in patch.items():
            setattr(record, key, value)
        _persist(record)


def delete_file(file_id: str) -> None:
    with _LOCK:
        record = _FILES.pop(file_id, None)
    if record is not None:
        shutil.rmtree(Path(record.path).parent, ignore_errors=True)


def _first_page_size(pdf_path: str) -> tuple[int, int] | None:
    try:
        from pypdf import PdfReader

        page = PdfReader(pdf_path, strict=False).pages[0]
        box = page.mediabox
        width, height = float(box.width), float(box.height)
        if int(page.rotation or 0) % 180 == 90:
            width, height = height, width
        return round(width), round(height)
    except Exception:
        return None


def describe_file(record: StoredFile) -> StoredFile:
    try:
        if record.kind == "pdf":
            from .render import read_pdf_info

            info = read_pdf_info(record.path)
            if info["pages"] > 0:
                update_file(record.id, pages=info["pages"])
                record.pages = info["pages"]
            size = _first_page_size(record.path)
            if size:
                update_file(record.id, width=round(size[0]), height=round(size[1]))
                record.width, record.height = round(size[0]), round(size[1])
        elif record.kind == "image":
            try:
                with Image.open(record.path) as image:
                    width, height = image.size
            except Exception:
                width = height = 0
                try:
                    from .caps import find_magick

                    magick = find_magick()
                    if magick:
                        result = subprocess.run(
                            [magick, "identify", "-format", "%w %h", record.path + "[0]"],
                            capture_output=True,
                            text=True,
                            timeout=30,
                            check=False,
                        )
                        parts = (result.stdout or "").split()
                        if len(parts) >= 2:
                            width, height = int(parts[0]), int(parts[1])
                except Exception:
                    pass
            if width and height:
                update_file(record.id, width=width, height=height)
                record.width, record.height = width, height
    except Exception:
        pass
    return record


def sweep() -> dict[str, int]:
    now = time.time() * 1000
    uploads = results = 0
    with _LOCK:
        expired = [file_id for file_id, record in _FILES.items() if now - record.created_at > RETENTION_MS]
    for file_id in expired:
        delete_file(file_id)
        uploads += 1
    try:
        for entry in RESULT_DIR.iterdir():
            if entry.is_dir() and now - entry.stat().st_mtime * 1000 > RETENTION_MS:
                shutil.rmtree(entry, ignore_errors=True)
                results += 1
    except OSError:
        pass
    try:
        for batch in UPLOAD_DIR.iterdir():
            if not batch.is_dir():
                continue
            known = any(Path(record.path).parent.parent == batch for record in _FILES.values())
            if not known and now - batch.stat().st_mtime * 1000 > 60 * 60 * 1000:
                shutil.rmtree(batch, ignore_errors=True)
    except OSError:
        pass
    try:
        thumbs = CACHE_DIR / "thumbnails"
        for entry in thumbs.iterdir():
            if entry.is_file() and now - entry.stat().st_mtime * 1000 > RETENTION_MS:
                entry.unlink(missing_ok=True)
    except OSError:
        pass
    try:
        for entry in (TMP_DIR / "jobs").iterdir():
            if entry.is_dir() and now - entry.stat().st_mtime * 1000 > RETENTION_MS:
                shutil.rmtree(entry, ignore_errors=True)
    except OSError:
        pass
    return {"uploads": uploads, "results": results}


def stats() -> dict[str, int]:
    with _LOCK:
        return {"files": len(_FILES)}
