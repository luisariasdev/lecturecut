from __future__ import annotations

from fastapi import APIRouter, HTTPException

from app.models.preset import Preset
from app.services.storage import delete_preset, list_presets, load_preset, save_preset

router = APIRouter(prefix="/api/presets", tags=["presets"])


@router.get("", response_model=list[Preset])
def get_presets() -> list[Preset]:
    return list_presets()


@router.get("/{name}", response_model=Preset)
def get_preset(name: str) -> Preset:
    try:
        return load_preset(name)
    except FileNotFoundError:
        raise HTTPException(status_code=404, detail=f"Preset '{name}' not found")


@router.post("", response_model=Preset)
def upsert_preset(preset: Preset) -> Preset:
    return save_preset(preset)


@router.delete("/{name}")
def remove_preset(name: str) -> dict[str, str]:
    try:
        delete_preset(name)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except FileNotFoundError:
        raise HTTPException(status_code=404, detail=f"Preset '{name}' not found")
    return {"status": "deleted", "name": name}
