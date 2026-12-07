from __future__ import annotations

import re
import subprocess
from pathlib import Path

from app.models.project import CutSegment, SilenceConfig

_SILENCE_START_RE = re.compile(r"silence_start:\s*([0-9.eE+-]+)")
_SILENCE_END_RE = re.compile(r"silence_end:\s*([0-9.eE+-]+)")


def detect_silences(
    video_path: Path,
    duration: float,
    config: SilenceConfig,
) -> list[CutSegment]:
    if not video_path.exists():
        raise FileNotFoundError(f"Video file not found: {video_path}")

    af_filter = f"silencedetect=noise={config.threshold_db}dB:d={config.min_duration_s}"
    cmd = [
        "ffmpeg",
        "-hide_banner",
        "-i",
        str(video_path),
        "-vn",
        "-af",
        af_filter,
        "-f",
        "null",
        "-",
    ]
    proc = subprocess.run(cmd, capture_output=True, text=True, check=False)
    if proc.returncode != 0:
        raise RuntimeError(f"Silence detection failed: {proc.stderr[-600:]}")

    raw_intervals: list[tuple[float, float]] = []
    current_start: float | None = None

    for line in proc.stderr.splitlines():
        start_match = _SILENCE_START_RE.search(line)
        if start_match:
            current_start = max(0.0, float(start_match.group(1)))
            continue
        end_match = _SILENCE_END_RE.search(line)
        if end_match and current_start is not None:
            end_val = min(duration, float(end_match.group(1))) if duration > 0 else float(end_match.group(1))
            if end_val > current_start:
                raw_intervals.append((current_start, end_val))
            current_start = None

    if current_start is not None and duration > current_start:
        raw_intervals.append((current_start, duration))

    # Apply padding inward so consonants/breaths at speech boundaries are preserved
    pad_s = config.padding_ms / 1000.0
    padded: list[tuple[float, float]] = []
    for start, end in raw_intervals:
        # Don't pad the very start (t=0) or very end (t=duration)
        adj_start = start if start <= 0.05 else start + pad_s
        adj_end = end if (duration > 0 and end >= duration - 0.05) else end - pad_s
        if adj_end - adj_start >= 0.15:
            padded.append((round(adj_start, 3), round(adj_end, 3)))

    # Merge overlapping or nearly touching intervals
    merged: list[tuple[float, float]] = []
    for start, end in sorted(padded):
        if merged and start <= merged[-1][1] + 0.05:
            merged[-1] = (merged[-1][0], max(merged[-1][1], end))
        else:
            merged.append((start, end))

    return [
        CutSegment(
            id=f"sil-{idx:03d}",
            start=start,
            end=end,
            enabled=True,
            source="silence",
            label=f"Silencio {end - start:.1f}s",
        )
        for idx, (start, end) in enumerate(merged, start=1)
    ]


def merge_with_manual_cuts(
    existing_cuts: list[CutSegment],
    new_silence_cuts: list[CutSegment],
) -> list[CutSegment]:
    """Keep all user-created manual cuts and replace silence-detected cuts."""
    manual_cuts = [c for c in existing_cuts if c.source == "manual"]
    combined = manual_cuts + new_silence_cuts
    combined.sort(key=lambda c: (c.start, c.end))
    return combined
