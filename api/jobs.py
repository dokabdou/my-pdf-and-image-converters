from __future__ import annotations

import shutil
import threading
import time
import zipfile
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from .config import JOB_CONCURRENCY, RESULT_DIR, RETENTION_MS, TMP_DIR
from .errors import AppError, as_app_error, not_found
from .store import new_id, sanitize_name
from .tool_types import ToolContext, ToolHandler, ToolResult

_JOBS: dict[str, Job] = {}
_LOCK = threading.RLock()
_EXECUTOR = ThreadPoolExecutor(max_workers=JOB_CONCURRENCY, thread_name_prefix="dok-uments-job")


@dataclass
class Output:
    id: str
    name: str
    size: int
    mime: str
    path: str

    def public(self) -> dict[str, Any]:
        return {"id": self.id, "name": self.name, "size": self.size, "mime": self.mime}


@dataclass
class Job:
    id: str
    tool_id: str
    input_ids: list[str]
    status: str = "queued"
    progress: float = 0.0
    stage: str | None = None
    outputs: list[Output] = field(default_factory=list)
    summary: str | None = None
    meta: dict[str, Any] | None = None
    error: dict[str, str] | None = None
    created_at: float = field(default_factory=lambda: time.time() * 1000)
    started_at: float | None = None
    finished_at: float | None = None

    def public(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "toolId": self.tool_id,
            "status": self.status,
            "progress": self.progress,
            "stage": self.stage,
            "summary": self.summary,
            "meta": self.meta,
            "error": self.error,
            "outputs": [output.public() for output in self.outputs],
        }


def create_job(tool_id: str, input_ids: list[str]) -> Job:
    job = Job(id=new_id(), tool_id=tool_id, input_ids=list(input_ids))
    with _LOCK:
        _JOBS[job.id] = job
    (RESULT_DIR / job.id).mkdir(parents=True, exist_ok=True)
    return job


def get_job(job_id: str) -> Job:
    with _LOCK:
        job = _JOBS.get(job_id)
    if job is None:
        raise not_found("Tâche introuvable ou expirée.")
    return job


def update_job(job_id: str, **patch: Any) -> None:
    with _LOCK:
        job = _JOBS.get(job_id)
        if job is None:
            return
        for key, value in patch.items():
            setattr(job, key, value)


def _add_output(job: Job, source: str, name: str) -> Output:
    directory = RESULT_DIR / job.id
    directory.mkdir(parents=True, exist_ok=True)
    output_id = new_id(10)
    target = directory / f"{output_id}-{sanitize_name(name, 'resultat').replace(' ', '-')}"
    shutil.copyfile(source, target)
    from .store import mime_for

    output = Output(
        id=output_id,
        name=sanitize_name(name, "resultat"),
        size=target.stat().st_size,
        mime=mime_for(Path(name).suffix.lstrip(".").lower()),
        path=str(target),
    )
    with _LOCK:
        job.outputs.append(output)
    return output


def _bundle(job: Job, result: ToolResult, work_dir: Path, fallback_base: str) -> None:
    if not result.outputs:
        raise AppError("Aucun fichier n'a été produit.", status=500, code="no_output")
    if len(result.outputs) == 1:
        _add_output(job, result.outputs[0].path, result.outputs[0].name)
        return

    zip_name = result.zip_name or f"{fallback_base}.zip"
    zip_path = work_dir / zip_name
    used: set[str] = set()
    with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=6) as archive:
        for output in result.outputs:
            name = output.name
            if name in used:
                stem, suffix = Path(name).stem, Path(name).suffix
                index = 2
                while f"{stem}-{index}{suffix}" in used:
                    index += 1
                name = f"{stem}-{index}{suffix}"
            used.add(name)
            archive.write(output.path, arcname=name)
    _add_output(job, str(zip_path), zip_name)


def enqueue(job: Job, handler: ToolHandler, context: ToolContext) -> None:
    _EXECUTOR.submit(_run, job, handler, context)


def _run(job: Job, handler: ToolHandler, context: ToolContext) -> None:
    work_dir = Path(context.work_dir)
    started = time.time()
    last_update = 0.0

    def progress(value: float, stage: str | None = None) -> None:
        nonlocal last_update
        now = time.time()
        if value < 1 and now - last_update < 0.12:
            return
        last_update = now
        update_job(
            job.id,
            status="running",
            progress=max(0.01, min(1.0, float(value))),
            stage=stage,
        )

    context.progress = progress
    update_job(job.id, status="running", started_at=started * 1000, progress=0.01)

    try:
        result = handler(context)
        _bundle(job, result, work_dir, context.files[0].name.rsplit(".", 1)[0] if context.files else job.tool_id)
        update_job(
            job.id,
            status="done",
            progress=1.0,
            summary=result.summary,
            meta=result.meta,
            finished_at=time.time() * 1000,
        )
    except BaseException as error:  # noqa: BLE001 - surface every handler failure as a job error
        app_error = as_app_error(error)
        update_job(
            job.id,
            status="error",
            progress=1.0,
            error={"code": app_error.code, "message": app_error.message},
            finished_at=time.time() * 1000,
        )
    finally:
        shutil.rmtree(work_dir, ignore_errors=True)


def sweep_jobs() -> int:
    now = time.time() * 1000
    removed = 0
    with _LOCK:
        expired = [
            job_id
            for job_id, job in _JOBS.items()
            if now - job.created_at > RETENTION_MS and job.status in {"done", "error"}
        ]
        for job_id in expired:
            _JOBS.pop(job_id, None)
            removed += 1
    return removed


def jobs_tmp_dir(job_id: str) -> Path:
    path = TMP_DIR / "jobs" / job_id
    path.mkdir(parents=True, exist_ok=True)
    return path
