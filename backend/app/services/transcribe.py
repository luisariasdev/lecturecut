from __future__ import annotations

import ctypes
import glob
import os
import site
import threading
from collections.abc import Callable
from pathlib import Path
from typing import Any

from app.models.project import TranscriptionData, TranscriptSegment, WordTimestamp

_MODEL_LOCK = threading.Lock()
_CACHED_MODEL: tuple[str, str, str, Any] | None = None
_CUDA_LIBS_PRELOADED = False


def _preload_nvidia_pip_libs() -> None:
    """Preload pip-installed NVIDIA cuBLAS/cuDNN shared libs so CTranslate2 finds them without LD_LIBRARY_PATH."""
    global _CUDA_LIBS_PRELOADED
    if _CUDA_LIBS_PRELOADED:
        return
    _CUDA_LIBS_PRELOADED = True

    search_dirs: list[str] = []
    for sp in site.getsitepackages():
        search_dirs.extend(glob.glob(os.path.join(sp, "nvidia", "*", "lib")))

    patterns = ("libcublas.so*", "libcublasLt.so*", "libcudnn*.so*")
    for lib_dir in search_dirs:
        for pattern in patterns:
            for so_path in sorted(glob.glob(os.path.join(lib_dir, pattern))):
                try:
                    ctypes.CDLL(so_path, mode=ctypes.RTLD_GLOBAL)
                except OSError:
                    continue


def detect_whisper_device() -> tuple[str, str]:
    """Return (device, compute_type) preferring CUDA float16 when available."""
    _preload_nvidia_pip_libs()
    try:
        import ctranslate2

        if ctranslate2.get_cuda_device_count() > 0:
            return ("cuda", "float16")
    except Exception:
        pass
    return ("cpu", "int8")


def _get_whisper_model(model_size: str):
    global _CACHED_MODEL
    from faster_whisper import WhisperModel

    device, compute_type = detect_whisper_device()
    with _MODEL_LOCK:
        if _CACHED_MODEL and _CACHED_MODEL[:3] == (model_size, device, compute_type):
            return _CACHED_MODEL[3], device, compute_type

        try:
            model = WhisperModel(model_size, device=device, compute_type=compute_type)
        except Exception:
            if device == "cuda":
                device, compute_type = ("cpu", "int8")
                model = WhisperModel(model_size, device=device, compute_type=compute_type)
            else:
                raise

        _CACHED_MODEL = (model_size, device, compute_type, model)
        return model, device, compute_type


def transcribe_video(
    video_path: Path,
    duration: float,
    model_size: str = "small",
    language: str | None = "es",
    on_progress: Callable[[float, str], None] | None = None,
    is_cancelled: Callable[[], bool] | None = None,
) -> TranscriptionData:
    if not video_path.exists():
        raise FileNotFoundError(f"Video file not found: {video_path}")

    if on_progress:
        on_progress(2.0, f"Cargando modelo Whisper '{model_size}'...")

    model, device, compute_type = _get_whisper_model(model_size)

    if on_progress:
        on_progress(8.0, f"Transcribiendo en {device.upper()} ({compute_type})...")

    lang_arg = None if not language or language == "auto" else language
    segments_iter, info = model.transcribe(
        str(video_path),
        language=lang_arg,
        word_timestamps=True,
        vad_filter=True,
        vad_parameters={"min_silence_duration_ms": 500},
    )

    total_duration = duration if duration > 0 else (info.duration or 1.0)
    results: list[TranscriptSegment] = []

    for idx, seg in enumerate(segments_iter, start=1):
        if is_cancelled and is_cancelled():
            from app.services.job_manager import JobCancelledError

            raise JobCancelledError()

        words = [
            WordTimestamp(
                start=round(w.start, 3),
                end=round(w.end, 3),
                word=w.word.strip(),
            )
            for w in (seg.words or [])
            if w.word and w.word.strip()
        ]
        results.append(
            TranscriptSegment(
                id=f"seg-{idx:04d}",
                start=round(seg.start, 3),
                end=round(seg.end, 3),
                text=seg.text.strip(),
                words=words,
            )
        )
        if on_progress:
            pct = 8.0 + min(91.0, (seg.end / total_duration) * 91.0)
            on_progress(round(pct, 1), f"Transcrito {seg.end:.0f}s / {total_duration:.0f}s ({device.upper()})")

    detected_lang = info.language or (language or "es")
    return TranscriptionData(
        language=detected_lang,
        model=model_size,
        segments=results,
    )
