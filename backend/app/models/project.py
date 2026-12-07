from __future__ import annotations

from datetime import datetime, timezone
from typing import Literal

from pydantic import BaseModel, Field


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


class MediaInfo(BaseModel):
    original_path: str
    proxy_path: str = ""
    waveform_path: str = ""
    duration: float = 0.0
    width: int = 0
    height: int = 0
    fps: float = 30.0
    audio_sample_rate: int = 48000
    file_size_bytes: int = 0


class SilenceConfig(BaseModel):
    threshold_db: float = Field(default=-35.0, ge=-80.0, le=0.0)
    min_duration_s: float = Field(default=0.7, ge=0.1, le=30.0)
    padding_ms: int = Field(default=150, ge=0, le=2000)


class CutSegment(BaseModel):
    id: str
    start: float = Field(ge=0.0)
    end: float = Field(ge=0.0)
    enabled: bool = True
    source: Literal["silence", "manual"] = "silence"
    label: str = ""


class DenoiseConfig(BaseModel):
    enabled: bool = True
    strength_db: float = Field(default=12.0, ge=0.0, le=40.0)


class LoudnormConfig(BaseModel):
    enabled: bool = True
    target_i: float = Field(default=-16.0, ge=-30.0, le=-5.0)
    target_tp: float = Field(default=-1.5, ge=-9.0, le=0.0)
    target_lra: float = Field(default=11.0, ge=1.0, le=20.0)


class AudioConfig(BaseModel):
    cut_fade_ms: int = Field(default=20, ge=0, le=200)
    denoise: DenoiseConfig = Field(default_factory=DenoiseConfig)
    loudnorm: LoudnormConfig = Field(default_factory=LoudnormConfig)


class WordTimestamp(BaseModel):
    start: float
    end: float
    word: str


class TranscriptSegment(BaseModel):
    id: str
    start: float
    end: float
    text: str
    words: list[WordTimestamp] = Field(default_factory=list)


class TranscriptionData(BaseModel):
    language: str = "es"
    model: str = "small"
    segments: list[TranscriptSegment] = Field(default_factory=list)


class SubtitleStyle(BaseModel):
    font_family: str = "Inter"
    font_size: int = Field(default=36, ge=12, le=120)
    color: str = "#FFFFFF"
    outline_color: str = "#000000"
    outline_width: int = Field(default=2, ge=0, le=10)
    bg_color: str = "#000000"
    bg_opacity: float = Field(default=0.65, ge=0.0, le=1.0)
    position: Literal["bottom", "top"] = "bottom"
    margin_bottom: int = Field(default=48, ge=0, le=300)


class SubtitlesConfig(BaseModel):
    enabled: bool = True
    burn_in: bool = True
    style: SubtitleStyle = Field(default_factory=SubtitleStyle)


class Chapter(BaseModel):
    id: str
    time: float = Field(ge=0.0)
    title: str


class OverlayPosition(BaseModel):
    x: float = Field(default=0.5, ge=0.0, le=1.0)
    y: float = Field(default=0.15, ge=0.0, le=1.0)


class FormulaOverlay(BaseModel):
    id: str
    start: float = Field(ge=0.0)
    end: float = Field(ge=0.0)
    latex: str
    position: OverlayPosition = Field(default_factory=OverlayPosition)
    scale: float = Field(default=1.0, ge=0.25, le=4.0)
    color: str = "#FFFFFF"
    bg_color: str = "rgba(15, 23, 42, 0.80)"
    display_mode: bool = True


class Project(BaseModel):
    schema_version: str = "1.0"
    id: str
    name: str
    created_at: str = Field(default_factory=utc_now_iso)
    updated_at: str = Field(default_factory=utc_now_iso)
    preset_name: str = "default"
    media: MediaInfo
    silence_config: SilenceConfig = Field(default_factory=SilenceConfig)
    cuts: list[CutSegment] = Field(default_factory=list)
    audio: AudioConfig = Field(default_factory=AudioConfig)
    transcription: TranscriptionData = Field(default_factory=TranscriptionData)
    subtitles: SubtitlesConfig = Field(default_factory=SubtitlesConfig)
    chapters: list[Chapter] = Field(default_factory=list)
    overlays: list[FormulaOverlay] = Field(default_factory=list)


class ProjectSummary(BaseModel):
    id: str
    name: str
    updated_at: str
    duration: float
    original_path: str
    has_proxy: bool
    cuts_count: int
    has_transcription: bool
    overlays_count: int


class InputVideoInfo(BaseModel):
    filename: str
    path: str
    size_bytes: int
    existing_project_id: str | None = None
