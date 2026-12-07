import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../api/client";
import type { Project } from "../types/project";

export function useProject(projectId: string | null) {
  const [project, setProject] = useState<Project | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const saveTimerRef = useRef<number | null>(null);
  const pendingRef = useRef<Project | null>(null);

  const reload = useCallback(async () => {
    if (!projectId) {
      setProject(null);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const data = await api.getProject(projectId);
      setProject(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    reload();
    return () => {
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    };
  }, [reload]);

  const flushSave = useCallback(async (toSave: Project) => {
    setSaving(true);
    try {
      const saved = await api.saveProject(toSave);
      // Only update updated_at so we don't overwrite newer local edits
      setProject((curr) => (curr && curr.id === saved.id ? { ...curr, updated_at: saved.updated_at } : curr));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }, []);

  const updateProject = useCallback(
    (updater: (prev: Project) => Project) => {
      setProject((prev) => {
        if (!prev) return prev;
        const next = updater(prev);
        pendingRef.current = next;
        if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = window.setTimeout(() => {
          if (pendingRef.current) {
            flushSave(pendingRef.current);
            pendingRef.current = null;
          }
        }, 450);
        return next;
      });
    },
    [flushSave]
  );

  const replaceProject = useCallback((next: Project) => {
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    pendingRef.current = null;
    setProject(next);
  }, []);

  return {
    project,
    loading,
    saving,
    error,
    reload,
    updateProject,
    replaceProject,
  };
}
