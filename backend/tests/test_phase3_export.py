from __future__ import annotations

import importlib
import subprocess
import time
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from tests.test_phase1 import _make_sample_video


@pytest.fixture()
def client(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("DATA_DIR", str(tmp_path / "lectures"))

    import app.config as config
    import app.services.storage as storage
    import app.services.exporter as exporter
    import app.routers.projects as projects_router
    import app.routers.analysis as analysis_router
    import app.routers.export as export_router
    import app.routers.presets as presets_router
    import app.main as main_mod

    for mod in (
        config,
        storage,
        exporter,
        projects_router,
        analysis_router,
        export_router,
        presets_router,
        main_mod,
    ):
        importlib.reload(mod)

    config.ensure_directories()
    _make_sample_video(config.VIDEOS_INPUT_DIR / "clase_export.mp4")

    with TestClient(main_mod.app) as c:
        yield c


def _wait_for_job(client: TestClient, job_id: str, timeout: float = 60.0) -> dict:
    deadline = time.time() + timeout
    last = {}
    while time.time() < deadline:
        last = client.get(f"/api/jobs/{job_id}").json()
        if last["status"] in ("completed", "failed", "cancelled"):
            return last
        time.sleep(0.25)
    return last


def test_full_export_pipeline_with_katex_png_subtitles_and_microfades(client: TestClient):
    # 1. Ingest sample video
    res = client.post(
        "/api/projects/ingest",
        json={
            "filename": "clase_export.mp4",
            "name": "Integrales Export Test",
            "run_silence_detection": True,
            "run_transcription": False,
        },
    ).json()
    project_id = res["project"]["id"]
    ingest_job = _wait_for_job(client, res["job"]["id"])
    assert ingest_job["status"] == "completed", f"Ingest failed: {ingest_job}"

    # 2. Add formula overlay, subtitles, and chapters
    proj = client.get(f"/api/projects/{project_id}").json()
    proj["overlays"].append(
        {
            "id": "ov-exp-1",
            "start": 0.3,
            "end": 5.5,
            "latex": "\\int u\\,dv = u\\,v - \\int v\\,du",
            "position": {"x": 0.5, "y": 0.18},
            "scale": 1.1,
            "color": "#FFFFFF",
            "bg_color": "rgba(15, 23, 42, 0.85)",
            "display_mode": True,
        }
    )
    proj["transcription"]["segments"] = [
        {"id": "seg-1", "start": 0.2, "end": 1.8, "text": "Primera parte de la integral.", "words": []},
        {"id": "seg-2", "start": 4.2, "end": 5.8, "text": "Segunda parte tras el silencio.", "words": []},
    ]
    proj["chapters"] = [
        {"id": "ch-1", "time": 0.0, "title": "Introducción"},
        {"id": "ch-2", "time": 4.1, "title": "Resolución"},
    ]
    assert client.put(f"/api/projects/{project_id}", json=proj).status_code == 200

    # 3. Export final video (applies cuts + 20ms micro-fade + denoise + loudnorm + KaTeX PNG + ASS + chapters)
    exp_job_init = client.post(
        f"/api/projects/{project_id}/export",
        json={"mode": "final"},
    ).json()
    exp_job = _wait_for_job(client, exp_job_init["id"], timeout=60.0)
    assert exp_job["status"] == "completed", f"Export failed: {exp_job}"

    result = exp_job["result"]
    assert result["overlays_count"] == 1
    assert result["segments_count"] >= 2
    assert 3.5 <= result["duration"] <= 4.7
    assert result["file_size_bytes"] > 10_000

    # 4. Verify exported file is listed and streamable with Range 206
    exports_list = client.get(f"/api/projects/{project_id}/exports").json()
    assert len(exports_list) == 1
    url = exports_list[0]["url"]

    stream_resp = client.get(url, headers={"Range": "bytes=0-1023"})
    assert stream_resp.status_code == 206
    assert len(stream_resp.content) == 1024

    # 5. Also verify 60s preview export starting from playhead
    prev_job_init = client.post(
        f"/api/projects/{project_id}/export",
        json={"mode": "preview_60s", "start_time": 1.0},
    ).json()
    prev_job = _wait_for_job(client, prev_job_init["id"], timeout=60.0)
    assert prev_job["status"] == "completed", f"Preview export failed: {prev_job}"
    assert prev_job["result"]["duration"] < result["duration"]
