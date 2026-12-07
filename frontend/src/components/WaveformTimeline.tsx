import { useEffect, useRef, useState } from "react";
import WaveSurfer from "wavesurfer.js";
import RegionsPlugin from "wavesurfer.js/dist/plugins/regions.esm.js";
import TimelinePlugin from "wavesurfer.js/dist/plugins/timeline.esm.js";
import { CheckSquare, Square, ZoomIn, ZoomOut } from "lucide-react";
import { api } from "../api/client";
import type { Project, WaveformData } from "../types/project";

interface WaveformTimelineProps {
  project: Project;
  currentTime: number;
  onSeek: (time: number) => void;
  onToggleCut: (cutId: string) => void;
  onSetAllSilencesEnabled: (enabled: boolean) => void;
  onSelectOverlay: (overlayId: string) => void;
}

export function WaveformTimeline({
  project,
  currentTime,
  onSeek,
  onToggleCut,
  onSetAllSilencesEnabled,
  onSelectOverlay,
}: WaveformTimelineProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const timelineRef = useRef<HTMLDivElement | null>(null);
  const wsRef = useRef<WaveSurfer | null>(null);
  const regionsRef = useRef<RegionsPlugin | null>(null);

  const [waveform, setWaveform] = useState<WaveformData | null>(null);
  const [zoom, setZoom] = useState(25);
  const [loading, setLoading] = useState(true);

  // Keep latest callbacks in refs so WaveSurfer listeners never go stale
  const onSeekRef = useRef(onSeek);
  onSeekRef.current = onSeek;
  const onToggleCutRef = useRef(onToggleCut);
  onToggleCutRef.current = onToggleCut;
  const onSelectOverlayRef = useRef(onSelectOverlay);
  onSelectOverlayRef.current = onSelectOverlay;

  // Fetch precomputed peaks once per project
  useEffect(() => {
    let active = true;
    setLoading(true);
    api
      .getWaveform(project.id)
      .then((data) => {
        if (active) setWaveform(data);
      })
      .catch(() => {
        if (active) setWaveform(null);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [project.id]);

  // Initialize WaveSurfer instance with precomputed peaks
  useEffect(() => {
    if (!containerRef.current || !timelineRef.current || !waveform) return;

    const regions = RegionsPlugin.create();
    const timeline = TimelinePlugin.create({
      container: timelineRef.current,
      primaryLabelInterval: 10,
      secondaryLabelInterval: 5,
      style: {
        fontSize: "10px",
        color: "#94a3b8",
      },
    });

    const ws = WaveSurfer.create({
      container: containerRef.current,
      height: 86,
      waveColor: "#475569",
      progressColor: "#6366f1",
      cursorColor: "#f8fafc",
      cursorWidth: 2,
      barWidth: 2,
      barGap: 1,
      barRadius: 2,
      minPxPerSec: zoom,
      autoScroll: true,
      autoCenter: true,
      interact: true,
      peaks: [waveform.peaks],
      duration: waveform.duration || project.media.duration,
      plugins: [regions, timeline],
    });

    ws.on("interaction", (newTime) => {
      onSeekRef.current(newTime);
    });

    regions.on("region-clicked", (region, e) => {
      e.stopPropagation();
      if (region.id.startsWith("cut:")) {
        onToggleCutRef.current(region.id.slice(4));
      } else if (region.id.startsWith("ov:")) {
        onSelectOverlayRef.current(region.id.slice(3));
        onSeekRef.current(region.start);
      } else if (region.id.startsWith("ch:")) {
        onSeekRef.current(region.start);
      }
    });

    wsRef.current = ws;
    regionsRef.current = regions;

    return () => {
      ws.destroy();
      wsRef.current = null;
      regionsRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [waveform, project.media.duration]);

  // Sync zoom
  useEffect(() => {
    if (wsRef.current) {
      wsRef.current.zoom(zoom);
    }
  }, [zoom]);

  // Sync playhead cursor with video currentTime
  useEffect(() => {
    const ws = wsRef.current;
    if (!ws) return;
    const dur = ws.getDuration();
    if (dur > 0 && Math.abs(ws.getCurrentTime() - currentTime) > 0.04) {
      ws.setTime(Math.max(0, Math.min(dur, currentTime)));
    }
  }, [currentTime]);

  // Sync cuts, formula markers, and chapter markers as WaveSurfer regions
  useEffect(() => {
    const regions = regionsRef.current;
    if (!regions) return;

    regions.clearRegions();

    for (const cut of project.cuts) {
      const color =
        cut.source === "manual"
          ? cut.enabled
            ? "rgba(239, 68, 68, 0.45)"
            : "rgba(148, 163, 184, 0.14)"
          : cut.enabled
            ? "rgba(245, 158, 11, 0.34)"
            : "rgba(148, 163, 184, 0.13)";

      regions.addRegion({
        id: `cut:${cut.id}`,
        start: cut.start,
        end: cut.end,
        color,
        drag: false,
        resize: false,
        content: cut.enabled ? "✕" : "○",
      });
    }

    for (const ov of project.overlays) {
      regions.addRegion({
        id: `ov:${ov.id}`,
        start: ov.start,
        end: Math.max(ov.start + 0.3, ov.end),
        color: "rgba(99, 102, 241, 0.28)",
        drag: false,
        resize: false,
        content: "fx",
      });
    }

    for (const ch of project.chapters) {
      regions.addRegion({
        id: `ch:${ch.id}`,
        start: ch.time,
        color: "rgba(16, 185, 129, 0.85)",
        drag: false,
        resize: false,
        content: ch.title,
      });
    }
  }, [project.cuts, project.overlays, project.chapters, waveform]);

  const activeCutsCount = project.cuts.filter((c) => c.enabled).length;

  return (
    <div className="flex flex-col border-t border-slate-800 bg-slate-900">
      {/* Timeline toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 px-4 py-1.5 text-xs">
        <div className="flex items-center gap-3">
          <span className="font-medium text-slate-300">Timeline</span>
          <div className="flex items-center gap-2 text-[11px] text-slate-400">
            <span className="flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded-sm bg-amber-500/60" />
              Silencios ({activeCutsCount}/{project.cuts.length})
            </span>
            <span className="flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded-sm bg-indigo-500/60" />
              Fórmulas ({project.overlays.length})
            </span>
            <span className="flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded-sm bg-emerald-500/80" />
              Capítulos ({project.chapters.length})
            </span>
          </div>
          <span className="hidden text-[11px] text-slate-500 xl:inline">
            Clic en una región para activar/desactivar corte
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => onSetAllSilencesEnabled(true)}
            className="flex items-center gap-1 rounded px-2 py-1 text-[11px] text-slate-300 hover:bg-slate-800"
            title="Activar todos los silencios detectados"
          >
            <CheckSquare className="h-3.5 w-3.5 text-amber-400" />
            Activar silencios
          </button>
          <button
            onClick={() => onSetAllSilencesEnabled(false)}
            className="flex items-center gap-1 rounded px-2 py-1 text-[11px] text-slate-300 hover:bg-slate-800"
            title="Desactivar todos los silencios detectados"
          >
            <Square className="h-3.5 w-3.5 text-slate-500" />
            Desactivar
          </button>

          <div className="ml-2 flex items-center gap-1.5 border-l border-slate-800 pl-3">
            <ZoomOut className="h-3.5 w-3.5 text-slate-400" />
            <input
              type="range"
              min={8}
              max={140}
              value={zoom}
              onChange={(e) => setZoom(Number(e.target.value))}
              className="h-1 w-24 accent-indigo-500"
              aria-label="Zoom timeline"
            />
            <ZoomIn className="h-3.5 w-3.5 text-slate-400" />
          </div>
        </div>
      </div>

      {/* WaveSurfer canvas */}
      <div className="relative px-3 py-2">
        {loading && (
          <div className="flex h-[106px] items-center justify-center text-xs text-slate-400">
            Cargando forma de onda...
          </div>
        )}
        <div ref={containerRef} className={loading ? "hidden" : "w-full"} />
        <div ref={timelineRef} className={loading ? "hidden" : "mt-1 w-full"} />
      </div>
    </div>
  );
}
