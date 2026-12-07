from __future__ import annotations

import asyncio
import subprocess
import threading
import uuid
from collections.abc import AsyncIterator, Callable
from typing import Any, Literal

from app.models.job import JobState
from app.models.project import utc_now_iso

JobKind = Literal["ingest", "silence", "transcribe", "export_preview", "export_final"]


class JobCancelledError(Exception):
    pass


class JobManager:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._jobs: dict[str, JobState] = {}
        self._subscribers: dict[str, list[tuple[asyncio.AbstractEventLoop, asyncio.Queue[JobState | None]]]] = {}
        self._processes: dict[str, subprocess.Popen] = {}
        self._cancelled: set[str] = set()

    def create_job(self, kind: JobKind, project_id: str, message: str = "") -> JobState:
        job_id = uuid.uuid4().hex[:12]
        job = JobState(id=job_id, kind=kind, project_id=project_id, status="queued", message=message)
        with self._lock:
            self._jobs[job_id] = job
            self._subscribers[job_id] = []
        return job

    def get_job(self, job_id: str) -> JobState | None:
        with self._lock:
            job = self._jobs.get(job_id)
            return job.model_copy(deep=True) if job else None

    def list_jobs(self, project_id: str | None = None) -> list[JobState]:
        with self._lock:
            jobs = list(self._jobs.values())
        if project_id:
            jobs = [j for j in jobs if j.project_id == project_id]
        jobs.sort(key=lambda j: j.created_at, reverse=True)
        return [j.model_copy(deep=True) for j in jobs]

    def is_cancelled(self, job_id: str) -> bool:
        with self._lock:
            return job_id in self._cancelled

    def register_process(self, job_id: str, proc: subprocess.Popen) -> None:
        with self._lock:
            self._processes[job_id] = proc
            if job_id in self._cancelled:
                try:
                    proc.terminate()
                except Exception:
                    pass

    def update_job(
        self,
        job_id: str,
        *,
        status: Literal["queued", "running", "completed", "failed", "cancelled"] | None = None,
        progress: float | None = None,
        stage: str | None = None,
        message: str | None = None,
        speed: str | None = None,
        result: dict[str, Any] | None = None,
        error: str | None = None,
    ) -> JobState | None:
        with self._lock:
            job = self._jobs.get(job_id)
            if not job:
                return None
            if status is not None:
                job.status = status
            if progress is not None:
                job.progress = max(0.0, min(100.0, round(progress, 1)))
            if stage is not None:
                job.stage = stage
            if message is not None:
                job.message = message
            if speed is not None:
                job.speed = speed
            if result is not None:
                job.result = result
            if error is not None:
                job.error = error
            job.updated_at = utc_now_iso()
            snapshot = job.model_copy(deep=True)
            subs = list(self._subscribers.get(job_id, []))
            terminal = job.status in ("completed", "failed", "cancelled")

        for loop, queue in subs:
            try:
                loop.call_soon_threadsafe(queue.put_nowait, snapshot)
                if terminal:
                    loop.call_soon_threadsafe(queue.put_nowait, None)
            except RuntimeError:
                pass
        return snapshot

    def cancel_job(self, job_id: str) -> bool:
        with self._lock:
            if job_id not in self._jobs:
                return False
            self._cancelled.add(job_id)
            proc = self._processes.get(job_id)
        if proc and proc.poll() is None:
            try:
                proc.terminate()
            except Exception:
                pass
        self.update_job(job_id, status="cancelled", message="Tarea cancelada por el usuario")
        return True

    def run_in_background(
        self,
        job: JobState,
        worker: Callable[[str], dict[str, Any] | None],
    ) -> None:
        def _target() -> None:
            self.update_job(job.id, status="running", progress=0.0)
            try:
                res = worker(job.id)
                if self.is_cancelled(job.id):
                    self.update_job(job.id, status="cancelled", message="Tarea cancelada")
                else:
                    self.update_job(
                        job.id,
                        status="completed",
                        progress=100.0,
                        result=res or {},
                        message="Completado",
                    )
            except JobCancelledError:
                self.update_job(job.id, status="cancelled", message="Tarea cancelada")
            except Exception as exc:
                if self.is_cancelled(job.id):
                    self.update_job(job.id, status="cancelled", message="Tarea cancelada")
                else:
                    self.update_job(job.id, status="failed", error=str(exc), message=f"Error: {exc}")
            finally:
                with self._lock:
                    self._processes.pop(job.id, None)

        thread = threading.Thread(target=_target, daemon=True, name=f"job-{job.id}")
        thread.start()

    async def subscribe(self, job_id: str) -> AsyncIterator[JobState]:
        loop = asyncio.get_running_loop()
        queue: asyncio.Queue[JobState | None] = asyncio.Queue()

        with self._lock:
            job = self._jobs.get(job_id)
            if not job:
                return
            initial = job.model_copy(deep=True)
            terminal = job.status in ("completed", "failed", "cancelled")
            if not terminal:
                self._subscribers.setdefault(job_id, []).append((loop, queue))

        yield initial
        if terminal:
            return

        try:
            while True:
                item = await queue.get()
                if item is None:
                    break
                yield item
        finally:
            with self._lock:
                subs = self._subscribers.get(job_id)
                if subs:
                    self._subscribers[job_id] = [(l, q) for (l, q) in subs if q is not queue]


job_manager = JobManager()
