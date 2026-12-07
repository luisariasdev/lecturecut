from __future__ import annotations

from pathlib import Path

from app.models.project import Chapter, CutSegment, SubtitleStyle, TranscriptSegment


def merge_enabled_cuts(cuts: list[CutSegment], duration: float) -> list[tuple[float, float]]:
    active = sorted(
        (
            max(0.0, min(duration, c.start)),
            max(0.0, min(duration, c.end)),
        )
        for c in cuts
        if c.enabled and c.end > c.start
    )
    merged: list[tuple[float, float]] = []
    for start, end in active:
        if merged and start <= merged[-1][1] + 0.01:
            merged[-1] = (merged[-1][0], max(merged[-1][1], end))
        else:
            merged.append((start, end))
    return merged


def compute_keep_segments(duration: float, cuts: list[CutSegment]) -> list[tuple[float, float]]:
    if duration <= 0:
        return []
    merged_cuts = merge_enabled_cuts(cuts, duration)
    keeps: list[tuple[float, float]] = []
    cursor = 0.0
    for c_start, c_end in merged_cuts:
        if c_start - cursor >= 0.05:
            keeps.append((round(cursor, 3), round(c_start, 3)))
        cursor = max(cursor, c_end)
    if duration - cursor >= 0.05:
        keeps.append((round(cursor, 3), round(duration, 3)))
    return keeps


def slice_keep_segments(
    keep_segments: list[tuple[float, float]],
    start_time: float = 0.0,
    max_effective_duration: float | None = None,
) -> list[tuple[float, float]]:
    """Return a subset of keep_segments starting at orig start_time up to max_effective_duration seconds."""
    sliced: list[tuple[float, float]] = []
    accumulated = 0.0
    for seg_start, seg_end in keep_segments:
        if seg_end <= start_time:
            continue
        s = max(seg_start, start_time)
        e = seg_end
        if e - s < 0.05:
            continue
        if max_effective_duration is not None:
            remaining = max_effective_duration - accumulated
            if remaining <= 0.05:
                break
            if e - s > remaining:
                e = round(s + remaining, 3)
        sliced.append((round(s, 3), round(e, 3)))
        accumulated += e - s
    return sliced


def remap_interval(
    orig_start: float,
    orig_end: float,
    keep_segments: list[tuple[float, float]],
) -> list[tuple[float, float]]:
    """Map an original [orig_start, orig_end] interval onto post-cut timeline intervals."""
    if orig_end <= orig_start:
        return []
    mapped: list[tuple[float, float]] = []
    out_cursor = 0.0
    for k_start, k_end in keep_segments:
        seg_len = k_end - k_start
        ov_start = max(orig_start, k_start)
        ov_end = min(orig_end, k_end)
        if ov_end > ov_start:
            new_s = out_cursor + (ov_start - k_start)
            new_e = out_cursor + (ov_end - k_start)
            if mapped and abs(new_s - mapped[-1][1]) < 0.02:
                mapped[-1] = (mapped[-1][0], round(new_e, 3))
            else:
                mapped.append((round(new_s, 3), round(new_e, 3)))
        out_cursor += seg_len
    return mapped


def remap_point(orig_time: float, keep_segments: list[tuple[float, float]]) -> float | None:
    """Map an original timestamp onto the post-cut timeline (snapping cut points to the cut boundary)."""
    if not keep_segments:
        return None
    if orig_time < keep_segments[0][0] or orig_time > keep_segments[-1][1]:
        return None
    out_cursor = 0.0
    for k_start, k_end in keep_segments:
        if orig_time < k_start:
            return round(out_cursor, 3)
        if k_start <= orig_time <= k_end:
            return round(out_cursor + (orig_time - k_start), 3)
        out_cursor += k_end - k_start
    return round(out_cursor, 3)


def _hex_to_ass_color(hex_color: str, alpha_0_to_1: float = 1.0) -> str:
    """Convert #RRGGBB + opacity [0..1] to ASS &HAABBGGRR (where AA=00 is opaque, FF is transparent)."""
    clean = hex_color.lstrip("#")
    if len(clean) != 6:
        clean = "FFFFFF"
    r, g, b = clean[0:2], clean[2:4], clean[4:6]
    alpha_byte = max(0, min(255, int(round((1.0 - alpha_0_to_1) * 255))))
    return f"&H{alpha_byte:02X}{b.upper()}{g.upper()}{r.upper()}"


def _format_ass_time(seconds: float) -> str:
    cs_total = max(0, int(round(seconds * 100)))
    hrs = cs_total // 360000
    mins = (cs_total % 360000) // 6000
    secs = (cs_total % 6000) // 100
    cs = cs_total % 100
    return f"{hrs}:{mins:02d}:{secs:02d}.{cs:02d}"


def _escape_ass_text(text: str) -> str:
    return text.replace("\\", "\\\\").replace("{", "\\{").replace("}", "\\}").replace("\n", "\\N")


def build_ass_file(
    segments: list[TranscriptSegment],
    style: SubtitleStyle,
    keep_segments: list[tuple[float, float]],
    video_width: int,
    video_height: int,
    out_path: Path,
) -> Path | None:
    events: list[tuple[float, float, str]] = []
    for seg in segments:
        if not seg.text.strip():
            continue
        for s, e in remap_interval(seg.start, seg.end, keep_segments):
            if e - s >= 0.08:
                events.append((s, e, seg.text.strip()))

    if not events:
        return None

    primary = _hex_to_ass_color(style.color, 1.0)
    outline = _hex_to_ass_color(style.outline_color, 1.0)
    back = _hex_to_ass_color(style.bg_color, style.bg_opacity)
    alignment = 8 if style.position == "top" else 2
    border_style = 3 if style.bg_opacity > 0.05 else 1
    scale_ratio = video_height / 1080.0 if video_height > 0 else 1.0
    font_size = max(16, int(round(style.font_size * scale_ratio)))
    margin_v = max(12, int(round(style.margin_bottom * scale_ratio)))
    outline_w = max(0, int(round(style.outline_width * scale_ratio)))

    lines = [
        "[Script Info]",
        "ScriptType: v4.00+",
        f"PlayResX: {video_width or 1920}",
        f"PlayResY: {video_height or 1080}",
        "WrapStyle: 0",
        "ScaledBorderAndShadow: yes",
        "",
        "[V4+ Styles]",
        "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
        f"Style: Default,{style.font_family},{font_size},{primary},{primary},{outline},{back},0,0,0,0,100,100,0,0,{border_style},{outline_w},0,{alignment},60,60,{margin_v},1",
        "",
        "[Events]",
        "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
    ]
    for s, e, text in events:
        lines.append(f"Dialogue: 0,{_format_ass_time(s)},{_format_ass_time(e)},Default,,0,0,0,,{_escape_ass_text(text)}")

    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text("\n".join(lines) + "\n", encoding="utf-8")
    return out_path


def _escape_ffmeta(value: str) -> str:
    return value.replace("\\", "\\\\").replace("=", "\\=").replace(";", "\\;").replace("#", "\\#").replace("\n", " ")


def build_ffmetadata_file(
    chapters: list[Chapter],
    keep_segments: list[tuple[float, float]],
    total_edited_duration: float,
    out_path: Path,
) -> Path | None:
    remapped: list[tuple[float, str]] = []
    for ch in sorted(chapters, key=lambda c: c.time):
        t = remap_point(ch.time, keep_segments)
        if t is not None and t < total_edited_duration:
            remapped.append((t, ch.title))

    if not remapped:
        return None

    lines = [";FFMETADATA1"]
    for idx, (start_s, title) in enumerate(remapped):
        end_s = remapped[idx + 1][0] if idx + 1 < len(remapped) else total_edited_duration
        if end_s <= start_s:
            continue
        lines.extend(
            [
                "[CHAPTER]",
                "TIMEBASE=1/1000",
                f"START={int(round(start_s * 1000))}",
                f"END={int(round(end_s * 1000))}",
                f"title={_escape_ffmeta(title)}",
            ]
        )

    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text("\n".join(lines) + "\n", encoding="utf-8")
    return out_path
