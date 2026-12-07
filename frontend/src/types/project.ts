export interface MediaInfo {
  original_path: string;
  proxy_path: string;
  waveform_path: string;
  duration: number;
  width: number;
  height: number;
  fps: number;
  audio_sample_rate: number;
  file_size_bytes: number;
}

export interface SilenceConfig {
  threshold_db: number;
  min_duration_s: number;
  padding_ms: number;
}

export interface CutSegment {
  id: string;
  start: number;
  end: number;
  enabled: boolean;
  source: "silence" | "manual";
  label: string;
}

export interface DenoiseConfig {
  enabled: boolean;
  strength_db: number;
}

export interface LoudnormConfig {
  enabled: boolean;
  target_i: number;
  target_tp: number;
  target_lra: number;
}

export interface AudioConfig {
  cut_fade_ms: number;
  denoise: DenoiseConfig;
  loudnorm: LoudnormConfig;
}

export interface WordTimestamp {
  start: number;
  end: number;
  word: string;
}

export interface TranscriptSegment {
  id: string;
  start: number;
  end: number;
  text: string;
  words: WordTimestamp[];
}

export interface TranscriptionData {
  language: string;
  model: string;
  segments: TranscriptSegment[];
}

export interface SubtitleStyle {
  font_family: string;
  font_size: number;
  color: string;
  outline_color: string;
  outline_width: number;
  bg_color: string;
  bg_opacity: number;
  position: "bottom" | "top";
  margin_bottom: number;
}

export interface SubtitlesConfig {
  enabled: boolean;
  burn_in: boolean;
  style: SubtitleStyle;
}

export interface Chapter {
  id: string;
  time: number;
  title: string;
}

export interface OverlayPosition {
  x: number;
  y: number;
}

export interface FormulaOverlay {
  id: string;
  start: number;
  end: number;
  latex: string;
  position: OverlayPosition;
  scale: number;
  color: string;
  bg_color: string;
  display_mode: boolean;
}

export interface Project {
  schema_version: string;
  id: string;
  name: string;
  created_at: string;
  updated_at: string;
  preset_name: string;
  media: MediaInfo;
  silence_config: SilenceConfig;
  cuts: CutSegment[];
  audio: AudioConfig;
  transcription: TranscriptionData;
  subtitles: SubtitlesConfig;
  chapters: Chapter[];
  overlays: FormulaOverlay[];
}

export interface ProjectSummary {
  id: string;
  name: string;
  updated_at: string;
  duration: number;
  original_path: string;
  has_proxy: boolean;
  cuts_count: number;
  has_transcription: boolean;
  overlays_count: number;
}

export interface InputVideoInfo {
  filename: string;
  path: string;
  size_bytes: number;
  existing_project_id: string | null;
}

export interface Preset {
  name: string;
  description: string;
  silence_config: SilenceConfig;
  audio: AudioConfig;
  subtitle_style: SubtitleStyle;
}

export interface JobState {
  id: string;
  kind: "ingest" | "silence" | "transcribe" | "export_preview" | "export_final";
  project_id: string;
  status: "queued" | "running" | "completed" | "failed" | "cancelled";
  progress: number;
  stage: string;
  message: string;
  speed: string | null;
  result: Record<string, unknown> | null;
  error: string | null;
  created_at: string;
  updated_at: string;
}

export interface WaveformData {
  duration: number;
  peaks_per_second: number;
  length: number;
  peaks: number[];
}

export interface HealthInfo {
  status: string;
  data_dir: string;
  nvenc_available: boolean;
  whisper_device: string;
  whisper_compute_type: string;
}

export interface ExportedFileInfo {
  filename: string;
  path: string;
  size_bytes: number;
  modified_at: number;
  url: string;
}
