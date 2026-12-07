import { useMemo, useRef } from "react";
import katex from "katex";
import "katex/dist/katex.min.css";
import type { FormulaOverlay, SubtitlesConfig, TranscriptSegment } from "../types/project";

interface OverlayLayerProps {
  activeSubtitle: TranscriptSegment | null;
  subtitlesConfig: SubtitlesConfig;
  activeOverlays: FormulaOverlay[];
  selectedOverlayId: string | null;
  onSelectOverlay: (id: string) => void;
  onMoveOverlay: (id: string, x: number, y: number) => void;
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace("#", "");
  if (clean.length !== 6) return `rgba(0, 0, 0, ${alpha})`;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function KatexFormulaItem({
  overlay,
  isSelected,
  containerRef,
  onSelect,
  onMove,
}: {
  overlay: FormulaOverlay;
  isSelected: boolean;
  containerRef: React.RefObject<HTMLDivElement>;
  onSelect: () => void;
  onMove: (x: number, y: number) => void;
}) {
  const html = useMemo(() => {
    try {
      return katex.renderToString(overlay.latex || "\\text{...}", {
        displayMode: overlay.display_mode,
        throwOnError: false,
        strict: false,
      });
    } catch {
      return `<span class="text-rose-400">Error LaTeX</span>`;
    }
  }, [overlay.latex, overlay.display_mode]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    onSelect();
    const container = containerRef.current;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    const target = e.currentTarget;
    target.setPointerCapture(e.pointerId);

    const onPointerMove = (ev: PointerEvent) => {
      const nx = Math.max(0.05, Math.min(0.95, (ev.clientX - rect.left) / rect.width));
      const ny = Math.max(0.05, Math.min(0.95, (ev.clientY - rect.top) / rect.height));
      onMove(Number(nx.toFixed(3)), Number(ny.toFixed(3)));
    };
    const onPointerUp = () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
    };
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
  };

  return (
    <div
      onPointerDown={handlePointerDown}
      style={{
        left: `${overlay.position.x * 100}%`,
        top: `${overlay.position.y * 100}%`,
        transform: `translate(-50%, -50%) scale(${overlay.scale})`,
        color: overlay.color,
        backgroundColor: overlay.bg_color,
      }}
      className={`pointer-events-auto absolute cursor-grab select-none rounded-lg px-4 py-2 shadow-lg backdrop-blur-sm transition-shadow active:cursor-grabbing ${
        isSelected ? "ring-2 ring-indigo-400" : "ring-1 ring-white/15 hover:ring-indigo-300/60"
      }`}
      title="Arrastra para mover la fórmula"
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}

export function OverlayLayer({
  activeSubtitle,
  subtitlesConfig,
  activeOverlays,
  selectedOverlayId,
  onSelectOverlay,
  onMoveOverlay,
}: OverlayLayerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const style = subtitlesConfig.style;

  // Scale font size relative to a 1080p reference viewport
  const scaledSubFontSize = Math.max(13, Math.round(style.font_size * 0.52));

  return (
    <div ref={containerRef} className="pointer-events-none absolute inset-0 overflow-hidden">
      {/* Formula Overlays */}
      {activeOverlays.map((ov) => (
        <KatexFormulaItem
          key={ov.id}
          overlay={ov}
          isSelected={ov.id === selectedOverlayId}
          containerRef={containerRef}
          onSelect={() => onSelectOverlay(ov.id)}
          onMove={(x, y) => onMoveOverlay(ov.id, x, y)}
        />
      ))}

      {/* Subtitles */}
      {subtitlesConfig.enabled && activeSubtitle && (
        <div
          className={`absolute inset-x-4 flex justify-center ${
            style.position === "top" ? "top-4" : "bottom-4"
          }`}
          style={{
            marginBottom: style.position === "bottom" ? `${Math.round(style.margin_bottom * 0.4)}px` : undefined,
          }}
        >
          <div
            style={{
              fontFamily: style.font_family,
              fontSize: `${scaledSubFontSize}px`,
              color: style.color,
              backgroundColor: hexToRgba(style.bg_color, style.bg_opacity),
              textShadow:
                style.outline_width > 0
                  ? `0 0 ${style.outline_width * 2}px ${style.outline_color}, 0 1px 2px ${style.outline_color}`
                  : undefined,
            }}
            className="max-w-[88%] rounded-md px-3.5 py-1.5 text-center font-medium leading-snug"
          >
            {activeSubtitle.text}
          </div>
        </div>
      )}
    </div>
  );
}
