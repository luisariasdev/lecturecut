import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../api/client";
import type { JobState } from "../types/project";

export function useJobProgress(onCompleted?: (job: JobState) => void) {
  const [job, setJob] = useState<JobState | null>(null);
  const unsubRef = useRef<(() => void) | null>(null);
  const onCompletedRef = useRef(onCompleted);
  onCompletedRef.current = onCompleted;

  const stop = useCallback(() => {
    unsubRef.current?.();
    unsubRef.current = null;
  }, []);

  const trackJob = useCallback(
    (initialJob: JobState) => {
      stop();
      setJob(initialJob);
      unsubRef.current = api.subscribeToJob(initialJob.id, (state) => {
        setJob(state);
        if (state.status === "completed") {
          onCompletedRef.current?.(state);
        }
      });
    },
    [stop]
  );

  const cancel = useCallback(async () => {
    if (!job) return;
    try {
      await api.cancelJob(job.id);
    } catch {
      // ignore
    }
  }, [job]);

  const clear = useCallback(() => {
    stop();
    setJob(null);
  }, [stop]);

  useEffect(() => stop, [stop]);

  return { job, trackJob, cancel, clear };
}
