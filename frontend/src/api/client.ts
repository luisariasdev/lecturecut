import type {
  ExportedFileInfo,
  HealthInfo,
  InputVideoInfo,
  JobState,
  Preset,
  Project,
  ProjectSummary,
  SilenceConfig,
  WaveformData,
} from "../types/project";

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
    ...init,
  });
  if (!res.ok) {
    let detail = `${res.status} ${res.statusText}`;
    try {
      const body = await res.json();
      if (body?.detail) detail = String(body.detail);
    } catch {
      // ignore
    }
    throw new Error(detail);
  }
  return res.json() as Promise<T>;
}

export const api = {
  health: () => request<HealthInfo>("/api/health"),

  listInputs: () => request<InputVideoInfo[]>("/api/inputs"),

  listProjects: () => request<ProjectSummary[]>("/api/projects"),

  getProject: (id: string) => request<Project>(`/api/projects/${encodeURIComponent(id)}`),

  saveProject: (project: Project) =>
    request<Project>(`/api/projects/${encodeURIComponent(project.id)}`, {
      method: "PUT",
      body: JSON.stringify(project),
    }),

  deleteProject: (id: string) =>
    request<{ status: string }>(`/api/projects/${encodeURIComponent(id)}`, {
      method: "DELETE",
    }),

  ingestVideo: (payload: {
    filename: string;
    name?: string;
    preset_name?: string;
    run_silence_detection?: boolean;
    run_transcription?: boolean;
    whisper_model?: string;
    language?: string;
  }) =>
    request<{ project: Project; job: JobState }>("/api/projects/ingest", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  proxyUrl: (projectId: string) => `/api/projects/${encodeURIComponent(projectId)}/proxy`,

  getWaveform: (projectId: string) =>
    request<WaveformData>(`/api/projects/${encodeURIComponent(projectId)}/waveform`),

  detectSilence: (projectId: string, silenceConfig: SilenceConfig) =>
    request<Project>(`/api/projects/${encodeURIComponent(projectId)}/detect-silence`, {
      method: "POST",
      body: JSON.stringify({ silence_config: silenceConfig }),
    }),

  startTranscription: (projectId: string, opts: { model: string; language: string }) =>
    request<JobState>(`/api/projects/${encodeURIComponent(projectId)}/transcribe`, {
      method: "POST",
      body: JSON.stringify(opts),
    }),

  startExport: (
    projectId: string,
    opts: { mode: "preview_60s" | "final"; start_time?: number; output_filename?: string }
  ) =>
    request<JobState>(`/api/projects/${encodeURIComponent(projectId)}/export`, {
      method: "POST",
      body: JSON.stringify(opts),
    }),

  listExports: (projectId: string) =>
    request<ExportedFileInfo[]>(`/api/projects/${encodeURIComponent(projectId)}/exports`),

  listPresets: () => request<Preset[]>("/api/presets"),

  savePreset: (preset: Preset) =>
    request<Preset>("/api/presets", {
      method: "POST",
      body: JSON.stringify(preset),
    }),

  deletePreset: (name: string) =>
    request<{ status: string }>(`/api/presets/${encodeURIComponent(name)}`, {
      method: "DELETE",
    }),

  getJob: (jobId: string) => request<JobState>(`/api/jobs/${encodeURIComponent(jobId)}`),

  cancelJob: (jobId: string) =>
    request<{ status: string }>(`/api/jobs/${encodeURIComponent(jobId)}/cancel`, {
      method: "POST",
    }),

  subscribeToJob: (
    jobId: string,
    onUpdate: (state: JobState) => void,
    onError?: (err: Event) => void
  ): (() => void) => {
    const es = new EventSource(`/api/jobs/${encodeURIComponent(jobId)}/events`);
    es.onmessage = (ev) => {
      try {
        const parsed = JSON.parse(ev.data) as JobState;
        onUpdate(parsed);
        if (parsed.status === "completed" || parsed.status === "failed" || parsed.status === "cancelled") {
          es.close();
        }
      } catch {
        // ignore parse errors
      }
    };
    es.onerror = (ev) => {
      onError?.(ev);
      es.close();
    };
    return () => es.close();
  },
};
