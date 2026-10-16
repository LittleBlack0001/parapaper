"""Job store for translation runs, persisted to disk.

Each job owns a directory under storage/<id>/ holding the upload, pdf2zh's two
outputs, and JSON sidecars:

    job.json          metadata (filename, sha256, status, target, …)
    blocks.json       reader data: paragraphs + bboxes + translations
    annotations.json  freehand strokes

Persisting matters for more than restarts: the sha256 of the upload is the key
to *not paying DeepL twice*. Re-dropping a paper that was already translated
into the same target language reuses the finished job instead of re-translating
it, which on a 16-page paper is tens of thousands of characters saved.

Jobs still run on a small thread pool; a durable queue (Redis/RQ/Celery) is only
worth it if this ever grows past localhost.
"""

from __future__ import annotations

import json
import logging
import shutil
import threading
import uuid
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Callable, Literal, Optional

from . import languages

log = logging.getLogger(__name__)

JobStatus = Literal["queued", "running", "done", "error"]


class CancelledJob(Exception):
    """Raised inside a worker when the user cancels — not a failure."""


class CodedError(RuntimeError):
    """A failure the browser shows in the reader's own language.

    `code` picks the translated message on the client. The English text stays
    as the fallback for any other client, and is what goes in the log.
    """

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code


class PartialTranslation(Exception):
    """Raised when translation fails mid-document; carries how far it got.

    The paragraphs already translated have been paid for, so the caller can
    keep them rather than discarding a half-bought translation.
    """

    def __init__(self, message: str, done: int, total: int) -> None:
        super().__init__(message)
        self.done = done
        self.total = total


@dataclass
class Job:
    id: str
    filename: str
    #: User-facing name, shown on the library card. Starts as the file's stem
    #: and can be renamed; the original filename is kept alongside it.
    title: str = ""
    # Set once the upload has been streamed to disk — the storage directory is
    # named after the job id, so the path isn't known at creation time.
    source_path: Optional[Path] = None
    status: JobStatus = "queued"
    progress: Optional[float] = None  # 0..1, None while indeterminate
    stage: str = "Queued"
    error: Optional[str] = None
    #: Set alongside `error` when the failure is a CodedError, so the browser
    #: can show it in its own language rather than the English text.
    error_code: Optional[str] = None
    mono_path: Optional[Path] = None
    dual_path: Optional[Path] = None
    # Reader data: pages -> blocks -> {bbox, source, target}. Served separately
    # from to_dict() because it is far too large to poll on every tick.
    reader_pages: Optional[list] = None
    #: Set when the job finished but the result is incomplete — e.g. DeepL gave
    #: up part-way and the rest is showing untranslated.
    warning: Optional[str] = None
    # Content hash of the upload + the language pair it was translated with.
    # Together these decide whether a new upload can reuse this job — the
    # source matters too, since the same bytes can be read as a different
    # original language.
    sha256: str = ""
    source: str = ""
    target: str = ""
    #: The engine that produced the translation. Part of the reuse key: the
    #: same paper translated by DeepL and by Claude are different results, and
    #: picking Claude must not silently hand back the DeepL one.
    engine: str = "deepl"
    created_at: datetime = field(default_factory=lambda: datetime.now(timezone.utc))
    #: Set when the user cancels. pdf2zh polls this via its cancellation_event,
    #: and our own DeepL batch loop checks it between batches, so cancelling
    #: actually stops the spending instead of only clearing the screen.
    cancel_event: threading.Event = field(default_factory=threading.Event)

    @property
    def cancelled(self) -> bool:
        return self.cancel_event.is_set()

    @property
    def dir(self) -> Optional[Path]:
        return self.source_path.parent if self.source_path else None

    def to_dict(self) -> dict:
        return {
            "jobId": self.id,
            "status": self.status,
            "progress": self.progress,
            "stage": self.stage,
            "filename": self.filename,
            "title": self.title or Path(self.filename).stem,
            "error": self.error,
            "errorCode": self.error_code,
            "warning": self.warning,
            "source": self.source,
            "target": self.target,
            # Same language in and out means nothing was translated — the
            # reader is just laying the paper out.
            "translated": self.source != self.target,
            "files": (
                {
                    "mono": f"/api/files/{self.id}/mono",
                    "dual": f"/api/files/{self.id}/dual",
                }
                if self.status == "done"
                else None
            ),
        }

    def to_summary(self) -> dict:
        """Compact record for the library list."""
        return {
            "jobId": self.id,
            "filename": self.filename,
            "title": self.title or Path(self.filename).stem,
            "createdAt": self.created_at.isoformat(),
            "pages": len(self.reader_pages) if self.reader_pages else 0,
            "warning": self.warning,
            "source": self.source,
            "target": self.target,
        }

    # --- persistence ---------------------------------------------------------

    def _meta(self) -> dict:
        # File names and language ids are kept under clearly distinct keys.
        # They previously collided on "source": the dict literal held both the
        # language and the file name under that one key, the later entry won,
        # and the source language came back off disk as "paper.pdf" — which
        # meant find_reusable() could never match a restored job and every
        # re-upload paid DeepL again.
        return {
            "id": self.id,
            "filename": self.filename,
            "title": self.title,
            "status": self.status,
            "error": self.error,
            "sha256": self.sha256,
            "warning": self.warning,
            "source_lang": self.source,
            "target_lang": self.target,
            "engine": self.engine,
            "created_at": self.created_at.isoformat(),
            "source_file": self.source_path.name if self.source_path else None,
            "mono_file": self.mono_path.name if self.mono_path else None,
            "dual_file": self.dual_path.name if self.dual_path else None,
        }

    def save(self, meta_only: bool = False) -> None:
        """Write metadata and reader data. Only finished jobs are worth keeping.

        `meta_only` skips blocks.json, which runs to hundreds of KB — a rename
        changes one string and has no business rewriting the whole document.
        """
        d = self.dir
        if d is None or not d.exists():
            return
        _write_json(d / "job.json", self._meta())
        if not meta_only and self.reader_pages is not None:
            _write_json(d / "blocks.json", {"pages": self.reader_pages})

    @classmethod
    def load(cls, job_dir: Path) -> Optional["Job"]:
        meta_path = job_dir / "job.json"
        if not meta_path.exists():
            return None
        try:
            meta = json.loads(meta_path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            log.warning("Ignoring unreadable job metadata: %s", meta_path)
            return None

        def resolve(name: Optional[str]) -> Optional[Path]:
            if not name:
                return None
            p = job_dir / name
            return p if p.exists() else None

        # Accept both the current keys and the older ones written before the
        # collision above was fixed.
        source = resolve(meta.get("source_file") or meta.get("source"))
        mono = resolve(meta.get("mono_file") or meta.get("mono"))
        dual = resolve(meta.get("dual_file") or meta.get("dual"))
        # A job whose files were deleted underneath us is not resumable.
        if not (source and mono and dual):
            return None

        blocks_path = job_dir / "blocks.json"
        pages = None
        if blocks_path.exists():
            try:
                pages = json.loads(blocks_path.read_text(encoding="utf-8"))["pages"]
            except (OSError, KeyError, json.JSONDecodeError):
                log.warning("Ignoring unreadable reader data: %s", blocks_path)

        try:
            created = datetime.fromisoformat(meta["created_at"])
        except (KeyError, ValueError):
            created = datetime.now(timezone.utc)

        filename = meta.get("filename", job_dir.name)
        # Language ids are normalised on the way in, so a job written as
        # TARGET=zh-TW matches one written as zh-hant instead of looking like a
        # different translation. Jobs saved while the key collision was live
        # have no usable source language; assume the configured default rather
        # than leaving it unmatchable forever.
        source_lang = languages.resolve(meta.get("source_lang") or "", "en").id
        target_lang = languages.resolve(
            meta.get("target_lang") or meta.get("target") or "", "zh-hant"
        ).id

        return cls(
            id=meta.get("id", job_dir.name),
            filename=filename,
            title=meta.get("title") or Path(filename).stem,
            source_path=source,
            status="done",
            progress=1.0,
            stage="Done",
            mono_path=mono,
            dual_path=dual,
            reader_pages=pages,
            sha256=meta.get("sha256", ""),
            warning=meta.get("warning"),
            source=source_lang,
            target=target_lang,
            engine=(meta.get("engine") or "deepl").lower(),
            created_at=created,
        )

    # --- annotations ---------------------------------------------------------

    def annotations_path(self) -> Optional[Path]:
        d = self.dir
        return (d / "annotations.json") if d else None

    def load_annotations(self) -> dict:
        p = self.annotations_path()
        if not p or not p.exists():
            return {"source": [], "translation": []}
        try:
            return json.loads(p.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            return {"source": [], "translation": []}

    def save_annotations(self, data: dict) -> None:
        p = self.annotations_path()
        if p:
            _write_json(p, data)


def _write_json(path: Path, data) -> None:
    """Write atomically so a crash mid-write cannot corrupt the sidecar."""
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
    tmp.replace(path)


class JobStore:
    """Thread-safe job registry backed by the storage directory.

    Every mutation goes through the lock because job state is written by pool
    threads and read by request handlers concurrently.
    """

    def __init__(self, storage_dir: Path, max_workers: int = 2) -> None:
        self._jobs: dict[str, Job] = {}
        self._storage = storage_dir
        self._lock = threading.Lock()
        self._pool = ThreadPoolExecutor(
            max_workers=max_workers, thread_name_prefix="translate"
        )

    def load_existing(self) -> int:
        """Rehydrate finished jobs from disk at startup."""
        if not self._storage.exists():
            return 0
        found = 0
        for job_dir in self._storage.iterdir():
            if not job_dir.is_dir():
                continue
            job = Job.load(job_dir)
            if job:
                with self._lock:
                    self._jobs[job.id] = job
                found += 1
        return found

    def create(self, filename: str) -> Job:
        job = Job(
            id=uuid.uuid4().hex[:12],
            filename=filename,
            title=Path(filename).stem,
        )
        with self._lock:
            self._jobs[job.id] = job
        return job

    def cancel(self, job_id: str) -> bool:
        """Ask a running job to stop. Returns False if it is already finished."""
        job = self.get(job_id)
        if job is None or job.status in ("done", "error"):
            return False
        job.cancel_event.set()
        self.update(job_id, stage="Cancelling…")
        return True

    def _rmtree(self, job_id: str) -> None:
        """Delete a job's directory. Only ever inside the storage root, and
        only a directory named after a job id — never a path from user input."""
        job_dir = self._storage / job_id
        try:
            if job_dir.resolve().parent == self._storage.resolve() and job_dir.is_dir():
                shutil.rmtree(job_dir, ignore_errors=True)
        except OSError:
            log.warning("Could not delete %s", job_dir, exc_info=True)

    def _discard(self, job: Job) -> None:
        """Drop the files of a job that will never be reusable."""
        self._rmtree(job.id)

    def remove(self, job_id: str) -> bool:
        """Forget a job and delete everything on disk that belongs to it."""
        with self._lock:
            job = self._jobs.pop(job_id, None)
        if job is None:
            return False
        self._rmtree(job.id)
        return True

    def orphans(self) -> list[str]:
        """Storage directories the library cannot see.

        Left behind by crashes, by jobs written before metadata existed, or by
        manual meddling. They are invisible in the UI but still take up space.
        """
        if not self._storage.exists():
            return []
        with self._lock:
            known = set(self._jobs)
        return sorted(
            d.name
            for d in self._storage.iterdir()
            if d.is_dir() and d.name not in known
        )

    def purge_orphans(self) -> list[str]:
        removed = self.orphans()
        for name in removed:
            self._rmtree(name)
        return removed

    def get(self, job_id: str) -> Optional[Job]:
        with self._lock:
            return self._jobs.get(job_id)

    def find_reusable(
        self, sha256: str, source: str, target: str, engine: str = "deepl"
    ) -> Optional[Job]:
        """An existing job for the same bytes and language pair, if any.

        Matches jobs that are still running as well as finished ones. Only
        checking finished jobs meant two uploads of the same paper — a
        double-click, or a second tab — each paid DeepL in full for identical
        work. Joining the one already in flight costs nothing and the second
        caller simply follows its progress.
        """
        with self._lock:
            for job in self._jobs.values():
                if (
                    job.sha256 == sha256
                    and job.source == source
                    and job.target == target
                    # Same language in and out involves no engine at all.
                    and (source == target or job.engine == engine)
                    and not job.cancelled
                ):
                    if job.status == "done" and job.reader_pages is not None:
                        return job
                    if job.status in ("queued", "running"):
                        return job
        return None

    def library(self) -> list[Job]:
        with self._lock:
            jobs = [j for j in self._jobs.values() if j.status == "done"]
        return sorted(jobs, key=lambda j: j.created_at, reverse=True)

    def update(self, job_id: str, **fields) -> None:
        with self._lock:
            job = self._jobs.get(job_id)
            if job is None:
                return
            for key, value in fields.items():
                setattr(job, key, value)

    def submit(self, job: Job, work: Callable[[Job], None]) -> None:
        """Queue `work(job)` on the pool, recording terminal state either way."""

        def runner() -> None:
            self.update(job.id, status="running", stage="Starting…")
            try:
                work(job)
            except CancelledJob:
                log.info("Job %s cancelled by the user", job.id)
                self.update(job.id, status="error", error="Cancelled", stage="Cancelled")
                self._discard(job)
            # BaseException, not Exception: asyncio.CancelledError (which
            # pdf2zh raises to signal cancellation) does not derive from
            # Exception, so a narrower catch let the worker die silently and
            # left the job stuck at "running" for ever. Whatever goes wrong,
            # the job must reach a terminal state.
            except BaseException as exc:  # noqa: BLE001 - surfaced to the client
                log.exception("Job %s failed", job.id)
                self.update(
                    job.id,
                    status="error",
                    error=str(exc) or exc.__class__.__name__,
                    error_code=getattr(exc, "code", None),
                    stage="Failed",
                )
                # A failed job left its upload (and any half-written outputs)
                # on disk forever, invisible to the library. Nothing here is
                # reusable, so drop it rather than leak it.
                self._discard(job)
            else:
                self.update(job.id, status="done", progress=1.0, stage="Done")
                # Persist only on success: a half-finished job is not reusable.
                job.save()


        self._pool.submit(runner)

    def shutdown(self) -> None:
        self._pool.shutdown(wait=False, cancel_futures=True)
