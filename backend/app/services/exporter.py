from __future__ import annotations

import subprocess
from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path
from typing import Literal

from app.config import VIDEOS_OUTPUT_DIR, resolve_project_path, to_project_path
from app.models.project import Project
from app.services.ffmpeg_proxy import _run_ffmpeg_with_progress, has_nvenc
from app.services.formula_renderer import RenderedFormula, render_formulas_to_png
from app.services.storage import project_dir
from app.services.subtitle_builder import (
    build_ass_file,
    build_ffmetadata_file,
    compute_keep_segments,
    remap_interval,
    slice_keep_segments,
)

ExportMode = Literal["preview_60s", "final"]


@dataclass
class ExportResult:
    output_path: Path
    relative_path: str
    filename: str
    duration: float
    file_size_bytes: int
    segments_count: int
    overlays_count: int


def _escape_ffmpeg_filter_path(path: Path) -> str:
    """Escape a filesystem path for FFmpeg's filtergraph parser (ass='...')."""
    s = path.resolve().as_posix()
    s = s.replace("\\", "\\\\").replace(":", "\\:").replace("'", "\\'")
    return s


def export_project(
    project: Project,
    mode: ExportMode = "final",
    start_time: float = 0.0,
    output_filename: str | None = None,
    on_progress: Callable[[float, str, str | None], None] | None = None,
    register_process: Callable[[subprocess.Popen], None] | None = None,
    is_cancelled: Callable[[], bool] | None = None,
) -> ExportResult:
    original_path = resolve_project_path(project.media.original_path)
    if not original_path.exists():
        raise FileNotFoundError(f"Original video not found: {original_path}")

    VIDEOS_OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    cache_dir = project_dir(project.id) / "cache"
    cache_dir.mkdir(parents=True, exist_ok=True)

    # 1. Compute keep segments
    all_keeps = compute_keep_segments(project.media.duration, project.cuts)
    if not all_keeps:
        raise ValueError("Todos los segmentos están cortados; no queda vídeo para exportar.")

    if mode == "preview_60s":
        keeps = slice_keep_segments(all_keeps, start_time=max(0.0, start_time), max_effective_duration=60.0)
        if not keeps:
            keeps = slice_keep_segments(all_keeps, start_time=0.0, max_effective_duration=60.0)
    else:
        keeps = all_keeps

    total_edited_duration = round(sum(e - s for s, e in keeps), 3)
    if total_edited_duration <= 0.05:
        raise ValueError("La duración efectiva a exportar es demasiado corta.")

    video_w = project.media.width or 1920
    video_h = project.media.height or 1080

    # 2. Filter & render overlays that appear in the exported timeline
    active_overlays_with_intervals: list[tuple[int, list[tuple[float, float]]]] = []
    overlays_to_render = []
    for ov in project.overlays:
        intervals = remap_interval(ov.start, ov.end, keeps)
        if intervals:
            active_overlays_with_intervals.append((len(overlays_to_render), intervals))
            overlays_to_render.append(ov)

    rendered_formulas: list[RenderedFormula] = []
    if overlays_to_render:
        if on_progress:
            on_progress(5.0, f"Renderizando {len(overlays_to_render)} fórmulas KaTeX a PNG...", None)
        rendered_formulas = render_formulas_to_png(
            overlays_to_render,
            cache_dir=cache_dir,
            video_height=video_h,
        )

    if is_cancelled and is_cancelled():
        from app.services.job_manager import JobCancelledError

        raise JobCancelledError()

    # 3. Build ASS subtitles & chapters ffmetadata
    stamp = datetime.now().strftime("%Y%m%d_%H%M%S")
    ass_path: Path | None = None
    if project.subtitles.enabled and project.subtitles.burn_in and project.transcription.segments:
        if on_progress:
            on_progress(10.0, "Generando subtítulos remapeados (.ass)...", None)
        ass_path = build_ass_file(
            project.transcription.segments,
            project.subtitles.style,
            keeps,
            video_width=video_w,
            video_height=video_h,
            out_path=cache_dir / f"subs_{mode}_{stamp}.ass",
        )

    meta_path = build_ffmetadata_file(
        project.chapters,
        keeps,
        total_edited_duration=total_edited_duration,
        out_path=cache_dir / f"chapters_{mode}_{stamp}.txt",
    )

    # 4. Build FFmpeg filter_complex_script
    fade_s = max(0.0, project.audio.cut_fade_ms / 1000.0)
    filter_lines: list[str] = []
    v_labels: list[str] = []
    a_labels: list[str] = []

    for idx, (seg_s, seg_e) in enumerate(keeps):
        seg_dur = seg_e - seg_s
        v_lbl = f"v{idx}"
        a_lbl = f"a{idx}"
        filter_lines.append(f"[0:v]trim=start={seg_s:.3f}:end={seg_e:.3f},setpts=PTS-STARTPTS[{v_lbl}]")

        # Apply micro-fade in/out on audio to prevent clicks/pops at cut boundaries
        eff_fade = min(fade_s, seg_dur / 3.0) if fade_s > 0 else 0.0
        a_chain = f"[0:a]atrim=start={seg_s:.3f}:end={seg_e:.3f},asetpts=PTS-STARTPTS"
        if eff_fade >= 0.002:
            out_st = max(0.0, seg_dur - eff_fade)
            a_chain += f",afade=t=in:st=0:d={eff_fade:.4f},afade=t=out:st={out_st:.4f}:d={eff_fade:.4f}"
        filter_lines.append(f"{a_chain}[{a_lbl}]")
        v_labels.append(f"[{v_lbl}]")
        a_labels.append(f"[{a_lbl}]")

    if len(keeps) == 1:
        v_curr = "v0"
        a_curr = "a0"
    else:
        filter_lines.append(f"{''.join(v_labels)}concat=n={len(keeps)}:v=1:a=0[vcat]")
        filter_lines.append(f"{''.join(a_labels)}concat=n={len(keeps)}:v=0:a=1[acat]")
        v_curr = "vcat"
        a_curr = "acat"

    # Audio post-processing: denoise + loudnorm
    audio_filters: list[str] = []
    if project.audio.denoise.enabled:
        nr = max(0.01, min(97.0, project.audio.denoise.strength_db))
        audio_filters.append(f"afftdn=nf=-25:nr={nr:.1f}")
    if project.audio.loudnorm.enabled:
        ln = project.audio.loudnorm
        audio_filters.append(f"loudnorm=I={ln.target_i:.1f}:TP={ln.target_tp:.1f}:LRA={ln.target_lra:.1f}")

    if audio_filters:
        filter_lines.append(f"[{a_curr}]{','.join(audio_filters)}[aout]")
        a_out = "aout"
    else:
        a_out = a_curr

    # Inputs list: [0] = original video, [1..N] = formula PNGs, [N+1] = optional ffmetadata
    extra_inputs: list[str] = []
    input_idx = 1

    for (render_idx, intervals) in active_overlays_with_intervals:
        rf = rendered_formulas[render_idx]
        extra_inputs.extend(["-i", str(rf.png_path)])
        x = max(0, min(video_w - rf.width, int(round(rf.overlay.position.x * video_w - rf.width / 2))))
        y = max(0, min(video_h - rf.height, int(round(rf.overlay.position.y * video_h - rf.height / 2))))
        enable_expr = "+".join(f"between(t,{s:.3f},{e:.3f})" for s, e in intervals)
        next_v = f"vov{render_idx}"
        filter_lines.append(
            f"[{v_curr}][{input_idx}:v]overlay=x={x}:y={y}:enable='{enable_expr}':eof_action=pass[{next_v}]"
        )
        v_curr = next_v
        input_idx += 1

    if ass_path is not None:
        escaped_ass = _escape_ffmpeg_filter_path(ass_path)
        filter_lines.append(f"[{v_curr}]ass='{escaped_ass}'[vsub]")
        v_curr = "vsub"

    # Ensure yuv420p output format
    filter_lines.append(f"[{v_curr}]format=yuv420p[vout]")

    filter_script_path = cache_dir / f"filter_{mode}_{stamp}.txt"
    filter_script_path.write_text(";\n".join(filter_lines) + "\n", encoding="utf-8")

    meta_input_idx: int | None = None
    if meta_path is not None:
        meta_input_idx = input_idx
        extra_inputs.extend(["-i", str(meta_path)])
        input_idx += 1

    # Output path
    if output_filename:
        safe_name = Path(output_filename).name
        if not safe_name.endswith(".mp4"):
            safe_name += ".mp4"
    else:
        suffix = "preview60s" if mode == "preview_60s" else "final"
        safe_name = f"{project.id}_{suffix}_{stamp}.mp4"

    output_path = VIDEOS_OUTPUT_DIR / safe_name
    tmp_output = output_path.with_suffix(".tmp.mp4")

    def _build_cmd(use_nvenc: bool) -> list[str]:
        cmd = [
            "ffmpeg",
            "-y",
            "-hide_banner",
            "-loglevel",
            "error",
            "-i",
            str(original_path),
            *extra_inputs,
            "-filter_complex_script",
            str(filter_script_path),
            "-map",
            "[vout]",
            "-map",
            f"[{a_out}]",
        ]
        if meta_input_idx is not None:
            cmd.extend(["-map_metadata", str(meta_input_idx), "-map_chapters", str(meta_input_idx)])

        if use_nvenc:
            cmd.extend(["-c:v", "h264_nvenc", "-preset", "p5", "-cq", "19"])
        else:
            cmd.extend(["-c:v", "libx264", "-preset", "medium", "-crf", "18"])

        cmd.extend(
            [
                "-c:a",
                "aac",
                "-b:a",
                "192k",
                "-movflags",
                "+faststart",
                "-progress",
                "pipe:1",
                "-nostats",
                str(tmp_output),
            ]
        )
        return cmd

    def _on_ffmpeg_progress(pct: float, speed: str | None) -> None:
        if is_cancelled and is_cancelled():
            from app.services.job_manager import JobCancelledError

            raise JobCancelledError()
        if on_progress:
            overall = 12.0 + (pct / 100.0) * 87.0
            label = "Exportando prueba (60s)" if mode == "preview_60s" else "Exportando vídeo final"
            on_progress(round(overall, 1), f"{label} ({pct:.0f}%)", speed)

    if on_progress:
        on_progress(12.0, "Codificando vídeo con FFmpeg...", None)

    try:
        if has_nvenc():
            try:
                _run_ffmpeg_with_progress(
                    _build_cmd(True),
                    total_edited_duration,
                    on_progress=_on_ffmpeg_progress,
                    register_process=register_process,
                )
            except RuntimeError:
                if tmp_output.exists():
                    tmp_output.unlink()
                _run_ffmpeg_with_progress(
                    _build_cmd(False),
                    total_edited_duration,
                    on_progress=_on_ffmpeg_progress,
                    register_process=register_process,
                )
        else:
            _run_ffmpeg_with_progress(
                _build_cmd(False),
                total_edited_duration,
                on_progress=_on_ffmpeg_progress,
                register_process=register_process,
            )

        tmp_output.replace(output_path)
    except Exception:
        if tmp_output.exists():
            tmp_output.unlink()
        raise

    return ExportResult(
        output_path=output_path,
        relative_path=to_project_path(output_path),
        filename=output_path.name,
        duration=total_edited_duration,
        file_size_bytes=output_path.stat().st_size,
        segments_count=len(keeps),
        overlays_count=len(rendered_formulas),
    )
