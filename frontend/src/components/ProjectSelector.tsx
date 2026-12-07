import { useCallback, useEffect, useState } from "react";
import {
  Film,
  FolderOpen,
  Loader2,
  Play,
  RefreshCw,
  Scissors,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { api } from "../api/client";
import { useJobProgress } from "../hooks/useJobProgress";
import type { HealthInfo, InputVideoInfo, Preset, ProjectSummary } from "../types/project";
import { formatBytes, formatTime } from "../utils/timeline";

interface ProjectSelectorProps {
  onSelectProject: (projectId: string) => void;
  health: HealthInfo | null;
}

export function ProjectSelector({ onSelectProject, health }: ProjectSelectorProps) {
  const [inputs, setInputs] = useState<InputVideoInfo[]>([]);
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [presets, setPresets] = useState<Preset[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Ingest options
  const [selectedPreset, setSelectedPreset] = useState("default");
  const [runSilence, setRunSilence] = useState(true);
  const [runTranscribe, setRunTranscribe] = useState(false);
  const [whisperModel, setWhisperModel] = useState("small");
  const [language, setLanguage] = useState("es");

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [ins, projs, pres] = await Promise.all([
        api.listInputs(),
        api.listProjects(),
        api.listPresets(),
      ]);
      setInputs(ins);
      setProjects(projs);
      setPresets(pres);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const { job, trackJob, cancel, clear } = useJobProgress((completed) => {
    const pid = completed.project_id;
    refresh().then(() => {
      if (pid) onSelectProject(pid);
    });
  });

  const handleIngest = async (filename: string) => {
    setError(null);
    try {
      const res = await api.ingestVideo({
        filename,
        preset_name: selectedPreset,
        run_silence_detection: runSilence,
        run_transcription: runTranscribe,
        whisper_model: whisperModel,
        language,
      });
      trackJob(res.job);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleDelete = async (id: string, name: string) => {
    if (!window.confirm(`¿Eliminar el proyecto "${name}"? (El vídeo original no se borra)`)) return;
    try {
      await api.deleteProject(id);
      refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const isBusy = job && (job.status === "queued" || job.status === "running");

  return (
    <div className="h-screen w-screen overflow-y-auto bg-slate-950 text-slate-100">
      <div className="mx-auto max-w-6xl px-6 py-10">
        {/* Header */}
        <div className="mb-8 flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-6">
          <div>
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-600/20 text-indigo-400 ring-1 ring-indigo-500/30">
                <Film className="h-5 w-5" />
              </div>
              <div>
                <h1 className="text-2xl font-bold tracking-tight">MathVideo Studio</h1>
                <p className="text-sm text-slate-400">
                  Edición local no destructiva de clases de matemáticas
                </p>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3">
            {health && (
              <div className="flex items-center gap-2 rounded-lg border border-slate-800 bg-slate-900/80 px-3 py-1.5 text-xs text-slate-300">
                <span className="h-2 w-2 rounded-full bg-emerald-400" />
                <span>Whisper: {health.whisper_device.toUpperCase()}</span>
                <span className="text-slate-600">|</span>
                <span>{health.nvenc_available ? "NVENC" : "x264"}</span>
              </div>
            )}
            <button
              onClick={refresh}
              disabled={loading}
              className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              Actualizar
            </button>
          </div>
        </div>

        {error && (
          <div className="mb-6 rounded-lg border border-rose-500/40 bg-rose-950/40 px-4 py-3 text-sm text-rose-200">
            {error}
          </div>
        )}

        {/* Live ingest progress */}
        {job && (
          <div className="mb-8 rounded-xl border border-indigo-500/30 bg-slate-900 p-5 shadow-lg">
            <div className="mb-2 flex items-center justify-between">
              <div className="flex items-center gap-2">
                {isBusy && <Loader2 className="h-4 w-4 animate-spin text-indigo-400" />}
                <span className="font-medium text-slate-100">
                  Procesando: {job.project_id}
                </span>
                {job.speed && (
                  <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-xs text-slate-300">
                    {job.speed}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2">
                <span className="font-mono text-sm text-indigo-300">{job.progress.toFixed(0)}%</span>
                {isBusy ? (
                  <button
                    onClick={cancel}
                    className="rounded-md border border-rose-500/40 px-2.5 py-1 text-xs text-rose-300 hover:bg-rose-500/10"
                  >
                    Cancelar
                  </button>
                ) : (
                  <button onClick={clear} className="text-slate-400 hover:text-slate-200">
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800">
              <div
                className={`h-full transition-all duration-300 ${
                  job.status === "failed"
                    ? "bg-rose-500"
                    : job.status === "completed"
                      ? "bg-emerald-500"
                      : "bg-indigo-500"
                }`}
                style={{ width: `${job.progress}%` }}
              />
            </div>
            <p className="mt-2 text-xs text-slate-400">{job.error || job.message}</p>
          </div>
        )}

        <div className="grid gap-8 lg:grid-cols-2">
          {/* Existing Projects */}
          <section className="rounded-xl border border-slate-800 bg-slate-900/50 p-5">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-base font-semibold">
                <FolderOpen className="h-4 w-4 text-indigo-400" />
                Proyectos existentes ({projects.length})
              </h2>
            </div>

            {projects.length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-800 p-8 text-center text-sm text-slate-400">
                Aún no hay proyectos. Importa un vídeo desde la columna derecha.
              </div>
            ) : (
              <div className="space-y-3">
                {projects.map((p) => (
                  <div
                    key={p.id}
                    className="group flex items-center justify-between gap-3 rounded-lg border border-slate-800 bg-slate-900 p-3.5 transition hover:border-indigo-500/40"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium text-slate-100">{p.name}</p>
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-400">
                        <span className="font-mono">{formatTime(p.duration)}</span>
                        <span>•</span>
                        <span>{p.cuts_count} cortes</span>
                        <span>•</span>
                        <span>{p.overlays_count} fórmulas</span>
                        {p.has_transcription && (
                          <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[11px] text-emerald-300">
                            Transcrito
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => onSelectProject(p.id)}
                        disabled={!p.has_proxy}
                        className="flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-500 disabled:opacity-40"
                      >
                        <Play className="h-3.5 w-3.5" />
                        Abrir
                      </button>
                      <button
                        onClick={() => handleDelete(p.id, p.name)}
                        className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-800 hover:text-rose-400"
                        title="Eliminar proyecto"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Videos in lectures/videos_input/ */}
          <section className="rounded-xl border border-slate-800 bg-slate-900/50 p-5">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-base font-semibold">
                <Sparkles className="h-4 w-4 text-amber-400" />
                Vídeos en <code className="text-xs text-slate-300">lectures/videos_input/</code>
              </h2>
            </div>

            {/* Ingest configuration */}
            <div className="mb-4 grid grid-cols-2 gap-3 rounded-lg border border-slate-800 bg-slate-950/60 p-3 text-xs">
              <label className="flex flex-col gap-1">
                <span className="text-slate-400">Preset inicial</span>
                <select
                  value={selectedPreset}
                  onChange={(e) => setSelectedPreset(e.target.value)}
                  className="rounded border border-slate-700 bg-slate-900 px-2 py-1.5 text-slate-100"
                >
                  {presets.map((pr) => (
                    <option key={pr.name} value={pr.name}>
                      {pr.name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-1">
                <span className="text-slate-400">Modelo Whisper</span>
                <select
                  value={whisperModel}
                  onChange={(e) => setWhisperModel(e.target.value)}
                  className="rounded border border-slate-700 bg-slate-900 px-2 py-1.5 text-slate-100"
                >
                  <option value="tiny">tiny (ultra rápido)</option>
                  <option value="base">base</option>
                  <option value="small">small (recomendado)</option>
                  <option value="medium">medium (alta precisión GPU)</option>
                  <option value="large-v3">large-v3 (máxima precisión)</option>
                </select>
              </label>

              <label className="flex items-center gap-2 text-slate-300">
                <input
                  type="checkbox"
                  checked={runSilence}
                  onChange={(e) => setRunSilence(e.target.checked)}
                  className="rounded border-slate-700 bg-slate-900 text-indigo-500"
                />
                Detectar silencios al importar
              </label>

              <label className="flex items-center gap-2 text-slate-300">
                <input
                  type="checkbox"
                  checked={runTranscribe}
                  onChange={(e) => setRunTranscribe(e.target.checked)}
                  className="rounded border-slate-700 bg-slate-900 text-indigo-500"
                />
                Transcribir ahora ({language})
              </label>
            </div>

            {inputs.length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-800 p-8 text-center text-sm text-slate-400">
                Copia tus archivos <code>.mp4</code> / <code>.mkv</code> / <code>.mov</code> en{" "}
                <code className="text-slate-200">lectures/videos_input/</code> y pulsa{" "}
                <strong>Actualizar</strong>.
              </div>
            ) : (
              <div className="space-y-2.5">
                {inputs.map((vid) => (
                  <div
                    key={vid.filename}
                    className="flex items-center justify-between gap-3 rounded-lg border border-slate-800 bg-slate-900 p-3"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-slate-100">{vid.filename}</p>
                      <p className="text-xs text-slate-400">{formatBytes(vid.size_bytes)}</p>
                    </div>
                    {vid.existing_project_id ? (
                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => onSelectProject(vid.existing_project_id!)}
                          className="rounded-lg border border-indigo-500/40 bg-indigo-500/15 px-3 py-1.5 text-xs font-medium text-indigo-200 hover:bg-indigo-500/25"
                        >
                          Abrir proyecto
                        </button>
                      </div>
                    ) : (
                      <button
                        onClick={() => handleIngest(vid.filename)}
                        disabled={Boolean(isBusy)}
                        className="flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-500 disabled:opacity-40"
                      >
                        <Scissors className="h-3.5 w-3.5" />
                        Analizar y crear proxy
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
