from __future__ import annotations

from pydantic import BaseModel, Field

from app.models.project import AudioConfig, SilenceConfig, SubtitleStyle


class Preset(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    description: str = ""
    silence_config: SilenceConfig = Field(default_factory=SilenceConfig)
    audio: AudioConfig = Field(default_factory=AudioConfig)
    subtitle_style: SubtitleStyle = Field(default_factory=SubtitleStyle)
