from __future__ import annotations

import re
from pathlib import Path
from typing import Iterator, Literal

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import StreamingResponse
from pydantic import BaseModel

from app.config import VIDEOS_OUTPUT_DIR, ensure_directories, to_project_path
from app.models.job import JobState
from app.services.exporter import export_project
from app.services.job_manager import job_manager
from app.services.storage import load_project

router = APIRouter(prefix="/api", tags=["export"])

_RANGE_RE = re.compile(r"bytes=(\d*)-(\d*)")


class ExportRequest(BaseModel):
    mode: Literal["preview_60s", "final"] = "final"
    start_time: float = 0.0
    output_filename: str | None = None


class ExportedFileInfo(BaseModel):
    filename: str
    path: str
    size_bytes: int
    modified_at: float
    url: str


@router.post("/projects/{project_id}/export", response_model=JobState)
def start_export(project_id: str, req: ExportRequest) -> JobState:
    try:
        project = load_project(project_id)
    except FileNotFoundError:
        raise HTTPException(status_code=404, detail=f"Project '{project_id}' not found")

    kind = "export_preview" if req.mode == "preview_60s" else "export_final"
    label = "Exportación prueba (60s)" if req.mode == "preview_60s" else "Exportación final"
    job = job_manager.create_job(kind, project_id, message=f"Iniciando {label.lower()}...")

    def _worker(job_id: str) -> dict:
        fresh = load_project(project_id)
        res = export_project(
            fresh,
            mode=req.mode,
            start_time=req.start_time,
            output_filename=req.output_filename,
            on_progress=lambda pct, msg, speed: job_manager.update_job(
                job_id,
                stage="export",
                progress=pct,
                message=msg,
                speed=speed,
            ),
            register_process=lambda proc: job_manager.register_process(job_id, proc),
            is_cancelled=lambda: job_manager.is_cancelled(job_id),
        )
        return {
            "filename": res.filename,
            "path": res.relative_path,
            "url": f"/api/exports/{res.filename}",
            "duration": res.duration,
            "file_size_bytes": res.file_size_bytes,
            "segments_count": res.segments_count,
            "overlays_count": res.overlays_count,
        }

    job_manager.run_in_background(job, _worker)
    return job


@router.get("/projects/{project_id}/exports", response_model=list[ExportedFileInfo])
def list_project_exports(project_id: str) -> list[ExportedFileInfo]:
    ensure_directories()
    files: list[ExportedFileInfo] = []
    prefix = f"{project_id}_"
    for entry in VIDEOS_OUTPUT_DIR.glob("*.mp4"):
        if entry.name.startswith(prefix):
            stat = entry.stat()
            files.append(
                ExportedFileInfo(
                    filename=entry.name,
                    path=to_project_path(entry),
                    size_bytes=stat.st_size,
                    modified_at=stat.st_mtime,
                    url=f"/api/exports/{entry.name}",
                )
            )
    files.sort(key=lambda f: f.modified_at, reverse=True)
    return files


def _chunk_iter(path: Path, start: int, end: int, chunk_size: int = 1024 * 512) -> Iterator[bytes]:
    with path.open("rb") as fh:
        fh.seek(start)
        remaining = end - start + 1
        while remaining > 0:
            data = fh.read(min(chunk_size, remaining))
            if not data:
                break
            remaining -= len(data)
            yield data


@router.get("/exports/{filename}")
def stream_exported_file(filename: str, request: Request) -> StreamingResponse:
    target = (VIDEOS_OUTPUT_DIR / Path(filename).name).resolve()
    if target.parent != VIDEOS_OUTPUT_DIR.resolve() or not target.exists():
        raise HTTPException(status_code=404, detail="Exported file not found")

    file_size = target.stat().st_size
    range_header = request.headers.get("range")
    if not range_header:
        return StreamingResponse(
            _chunk_iter(target, 0, file_size - 1),
            media_type="video/mp4",
            headers={
                "Accept-Ranges": "bytes",
                "Content-Length": str(file_size),
                "Content-Disposition": f'inline; filename="{target.name}"',
            },
        )

    match = _RANGE_RE.match(range_header.strip())
    if not match:
        raise HTTPException(status_code=416, detail="Invalid Range header")
    s_str, e_str = match.groups()
    start = int(s_str) if s_str else 0
    end = min(int(e_str) if e_str else file_size - 1, file_size - 1)
    if start >= file_size or start > end:
        raise HTTPException(status_code=416, detail="Requested Range Not Satisfiable")

    return StreamingResponse(
        _chunk_iter(target, start, end),
        status_code=206,
        media_type="video/mp4",
        headers={
            "Content-Range": f"bytes {start}-{end}/{file_size}",
            "Accept-Ranges": "bytes",
            "Content-Length": str(end - start + 1),
        },
    )
