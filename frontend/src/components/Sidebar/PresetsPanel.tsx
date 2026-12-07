import { useEffect, useState } from "react";
import { Loader2, RefreshCw, Save, Trash2 } from "lucide-react";
import { api } from "../../api/client";
import type { Preset, Project } from "../../types/project";

interface PresetsPanelProps {
  project: Project;
  onUpdateProject: (updater: (prev: Project) => Project) => void;
  onReplaceProject: (next: Project) => void;
}

export function PresetsPanel({ project, onUpdateProject, onReplaceProject }: PresetsPanelProps) {
  const [presets, setPresets] = useState<Preset[]>([]);
  const [newPresetName, setNewPresetName] = useState("");
  const [detecting, setDetecting] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const loadPresets = async () => {
    try {
      setPresets(await api.listPresets());
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    loadPresets();
  }, []);

  const handleApplyPreset = (preset: Preset) => {
    onUpdateProject((prev) => ({
      ...prev,
      preset_name: preset.name,
      silence_config: { ...preset.silence_config },
      audio: {
        ...preset.audio,
        denoise: { ...preset.audio.denoise },
        loudnorm: { ...preset.audio.loudnorm },
      },
      subtitles: {
        ...prev.subtitles,
        style: { ...preset.subtitle_style },
      },
    }));
    setStatusMsg(`Preset "${preset.name}" aplicado`);
  };

  const handleSavePreset = async () => {
    const name = newPresetName.trim() || project.preset_name || "custom";
    try {
      const saved = await api.savePreset({
        name,
        description: `Guardado desde ${project.name}`,
        silence_config: project.silence_config,
        audio: project.audio,
        subtitle_style: project.subtitles.style,
      });
      setNewPresetName("");
      await loadPresets();
      onUpdateProject((prev) => ({ ...prev, preset_name: saved.name }));
      setStatusMsg(`Preset "${saved.name}" guardado en lectures/presets/`);
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : String(err));
    }
  };

  const handleDeletePreset = async (name: string) => {
    try {
      await api.deletePreset(name);
      await loadPresets();
      setStatusMsg(`Preset "${name}" eliminado`);
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : String(err));
    }
  };

  const handleRecalculateSilence = async () => {
    setDetecting(true);
    setStatusMsg(null);
    try {
      const updated = await api.detectSilence(project.id, project.silence_config);
      onReplaceProject(updated);
      const silCount = updated.cuts.filter((c) => c.source === "silence").length;
      setStatusMsg(`Detectados ${silCount} silencios (cortes manuales preservados)`);
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setDetecting(false);
    }
  };

  const sil = project.silence_config;
  const audio = project.audio;
  const sub = project.subtitles;

  return (
    <div className="flex h-full flex-col gap-4 overflow-y-auto pr-1 text-xs">
      {/* Presets manager */}
      <section className="space-y-2 rounded-lg border border-slate-800 bg-slate-950/60 p-3">
        <h3 className="font-semibold text-slate-200">Presets guardados</h3>
        <div className="flex flex-wrap gap-1.5">
          {presets.map((pr) => (
            <div
              key={pr.name}
              className={`flex items-center gap-1 rounded-md border px-2 py-1 ${
                project.preset_name === pr.name
                  ? "border-indigo-500/60 bg-indigo-500/15 text-indigo-200"
                  : "border-slate-700 bg-slate-900 text-slate-300"
              }`}
            >
              <button onClick={() => handleApplyPreset(pr)} className="hover:underline">
                {pr.name}
              </button>
              {pr.name !== "default" && (
                <button
                  onClick={() => handleDeletePreset(pr.name)}
                  className="text-slate-500 hover:text-rose-400"
                  title="Eliminar preset"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              )}
            </div>
          ))}
        </div>

        <div className="flex gap-1.5 pt-1">
          <input
            type="text"
            value={newPresetName}
            onChange={(e) => setNewPresetName(e.target.value)}
            placeholder="Nombre nuevo preset..."
            className="flex-1 rounded border border-slate-700 bg-slate-900 px-2 py-1 text-xs text-slate-100"
          />
          <button
            onClick={handleSavePreset}
            className="flex items-center gap-1 rounded bg-slate-800 px-2.5 py-1 text-slate-200 hover:bg-slate-700"
          >
            <Save className="h-3.5 w-3.5" />
            Guardar
          </button>
        </div>

        {statusMsg && <p className="text-[11px] text-emerald-400">{statusMsg}</p>}
      </section>

      {/* Silence detection */}
      <section className="space-y-2.5 rounded-lg border border-slate-800 bg-slate-950/60 p-3">
        <h3 className="font-semibold text-slate-200">Detección de silencios</h3>

        <label className="block">
          <div className="mb-1 flex justify-between text-slate-400">
            <span>Umbral de silencio</span>
            <span className="font-mono text-slate-200">{sil.threshold_db} dB</span>
          </div>
          <input
            type="range"
            min={-60}
            max={-15}
            step={1}
            value={sil.threshold_db}
            onChange={(e) =>
              onUpdateProject((p) => ({
                ...p,
                silence_config: { ...p.silence_config, threshold_db: Number(e.target.value) },
              }))
            }
            className="w-full accent-amber-500"
          />
        </label>

        <label className="block">
          <div className="mb-1 flex justify-between text-slate-400">
            <span>Duración mínima</span>
            <span className="font-mono text-slate-200">{sil.min_duration_s.toFixed(1)} s</span>
          </div>
          <input
            type="range"
            min={0.3}
            max={3.0}
            step={0.1}
            value={sil.min_duration_s}
            onChange={(e) =>
              onUpdateProject((p) => ({
                ...p,
                silence_config: { ...p.silence_config, min_duration_s: Number(e.target.value) },
              }))
            }
            className="w-full accent-amber-500"
          />
        </label>

        <label className="block">
          <div className="mb-1 flex justify-between text-slate-400">
            <span>Padding de corte</span>
            <span className="font-mono text-slate-200">{sil.padding_ms} ms</span>
          </div>
          <input
            type="range"
            min={0}
            max={500}
            step={10}
            value={sil.padding_ms}
            onChange={(e) =>
              onUpdateProject((p) => ({
                ...p,
                silence_config: { ...p.silence_config, padding_ms: Number(e.target.value) },
              }))
            }
            className="w-full accent-amber-500"
          />
        </label>

        <button
          onClick={handleRecalculateSilence}
          disabled={detecting}
          className="flex w-full items-center justify-center gap-1.5 rounded-md bg-amber-600 px-3 py-1.5 font-medium text-white hover:bg-amber-500 disabled:opacity-50"
        >
          {detecting ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <RefreshCw className="h-3.5 w-3.5" />
          )}
          Recalcular silencios
        </button>
      </section>

      {/* Audio processing */}
      <section className="space-y-2.5 rounded-lg border border-slate-800 bg-slate-950/60 p-3">
        <h3 className="font-semibold text-slate-200">Audio (Exportación)</h3>

        <label className="flex items-center justify-between text-slate-300">
          <span>Reducción de ruido (afftdn)</span>
          <input
            type="checkbox"
            checked={audio.denoise.enabled}
            onChange={(e) =>
              onUpdateProject((p) => ({
                ...p,
                audio: {
                  ...p.audio,
                  denoise: { ...p.audio.denoise, enabled: e.target.checked },
                },
              }))
            }
            className="accent-indigo-500"
          />
        </label>

        <label className="flex items-center justify-between text-slate-300">
          <span>Normalización de voz (loudnorm {audio.loudnorm.target_i} LUFS)</span>
          <input
            type="checkbox"
            checked={audio.loudnorm.enabled}
            onChange={(e) =>
              onUpdateProject((p) => ({
                ...p,
                audio: {
                  ...p.audio,
                  loudnorm: { ...p.audio.loudnorm, enabled: e.target.checked },
                },
              }))
            }
            className="accent-indigo-500"
          />
        </label>

        <label className="flex items-center justify-between text-slate-400">
          <span>Micro-fade en cortes</span>
          <span className="font-mono text-slate-200">{audio.cut_fade_ms} ms</span>
        </label>
      </section>

      {/* Subtitles style */}
      <section className="space-y-2.5 rounded-lg border border-slate-800 bg-slate-950/60 p-3">
        <h3 className="font-semibold text-slate-200">Estilo de subtítulos</h3>

        <label className="flex items-center justify-between text-slate-300">
          <span>Mostrar subtítulos</span>
          <input
            type="checkbox"
            checked={sub.enabled}
            onChange={(e) =>
              onUpdateProject((p) => ({
                ...p,
                subtitles: { ...p.subtitles, enabled: e.target.checked },
              }))
            }
            className="accent-indigo-500"
          />
        </label>

        <label className="flex items-center justify-between text-slate-300">
          <span>Quemar subtítulos en vídeo final</span>
          <input
            type="checkbox"
            checked={sub.burn_in}
            onChange={(e) =>
              onUpdateProject((p) => ({
                ...p,
                subtitles: { ...p.subtitles, burn_in: e.target.checked },
              }))
            }
            className="accent-indigo-500"
          />
        </label>

        <label className="block">
          <div className="mb-1 flex justify-between text-slate-400">
            <span>Tamaño de fuente</span>
            <span className="font-mono text-slate-200">{sub.style.font_size}px</span>
          </div>
          <input
            type="range"
            min={20}
            max={64}
            value={sub.style.font_size}
            onChange={(e) =>
              onUpdateProject((p) => ({
                ...p,
                subtitles: {
                  ...p.subtitles,
                  style: { ...p.subtitles.style, font_size: Number(e.target.value) },
                },
              }))
            }
            className="w-full accent-indigo-500"
          />
        </label>

        <label className="block">
          <div className="mb-1 flex justify-between text-slate-400">
            <span>Opacidad de fondo</span>
            <span className="font-mono text-slate-200">
              {Math.round(sub.style.bg_opacity * 100)}%
            </span>
          </div>
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={sub.style.bg_opacity}
            onChange={(e) =>
              onUpdateProject((p) => ({
                ...p,
                subtitles: {
                  ...p.subtitles,
                  style: { ...p.subtitles.style, bg_opacity: Number(e.target.value) },
                },
              }))
            }
            className="w-full accent-indigo-500"
          />
        </label>

        <div className="grid grid-cols-2 gap-2">
          <label className="flex items-center justify-between rounded border border-slate-800 px-2 py-1 text-slate-300">
            <span>Color texto</span>
            <input
              type="color"
              value={sub.style.color}
              onChange={(e) =>
                onUpdateProject((p) => ({
                  ...p,
                  subtitles: {
                    ...p.subtitles,
                    style: { ...p.subtitles.style, color: e.target.value },
                  },
                }))
              }
              className="h-5 w-7 cursor-pointer bg-transparent"
            />
          </label>
          <label className="flex items-center justify-between rounded border border-slate-800 px-2 py-1 text-slate-300">
            <span>Posición</span>
            <select
              value={sub.style.position}
              onChange={(e) =>
                onUpdateProject((p) => ({
                  ...p,
                  subtitles: {
                    ...p.subtitles,
                    style: {
                      ...p.subtitles.style,
                      position: e.target.value as "bottom" | "top",
                    },
                  },
                }))
              }
              className="bg-slate-900 text-xs text-slate-100"
            >
              <option value="bottom">Abajo</option>
              <option value="top">Arriba</option>
            </select>
          </label>
        </div>
      </section>
    </div>
  );
}
