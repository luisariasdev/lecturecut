from __future__ import annotations

import json
import os
import re
import tempfile
import unicodedata
from pathlib import Path

from app.config import PRESETS_DIR, PROJECTS_DIR, ensure_directories
from app.models.preset import Preset
from app.models.project import Project, utc_now_iso


def slugify(value: str) -> str:
    normalized = unicodedata.normalize("NFKD", value).encode("ascii", "ignore").decode("ascii")
    slug = re.sub(r"[^a-zA-Z0-9]+", "-", normalized.lower()).strip("-")
    return slug or "project"


def _atomic_write_json(path: Path, data: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp_name = tempfile.mkstemp(dir=str(path.parent), prefix=f".{path.name}.", suffix=".tmp")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as fh:
            json.dump(data, fh, indent=2, ensure_ascii=False)
            fh.flush()
            os.fsync(fh.fileno())
        os.replace(tmp_name, path)
    except Exception:
        if os.path.exists(tmp_name):
            os.unlink(tmp_name)
        raise


def project_dir(project_id: str) -> Path:
    return PROJECTS_DIR / project_id


def project_json_path(project_id: str) -> Path:
    return project_dir(project_id) / "project.json"


def load_project(project_id: str) -> Project:
    path = project_json_path(project_id)
    if not path.exists():
        raise FileNotFoundError(f"Project '{project_id}' not found")
    data = json.loads(path.read_text(encoding="utf-8"))
    return Project.model_validate(data)


def save_project(project: Project) -> Project:
    project.updated_at = utc_now_iso()
    _atomic_write_json(project_json_path(project.id), project.model_dump(mode="json"))
    return project


def list_projects() -> list[Project]:
    ensure_directories()
    projects: list[Project] = []
    for child in sorted(PROJECTS_DIR.iterdir()):
        pjson = child / "project.json"
        if child.is_dir() and pjson.exists():
            try:
                projects.append(Project.model_validate(json.loads(pjson.read_text(encoding="utf-8"))))
            except Exception:
                continue
    projects.sort(key=lambda p: p.updated_at, reverse=True)
    return projects


def ensure_default_preset() -> Preset:
    ensure_directories()
    default_path = PRESETS_DIR / "default.json"
    if not default_path.exists():
        preset = Preset(
            name="default",
            description="Preset estándar para clases de matemáticas (-35 dB, 150 ms padding, loudnorm -16 LUFS)",
        )
        _atomic_write_json(default_path, preset.model_dump(mode="json"))
        return preset
    return Preset.model_validate(json.loads(default_path.read_text(encoding="utf-8")))


def list_presets() -> list[Preset]:
    ensure_default_preset()
    presets: list[Preset] = []
    for file_path in sorted(PRESETS_DIR.glob("*.json")):
        try:
            presets.append(Preset.model_validate(json.loads(file_path.read_text(encoding="utf-8"))))
        except Exception:
            continue
    return presets


def load_preset(name: str) -> Preset:
    ensure_default_preset()
    slug = slugify(name)
    path = PRESETS_DIR / f"{slug}.json"
    if not path.exists():
        raise FileNotFoundError(f"Preset '{name}' not found")
    return Preset.model_validate(json.loads(path.read_text(encoding="utf-8")))


def save_preset(preset: Preset) -> Preset:
    ensure_directories()
    slug = slugify(preset.name)
    preset.name = slug
    path = PRESETS_DIR / f"{slug}.json"
    _atomic_write_json(path, preset.model_dump(mode="json"))
    return preset


def delete_preset(name: str) -> None:
    slug = slugify(name)
    if slug == "default":
        raise ValueError("Cannot delete the default preset")
    path = PRESETS_DIR / f"{slug}.json"
    if not path.exists():
        raise FileNotFoundError(f"Preset '{name}' not found")
    path.unlink()
