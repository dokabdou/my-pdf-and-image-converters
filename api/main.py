from __future__ import annotations

import asyncio
import mimetypes
import shutil
import sys
import threading
import time
from pathlib import Path
from typing import Any
from urllib.parse import quote

try:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    sys.stderr.reconfigure(encoding="utf-8", errors="replace")
except Exception:
    pass

from fastapi import FastAPI, File, Request, UploadFile
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse, PlainTextResponse, Response
from PIL import Image
from pydantic import BaseModel
from starlette.exceptions import HTTPException as StarletteHTTPException

from .catalog import TOOL_BY_ID, default_options, visible_option_ids
from .caps import get_caps
from .config import (
    BLOCKED_EXTENSIONS,
    CLIENT_DIST,
    CACHE_DIR,
    MAX_FILE_BYTES,
    MAX_FILES_PER_UPLOAD,
    MAX_TOTAL_BYTES,
    RETENTION_MS,
    VERSION,
    ensure_data_dirs,
    kind_of,
)
from .errors import AppError, as_app_error, bad_request, not_found, unprocessable
from .imaging import open_image
from .jobs import create_job, enqueue, get_job, jobs_tmp_dir, sweep_jobs
from .render import read_pdf_info, render_thumbnail
from .store import (
    create_batch_dir,
    delete_file,
    describe_file,
    get_file,
    list_files,
    load_uploads,
    new_id,
    register_file,
    sanitize_name,
    sweep,
)
from .tool_types import ToolContext
from .tools import handler_for, missing_handlers

CSP = (
    "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; "
    "script-src 'self'; font-src 'self' data:; connect-src 'self'; object-src 'none'; "
    "base-uri 'self'; form-action 'self'; frame-ancestors 'self'"
)

app = FastAPI(title="Dok-uments", version=VERSION, docs_url=None, redoc_url=None)


class ToolRequest(BaseModel):
    files: list[str] = []
    options: dict[str, Any] = {}
    extras: dict[str, str] = {}


@app.middleware("http")
async def headers_and_log(request: Request, call_next):  # type: ignore[no-untyped-def]
    started = time.perf_counter()
    response: Response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Referrer-Policy"] = "no-referrer"
    response.headers["X-Frame-Options"] = "SAMEORIGIN"
    response.headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()"
    response.headers["Content-Security-Policy"] = CSP
    path = request.url.path
    if path.startswith("/assets/"):
        response.headers["Cache-Control"] = "public, max-age=31536000, immutable"
    elif path.startswith("/api") and "/thumb" not in path:
        response.headers["Cache-Control"] = "no-store"
    elif path != "/healthz":
        response.headers.setdefault("Cache-Control", "no-cache")
    if path.startswith("/api") or path == "/healthz":
        elapsed = (time.perf_counter() - started) * 1000
        if response.status_code >= 400 or elapsed > 1500:
            print(f"{request.method} {request.url.path} -> {response.status_code} ({elapsed:.0f} ms)", flush=True)
    return response


@app.exception_handler(AppError)
async def app_error_handler(_request: Request, error: AppError):  # type: ignore[no-untyped-def]
    return JSONResponse(
        status_code=error.status,
        content={"error": {"code": error.code, "message": error.message}},
    )


@app.exception_handler(RequestValidationError)
async def validation_handler(_request: Request, error: RequestValidationError):  # type: ignore[no-untyped-def]
    return JSONResponse(
        status_code=400,
        content={"error": {"code": "invalid_request", "message": "Requête invalide."}},
    )


@app.exception_handler(StarletteHTTPException)
async def http_handler(_request: Request, error: StarletteHTTPException):  # type: ignore[no-untyped-def]
    if error.status_code == 404 and _request.url.path.startswith("/api"):
        return JSONResponse(
            status_code=404,
            content={"error": {"code": "not_found", "message": "Ressource introuvable."}},
        )
    return JSONResponse(
        status_code=error.status_code,
        content={"error": {"code": "http_error", "message": str(error.detail)}},
    )


@app.exception_handler(Exception)
async def unexpected_handler(request: Request, error: Exception):  # type: ignore[no-untyped-def]
    app_error = as_app_error(error)
    print(f"[dok-uments] erreur inattendue sur {request.url.path}: {error!r}", flush=True)
    return JSONResponse(
        status_code=app_error.status,
        content={"error": {"code": app_error.code, "message": app_error.message}},
    )


@app.get("/healthz")
async def healthz() -> PlainTextResponse:
    return PlainTextResponse("ok")


@app.get("/api/health")
async def health() -> dict[str, Any]:
    return {"ok": True, "name": "Dok-uments", "version": VERSION, "uptime": time.time() - STARTED}


@app.get("/api/capabilities")
async def capabilities() -> dict[str, Any]:
    caps = get_caps()
    return {
        "poppler": {"available": caps["poppler"]["available"], "version": caps["poppler"].get("version"), "hint": caps["poppler"].get("hint")},
        "magick": {"available": caps["magick"]["available"], "version": caps["magick"].get("version"), "hint": caps["magick"].get("hint")},
        "chrome": {"available": caps["chrome"]["available"], "hint": caps["chrome"].get("hint")},
        "tesseract": {"available": caps["tesseract"]["available"], "version": caps["tesseract"].get("version"), "hint": caps["tesseract"].get("hint")},
        "mutool": {"available": caps["mutool"]["available"], "version": caps["mutool"].get("version"), "hint": caps["mutool"].get("hint")},
        "sharp": {"available": True, "version": caps["sharp"].get("version")},
        "platform": caps["platform"],
        "version": VERSION,
        "limits": {
            "maxFileBytes": MAX_FILE_BYTES,
            "maxTotalBytes": MAX_TOTAL_BYTES,
            "retentionMs": RETENTION_MS,
        },
    }


@app.post("/api/upload")
async def upload(files: list[UploadFile] = File(...)) -> dict[str, Any]:
    if not files:
        raise bad_request("Aucun fichier reçu.", "no_files")
    if len(files) > MAX_FILES_PER_UPLOAD:
        raise bad_request(f"Maximum {MAX_FILES_PER_UPLOAD} fichiers par envoi.", "too_many_files")
    batch = create_batch_dir()
    stored = []
    total = 0
    try:
        for upload_file in files:
            original = upload_file.filename or "document"
            ext = Path(original).suffix.lstrip(".").lower()
            if ext in BLOCKED_EXTENSIONS:
                raise bad_request(f"Le format .{ext} n'est pas autorisé.", "blocked_extension")
            file_id = new_id()
            directory = batch / file_id
            directory.mkdir(parents=True, exist_ok=True)
            target = directory / ("source" + (f".{ext}" if ext else ""))
            size = 0
            with target.open("wb") as handle:
                while chunk := await upload_file.read(1024 * 1024):
                    size += len(chunk)
                    total += len(chunk)
                    if size > MAX_FILE_BYTES:
                        raise AppError(
                            f"Fichier trop volumineux (maximum {MAX_FILE_BYTES // (1024 * 1024)} Mo).",
                            status=413,
                            code="file_too_large",
                        )
                    if total > MAX_TOTAL_BYTES:
                        raise AppError(
                            f"Envoi trop volumineux (maximum {MAX_TOTAL_BYTES // (1024 * 1024)} Mo au total).",
                            status=413,
                            code="upload_too_large",
                        )
                    handle.write(chunk)
            record = register_file(
                batch_dir=batch,
                file_id=file_id,
                original_name=original,
                ext=ext,
                path=target,
                size=size,
            )
            describe_file(record)
            stored.append(record.public())
        return {"files": stored}
    except Exception:
        shutil.rmtree(batch, ignore_errors=True)
        raise
    finally:
        for upload_file in files:
            await upload_file.close()


@app.get("/api/files/{file_id}")
async def file_metadata(file_id: str) -> dict[str, Any]:
    return get_file(file_id).public()


@app.delete("/api/files/{file_id}")
async def file_delete(file_id: str) -> dict[str, bool]:
    delete_file(file_id)
    return {"ok": True}


def _thumb_path(file_id: str, page: int, width: int) -> Path:
    directory = CACHE_DIR / "thumbnails"
    directory.mkdir(parents=True, exist_ok=True)
    return directory / f"{file_id}-p{page}-w{width}.jpg"


@app.get("/api/files/{file_id}/thumb")
async def thumbnail(file_id: str, page: int = 1, width: int = 420) -> FileResponse:
    record = get_file(file_id)
    page = max(1, page)
    width = max(60, min(2000, width))
    cached = _thumb_path(record.id, page, width)
    if not cached.exists():
        if record.kind == "pdf":
            temporary = CACHE_DIR / "rendering" / f"{record.id}-{new_id(6)}"
            try:
                rendered = render_thumbnail(record.path, temporary, page, width)
                shutil.copyfile(rendered, cached)
            finally:
                shutil.rmtree(temporary, ignore_errors=True)
        else:
            image = open_image(record.path, record.ext, str(CACHE_DIR))
            image.thumbnail((width, width), Image.Resampling.LANCZOS)
            image.convert("RGB").save(cached, "JPEG", quality=80)
    return FileResponse(
        cached,
        media_type="image/jpeg",
        headers={"Cache-Control": "private, max-age=86400, immutable"},
    )


@app.get("/api/files/{file_id}/pages")
async def pages(file_id: str) -> dict[str, Any]:
    record = get_file(file_id)
    if record.kind != "pdf":
        raise bad_request("Ce fichier n'est pas un PDF.", "not_a_pdf")
    from pypdf import PdfReader

    reader = PdfReader(record.path, strict=False)
    result = []
    for index, page in enumerate(reader.pages):
        box = page.mediabox
        rotation = int(page.rotation or 0)
        width, height = float(box.width), float(box.height)
        if rotation in (90, 270):
            width, height = height, width
        result.append({"index": index, "width": width, "height": height, "rotation": rotation % 360})
    return {"pages": result, "count": len(result)}


def _validate_request(tool_id: str, body: ToolRequest) -> None:
    tool = TOOL_BY_ID.get(tool_id)
    if tool is None:
        raise not_found("Outil inconnu.", "unknown_tool")
    if len(body.files) < tool.min_files:
        raise bad_request(
            "Ajoutez au moins un fichier." if tool.min_files == 1 else f"Ajoutez au moins {tool.min_files} fichiers.",
            "not_enough_files",
        )
    if tool.max_files and len(body.files) > tool.max_files:
        raise bad_request(f"Cet outil accepte au maximum {tool.max_files} fichiers.", "too_many_files")
    caps = get_caps()
    if tool.requires:
        capability = caps.get(tool.requires) or {}
        if not capability.get("available"):
            raise AppError(
                f"Cet outil nécessite {tool.requires}. {capability.get('hint', '')}".strip(),
                status=422,
                code="missing_dependency",
            )
    for record in list_files(body.files):
        if record.ext not in tool.accept:
            raise bad_request(
                f"« {record.name} » n'est pas un format accepté par cet outil ({', '.join(tool.accept)}).",
                "unsupported_format",
            )
    for key, file_id in body.extras.items():
        extra = get_file(file_id)
        if extra.kind != "image":
            raise bad_request("Le fichier annexe doit être une image.", "invalid_extra")
    values = {**default_options(tool), **body.options}
    for option in tool.options:
        if option.kind != "file" or option.id not in visible_option_ids(tool, values):
            continue
        if not body.extras.get(option.id):
            raise bad_request(f"Ajoutez le fichier demandé : {option.label.get('fr', option.id)}.", "missing_extra")


@app.post("/api/tools/{tool_id}", status_code=202)
async def run_tool(tool_id: str, body: ToolRequest) -> dict[str, str]:
    _validate_request(tool_id, body)
    tool = TOOL_BY_ID[tool_id]
    handler = handler_for(tool_id)
    if handler is None:
        raise not_found("Outil inconnu.", "unknown_tool")
    files = list_files(body.files)
    extras = {key: get_file(value) for key, value in body.extras.items()}
    options = {**default_options(tool), **body.options}
    job = create_job(tool_id, body.files)
    context = ToolContext(
        files=files,
        extras=extras,
        options=options,
        work_dir=str(jobs_tmp_dir(job.id)),
        caps=get_caps(),
    )
    enqueue(job, handler, context)
    return {"jobId": job.id}


@app.get("/api/jobs/{job_id}")
async def job_status(job_id: str) -> dict[str, Any]:
    return get_job(job_id).public()


@app.get("/api/jobs/{job_id}/files/{output_id}")
async def job_download(job_id: str, output_id: str) -> FileResponse:
    job = get_job(job_id)
    output = next((item for item in job.outputs if item.id == output_id), None)
    if output is None or not Path(output.path).exists():
        raise not_found("Résultat introuvable ou expiré.")
    ascii_name = output.name.encode("ascii", "replace").decode("ascii").replace('"', "_")
    return FileResponse(
        output.path,
        media_type=output.mime,
        headers={
            "Content-Disposition": f'attachment; filename="{ascii_name}"; filename*=UTF-8\'\'{quote(output.name)}',
            "Content-Length": str(output.size),
        },
    )


@app.get("/{full_path:path}")
async def spa(full_path: str) -> Response:
    if full_path.startswith("api/"):
        return JSONResponse(
            status_code=404,
            content={"error": {"code": "not_found", "message": "Ressource introuvable."}},
        )
    if CLIENT_DIST.exists():
        candidate = (CLIENT_DIST / full_path).resolve()
        try:
            candidate.relative_to(CLIENT_DIST.resolve())
        except ValueError:
            candidate = CLIENT_DIST / "index.html"
        if full_path and candidate.is_file():
            return FileResponse(candidate)
        index = CLIENT_DIST / "index.html"
        if index.exists():
            return FileResponse(index, headers={"Cache-Control": "no-cache"})
    return JSONResponse(
        status_code=404,
        content={"error": {"code": "not_found", "message": "Interface non construite (npm run build)."}},
    )


STARTED = time.time()
_SWEEPER: threading.Thread | None = None


def _sweep_loop() -> None:
    while True:
        time.sleep(600)
        try:
            sweep()
            sweep_jobs()
        except Exception as error:
            print(f"[dok-uments] nettoyage: {error}", flush=True)


@app.on_event("startup")
async def startup() -> None:
    global _SWEEPER
    ensure_data_dirs()
    load_uploads()
    missing = missing_handlers()
    if missing:
        print(f"[dok-uments] outils sans moteur : {', '.join(missing)}", flush=True)
    caps = get_caps()
    print(
        f"[dok-uments] poppler={'ok' if caps['poppler']['available'] else 'absent'} "
        f"magick={'ok' if caps['magick']['available'] else 'absent'} "
        f"chrome={'ok' if caps['chrome']['available'] else 'absent'} "
        f"tesseract={'ok' if caps['tesseract']['available'] else 'absent'}",
        flush=True,
    )
    if _SWEEPER is None:
        _SWEEPER = threading.Thread(target=_sweep_loop, daemon=True)
        _SWEEPER.start()
