from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field

from app.models.project import utc_now_iso


class JobState(BaseModel):
    id: str
    kind: Literal["ingest", "silence", "transcribe", "export_preview", "export_final"]
    project_id: str
    status: Literal["queued", "running", "completed", "failed", "cancelled"] = "queued"
    progress: float = Field(default=0.0, ge=0.0, le=100.0)
    stage: str = ""
    message: str = ""
    speed: str | None = None
    result: dict[str, Any] | None = None
    error: str | None = None
    created_at: str = Field(default_factory=utc_now_iso)
    updated_at: str = Field(default_factory=utc_now_iso)
