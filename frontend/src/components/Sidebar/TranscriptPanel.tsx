import { useMemo, useState } from "react";
import { Loader2, Search, Sparkles } from "lucide-react";
import { api } from "../../api/client";
import { useJobProgress } from "../../hooks/useJobProgress";
import type { Project } from "../../types/project";
import { formatTime } from "../../utils/timeline";

interface TranscriptPanelProps {
  project: Project;
  currentTime: number;
  onSeek: (time: number) => void;
  onUpdateSegmentText: (segmentId: string, text: string) => void;
  onTranscriptionCompleted: () => void;
}

export function TranscriptPanel({
  project,
  currentTime,
  onSeek,
  onUpdateSegmentText,
  onTranscriptionCompleted,
}: TranscriptPanelProps) {
  const [query, setQuery] = useState("");
  const [model, setModel] = useState(project.transcription.model || "small");
  const [language, setLanguage] = useState(project.transcription.language || "es");
  const [error, setError] = useState<string | null>(null);

  const { job, trackJob, cancel } = useJobProgress(() => {
    onTranscriptionCompleted();
  });

  const isRunning = job && (job.status === "queued" || job.status === "running");

  const handleTranscribe = async () => {
    setError(null);
    try {
      const started = await api.startTranscription(project.id, { model, language });
      trackJob(started);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return project.transcription.segments;
    return project.transcription.segments.filter((s) => s.text.toLowerCase().includes(q));
  }, [project.transcription.segments, query]);

  return (
    <div className="flex h-full flex-col gap-3">
      {/* Transcription trigger */}
      <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3">
        <div className="mb-2 flex items-center gap-2">
          <select
            value={model}
            onChange={(e) => setModel(e.target.value)}
            className="flex-1 rounded border border-slate-700 bg-slate-900 px-2 py-1 text-xs text-slate-100"
          >
            <option value="tiny">tiny</option>
            <option value="base">base</option>
            <option value="small">small</option>
            <option value="medium">medium</option>
            <option value="large-v3">large-v3</option>
          </select>
          <select
            value={language}
            onChange={(e) => setLanguage(e.target.value)}
            className="w-24 rounded border border-slate-700 bg-slate-900 px-2 py-1 text-xs text-slate-100"
          >
            <option value="es">Español</option>
            <option value="en">Inglés</option>
            <option value="auto">Auto</option>
          </select>
        </div>

        <button
          onClick={handleTranscribe}
          disabled={Boolean(isRunning)}
          className="flex w-full items-center justify-center gap-1.5 rounded-md bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
        >
          {isRunning ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Sparkles className="h-3.5 w-3.5" />
          )}
          {project.transcription.segments.length > 0
            ? "Volver a transcribir"
            : "Transcribir con faster-whisper"}
        </button>

        {job && isRunning && (
          <div className="mt-2.5 space-y-1">
            <div className="flex items-center justify-between text-[11px] text-slate-300">
              <span className="truncate">{job.message}</span>
              <button onClick={cancel} className="ml-2 text-rose-400 hover:underline">
                Cancelar
              </button>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
              <div
                className="h-full bg-indigo-500 transition-all"
                style={{ width: `${job.progress}%` }}
              />
            </div>
          </div>
        )}

        {(error || job?.error) && (
          <p className="mt-2 text-xs text-rose-400">{error || job?.error}</p>
        )}
      </div>

      {/* Search */}
      <div className="relative">
        <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-500" />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Buscar en la transcripción..."
          className="w-full rounded-md border border-slate-800 bg-slate-950 py-1.5 pl-8 pr-3 text-xs text-slate-100 placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
        />
      </div>

      {/* Segments list */}
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto pr-1">
        {filtered.length === 0 ? (
          <div className="rounded-lg border border-dashed border-slate-800 p-6 text-center text-xs text-slate-500">
            {project.transcription.segments.length === 0
              ? "Sin transcripción todavía. Pulsa el botón superior para generarla."
              : "No hay coincidencias con tu búsqueda."}
          </div>
        ) : (
          filtered.map((seg) => {
            const isActive = currentTime >= seg.start && currentTime <= seg.end;
            return (
              <div
                key={seg.id}
                onClick={() => onSeek(seg.start)}
                className={`cursor-pointer rounded-lg border p-2.5 transition ${
                  isActive
                    ? "border-indigo-500/60 bg-indigo-500/10"
                    : "border-slate-800/90 bg-slate-950/50 hover:border-slate-700"
                }`}
              >
                <div className="mb-1 flex items-center justify-between font-mono text-[10px] text-slate-400">
                  <span>
                    {formatTime(seg.start, true)} → {formatTime(seg.end, true)}
                  </span>
                </div>
                <textarea
                  value={seg.text}
                  onClick={(e) => e.stopPropagation()}
                  onChange={(e) => onUpdateSegmentText(seg.id, e.target.value)}
                  rows={2}
                  className="w-full resize-none bg-transparent text-xs leading-relaxed text-slate-200 focus:outline-none"
                />
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
