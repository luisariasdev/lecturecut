import { useEffect, useMemo, useRef, useState } from "react";
import {
  FastForward,
  Pause,
  Play,
  Scissors,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
} from "lucide-react";
import { api } from "../api/client";
import type { Project } from "../types/project";
import {
  computeEditedDuration,
  findActiveCut,
  findActiveOverlays,
  findActiveSubtitle,
  formatTime,
  originalToEditedTime,
} from "../utils/timeline";
import { OverlayLayer } from "./OverlayLayer";

interface VideoPlayerProps {
  project: Project;
  videoRef: React.RefObject<HTMLVideoElement>;
  currentTime: number;
  onTimeUpdate: (time: number) => void;
  isPlaying: boolean;
  onPlayingChange: (playing: boolean) => void;
  skipCutsLive: boolean;
  onToggleSkipCutsLive: () => void;
  selectedOverlayId: string | null;
  onSelectOverlay: (id: string) => void;
  onMoveOverlay: (id: string, x: number, y: number) => void;
  onAddManualCutRange: (start: number, end: number) => void;
}

export function VideoPlayer({
  project,
  videoRef,
  currentTime,
  onTimeUpdate,
  isPlaying,
  onPlayingChange,
  skipCutsLive,
  onToggleSkipCutsLive,
  selectedOverlayId,
  onSelectOverlay,
  onMoveOverlay,
  onAddManualCutRange,
}: VideoPlayerProps) {
  const [playbackRate, setPlaybackRate] = useState(1);
  const [muted, setMuted] = useState(false);
  const [markIn, setMarkIn] = useState<number | null>(null);
  const [justSkipped, setJustSkipped] = useState(false);
  const skipBadgeTimeout = useRef<number | null>(null);

  const cutsRef = useRef(project.cuts);
  cutsRef.current = project.cuts;
  const skipLiveRef = useRef(skipCutsLive);
  skipLiveRef.current = skipCutsLive;

  // High-precision loop for live cut skipping & smooth time updates
  useEffect(() => {
    let rafId = 0;
    const tick = () => {
      const video = videoRef.current;
      if (video) {
        const t = video.currentTime;
        if (!video.paused && skipLiveRef.current) {
          const activeCut = findActiveCut(t, cutsRef.current);
          if (activeCut) {
            const target = Math.min(video.duration || project.media.duration, activeCut.end + 0.01);
            video.currentTime = target;
            onTimeUpdate(target);
            setJustSkipped(true);
            if (skipBadgeTimeout.current) window.clearTimeout(skipBadgeTimeout.current);
            skipBadgeTimeout.current = window.setTimeout(() => setJustSkipped(false), 600);
          } else {
            onTimeUpdate(t);
          }
        }
      }
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
      if (skipBadgeTimeout.current) window.clearTimeout(skipBadgeTimeout.current);
    };
  }, [videoRef, onTimeUpdate, project.media.duration]);

  const togglePlay = () => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) {
      v.play().catch(() => {});
    } else {
      v.pause();
    }
  };

  const seekBy = (delta: number) => {
    const v = videoRef.current;
    if (!v) return;
    const next = Math.max(0, Math.min(v.duration || project.media.duration, v.currentTime + delta));
    v.currentTime = next;
    onTimeUpdate(next);
  };

  const cycleSpeed = () => {
    const speeds = [1, 1.25, 1.5, 2];
    const next = speeds[(speeds.indexOf(playbackRate) + 1) % speeds.length];
    setPlaybackRate(next);
    if (videoRef.current) videoRef.current.playbackRate = next;
  };

  // Keyboard shortcuts (Space, Left/Right, I/O for manual cut)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (e.code === "Space") {
        e.preventDefault();
        togglePlay();
      } else if (e.code === "ArrowLeft") {
        e.preventDefault();
        seekBy(-5);
      } else if (e.code === "ArrowRight") {
        e.preventDefault();
        seekBy(5);
      } else if (e.key.toLowerCase() === "i") {
        setMarkIn(videoRef.current?.currentTime ?? currentTime);
      } else if (e.key.toLowerCase() === "o" && markIn !== null) {
        const out = videoRef.current?.currentTime ?? currentTime;
        if (Math.abs(out - markIn) >= 0.2) {
          onAddManualCutRange(Math.min(markIn, out), Math.max(markIn, out));
        }
        setMarkIn(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  const activeSubtitle = useMemo(
    () => findActiveSubtitle(currentTime, project.transcription.segments),
    [currentTime, project.transcription.segments]
  );

  const activeOverlays = useMemo(
    () => findActiveOverlays(currentTime, project.overlays),
    [currentTime, project.overlays]
  );

  const editedDuration = useMemo(
    () => computeEditedDuration(project.media.duration, project.cuts),
    [project.media.duration, project.cuts]
  );
  const editedTime = useMemo(
    () => originalToEditedTime(currentTime, project.cuts),
    [currentTime, project.cuts]
  );
  const savedSeconds = Math.max(0, project.media.duration - editedDuration);

  const aspectRatio =
    project.media.width > 0 && project.media.height > 0
      ? `${project.media.width} / ${project.media.height}`
      : "16 / 9";

  return (
    <div className="flex h-full flex-col bg-slate-950">
      {/* Video stage */}
      <div className="relative flex min-h-0 flex-1 items-center justify-center bg-black p-3">
        <div
          className="relative max-h-full max-w-full overflow-hidden rounded-lg bg-black shadow-2xl ring-1 ring-slate-800"
          style={{ aspectRatio }}
        >
          <video
            ref={videoRef}
            src={api.proxyUrl(project.id)}
            muted={muted}
            playsInline
            onPlay={() => onPlayingChange(true)}
            onPause={() => onPlayingChange(false)}
            onSeeked={(e) => onTimeUpdate(e.currentTarget.currentTime)}
            onTimeUpdate={(e) => onTimeUpdate(e.currentTarget.currentTime)}
            onClick={togglePlay}
            className="h-full w-full cursor-pointer object-contain"
          />

          <OverlayLayer
            activeSubtitle={activeSubtitle}
            subtitlesConfig={project.subtitles}
            activeOverlays={activeOverlays}
            selectedOverlayId={selectedOverlayId}
            onSelectOverlay={onSelectOverlay}
            onMoveOverlay={onMoveOverlay}
          />

          {justSkipped && (
            <div className="pointer-events-none absolute right-3 top-3 flex items-center gap-1.5 rounded-full bg-amber-500/90 px-2.5 py-1 text-xs font-semibold text-slate-950 shadow">
              <FastForward className="h-3.5 w-3.5" />
              Corte saltado
            </div>
          )}
        </div>
      </div>

      {/* Transport bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-800 bg-slate-900/90 px-4 py-2 text-xs">
        <div className="flex items-center gap-2">
          <button
            onClick={() => seekBy(-5)}
            className="rounded-md p-1.5 text-slate-300 hover:bg-slate-800 hover:text-white"
            title="Retroceder 5s (←)"
          >
            <SkipBack className="h-4 w-4" />
          </button>
          <button
            onClick={togglePlay}
            className="flex h-8 w-8 items-center justify-center rounded-full bg-indigo-600 text-white hover:bg-indigo-500"
            title="Reproducir / Pausar (Espacio)"
          >
            {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4 translate-x-0.5" />}
          </button>
          <button
            onClick={() => seekBy(5)}
            className="rounded-md p-1.5 text-slate-300 hover:bg-slate-800 hover:text-white"
            title="Avanzar 5s (→)"
          >
            <SkipForward className="h-4 w-4" />
          </button>

          <button
            onClick={cycleSpeed}
            className="ml-1 rounded-md border border-slate-700 bg-slate-800 px-2 py-1 font-mono text-[11px] text-slate-200 hover:bg-slate-700"
            title="Velocidad de reproducción"
          >
            {playbackRate}x
          </button>

          <button
            onClick={() => setMuted((m) => !m)}
            className="rounded-md p-1.5 text-slate-300 hover:bg-slate-800 hover:text-white"
            title="Silenciar"
          >
            {muted ? <VolumeX className="h-4 w-4 text-rose-400" /> : <Volume2 className="h-4 w-4" />}
          </button>
        </div>

        {/* Timecodes */}
        <div className="flex items-center gap-4 font-mono">
          <div className="text-slate-300" title="Tiempo en vídeo original">
            <span className="text-slate-500">Orig </span>
            <span className="text-white">{formatTime(currentTime, true)}</span>
            <span className="text-slate-500"> / {formatTime(project.media.duration)}</span>
          </div>
          <div className="text-emerald-300" title="Tiempo estimado tras aplicar cortes">
            <span className="text-emerald-500/70">Final </span>
            <span>{formatTime(editedTime, true)}</span>
            <span className="text-emerald-500/70"> / {formatTime(editedDuration)}</span>
            {savedSeconds > 0.5 && (
              <span className="ml-1.5 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] text-emerald-300">
                -{formatTime(savedSeconds)}
              </span>
            )}
          </div>
        </div>

        {/* Manual cut & live-skip controls */}
        <div className="flex items-center gap-2">
          {markIn === null ? (
            <button
              onClick={() => setMarkIn(currentTime)}
              className="flex items-center gap-1 rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1 text-slate-200 hover:bg-slate-700"
              title="Marcar inicio de corte manual (tecla I)"
            >
              <Scissors className="h-3.5 w-3.5 text-rose-400" />
              Corte manual (I)
            </button>
          ) : (
            <div className="flex items-center gap-1">
              <button
                onClick={() => {
                  if (Math.abs(currentTime - markIn) >= 0.2) {
                    onAddManualCutRange(Math.min(markIn, currentTime), Math.max(markIn, currentTime));
                  }
                  setMarkIn(null);
                }}
                className="flex items-center gap-1 rounded-md bg-rose-600 px-2.5 py-1 font-medium text-white hover:bg-rose-500"
                title="Cerrar corte manual en el instante actual (tecla O)"
              >
                Fin corte ({formatTime(markIn, true)} → {formatTime(currentTime, true)})
              </button>
              <button
                onClick={() => setMarkIn(null)}
                className="rounded-md px-2 py-1 text-slate-400 hover:bg-slate-800 hover:text-slate-200"
              >
                Cancelar
              </button>
            </div>
          )}

          <button
            onClick={onToggleSkipCutsLive}
            className={`flex items-center gap-1.5 rounded-md border px-2.5 py-1 font-medium transition ${
              skipCutsLive
                ? "border-amber-500/40 bg-amber-500/15 text-amber-200"
                : "border-slate-700 bg-slate-800 text-slate-400"
            }`}
            title="Saltar automáticamente los silencios y cortes activos durante la reproducción"
          >
            <FastForward className="h-3.5 w-3.5" />
            Saltar cortes
          </button>
        </div>
      </div>
    </div>
  );
}
