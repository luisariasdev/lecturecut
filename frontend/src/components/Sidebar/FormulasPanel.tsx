import { useMemo } from "react";
import katex from "katex";
import { Clock, Plus, Trash2 } from "lucide-react";
import type { FormulaOverlay, Project } from "../../types/project";
import { formatTime } from "../../utils/timeline";

interface FormulasPanelProps {
  project: Project;
  currentTime: number;
  selectedOverlayId: string | null;
  onSelectOverlay: (id: string | null) => void;
  onSeek: (time: number) => void;
  onAddOverlay: (overlay: FormulaOverlay) => void;
  onUpdateOverlay: (id: string, patch: Partial<FormulaOverlay>) => void;
  onDeleteOverlay: (id: string) => void;
}

const SNIPPETS = [
  { label: "Integral", latex: "\\int_{a}^{b} f(x)\\,dx" },
  { label: "Fracción", latex: "\\frac{a}{b}" },
  { label: "Límite", latex: "\\lim_{x \\to \\infty} f(x)" },
  { label: "Sumatorio", latex: "\\sum_{n=1}^{\\infty} a_n" },
  { label: "Matriz", latex: "\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}" },
];

export function FormulasPanel({
  project,
  currentTime,
  selectedOverlayId,
  onSelectOverlay,
  onSeek,
  onAddOverlay,
  onUpdateOverlay,
  onDeleteOverlay,
}: FormulasPanelProps) {
  const selected = useMemo(
    () => project.overlays.find((o) => o.id === selectedOverlayId) ?? null,
    [project.overlays, selectedOverlayId]
  );

  const previewHtml = useMemo(() => {
    if (!selected) return "";
    try {
      return katex.renderToString(selected.latex || "\\text{Escribe LaTeX...}", {
        displayMode: selected.display_mode,
        throwOnError: false,
        strict: false,
      });
    } catch {
      return '<span class="text-rose-400">Error de sintaxis LaTeX</span>';
    }
  }, [selected]);

  const handleAdd = () => {
    const start = Number(currentTime.toFixed(2));
    const end = Number(Math.min(project.media.duration || start + 8, start + 8).toFixed(2));
    const id = `ov-${Date.now().toString(36)}`;
    onAddOverlay({
      id,
      start,
      end,
      latex: "\\int u\\,dv = u\\,v - \\int v\\,du",
      position: { x: 0.5, y: 0.16 },
      scale: 1.0,
      color: "#FFFFFF",
      bg_color: "rgba(15, 23, 42, 0.82)",
      display_mode: true,
    });
    onSelectOverlay(id);
  };

  return (
    <div className="flex h-full flex-col gap-3">
      <button
        onClick={handleAdd}
        className="flex items-center justify-center gap-1.5 rounded-md bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-500"
      >
        <Plus className="h-3.5 w-3.5" />
        Añadir fórmula en {formatTime(currentTime, true)}
      </button>

      {/* Selected formula editor */}
      {selected && (
        <div className="space-y-3 rounded-lg border border-indigo-500/40 bg-slate-950/80 p-3 text-xs">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-indigo-300">Editor de fórmula</span>
            <button
              onClick={() => {
                onDeleteOverlay(selected.id);
                onSelectOverlay(null);
              }}
              className="text-slate-500 hover:text-rose-400"
              title="Eliminar fórmula"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>

          {/* Live KaTeX Preview */}
          <div
            className="flex min-h-[56px] items-center justify-center overflow-x-auto rounded-md border border-slate-800 p-3"
            style={{ backgroundColor: selected.bg_color, color: selected.color }}
            dangerouslySetInnerHTML={{ __html: previewHtml }}
          />

          {/* Quick snippets */}
          <div className="flex flex-wrap gap-1">
            {SNIPPETS.map((s) => (
              <button
                key={s.label}
                onClick={() =>
                  onUpdateOverlay(selected.id, {
                    latex: selected.latex ? `${selected.latex} ${s.latex}` : s.latex,
                  })
                }
                className="rounded border border-slate-700 bg-slate-900 px-2 py-0.5 text-[10px] text-slate-300 hover:border-indigo-500/50 hover:text-white"
              >
                + {s.label}
              </button>
            ))}
          </div>

          <textarea
            value={selected.latex}
            onChange={(e) => onUpdateOverlay(selected.id, { latex: e.target.value })}
            rows={3}
            placeholder="\\int u\\,dv = u\\,v - \\int v\\,du"
            className="w-full rounded border border-slate-700 bg-slate-900 p-2 font-mono text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
          />

          {/* Timing */}
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="mb-1 flex items-center justify-between text-[11px] text-slate-400">
                <span>Inicio (s)</span>
                <button
                  onClick={() => onUpdateOverlay(selected.id, { start: Number(currentTime.toFixed(2)) })}
                  className="text-indigo-400 hover:underline"
                  title="Usar tiempo actual"
                >
                  <Clock className="inline h-3 w-3" /> actual
                </button>
              </label>
              <input
                type="number"
                step="0.1"
                value={selected.start}
                onChange={(e) => onUpdateOverlay(selected.id, { start: Number(e.target.value) })}
                className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-xs"
              />
            </div>
            <div>
              <label className="mb-1 flex items-center justify-between text-[11px] text-slate-400">
                <span>Fin (s)</span>
                <button
                  onClick={() => onUpdateOverlay(selected.id, { end: Number(currentTime.toFixed(2)) })}
                  className="text-indigo-400 hover:underline"
                  title="Usar tiempo actual"
                >
                  <Clock className="inline h-3 w-3" /> actual
                </button>
              </label>
              <input
                type="number"
                step="0.1"
                value={selected.end}
                onChange={(e) => onUpdateOverlay(selected.id, { end: Number(e.target.value) })}
                className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-xs"
              />
            </div>
          </div>

          {/* Position & Scale */}
          <div className="space-y-2">
            <label className="flex items-center justify-between text-[11px] text-slate-400">
              <span>Escala: {selected.scale.toFixed(2)}x</span>
              <input
                type="range"
                min={0.5}
                max={2.5}
                step={0.05}
                value={selected.scale}
                onChange={(e) => onUpdateOverlay(selected.id, { scale: Number(e.target.value) })}
                className="w-32 accent-indigo-500"
              />
            </label>
            <div className="grid grid-cols-2 gap-2 text-[11px] text-slate-400">
              <label className="flex flex-col gap-1">
                <span>Pos X ({Math.round(selected.position.x * 100)}%)</span>
                <input
                  type="range"
                  min={0.05}
                  max={0.95}
                  step={0.01}
                  value={selected.position.x}
                  onChange={(e) =>
                    onUpdateOverlay(selected.id, {
                      position: { ...selected.position, x: Number(e.target.value) },
                    })
                  }
                  className="accent-indigo-500"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span>Pos Y ({Math.round(selected.position.y * 100)}%)</span>
                <input
                  type="range"
                  min={0.05}
                  max={0.95}
                  step={0.01}
                  value={selected.position.y}
                  onChange={(e) =>
                    onUpdateOverlay(selected.id, {
                      position: { ...selected.position, y: Number(e.target.value) },
                    })
                  }
                  className="accent-indigo-500"
                />
              </label>
            </div>
          </div>
        </div>
      )}

      {/* List of overlays */}
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto pr-1">
        {project.overlays.length === 0 ? (
          <div className="rounded-lg border border-dashed border-slate-800 p-6 text-center text-xs text-slate-500">
            No hay fórmulas aún. Pulsa «Añadir fórmula» y arrástrala sobre el vídeo.
          </div>
        ) : (
          project.overlays.map((ov) => (
            <div
              key={ov.id}
              onClick={() => {
                onSelectOverlay(ov.id);
                onSeek(ov.start);
              }}
              className={`cursor-pointer rounded-lg border p-2.5 transition ${
                ov.id === selectedOverlayId
                  ? "border-indigo-500/60 bg-indigo-500/10"
                  : "border-slate-800 bg-slate-950/50 hover:border-slate-700"
              }`}
            >
              <div className="mb-1 flex items-center justify-between font-mono text-[10px] text-slate-400">
                <span>
                  {formatTime(ov.start, true)} → {formatTime(ov.end, true)}
                </span>
                <span>{ov.scale.toFixed(1)}x</span>
              </div>
              <p className="truncate font-mono text-xs text-slate-200">{ov.latex}</p>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
