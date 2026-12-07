from __future__ import annotations

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from app.config import DEFAULT_WHISPER_LANGUAGE, DEFAULT_WHISPER_MODEL, resolve_project_path
from app.models.job import JobState
from app.models.project import Project, SilenceConfig
from app.services.job_manager import job_manager
from app.services.silence import detect_silences, merge_with_manual_cuts
from app.services.storage import load_project, save_project
from app.services.transcribe import transcribe_video

router = APIRouter(prefix="/api/projects/{project_id}", tags=["analysis"])


class DetectSilenceRequest(BaseModel):
    silence_config: SilenceConfig | None = None


class TranscribeRequest(BaseModel):
    model: str = DEFAULT_WHISPER_MODEL
    language: str = DEFAULT_WHISPER_LANGUAGE


@router.post("/detect-silence", response_model=Project)
def run_detect_silence(project_id: str, req: DetectSilenceRequest | None = None) -> Project:
    try:
        project = load_project(project_id)
    except FileNotFoundError:
        raise HTTPException(status_code=404, detail=f"Project '{project_id}' not found")

    cfg = req.silence_config if (req and req.silence_config) else project.silence_config
    original_path = resolve_project_path(project.media.original_path)
    if not original_path.exists():
        raise HTTPException(status_code=404, detail="Original video file not found")

    silence_cuts = detect_silences(original_path, project.media.duration, cfg)
    project.silence_config = cfg
    project.cuts = merge_with_manual_cuts(project.cuts, silence_cuts)
    return save_project(project)


@router.post("/transcribe", response_model=JobState)
def start_transcription(project_id: str, req: TranscribeRequest | None = None) -> JobState:
    try:
        project = load_project(project_id)
    except FileNotFoundError:
        raise HTTPException(status_code=404, detail=f"Project '{project_id}' not found")

    original_path = resolve_project_path(project.media.original_path)
    if not original_path.exists():
        raise HTTPException(status_code=404, detail="Original video file not found")

    model_size = req.model if req else DEFAULT_WHISPER_MODEL
    language = req.language if req else DEFAULT_WHISPER_LANGUAGE

    job = job_manager.create_job("transcribe", project_id, message="Iniciando transcripción...")

    def _worker(job_id: str) -> dict:
        transcription = transcribe_video(
            original_path,
            duration=project.media.duration,
            model_size=model_size,
            language=language,
            on_progress=lambda pct, msg: job_manager.update_job(
                job_id,
                stage="transcribe",
                progress=pct,
                message=msg,
            ),
            is_cancelled=lambda: job_manager.is_cancelled(job_id),
        )
        fresh = load_project(project_id)
        fresh.transcription = transcription
        save_project(fresh)
        return {
            "project_id": project_id,
            "segments_count": len(transcription.segments),
            "language": transcription.language,
            "model": transcription.model,
        }

    job_manager.run_in_background(job, _worker)
    return job
