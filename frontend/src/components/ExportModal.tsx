import { useEffect, useState } from "react";
import { CheckCircle2, Download, Film, Loader2, X, XCircle } from "lucide-react";
import { api } from "../api/client";
import { useJobProgress } from "../hooks/useJobProgress";
import type { ExportedFileInfo, Project } from "../types/project";
import { computeEditedDuration, formatBytes, formatTime } from "../utils/timeline";

interface ExportModalProps {
  project: Project;
  initialMode: "preview_60s" | "final";
  currentTime: number;
  onClose: () => void;
}

export function ExportModal({ project, initialMode, currentTime, onClose }: ExportModalProps) {
  const [mode, setMode] = useState<"preview_60s" | "final">(initialMode);
  const [fromPlayhead, setFromPlayhead] = useState(currentTime > 1);
  const [exportsList, setExportsList] = useState<ExportedFileInfo[]>([]);
  const [error, setError] = useState<string | null>(null);

  const loadExports = async () => {
    try {
      setExportsList(await api.listExports(project.id));
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    loadExports();
  }, [project.id]);

  const { job, trackJob, cancel, clear } = useJobProgress(() => {
    loadExports();
  });

  const isRunning = job && (job.status === "queued" || job.status === "running");

  const handleStart = async () => {
    setError(null);
    clear();
    try {
      // Ensure latest project.json is persisted before FFmpeg reads it
      await api.saveProject(project);
      const started = await api.startExport(project.id, {
        mode,
        start_time: mode === "preview_60s" && fromPlayhead ? currentTime : 0,
      });
      trackJob(started);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const editedDuration = computeEditedDuration(project.media.duration, project.cuts);
  const activeCuts = project.cuts.filter((c) => c.enabled).length;
  const resultUrl = typeof job?.result?.url === "string" ? job.result.url : null;
  const resultPath = typeof job?.result?.path === "string" ? job.result.path : null;
  const resultSize = typeof job?.result?.file_size_bytes === "number" ? job.result.file_size_bytes : null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-slate-800 bg-slate-900 shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Film className="h-4 w-4 text-indigo-400" />
            <h2 className="text-sm font-semibold text-slate-100">
              Exportar con FFmpeg (sobre vídeo original)
            </h2>
          </div>
          <button
            onClick={onClose}
            disabled={Boolean(isRunning)}
            className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white disabled:opacity-30"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="space-y-4 overflow-y-auto p-5 text-xs">
          {/* Mode selector */}
          <div className="grid grid-cols-2 gap-3">
            <button
              onClick={() => setMode("preview_60s")}
              disabled={Boolean(isRunning)}
              className={`rounded-lg border p-3 text-left transition ${
                mode === "preview_60s"
                  ? "border-indigo-500 bg-indigo-500/15 text-white"
                  : "border-slate-800 bg-slate-950/60 text-slate-300 hover:border-slate-700"
              }`}
            >
              <div className="font-semibold">Exportar prueba (60s)</div>
              <p className="mt-1 text-[11px] text-slate-400">
                Verifica cortes, audio, subtítulos y fórmulas KaTeX en pocos segundos.
              </p>
            </button>

            <button
              onClick={() => setMode("final")}
              disabled={Boolean(isRunning)}
              className={`rounded-lg border p-3 text-left transition ${
                mode === "final"
                  ? "border-indigo-500 bg-indigo-500/15 text-white"
                  : "border-slate-800 bg-slate-950/60 text-slate-300 hover:border-slate-700"
              }`}
            >
              <div className="font-semibold">Exportar vídeo final</div>
              <p className="mt-1 text-[11px] text-slate-400">
                Duración estimada final: {formatTime(editedDuration)} ({project.media.width}x
                {project.media.height})
              </p>
            </button>
          </div>

          {mode === "preview_60s" && (
            <label className="flex items-center gap-2 rounded-lg border border-slate-800 bg-slate-950/50 px-3 py-2 text-slate-300">
              <input
                type="checkbox"
                checked={fromPlayhead}
                onChange={(e) => setFromPlayhead(e.target.checked)}
                disabled={Boolean(isRunning)}
                className="accent-indigo-500"
              />
              Empezar prueba desde el playhead actual ({formatTime(currentTime, true)}) en lugar de 00:00
            </label>
          )}

          {/* Pipeline summary */}
          <div className="grid grid-cols-2 gap-2 rounded-lg border border-slate-800 bg-slate-950/50 p-3 text-[11px] text-slate-300 sm:grid-cols-4">
            <div>
              <span className="block text-slate-500">Cortes activos</span>
              <span className="font-mono font-medium">
                {activeCuts} (fade {project.audio.cut_fade_ms}ms)
              </span>
            </div>
            <div>
              <span className="block text-slate-500">Audio</span>
              <span className="font-medium">
                {[
                  project.audio.denoise.enabled ? "Denoise" : null,
                  project.audio.loudnorm.enabled ? `Loudnorm ${project.audio.loudnorm.target_i}` : null,
                ]
                  .filter(Boolean)
                  .join(" + ") || "Sin filtros"}
              </span>
            </div>
            <div>
              <span className="block text-slate-500">Fórmulas PNG</span>
              <span className="font-mono font-medium">{project.overlays.length} overlays</span>
            </div>
            <div>
              <span className="block text-slate-500">Subtítulos</span>
              <span className="font-medium">
                {project.subtitles.enabled && project.subtitles.burn_in ? "Quemados (.ass)" : "Desactivados"}
              </span>
            </div>
          </div>

          {error && (
            <div className="rounded-lg border border-rose-500/40 bg-rose-950/40 p-3 text-rose-200">
              {error}
            </div>
          )}

          {/* Live progress */}
          {job && (
            <div className="space-y-2.5 rounded-lg border border-slate-800 bg-slate-950 p-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  {isRunning && <Loader2 className="h-4 w-4 animate-spin text-indigo-400" />}
                  {job.status === "completed" && (
                    <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                  )}
                  {(job.status === "failed" || job.status === "cancelled") && (
                    <XCircle className="h-4 w-4 text-rose-400" />
                  )}
                  <span className="font-medium text-slate-100">{job.message}</span>
                  {job.speed && (
                    <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[11px] text-slate-300">
                      {job.speed}
                    </span>
                  )}
                </div>
                <span className="font-mono text-indigo-300">{job.progress.toFixed(0)}%</span>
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

              {job.error && <p className="text-rose-400">{job.error}</p>}

              {job.status === "completed" && resultUrl && (
                <div className="space-y-2 pt-2">
                  <div className="flex items-center justify-between text-[11px] text-slate-400">
                    <span className="truncate font-mono text-emerald-300">{resultPath}</span>
                    {resultSize !== null && <span>{formatBytes(resultSize)}</span>}
                  </div>
                  <video
                    src={resultUrl}
                    controls
                    className="max-h-64 w-full rounded-lg bg-black ring-1 ring-slate-800"
                  />
                  <a
                    href={resultUrl}
                    download
                    className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-500"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Descargar MP4
                  </a>
                </div>
              )}
            </div>
          )}

          {/* Previous exports */}
          {exportsList.length > 0 && (
            <div className="space-y-1.5">
              <h3 className="font-semibold text-slate-400">
                Exportaciones previas en <code>lectures/videos_output/</code>
              </h3>
              <div className="max-h-32 space-y-1 overflow-y-auto">
                {exportsList.map((f) => (
                  <div
                    key={f.filename}
                    className="flex items-center justify-between rounded border border-slate-800 bg-slate-950/60 px-3 py-1.5"
                  >
                    <span className="truncate font-mono text-[11px] text-slate-300">
                      {f.filename}
                    </span>
                    <div className="flex items-center gap-3">
                      <span className="text-[11px] text-slate-500">{formatBytes(f.size_bytes)}</span>
                      <a
                        href={f.url}
                        target="_blank"
                        rel="noreferrer"
                        className="text-indigo-400 hover:underline"
                      >
                        Abrir
                      </a>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 border-t border-slate-800 bg-slate-950/60 px-5 py-3">
          {isRunning ? (
            <button
              onClick={cancel}
              className="rounded-md border border-rose-500/40 bg-rose-500/10 px-4 py-1.5 text-xs font-medium text-rose-300 hover:bg-rose-500/20"
            >
              Cancelar exportación
            </button>
          ) : (
            <>
              <button
                onClick={onClose}
                className="rounded-md px-3 py-1.5 text-xs text-slate-400 hover:bg-slate-800 hover:text-slate-200"
              >
                Cerrar
              </button>
              <button
                onClick={handleStart}
                className="flex items-center gap-1.5 rounded-md bg-indigo-600 px-4 py-1.5 text-xs font-medium text-white hover:bg-indigo-500"
              >
                <Download className="h-3.5 w-3.5" />
                {mode === "preview_60s" ? "Iniciar prueba (60s)" : "Iniciar exportación final"}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
