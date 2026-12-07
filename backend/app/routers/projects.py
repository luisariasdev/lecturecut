from __future__ import annotations

import json
import re
import shutil
from pathlib import Path
from typing import Iterator

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import JSONResponse, StreamingResponse
from pydantic import BaseModel

from app.config import (
    DEFAULT_WHISPER_LANGUAGE,
    DEFAULT_WHISPER_MODEL,
    VIDEO_EXTENSIONS,
    VIDEOS_INPUT_DIR,
    ensure_directories,
    resolve_project_path,
    to_project_path,
)
from app.models.job import JobState
from app.models.project import InputVideoInfo, MediaInfo, Project, ProjectSummary
from app.services.ffmpeg_proxy import generate_proxy, generate_waveform, probe_video
from app.services.job_manager import JobCancelledError, job_manager
from app.services.silence import detect_silences, merge_with_manual_cuts
from app.services.storage import (
    ensure_default_preset,
    list_projects,
    load_preset,
    load_project,
    project_dir,
    save_project,
    slugify,
)
from app.services.transcribe import transcribe_video

router = APIRouter(prefix="/api", tags=["projects"])

_RANGE_RE = re.compile(r"bytes=(\d*)-(\d*)")


class IngestRequest(BaseModel):
    filename: str
    name: str | None = None
    preset_name: str = "default"
    run_silence_detection: bool = True
    run_transcription: bool = False
    whisper_model: str = DEFAULT_WHISPER_MODEL
    language: str = DEFAULT_WHISPER_LANGUAGE


class IngestResponse(BaseModel):
    project: Project
    job: JobState


@router.get("/inputs", response_model=list[InputVideoInfo])
def list_input_videos() -> list[InputVideoInfo]:
    ensure_directories()
    existing_by_path: dict[str, str] = {}
    for proj in list_projects():
        existing_by_path[proj.media.original_path] = proj.id

    videos: list[InputVideoInfo] = []
    for entry in sorted(VIDEOS_INPUT_DIR.iterdir()):
        if entry.is_file() and entry.suffix.lower() in VIDEO_EXTENSIONS:
            rel = to_project_path(entry)
            videos.append(
                InputVideoInfo(
                    filename=entry.name,
                    path=rel,
                    size_bytes=entry.stat().st_size,
                    existing_project_id=existing_by_path.get(rel),
                )
            )
    return videos


@router.get("/projects", response_model=list[ProjectSummary])
def get_projects() -> list[ProjectSummary]:
    summaries: list[ProjectSummary] = []
    for p in list_projects():
        proxy_exists = bool(p.media.proxy_path and resolve_project_path(p.media.proxy_path).exists())
        summaries.append(
            ProjectSummary(
                id=p.id,
                name=p.name,
                updated_at=p.updated_at,
                duration=p.media.duration,
                original_path=p.media.original_path,
                has_proxy=proxy_exists,
                cuts_count=len(p.cuts),
                has_transcription=len(p.transcription.segments) > 0,
                overlays_count=len(p.overlays),
            )
        )
    return summaries


@router.post("/projects/ingest", response_model=IngestResponse)
def ingest_video(req: IngestRequest) -> IngestResponse:
    ensure_directories()
    ensure_default_preset()

    # Prevent path traversal outside VIDEOS_INPUT_DIR
    candidate = (VIDEOS_INPUT_DIR / req.filename).resolve()
    if candidate.parent != VIDEOS_INPUT_DIR.resolve() or not candidate.exists():
        raise HTTPException(status_code=404, detail=f"Input video '{req.filename}' not found in videos_input/")

    try:
        preset = load_preset(req.preset_name)
    except FileNotFoundError:
        preset = ensure_default_preset()

    base_id = slugify(req.name or candidate.stem)
    proj_id = base_id
    pdir = project_dir(proj_id)
    counter = 2
    while (pdir / "project.json").exists():
        existing = load_project(proj_id)
        if existing.media.original_path == to_project_path(candidate):
            break
        proj_id = f"{base_id}-{counter}"
        pdir = project_dir(proj_id)
        counter += 1

    media = probe_video(candidate)
    proxy_path = pdir / "proxy.mp4"
    waveform_path = pdir / "waveform.json"

    project = Project(
        id=proj_id,
        name=req.name or candidate.stem,
        preset_name=preset.name,
        media=MediaInfo(
            **media.model_dump(exclude={"proxy_path", "waveform_path"}),
            proxy_path=to_project_path(proxy_path),
            waveform_path=to_project_path(waveform_path),
        ),
        silence_config=preset.silence_config.model_copy(deep=True),
        audio=preset.audio.model_copy(deep=True),
    )
    project.subtitles.style = preset.subtitle_style.model_copy(deep=True)
    save_project(project)

    job = job_manager.create_job("ingest", proj_id, message="Iniciando ingesta del vídeo...")

    def _worker(job_id: str) -> dict:
        current = load_project(proj_id)

        # Stage 1: Generate proxy (0 -> 60% if transcribing, else 0 -> 70%)
        proxy_weight = 55.0 if req.run_transcription else 70.0
        job_manager.update_job(job_id, stage="proxy", progress=2.0, message="Generando proxy ligero 720p...")

        def _on_proxy(pct: float, speed: str | None) -> None:
            if job_manager.is_cancelled(job_id):
                raise JobCancelledError()
            overall = 2.0 + (pct / 100.0) * proxy_weight
            job_manager.update_job(
                job_id,
                stage="proxy",
                progress=overall,
                speed=speed,
                message=f"Generando proxy 720p ({pct:.0f}%)",
            )

        generate_proxy(
            candidate,
            proxy_path,
            duration=current.media.duration,
            on_progress=_on_proxy,
            register_process=lambda proc: job_manager.register_process(job_id, proc),
        )

        if job_manager.is_cancelled(job_id):
            raise JobCancelledError()

        # Stage 2: Extract waveform peaks
        wf_start = 2.0 + proxy_weight
        job_manager.update_job(
            job_id,
            stage="waveform",
            progress=wf_start,
            speed=None,
            message="Extrayendo forma de onda...",
        )
        generate_waveform(candidate, waveform_path, duration=current.media.duration)

        if job_manager.is_cancelled(job_id):
            raise JobCancelledError()

        # Stage 3: Silence detection
        sil_progress = wf_start + 10.0
        if req.run_silence_detection:
            job_manager.update_job(
                job_id,
                stage="silence",
                progress=sil_progress,
                message="Detectando silencios...",
            )
            silence_cuts = detect_silences(candidate, current.media.duration, current.silence_config)
            current = load_project(proj_id)
            current.cuts = merge_with_manual_cuts(current.cuts, silence_cuts)
            save_project(current)

        if job_manager.is_cancelled(job_id):
            raise JobCancelledError()

        # Stage 4: Optional transcription
        if req.run_transcription:
            tr_start = sil_progress + 8.0
            tr_span = 99.0 - tr_start

            def _on_tr(pct: float, msg: str) -> None:
                job_manager.update_job(
                    job_id,
                    stage="transcribe",
                    progress=tr_start + (pct / 100.0) * tr_span,
                    message=msg,
                )

            transcription = transcribe_video(
                candidate,
                duration=current.media.duration,
                model_size=req.whisper_model,
                language=req.language,
                on_progress=_on_tr,
                is_cancelled=lambda: job_manager.is_cancelled(job_id),
            )
            current = load_project(proj_id)
            current.transcription = transcription
            save_project(current)

        return {"project_id": proj_id}

    job_manager.run_in_background(job, _worker)
    return IngestResponse(project=project, job=job)


@router.get("/projects/{project_id}", response_model=Project)
def get_project(project_id: str) -> Project:
    try:
        return load_project(project_id)
    except FileNotFoundError:
        raise HTTPException(status_code=404, detail=f"Project '{project_id}' not found")


@router.put("/projects/{project_id}", response_model=Project)
def update_project(project_id: str, payload: Project) -> Project:
    if payload.id != project_id:
        raise HTTPException(status_code=400, detail="Project ID in payload does not match URL")
    try:
        existing = load_project(project_id)
    except FileNotFoundError:
        raise HTTPException(status_code=404, detail=f"Project '{project_id}' not found")

    # Keep original creation timestamp immutable
    payload.created_at = existing.created_at
    return save_project(payload)


@router.delete("/projects/{project_id}")
def delete_project(project_id: str) -> dict[str, str]:
    pdir = project_dir(project_id)
    if not pdir.exists():
        raise HTTPException(status_code=404, detail=f"Project '{project_id}' not found")
    shutil.rmtree(pdir)
    return {"status": "deleted", "id": project_id}


def _file_chunk_iterator(path: Path, start: int, end: int, chunk_size: int = 1024 * 512) -> Iterator[bytes]:
    with path.open("rb") as fh:
        fh.seek(start)
        remaining = end - start + 1
        while remaining > 0:
            data = fh.read(min(chunk_size, remaining))
            if not data:
                break
            remaining -= len(data)
            yield data


@router.get("/projects/{project_id}/proxy")
def stream_proxy(project_id: str, request: Request) -> StreamingResponse:
    try:
        project = load_project(project_id)
    except FileNotFoundError:
        raise HTTPException(status_code=404, detail=f"Project '{project_id}' not found")

    proxy_path = resolve_project_path(project.media.proxy_path)
    if not proxy_path.exists():
        raise HTTPException(status_code=404, detail="Proxy video not generated yet")

    file_size = proxy_path.stat().st_size
    range_header = request.headers.get("range")

    if not range_header:
        return StreamingResponse(
            _file_chunk_iterator(proxy_path, 0, file_size - 1),
            media_type="video/mp4",
            headers={
                "Accept-Ranges": "bytes",
                "Content-Length": str(file_size),
            },
        )

    match = _RANGE_RE.match(range_header.strip())
    if not match:
        raise HTTPException(status_code=416, detail="Invalid Range header")

    start_str, end_str = match.groups()
    start = int(start_str) if start_str else 0
    end = int(end_str) if end_str else file_size - 1
    end = min(end, file_size - 1)

    if start >= file_size or start > end:
        raise HTTPException(status_code=416, detail="Requested Range Not Satisfiable")

    content_length = end - start + 1
    return StreamingResponse(
        _file_chunk_iterator(proxy_path, start, end),
        status_code=206,
        media_type="video/mp4",
        headers={
            "Content-Range": f"bytes {start}-{end}/{file_size}",
            "Accept-Ranges": "bytes",
            "Content-Length": str(content_length),
        },
    )


@router.get("/projects/{project_id}/waveform")
def get_waveform(project_id: str) -> JSONResponse:
    try:
        project = load_project(project_id)
    except FileNotFoundError:
        raise HTTPException(status_code=404, detail=f"Project '{project_id}' not found")

    wf_path = resolve_project_path(project.media.waveform_path)
    if not wf_path.exists():
        raise HTTPException(status_code=404, detail="Waveform not generated yet")

    return JSONResponse(content=json.loads(wf_path.read_text(encoding="utf-8")))
