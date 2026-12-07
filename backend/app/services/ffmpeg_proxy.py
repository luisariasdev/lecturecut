from __future__ import annotations

import json
import math
import struct
import subprocess
from collections.abc import Callable
from fractions import Fraction
from functools import lru_cache
from pathlib import Path

from app.config import to_project_path
from app.models.project import MediaInfo


def _parse_fps(rate_str: str | None) -> float:
    if not rate_str or rate_str in ("0/0", "0"):
        return 30.0
    try:
        return round(float(Fraction(rate_str)), 3)
    except Exception:
        return 30.0


def probe_video(video_path: Path) -> MediaInfo:
    if not video_path.exists():
        raise FileNotFoundError(f"Video file not found: {video_path}")

    cmd = [
        "ffprobe",
        "-v",
        "quiet",
        "-print_format",
        "json",
        "-show_format",
        "-show_streams",
        str(video_path),
    ]
    proc = subprocess.run(cmd, capture_output=True, text=True, check=True)
    info = json.loads(proc.stdout)

    streams = info.get("streams", [])
    fmt = info.get("format", {})

    video_stream = next((s for s in streams if s.get("codec_type") == "video"), None)
    audio_stream = next((s for s in streams if s.get("codec_type") == "audio"), None)

    duration = float(fmt.get("duration") or (video_stream or {}).get("duration") or 0.0)
    width = int((video_stream or {}).get("width") or 0)
    height = int((video_stream or {}).get("height") or 0)
    fps = _parse_fps((video_stream or {}).get("r_frame_rate") or (video_stream or {}).get("avg_frame_rate"))
    sample_rate = int((audio_stream or {}).get("sample_rate") or 48000)

    return MediaInfo(
        original_path=to_project_path(video_path),
        duration=round(duration, 3),
        width=width,
        height=height,
        fps=fps,
        audio_sample_rate=sample_rate,
        file_size_bytes=video_path.stat().st_size,
    )


@lru_cache(maxsize=1)
def has_nvenc() -> bool:
    try:
        proc = subprocess.run(
            ["ffmpeg", "-hide_banner", "-encoders"],
            capture_output=True,
            text=True,
            check=False,
        )
        return "h264_nvenc" in proc.stdout
    except Exception:
        return False


def _run_ffmpeg_with_progress(
    cmd: list[str],
    duration: float,
    on_progress: Callable[[float, str | None], None] | None = None,
    register_process: Callable[[subprocess.Popen], None] | None = None,
) -> None:
    proc = subprocess.Popen(
        cmd,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        bufsize=1,
    )
    if register_process:
        register_process(proc)

    speed: str | None = None
    assert proc.stdout is not None
    for raw_line in proc.stdout:
        line = raw_line.strip()
        if "=" not in line:
            continue
        key, val = line.split("=", 1)
        if key == "speed":
            speed = val.strip()
        elif key == "out_time_us" and duration > 0 and on_progress:
            try:
                out_s = int(val) / 1_000_000.0
                pct = max(0.0, min(99.5, (out_s / duration) * 100.0))
                on_progress(round(pct, 1), speed)
            except ValueError:
                pass
        elif key == "progress" and val == "end" and on_progress:
            on_progress(100.0, speed)

    stderr_text = proc.stderr.read() if proc.stderr else ""
    ret = proc.wait()
    if ret != 0:
        raise RuntimeError(f"FFmpeg failed (code {ret}): {stderr_text[-800:]}")


def generate_proxy(
    original_path: Path,
    proxy_path: Path,
    duration: float,
    on_progress: Callable[[float, str | None], None] | None = None,
    register_process: Callable[[subprocess.Popen], None] | None = None,
    use_nvenc: bool | None = None,
) -> Path:
    proxy_path.parent.mkdir(parents=True, exist_ok=True)
    tmp_proxy = proxy_path.with_suffix(".tmp.mp4")

    should_try_nvenc = has_nvenc() if use_nvenc is None else use_nvenc

    def _build_cmd(nvenc: bool) -> list[str]:
        base = [
            "ffmpeg",
            "-y",
            "-hide_banner",
            "-loglevel",
            "error",
            "-i",
            str(original_path),
            "-vf",
            "scale=-2:'min(720,ih)'",
        ]
        if nvenc:
            video_args = [
                "-c:v",
                "h264_nvenc",
                "-preset",
                "p4",
                "-cq",
                "28",
                "-g",
                "30",
                "-pix_fmt",
                "yuv420p",
            ]
        else:
            video_args = [
                "-c:v",
                "libx264",
                "-preset",
                "veryfast",
                "-crf",
                "28",
                "-g",
                "30",
                "-pix_fmt",
                "yuv420p",
            ]
        return (
            base
            + video_args
            + [
                "-c:a",
                "aac",
                "-b:a",
                "96k",
                "-ac",
                "2",
                "-movflags",
                "+faststart",
                "-progress",
                "pipe:1",
                "-nostats",
                str(tmp_proxy),
            ]
        )

    try:
        if should_try_nvenc:
            try:
                _run_ffmpeg_with_progress(_build_cmd(True), duration, on_progress, register_process)
            except RuntimeError:
                # Fallback to CPU libx264 if NVENC fails (e.g., unsupported pixel format or driver limit)
                if tmp_proxy.exists():
                    tmp_proxy.unlink()
                _run_ffmpeg_with_progress(_build_cmd(False), duration, on_progress, register_process)
        else:
            _run_ffmpeg_with_progress(_build_cmd(False), duration, on_progress, register_process)

        tmp_proxy.replace(proxy_path)
        return proxy_path
    except Exception:
        if tmp_proxy.exists():
            tmp_proxy.unlink()
        raise


def generate_waveform(
    original_path: Path,
    waveform_path: Path,
    duration: float,
    peaks_per_second: int = 25,
) -> Path:
    """Extract lightweight normalized peak array for instant wavesurfer.js rendering."""
    waveform_path.parent.mkdir(parents=True, exist_ok=True)
    sample_rate = 8000
    samples_per_bucket = max(1, sample_rate // peaks_per_second)
    bytes_per_bucket = samples_per_bucket * 2  # 16-bit signed mono

    cmd = [
        "ffmpeg",
        "-hide_banner",
        "-loglevel",
        "error",
        "-i",
        str(original_path),
        "-vn",
        "-ac",
        "1",
        "-ar",
        str(sample_rate),
        "-f",
        "s16le",
        "pipe:1",
    ]

    proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    assert proc.stdout is not None

    peaks: list[float] = []
    max_abs = 1.0

    raw_peaks: list[int] = []
    while True:
        chunk = proc.stdout.read(bytes_per_bucket)
        if not chunk:
            break
        n_samples = len(chunk) // 2
        if n_samples == 0:
            break
        samples = struct.unpack(f"<{n_samples}h", chunk[: n_samples * 2])
        bucket_peak = max(abs(min(samples)), abs(max(samples)))
        raw_peaks.append(bucket_peak)
        if bucket_peak > max_abs:
            max_abs = float(bucket_peak)

    stderr_text = proc.stderr.read().decode("utf-8", errors="ignore") if proc.stderr else ""
    ret = proc.wait()
    if ret != 0:
        raise RuntimeError(f"Waveform extraction failed (code {ret}): {stderr_text[-500:]}")

    scale = max(max_abs, 1.0)
    peaks = [round(p / scale, 4) for p in raw_peaks]
    if not peaks:
        peaks = [0.0]

    payload = {
        "duration": round(duration, 3),
        "peaks_per_second": peaks_per_second,
        "length": len(peaks),
        "peaks": peaks,
    }
    tmp_path = waveform_path.with_suffix(".tmp.json")
    tmp_path.write_text(json.dumps(payload), encoding="utf-8")
    tmp_path.replace(waveform_path)
    return waveform_path
