import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  Bookmark,
  Check,
  Download,
  FileText,
  Film,
  Loader2,
  Sigma,
  Sliders,
} from "lucide-react";
import { api } from "./api/client";
import { ExportModal } from "./components/ExportModal";
import { ProjectSelector } from "./components/ProjectSelector";
import { ChaptersPanel } from "./components/Sidebar/ChaptersPanel";
import { FormulasPanel } from "./components/Sidebar/FormulasPanel";
import { PresetsPanel } from "./components/Sidebar/PresetsPanel";
import { TranscriptPanel } from "./components/Sidebar/TranscriptPanel";
import { VideoPlayer } from "./components/VideoPlayer";
import { WaveformTimeline } from "./components/WaveformTimeline";
import { useProject } from "./hooks/useProject";
import type { Chapter, FormulaOverlay, HealthInfo } from "./types/project";

type SidebarTab = "transcript" | "formulas" | "chapters" | "presets";

export default function App() {
  const [projectId, setProjectId] = useState<string | null>(null);
  const [health, setHealth] = useState<HealthInfo | null>(null);
  const [activeTab, setActiveTab] = useState<SidebarTab>("transcript");
  const [currentTime, setCurrentTime] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [skipCutsLive, setSkipCutsLive] = useState(true);
  const [selectedOverlayId, setSelectedOverlayId] = useState<string | null>(null);
  const [exportModalMode, setExportModalMode] = useState<"preview_60s" | "final" | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const { project, loading, saving, error, reload, updateProject, replaceProject } =
    useProject(projectId);

  useEffect(() => {
    api.health().then(setHealth).catch(() => {});
  }, []);

  const handleSeek = useCallback((time: number) => {
    const v = videoRef.current;
    if (v) {
      v.currentTime = Math.max(0, time);
    }
    setCurrentTime(Math.max(0, time));
  }, []);

  const handleToggleCut = useCallback(
    (cutId: string) => {
      updateProject((prev) => ({
        ...prev,
        cuts: prev.cuts.map((c) => (c.id === cutId ? { ...c, enabled: !c.enabled } : c)),
      }));
    },
    [updateProject]
  );

  const handleSetAllSilencesEnabled = useCallback(
    (enabled: boolean) => {
      updateProject((prev) => ({
        ...prev,
        cuts: prev.cuts.map((c) => (c.source === "silence" ? { ...c, enabled } : c)),
      }));
    },
    [updateProject]
  );

  const handleAddManualCutRange = useCallback(
    (start: number, end: number) => {
      const id = `man-${Date.now().toString(36)}`;
      updateProject((prev) => ({
        ...prev,
        cuts: [
          ...prev.cuts,
          {
            id,
            start: Number(start.toFixed(3)),
            end: Number(end.toFixed(3)),
            enabled: true,
            source: "manual" as const,
            label: `Corte manual ${(end - start).toFixed(1)}s`,
          },
        ].sort((a, b) => a.start - b.start),
      }));
    },
    [updateProject]
  );

  const handleUpdateSegmentText = useCallback(
    (segmentId: string, text: string) => {
      updateProject((prev) => ({
        ...prev,
        transcription: {
          ...prev.transcription,
          segments: prev.transcription.segments.map((s) =>
            s.id === segmentId ? { ...s, text } : s
          ),
        },
      }));
    },
    [updateProject]
  );

  const handleAddOverlay = useCallback(
    (overlay: FormulaOverlay) => {
      updateProject((prev) => ({
        ...prev,
        overlays: [...prev.overlays, overlay].sort((a, b) => a.start - b.start),
      }));
      setActiveTab("formulas");
    },
    [updateProject]
  );

  const handleUpdateOverlay = useCallback(
    (id: string, patch: Partial<FormulaOverlay>) => {
      updateProject((prev) => ({
        ...prev,
        overlays: prev.overlays.map((o) => (o.id === id ? { ...o, ...patch } : o)),
      }));
    },
    [updateProject]
  );

  const handleMoveOverlay = useCallback(
    (id: string, x: number, y: number) => {
      updateProject((prev) => ({
        ...prev,
        overlays: prev.overlays.map((o) =>
          o.id === id ? { ...o, position: { x, y } } : o
        ),
      }));
    },
    [updateProject]
  );

  const handleDeleteOverlay = useCallback(
    (id: string) => {
      updateProject((prev) => ({
        ...prev,
        overlays: prev.overlays.filter((o) => o.id !== id),
      }));
    },
    [updateProject]
  );

  const handleAddChapter = useCallback(
    (chapter: Chapter) => {
      updateProject((prev) => ({
        ...prev,
        chapters: [...prev.chapters, chapter].sort((a, b) => a.time - b.time),
      }));
    },
    [updateProject]
  );

  const handleUpdateChapter = useCallback(
    (id: string, title: string) => {
      updateProject((prev) => ({
        ...prev,
        chapters: prev.chapters.map((c) => (c.id === id ? { ...c, title } : c)),
      }));
    },
    [updateProject]
  );

  const handleDeleteChapter = useCallback(
    (id: string) => {
      updateProject((prev) => ({
        ...prev,
        chapters: prev.chapters.filter((c) => c.id !== id),
      }));
    },
    [updateProject]
  );

  if (!projectId) {
    return (
      <ProjectSelector
        health={health}
        onSelectProject={(id) => {
          setCurrentTime(0);
          setSelectedOverlayId(null);
          setProjectId(id);
        }}
      />
    );
  }

  if (loading || !project) {
    return (
      <div className="flex h-screen w-screen flex-col items-center justify-center gap-3 bg-slate-950 text-slate-300">
        {error ? (
          <>
            <p className="text-sm text-rose-400">{error}</p>
            <button
              onClick={() => setProjectId(null)}
              className="rounded-lg bg-slate-800 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-700"
            >
              Volver a proyectos
            </button>
          </>
        ) : (
          <>
            <Loader2 className="h-6 w-6 animate-spin text-indigo-400" />
            <span className="text-sm">Cargando proyecto...</span>
          </>
        )}
      </div>
    );
  }

  const tabs: { id: SidebarTab; label: string; icon: React.ReactNode }[] = [
    { id: "transcript", label: "Texto", icon: <FileText className="h-3.5 w-3.5" /> },
    { id: "formulas", label: "Fórmulas", icon: <Sigma className="h-3.5 w-3.5" /> },
    { id: "chapters", label: "Capítulos", icon: <Bookmark className="h-3.5 w-3.5" /> },
    { id: "presets", label: "Presets", icon: <Sliders className="h-3.5 w-3.5" /> },
  ];

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-slate-950 text-slate-100">
      {/* Top Navbar */}
      <header className="flex h-12 shrink-0 items-center justify-between border-b border-slate-800 bg-slate-900 px-4">
        <div className="flex items-center gap-3">
          <button
            onClick={() => setProjectId(null)}
            className="flex items-center gap-1 rounded-md px-2 py-1 text-xs text-slate-300 hover:bg-slate-800 hover:text-white"
          >
            <ArrowLeft className="h-4 w-4" />
            Proyectos
          </button>
          <span className="text-slate-700">|</span>
          <div className="flex items-center gap-2">
            <Film className="h-4 w-4 text-indigo-400" />
            <span className="max-w-xs truncate text-sm font-semibold">{project.name}</span>
          </div>
          <span className="flex items-center gap-1 text-[11px] text-slate-400">
            {saving ? (
              <>
                <Loader2 className="h-3 w-3 animate-spin text-indigo-400" />
                Guardando...
              </>
            ) : (
              <>
                <Check className="h-3 w-3 text-emerald-400" />
                Guardado
              </>
            )}
          </span>
        </div>

        {/* Export buttons */}
        <div className="flex items-center gap-2">
          <button
            onClick={() => setExportModalMode("preview_60s")}
            className="flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
          >
            <Download className="h-3.5 w-3.5 text-amber-400" />
            Exportar prueba (60s)
          </button>
          <button
            onClick={() => setExportModalMode("final")}
            className="flex items-center gap-1.5 rounded-md bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-500"
          >
            <Download className="h-3.5 w-3.5" />
            Exportar vídeo final
          </button>
        </div>
      </header>

      {/* Main Editor Workspace */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Left: Video Player + Waveform Timeline */}
        <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
          <div className="min-h-0 flex-1">
            <VideoPlayer
              project={project}
              videoRef={videoRef}
              currentTime={currentTime}
              onTimeUpdate={setCurrentTime}
              isPlaying={isPlaying}
              onPlayingChange={setIsPlaying}
              skipCutsLive={skipCutsLive}
              onToggleSkipCutsLive={() => setSkipCutsLive((s) => !s)}
              selectedOverlayId={selectedOverlayId}
              onSelectOverlay={(id) => {
                setSelectedOverlayId(id);
                setActiveTab("formulas");
              }}
              onMoveOverlay={handleMoveOverlay}
              onAddManualCutRange={handleAddManualCutRange}
            />
          </div>

          <WaveformTimeline
            project={project}
            currentTime={currentTime}
            onSeek={handleSeek}
            onToggleCut={handleToggleCut}
            onSetAllSilencesEnabled={handleSetAllSilencesEnabled}
            onSelectOverlay={(id) => {
              setSelectedOverlayId(id);
              setActiveTab("formulas");
            }}
          />
        </div>

        {/* Right Sidebar */}
        <aside className="flex w-96 shrink-0 flex-col border-l border-slate-800 bg-slate-900/70">
          <div className="grid grid-cols-4 border-b border-slate-800 bg-slate-900">
            {tabs.map((t) => (
              <button
                key={t.id}
                onClick={() => setActiveTab(t.id)}
                className={`flex items-center justify-center gap-1 border-b-2 py-2.5 text-xs font-medium transition ${
                  activeTab === t.id
                    ? "border-indigo-500 text-indigo-300"
                    : "border-transparent text-slate-400 hover:text-slate-200"
                }`}
              >
                {t.icon}
                <span>{t.label}</span>
              </button>
            ))}
          </div>

          <div className="min-h-0 flex-1 overflow-hidden p-3">
            {activeTab === "transcript" && (
              <TranscriptPanel
                project={project}
                currentTime={currentTime}
                onSeek={handleSeek}
                onUpdateSegmentText={handleUpdateSegmentText}
                onTranscriptionCompleted={reload}
              />
            )}
            {activeTab === "formulas" && (
              <FormulasPanel
                project={project}
                currentTime={currentTime}
                selectedOverlayId={selectedOverlayId}
                onSelectOverlay={setSelectedOverlayId}
                onSeek={handleSeek}
                onAddOverlay={handleAddOverlay}
                onUpdateOverlay={handleUpdateOverlay}
                onDeleteOverlay={handleDeleteOverlay}
              />
            )}
            {activeTab === "chapters" && (
              <ChaptersPanel
                project={project}
                currentTime={currentTime}
                onSeek={handleSeek}
                onAddChapter={handleAddChapter}
                onUpdateChapter={handleUpdateChapter}
                onDeleteChapter={handleDeleteChapter}
              />
            )}
            {activeTab === "presets" && (
              <PresetsPanel
                project={project}
                onUpdateProject={updateProject}
                onReplaceProject={replaceProject}
              />
            )}
          </div>
        </aside>
      </div>

      {exportModalMode && (
        <ExportModal
          project={project}
          initialMode={exportModalMode}
          currentTime={currentTime}
          onClose={() => setExportModalMode(null)}
        />
      )}
    </div>
  );
}
