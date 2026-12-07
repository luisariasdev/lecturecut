import { useState } from "react";
import { Bookmark, Plus, Trash2 } from "lucide-react";
import type { Chapter, Project } from "../../types/project";
import { formatTime } from "../../utils/timeline";

interface ChaptersPanelProps {
  project: Project;
  currentTime: number;
  onSeek: (time: number) => void;
  onAddChapter: (chapter: Chapter) => void;
  onUpdateChapter: (id: string, title: string) => void;
  onDeleteChapter: (id: string) => void;
}

export function ChaptersPanel({
  project,
  currentTime,
  onSeek,
  onAddChapter,
  onUpdateChapter,
  onDeleteChapter,
}: ChaptersPanelProps) {
  const [title, setTitle] = useState("");

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = title.trim() || `Capítulo ${project.chapters.length + 1}`;
    onAddChapter({
      id: `ch-${Date.now().toString(36)}`,
      time: Number(currentTime.toFixed(2)),
      title: clean,
    });
    setTitle("");
  };

  return (
    <div className="flex h-full flex-col gap-3">
      <form onSubmit={handleAdd} className="flex gap-2">
        <input
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder={`Título en ${formatTime(currentTime)}...`}
          className="flex-1 rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
        />
        <button
          type="submit"
          className="flex items-center gap-1 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-500"
        >
          <Plus className="h-3.5 w-3.5" />
          Añadir
        </button>
      </form>

      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto pr-1">
        {project.chapters.length === 0 ? (
          <div className="rounded-lg border border-dashed border-slate-800 p-6 text-center text-xs text-slate-500">
            Añade capítulos para navegar fácilmente y embeberlos en el MP4 final.
          </div>
        ) : (
          project.chapters.map((ch) => (
            <div
              key={ch.id}
              className="flex items-center gap-2 rounded-lg border border-slate-800 bg-slate-950/60 p-2"
            >
              <button
                onClick={() => onSeek(ch.time)}
                className="flex items-center gap-1 rounded bg-emerald-500/15 px-2 py-1 font-mono text-[11px] text-emerald-300 hover:bg-emerald-500/25"
              >
                <Bookmark className="h-3 w-3" />
                {formatTime(ch.time)}
              </button>
              <input
                type="text"
                value={ch.title}
                onChange={(e) => onUpdateChapter(ch.id, e.target.value)}
                className="min-w-0 flex-1 bg-transparent text-xs text-slate-100 focus:outline-none"
              />
              <button
                onClick={() => onDeleteChapter(ch.id)}
                className="p-1 text-slate-500 hover:text-rose-400"
                title="Eliminar capítulo"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
