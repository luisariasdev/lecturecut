from __future__ import annotations

from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.config import DATA_DIR, ensure_directories
from app.routers import analysis, export, jobs, presets, projects
from app.services.ffmpeg_proxy import has_nvenc
from app.services.storage import ensure_default_preset
from app.services.transcribe import detect_whisper_device


@asynccontextmanager
async def lifespan(_app: FastAPI):
    ensure_directories()
    ensure_default_preset()
    yield


app = FastAPI(
    title="MathVideo Studio API",
    version="0.1.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(projects.router)
app.include_router(analysis.router)
app.include_router(export.router)
app.include_router(presets.router)
app.include_router(jobs.router)


@app.get("/api/health")
def health() -> dict:
    whisper_device, whisper_compute = detect_whisper_device()
    return {
        "status": "ok",
        "data_dir": str(DATA_DIR),
        "nvenc_available": has_nvenc(),
        "whisper_device": whisper_device,
        "whisper_compute_type": whisper_compute,
    }
