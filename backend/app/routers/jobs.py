from __future__ import annotations

import json

from fastapi import APIRouter, HTTPException
from fastapi.responses import StreamingResponse

from app.models.job import JobState
from app.services.job_manager import job_manager

router = APIRouter(prefix="/api/jobs", tags=["jobs"])


@router.get("", response_model=list[JobState])
def list_jobs(project_id: str | None = None) -> list[JobState]:
    return job_manager.list_jobs(project_id=project_id)


@router.get("/{job_id}", response_model=JobState)
def get_job(job_id: str) -> JobState:
    job = job_manager.get_job(job_id)
    if not job:
        raise HTTPException(status_code=404, detail=f"Job '{job_id}' not found")
    return job


@router.post("/{job_id}/cancel")
def cancel_job(job_id: str) -> dict[str, str]:
    if not job_manager.cancel_job(job_id):
        raise HTTPException(status_code=404, detail=f"Job '{job_id}' not found")
    return {"status": "cancelled", "id": job_id}


@router.get("/{job_id}/events")
async def stream_job_events(job_id: str) -> StreamingResponse:
    if not job_manager.get_job(job_id):
        raise HTTPException(status_code=404, detail=f"Job '{job_id}' not found")

    async def _event_stream():
        async for state in job_manager.subscribe(job_id):
            payload = json.dumps(state.model_dump(mode="json"), ensure_ascii=False)
            yield f"data: {payload}\n\n"

    return StreamingResponse(
        _event_stream(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )
