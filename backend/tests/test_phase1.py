from __future__ import annotations

import importlib
import subprocess
import time
from pathlib import Path

import pytest
from fastapi.testclient import TestClient


def _make_sample_video(output_path: Path) -> None:
    """Create a 6-second 1080p test video: 2s tone, 2s silence, 2s tone."""
    cmd = [
        "ffmpeg",
        "-y",
        "-hide_banner",
        "-loglevel",
        "error",
        "-f",
        "lavfi",
        "-i",
        "testsrc2=size=1280x720:rate=30:duration=6",
        "-f",
        "lavfi",
        "-i",
        "sine=frequency=440:duration=2",
        "-f",
        "lavfi",
        "-i",
        "anullsrc=r=48000:cl=mono:d=2",
        "-f",
        "lavfi",
        "-i",
        "sine=frequency=520:duration=2",
        "-filter_complex",
        "[1:a][2:a][3:a]concat=n=3:v=0:a=1[aout]",
        "-map",
        "0:v",
        "-map",
        "[aout]",
        "-c:v",
        "libx264",
        "-preset",
        "ultrafast",
        "-c:a",
        "aac",
        "-shortest",
        str(output_path),
    ]
    subprocess.run(cmd, check=True)


@pytest.fixture()
def client(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("DATA_DIR", str(tmp_path / "lectures"))

    # Reload modules so DATA_DIR picks up the tmp_path
    import app.config as config
    import app.services.storage as storage
    import app.routers.projects as projects_router
    import app.routers.analysis as analysis_router
    import app.routers.presets as presets_router
    import app.main as main_mod

    for mod in (config, storage, projects_router, analysis_router, presets_router, main_mod):
        importlib.reload(mod)

    config.ensure_directories()
    _make_sample_video(config.VIDEOS_INPUT_DIR / "clase_prueba.mp4")

    with TestClient(main_mod.app) as c:
        yield c


def test_health_and_inputs(client: TestClient):
    resp = client.get("/api/health")
    assert resp.status_code == 200
    data = resp.json()
    assert data["status"] == "ok"
    assert "whisper_device" in data
    assert "nvenc_available" in data

    inputs = client.get("/api/inputs").json()
    assert len(inputs) == 1
    assert inputs[0]["filename"] == "clase_prueba.mp4"
    assert inputs[0]["existing_project_id"] is None


def test_ingest_proxy_waveform_silence_and_presets(client: TestClient):
    # 1. Start ingest (without whisper download to keep unit test fast & offline)
    resp = client.post(
        "/api/projects/ingest",
        json={
            "filename": "clase_prueba.mp4",
            "name": "Clase Prueba Integrales",
            "run_silence_detection": True,
            "run_transcription": False,
        },
    )
    assert resp.status_code == 200
    payload = resp.json()
    project_id = payload["project"]["id"]
    job_id = payload["job"]["id"]

    # 2. Poll job until completed
    deadline = time.time() + 30
    job = None
    while time.time() < deadline:
        job = client.get(f"/api/jobs/{job_id}").json()
        if job["status"] in ("completed", "failed", "cancelled"):
            break
        time.sleep(0.2)

    assert job is not None
    assert job["status"] == "completed", f"Job failed: {job}"

    # 3. Verify project.json has detected the ~2s silence around [2.0, 4.0]
    proj = client.get(f"/api/projects/{project_id}").json()
    assert proj["media"]["duration"] >= 5.5
    assert len(proj["cuts"]) >= 1
    sil = proj["cuts"][0]
    assert sil["source"] == "silence"
    assert 1.9 <= sil["start"] <= 2.4
    assert 3.6 <= sil["end"] <= 4.1

    # 4. Verify proxy streaming supports Range requests (206 Partial Content)
    r_proxy = client.get(f"/api/projects/{project_id}/proxy", headers={"Range": "bytes=0-1023"})
    assert r_proxy.status_code == 206
    assert r_proxy.headers["accept-ranges"] == "bytes"
    assert len(r_proxy.content) == 1024

    # 5. Verify waveform peaks endpoint
    wf = client.get(f"/api/projects/{project_id}/waveform").json()
    assert wf["length"] > 50
    assert len(wf["peaks"]) == wf["length"]

    # 6. Update project with manual cut + overlay + chapter, then re-run detect-silence
    proj["cuts"].append(
        {
            "id": "man-001",
            "start": 0.2,
            "end": 0.5,
            "enabled": True,
            "source": "manual",
            "label": "Tos",
        }
    )
    proj["overlays"].append(
        {
            "id": "ov-001",
            "start": 0.5,
            "end": 2.0,
            "latex": "\\int_0^1 x^2\\,dx = \\frac{1}{3}",
            "position": {"x": 0.5, "y": 0.15},
            "scale": 1.2,
        }
    )
    proj["chapters"].append({"id": "ch-001", "time": 0.0, "title": "Inicio"})
    r_put = client.put(f"/api/projects/{project_id}", json=proj)
    assert r_put.status_code == 200

    r_sil = client.post(
        f"/api/projects/{project_id}/detect-silence",
        json={"silence_config": {"threshold_db": -35.0, "min_duration_s": 0.5, "padding_ms": 100}},
    )
    assert r_sil.status_code == 200
    updated = r_sil.json()
    manual_ids = [c["id"] for c in updated["cuts"] if c["source"] == "manual"]
    assert "man-001" in manual_ids
    assert len(updated["overlays"]) == 1

    # 7. Verify presets CRUD
    presets = client.get("/api/presets").json()
    assert any(p["name"] == "default" for p in presets)

    r_create = client.post(
        "/api/presets",
        json={
            "name": "Pizarra Rápida",
            "description": "Corte agresivo",
            "silence_config": {"threshold_db": -32.0, "min_duration_s": 0.5, "padding_ms": 100},
        },
    )
    assert r_create.status_code == 200
    slug_name = r_create.json()["name"]
    assert slug_name == "pizarra-rapida"

    r_del = client.delete(f"/api/presets/{slug_name}")
    assert r_del.status_code == 200
