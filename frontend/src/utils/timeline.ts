import type { CutSegment, FormulaOverlay, TranscriptSegment } from "../types/project";

export interface TimeSpan {
  start: number;
  end: number;
}

export function formatTime(seconds: number, showTenths = false): string {
  if (!Number.isFinite(seconds) || seconds < 0) return showTenths ? "00:00.0" : "00:00";
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = Math.floor(seconds % 60);
  const tenths = Math.floor((seconds % 1) * 10);
  const mm = String(mins).padStart(2, "0");
  const ss = String(secs).padStart(2, "0");
  const base = hrs > 0 ? `${hrs}:${mm}:${ss}` : `${mm}:${ss}`;
  return showTenths ? `${base}.${tenths}` : base;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB"];
  let val = bytes / 1024;
  let idx = 0;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx++;
  }
  return `${val.toFixed(1)} ${units[idx]}`;
}

export function mergeEnabledCuts(cuts: CutSegment[]): TimeSpan[] {
  const active = cuts
    .filter((c) => c.enabled && c.end > c.start)
    .map((c) => ({ start: c.start, end: c.end }))
    .sort((a, b) => a.start - b.start);

  const merged: TimeSpan[] = [];
  for (const span of active) {
    if (merged.length > 0 && span.start <= merged[merged.length - 1].end) {
      merged[merged.length - 1].end = Math.max(merged[merged.length - 1].end, span.end);
    } else {
      merged.push({ ...span });
    }
  }
  return merged;
}

export function computeKeepSegments(duration: number, cuts: CutSegment[]): TimeSpan[] {
  if (duration <= 0) return [];
  const mergedCuts = mergeEnabledCuts(cuts);
  const keeps: TimeSpan[] = [];
  let cursor = 0;
  for (const cut of mergedCuts) {
    if (cut.start > cursor) {
      keeps.push({ start: cursor, end: Math.min(cut.start, duration) });
    }
    cursor = Math.max(cursor, cut.end);
  }
  if (cursor < duration) {
    keeps.push({ start: cursor, end: duration });
  }
  return keeps;
}

export function computeEditedDuration(duration: number, cuts: CutSegment[]): number {
  return computeKeepSegments(duration, cuts).reduce((acc, s) => acc + (s.end - s.start), 0);
}

export function originalToEditedTime(time: number, cuts: CutSegment[]): number {
  const merged = mergeEnabledCuts(cuts);
  let removed = 0;
  for (const cut of merged) {
    if (time >= cut.end) {
      removed += cut.end - cut.start;
    } else if (time > cut.start) {
      removed += time - cut.start;
      break;
    } else {
      break;
    }
  }
  return Math.max(0, time - removed);
}

export function findActiveCut(time: number, cuts: CutSegment[]): CutSegment | null {
  for (const cut of cuts) {
    if (cut.enabled && time >= cut.start && time < cut.end - 0.03) {
      return cut;
    }
  }
  return null;
}

export function findActiveSubtitle(
  time: number,
  segments: TranscriptSegment[]
): TranscriptSegment | null {
  for (const seg of segments) {
    if (time >= seg.start && time <= seg.end) {
      return seg;
    }
  }
  return null;
}

export function findActiveOverlays(time: number, overlays: FormulaOverlay[]): FormulaOverlay[] {
  return overlays.filter((ov) => time >= ov.start && time <= ov.end);
}
