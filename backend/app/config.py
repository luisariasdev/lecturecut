from __future__ import annotations

import os
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parents[2]
DATA_DIR = Path(os.environ.get("DATA_DIR", str(ROOT_DIR / "lectures"))).resolve()

VIDEOS_INPUT_DIR = DATA_DIR / "videos_input"
VIDEOS_OUTPUT_DIR = DATA_DIR / "videos_output"
PROJECTS_DIR = DATA_DIR / "projects"
PRESETS_DIR = DATA_DIR / "presets"

VIDEO_EXTENSIONS = {".mp4", ".mkv", ".mov", ".webm", ".avi", ".m4v"}

DEFAULT_WHISPER_MODEL = os.environ.get("WHISPER_MODEL", "small")
DEFAULT_WHISPER_LANGUAGE = os.environ.get("WHISPER_LANGUAGE", "es")


def ensure_directories() -> None:
    for directory in (VIDEOS_INPUT_DIR, VIDEOS_OUTPUT_DIR, PROJECTS_DIR, PRESETS_DIR):
        directory.mkdir(parents=True, exist_ok=True)


def to_project_path(path: Path) -> str:
    """Return path relative to ROOT_DIR when possible, else absolute POSIX string."""
    resolved = path.resolve()
    try:
        return resolved.relative_to(ROOT_DIR).as_posix()
    except ValueError:
        return resolved.as_posix()


def resolve_project_path(path_str: str) -> Path:
    """Resolve a path stored in project.json (relative to ROOT_DIR or absolute)."""
    p = Path(path_str)
    if p.is_absolute():
        return p
    return (ROOT_DIR / p).resolve()
