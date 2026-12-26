"""FastAPI entrypoint for Parapaper.

Run from backend/:  uvicorn app.main:app --reload
"""

from __future__ import annotations

import hashlib
import asyncio
import logging
import mimetypes
import shutil
import sys
import uuid
from contextlib import asynccontextmanager
from pathlib import Path

import deepl
from fastapi import Body, FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse, JSONResponse

from . import languages
from . import network
from .config import IN_CONTAINER, STATIC_DIR, STORAGE_DIR, save_deepl_key, settings
from .jobs import CancelledJob, CodedError, Job, JobStore
from .reader import (
    build_reader_data,
    burn_annotations,
    detect_language,
    layout_only,
    lookup_word,
    render_thumbnail,
)
from .translate import _friendly_error as friendly_error
from .translate import translate_pdf

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)-8s %(name)s: %(message)s",
)
log = logging.getLogger("paper_translator")

# Python reads MIME types from the Windows registry, and on some machines `.js`
# is registered as text/plain. Browsers refuse module scripts and service
# workers served that way, which would break pdf.js and offline mode with no
# visible cause. Pin the types instead of trusting the registry.
mimetypes.add_type("application/javascript", ".js")
mimetypes.add_type("application/javascript", ".mjs")
mimetypes.add_type("application/manifest+json", ".webmanifest")

# pdf2zh logs CJK text. On a Windows console defaulting to cp950 that raises
# UnicodeEncodeError from inside the logging handler, so force UTF-8 here.
for stream in (sys.stdout, sys.stderr):
    if hasattr(stream, "reconfigure"):
        try:
            stream.reconfigure(encoding="utf-8", errors="replace")
        except Exception:  # noqa: BLE001 - non-fatal, only affects log output
            pass

store = JobStore(STORAGE_DIR, max_workers=2)


@asynccontextmanager
async def lifespan(app: FastAPI):
    STORAGE_DIR.mkdir(parents=True, exist_ok=True)
    log.info("Storage: %s", STORAGE_DIR)
    log.info("Engine: %s → target %s", settings.engine, settings.target)
    restored = store.load_existing()
    log.info("Restored %d previously translated paper(s) from disk.", restored)
    if not settings.deepl_configured:
        log.warning("DEEPL_API_KEY is not set — translation will fail until it is.")
    yield
    await network.sharing.stop()
    store.shutdown()


app = FastAPI(title="Parapaper", version="0.2.1", lifespan=lifespan)

# The reader payload is highly repetitive JSON — paragraph text plus per-word
# boxes — and ran to 282KB uncompressed on a 16-page paper. Text like that
# compresses several times over, and the cost is negligible next to translating
# the document. PDFs are already compressed, so the threshold skips the small
# JSON responses where framing would cost more than it saves.
app.add_middleware(GZipMiddleware, minimum_size=1024)


@app.middleware("http")
async def skip_gzip_for_pdfs(request: Request, call_next):
    """Keep the compressor off the PDF routes.

    PDFs are already compressed: gzip trimmed 14% off one but took 4.4x as long
    to serve (21ms to 92ms), and over localhost that bandwidth costs nothing.
    Hiding the client's accept-encoding from the compressor is enough, and this
    runs outside it because it is registered last.
    """
    if request.url.path.startswith("/api/files/") or request.url.path.endswith("/thumb"):
        request.scope["headers"] = [
            (k, v)
            for k, v in request.scope["headers"]
            if k.lower() != b"accept-encoding"
        ]
    return await call_next(request)

# The Vite dev server proxies /api, so same-origin in practice; CORS is here for
# anyone pointing the frontend at the backend directly.
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=False,
    # Must list every verb the API uses. It once said GET/POST only, so a
    # browser talking to the backend directly — anything other than the Vite
    # dev proxy, including a built `dist/` served statically — had rename
    # (PATCH), delete (DELETE) and saving marks (PUT) rejected at preflight.
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["*"],
)


@app.get("/api/health")
def health() -> dict:
    return {
        "status": "ok",
        "engine": settings.engine,
        "target": settings.target,
        # Presence only — never the key itself.
        "deeplConfigured": settings.deepl_configured,
        "anthropicConfigured": settings.anthropic_configured,
        "claudeModel": settings.claude_model,
        "maxUploadMb": settings.max_upload_mb,
        # In a container every request arrives from the bridge gateway, so the
        # loopback check below can never pass. Say so up front rather than
        # offering a text box that always fails.
        "canSetKey": not IN_CONTAINER,
    }


def _is_local(request: Request) -> bool:
    """True when the caller is on this machine."""
    host = (request.client.host if request.client else "") or ""
    return host in {"127.0.0.1", "::1", "localhost"} or host.startswith("127.")


@app.post("/api/setup/key")
def set_key(request: Request, data: dict = Body(...)) -> dict:
    """Store a DeepL key from the first-run screen.

    Restricted to callers on this machine. The app has no accounts or auth —
    it is meant to run on your own desktop — so an endpoint that writes a
    credential must not be reachable from the network. Anyone deploying this
    for others (see AGPL §13 in the README) sets the key in backend/.env by
    hand instead.
    """
    if IN_CONTAINER:
        raise HTTPException(
            403,
            "Running in a container: set DEEPL_API_KEY in backend/.env and "
            "restart, so the key survives a rebuild.",
        )
    if not _is_local(request):
        raise HTTPException(
            403,
            "The key can only be set from the machine running the app. "
            "Edit backend/.env directly instead.",
        )

    key = (data.get("key") or "").strip()
    if not key:
        raise HTTPException(400, "No key given.")

    # Check it before saving, so a typo is caught here rather than surfacing
    # as a failed translation later. get_usage costs no quota.
    try:
        usage = deepl.Translator(key).get_usage()
    except deepl.exceptions.AuthorizationException:
        raise HTTPException(400, "DeepL rejected that key. Check it and try again.")
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(502, f"Could not reach DeepL to check the key: {exc}")

    save_deepl_key(key)
    log.info("DeepL key configured via the setup screen.")
    # Never echo the key back.
    return {
        "ok": True,
        "characterCount": usage.character.count,
        "characterLimit": usage.character.limit,
    }


async def _network_info(request: Request) -> dict:
    # Tailscale and the address lookup block, so keep them off the event loop.
    port = request.scope["server"][1]
    can_share = STATIC_DIR is not None and not IN_CONTAINER
    urls: list[str] = []
    if can_share and network.sharing.on:
        # Looked up each time: the machine may have moved to another network.
        lan = await asyncio.to_thread(network.lan_addresses)
        tail = await asyncio.to_thread(network.tailscale_address)
        opened = await network.sharing.start(app, port, lan + ([tail] if tail else []))
        urls = [f"http://{a}:{port}" for a in opened if a in lan]
    return {
        # Off in a container, which cannot see the host's addresses, and in
        # development, where this process does not serve the interface.
        "canShare": can_share,
        "lan": network.sharing.on,
        "urls": urls,
        # A stable name that also works away from home, when one is available.
        "tailscale": await asyncio.to_thread(network.tailscale_url, port, network.sharing.on)
        if can_share
        else None,
    }


@app.get("/api/network")
async def network_info(request: Request) -> dict:
    """Where a tablet can open this app, if it can.

    Shown on the drop screen so getting the app onto a tablet is a matter of
    reading a URL, not hunting through network settings.
    """
    return await _network_info(request)


@app.post("/api/network")
async def set_network(request: Request, data: dict = Body(...)) -> dict:
    """Start or stop sharing with the local network.

    Only from this machine: there is no password, so letting others in is a
    decision for the person sitting at it.
    """
    if not _is_local(request):
        raise HTTPException(403, "This can only be changed on the computer running the app.")
    if data.get("lan") is True:
        if STATIC_DIR is None or IN_CONTAINER:
            raise HTTPException(409, "This copy of the app cannot be shared this way.")
        port = request.scope["server"][1]
        lan = await asyncio.to_thread(network.lan_addresses)
        if not await network.sharing.start(app, port, lan):
            raise HTTPException(503, "No network address could be opened.")
    else:
        await network.sharing.stop()
    return await _network_info(request)


@app.get("/api/languages")
def get_languages() -> dict:
    """The menu, plus the defaults from .env, resolved to menu ids."""
    return {
        "languages": [languages.to_dict(l) for l in languages.LANGUAGES],
        "defaultSource": languages.resolve(settings.source, "en").id,
        "defaultTarget": languages.resolve(settings.target, "zh-hant").id,
    }


def _refuse(status: int, code: str, message: str) -> JSONResponse:
    """An error response the browser can show in the reader's own language.

    `code` picks the translated text on the client; `detail` keeps FastAPI's
    usual shape, in English, for anything else calling the API.
    """
    return JSONResponse({"detail": message, "code": code}, status_code=status)


@app.post("/api/translate", response_model=None)
async def create_translation(
    file: UploadFile = File(...),
    source: str = Form(None),
    target: str = Form(None),
    engine: str = Form(None),
    anthropic_key: str = Form(None),
) -> dict | JSONResponse:
    if not file.filename:
        raise HTTPException(400, "No filename provided.")
    if not file.filename.lower().endswith(".pdf"):
        raise HTTPException(400, f"“{file.filename}” is not a PDF.")

    src = languages.get(source) if source else languages.resolve(settings.source, "en")
    tgt = languages.get(target) if target else languages.resolve(settings.target, "zh-hant")
    if src is None:
        raise HTTPException(400, f"Unknown source language: {source}")
    if tgt is None:
        raise HTTPException(400, f"Unknown target language: {target}")

    effective_engine = (engine or settings.engine or "deepl").strip().lower()
    # Browser-supplied key takes precedence over the server-side env var.
    effective_anthropic_key = (anthropic_key or "").strip() or settings.anthropic_api_key

    # Same language in and out needs no engine at all, so a missing key must
    # not block it.
    needs_engine = src.id != tgt.id
    if needs_engine:
        if effective_engine == "deepl" and not settings.deepl_configured:
            return _refuse(
                503,
                "deepl_key_missing",
                "No DeepL API key configured. Add DEEPL_API_KEY to backend/.env and "
                "restart the backend.",
            )
        if effective_engine == "claude" and not effective_anthropic_key:
            return _refuse(
                503,
                "anthropic_key_missing",
                "No Anthropic API key available. Supply one in the engine picker or "
                "set ANTHROPIC_API_KEY in backend/.env.",
            )

    job = store.create(filename=file.filename)

    job_dir = STORAGE_DIR / job.id
    job_dir.mkdir(parents=True, exist_ok=True)

    # Never trust the client's filename for a path: take the basename only, and
    # keep the stem since pdf2zh derives the output names from it.
    safe_stem = Path(file.filename).stem.replace("\\", "_").replace("/", "_")[:80]
    source_path = job_dir / f"{safe_stem or 'paper'}.pdf"

    limit = settings.max_upload_mb * 1024 * 1024
    size = 0
    digest = hashlib.sha256()
    try:
        with source_path.open("wb") as out:
            # Stream in chunks: a large PDF should never be held in memory, and
            # the size cap must be enforced as we go, not after.
            while chunk := await file.read(1024 * 1024):
                size += len(chunk)
                if size > limit:
                    out.close()
                    shutil.rmtree(job_dir, ignore_errors=True)
                    raise HTTPException(
                        413,
                        f"File is larger than the {settings.max_upload_mb}MB limit.",
                    )
                digest.update(chunk)
                out.write(chunk)
    except HTTPException:
        raise
    except Exception as exc:
        shutil.rmtree(job_dir, ignore_errors=True)
        log.exception("Failed to store upload")
        raise HTTPException(500, f"Could not save the upload: {exc}") from exc
    finally:
        await file.close()

    if size == 0:
        shutil.rmtree(job_dir, ignore_errors=True)
        raise HTTPException(400, "The uploaded file is empty.")

    sha = digest.hexdigest()

    # Same bytes, same target language → we already have every artifact. Reuse
    # it rather than paying DeepL for a translation we have already bought.
    existing = store.find_reusable(sha, src.id, tgt.id, effective_engine)
    if existing is not None:
        shutil.rmtree(job_dir, ignore_errors=True)
        log.info(
            "Reusing job %s for %s (identical to a previous upload)",
            existing.id,
            file.filename,
        )
        return {"jobId": existing.id, "reused": True}

    store.update(
        job.id, source_path=source_path, sha256=sha, source=src.id, target=tgt.id,
        engine=effective_engine,
    )

    def work(j: Job) -> None:
        # Two stages share one progress bar. pdf2zh dominates the wall clock,
        # so it gets the bulk of the range; the reader pass is a handful of
        # batched DeepL calls.
        def stage(lo: float, hi: float):
            def on_progress(fraction: float, label: str) -> None:
                store.update(j.id, progress=lo + (hi - lo) * fraction, stage=label)

            return on_progress

        if not needs_engine:
            # Nothing to translate: lay the paper out and point the "outputs"
            # at the original. No pdf2zh, no DeepL, no cost, near-instant.
            pages = layout_only(j.source_path, stage(0.0, 1.0))
            store.update(
                j.id,
                mono_path=j.source_path,
                dual_path=j.source_path,
                reader_pages=pages,
            )
            return

        mono, dual = translate_pdf(
            j.source_path,
            job_dir,
            src.source,
            tgt.target,
            stage(0.0, 0.85),
            cancel_event=j.cancel_event,
            engine=effective_engine,
            anthropic_api_key=effective_anthropic_key,
            file_sha256=sha,
        )
        if j.cancelled:
            raise CancelledJob()
        store.update(j.id, mono_path=mono, dual_path=dual)

        # Reader data comes from the ORIGINAL pdf, not pdf2zh's output, because
        # we need the untranslated paragraph geometry to map clicks onto.
        pages, warning = build_reader_data(
            j.source_path,
            src.source,
            tgt.target,
            stage(0.85, 1.0),
            cancel_event=j.cancel_event,
            engine=effective_engine,
            anthropic_api_key=effective_anthropic_key,
            file_sha256=sha,
        )
        store.update(j.id, reader_pages=pages, warning=warning)

    store.submit(job, work)
    log.info("Job %s queued: %s (%.1f MB)", job.id, file.filename, size / 1024 / 1024)
    return {"jobId": job.id}


@app.get("/api/jobs/{job_id}")
def get_job(job_id: str) -> dict:
    job = store.get(job_id)
    if job is None:
        # Almost always a job lost to a backend restart: in-flight work is not
        # persisted. "Unknown job id" told the reader nothing about that.
        raise HTTPException(
            404,
            "That translation is no longer running — the backend was restarted. "
            "Drop the file again to start over.",
        )
    return job.to_dict()


@app.get("/api/jobs/{job_id}/blocks")
def get_blocks(job_id: str) -> dict:
    """Paragraph geometry + translations backing the interactive reader."""
    job = store.get(job_id)
    if job is None:
        raise HTTPException(404, "Unknown job id.")
    if job.reader_pages is None:
        raise HTTPException(409, f"Reader data is not ready (status: {job.status}).")
    return {"pages": job.reader_pages}


@app.post("/api/jobs/{job_id}/cancel")
def cancel_job(job_id: str) -> dict:
    """Actually stop a running job.

    Without this the Cancel button only cleared the screen: the worker kept
    going and kept being billed by DeepL for a document nobody was waiting for.
    """
    job = store.get(job_id)
    if job is None:
        raise HTTPException(404, "Unknown job id.")
    stopped = store.cancel(job_id)
    return {"cancelled": stopped, "status": job.status}


@app.post("/api/detect")
async def detect(file: UploadFile = File(...)) -> dict:
    """Guess an uploaded PDF's language before committing to a translation.

    Cheap (a couple of hundred characters) compared with a whole paper, and it
    catches the expensive mistake: a Chinese document with English → Chinese
    selected translates to nothing while still being charged in full.
    """
    if not file.filename or not file.filename.lower().endswith(".pdf"):
        raise HTTPException(400, "Expected a PDF.")

    tmp_dir = STORAGE_DIR / "_detect"
    tmp_dir.mkdir(parents=True, exist_ok=True)
    tmp = tmp_dir / f"{uuid.uuid4().hex}.pdf"
    try:
        size = 0
        limit = settings.max_upload_mb * 1024 * 1024
        with tmp.open("wb") as out:
            while chunk := await file.read(1024 * 1024):
                size += len(chunk)
                if size > limit:
                    raise HTTPException(413, "File is too large.")
                out.write(chunk)
        detected = detect_language(tmp)
    finally:
        await file.close()
        tmp.unlink(missing_ok=True)

    return {"detected": detected}


@app.get("/api/storage")
def storage_report() -> dict:
    """What is on disk: the library's own usage, plus anything it cannot see."""
    orphans = store.orphans()

    def size_of(name: str) -> int:
        d = STORAGE_DIR / name
        if not d.is_dir():
            return 0
        return sum(f.stat().st_size for f in d.rglob("*") if f.is_file())

    papers = store.library()
    paper_bytes = sum(size_of(j.id) for j in papers)

    return {
        "papers": len(papers),
        # Nothing prunes finished papers, so show the total: it is the only
        # signal that storage is growing before a disk fills up.
        "paperBytes": paper_bytes,
        "orphans": [{"id": name, "bytes": size_of(name)} for name in orphans],
        "orphanBytes": sum(size_of(n) for n in orphans),
    }


@app.post("/api/storage/purge")
def purge_storage() -> dict:
    """Delete storage directories with no job behind them."""
    removed = store.purge_orphans()
    log.info("Purged %d orphaned director(ies)", len(removed))
    return {"removed": removed}


@app.get("/api/library")
def get_library() -> dict:
    """Papers already translated — reopening one costs nothing."""
    return {"papers": [j.to_summary() for j in store.library()]}


@app.patch("/api/jobs/{job_id}")
def rename_job(job_id: str, data: dict = Body(...)) -> dict:
    """Rename a paper. The original filename is kept and still shown."""
    job = store.get(job_id)
    if job is None:
        raise HTTPException(404, "Unknown job id.")
    title = (data.get("title") or "").strip()
    if not title:
        raise HTTPException(400, "Title cannot be empty.")
    store.update(job_id, title=title[:200])
    job.save(meta_only=True)
    return job.to_summary()


@app.delete("/api/jobs/{job_id}")
def delete_job(job_id: str) -> dict:
    """Delete a paper and every file belonging to it, annotations included."""
    if not store.remove(job_id):
        raise HTTPException(404, "Unknown job id.")
    log.info("Deleted job %s", job_id)
    return {"ok": True}


@app.get("/api/jobs/{job_id}/thumb")
def get_thumbnail(job_id: str):
    """First page of the ORIGINAL as a PNG, for the library card."""
    job = store.get(job_id)
    if job is None:
        raise HTTPException(404, "Unknown job id.")
    if job.source_path is None or not job.source_path.exists():
        raise HTTPException(404, "Source PDF is missing.")
    try:
        thumb = render_thumbnail(job.source_path, job.source_path.parent / "thumb.png")
    except Exception as exc:  # noqa: BLE001
        log.exception("Thumbnail failed for %s", job_id)
        raise HTTPException(500, f"Could not render thumbnail: {exc}") from exc
    # Cached hard: the source PDF for a job never changes.
    return FileResponse(
        thumb,
        media_type="image/png",
        headers={"Cache-Control": "public, max-age=86400"},
    )


@app.get("/api/jobs/{job_id}/annotations")
def get_annotations(job_id: str) -> dict:
    job = store.get(job_id)
    if job is None:
        raise HTTPException(404, "Unknown job id.")
    return job.load_annotations()


@app.put("/api/jobs/{job_id}/annotations")
def put_annotations(job_id: str, data: dict = Body(...)) -> dict:
    job = store.get(job_id)
    if job is None:
        raise HTTPException(404, "Unknown job id.")
    job.save_annotations(
        {
            "source": data.get("source", []),
            "translation": data.get("translation", []),
        }
    )
    return {"ok": True}


@app.post("/api/jobs/{job_id}/word")
def translate_word(job_id: str, data: dict = Body(...)) -> dict:
    """Gloss a single word, using its paragraph as DeepL context.

    DeepL does not bill for `context` characters (verified), so this stays cheap
    while still being context-aware: "leaves" in a matrix-biology sentence comes
    back as 使, not 葉子.
    """
    job = store.get(job_id)
    if job is None:
        raise HTTPException(404, "Unknown job id.")
    word = (data.get("word") or "").strip()
    if not word:
        raise HTTPException(400, "No word given.")

    src = languages.get(job.source) or languages.resolve(settings.source, "en")
    tgt = languages.get(job.target) or languages.resolve(settings.target, "zh-hant")
    if src.id == tgt.id:
        # Glossing a word into its own language is a no-op, not a DeepL call.
        return {"word": word, "target": word}

    try:
        gloss = lookup_word(word, data.get("context") or "", src.source, tgt.target)
    except Exception as exc:  # noqa: BLE001 - surfaced to the client
        log.warning("Word lookup failed: %s", exc)
        err = exc if isinstance(exc, CodedError) else friendly_error(exc)
        return JSONResponse(
            {"detail": str(err), "code": getattr(err, "code", None)}, status_code=502
        )
    return {"word": word, "target": gloss}


# "source" is the untranslated upload; "annotated" is it with your ink burned in.
_KINDS = ("mono", "dual", "source", "annotated")


@app.get("/api/files/{job_id}/{kind}")
def get_file(job_id: str, kind: str):
    if kind not in _KINDS:
        raise HTTPException(404, f"Kind must be one of: {', '.join(_KINDS)}.")

    job = store.get(job_id)
    if job is None:
        raise HTTPException(404, "Unknown job id.")
    # The source PDF exists as soon as the upload lands, so it can be shown
    # while the translation is still running; the outputs cannot.
    if kind not in ("source", "annotated") and job.status != "done":
        raise HTTPException(409, f"Job is not finished (status: {job.status}).")

    if kind == "annotated":
        if job.source_path is None or not job.source_path.exists():
            raise HTTPException(404, "Source PDF is missing.")
        strokes = job.load_annotations().get("source", [])
        # Regenerated per request so the download always reflects the marks as
        # they are right now, rather than a stale burned copy.
        out = job.source_path.with_name(f"{job.source_path.stem}-annotated.pdf")
        try:
            burn_annotations(job.source_path, strokes, out)
        except Exception as exc:  # noqa: BLE001
            log.exception("Failed to burn annotations")
            raise HTTPException(500, f"Could not build annotated PDF: {exc}") from exc
        stem = Path(job.filename).stem
        return FileResponse(
            out,
            media_type="application/pdf",
            headers={"Content-Disposition": f'inline; filename="{stem}-annotated.pdf"'},
        )

    path = {
        "mono": job.mono_path,
        "dual": job.dual_path,
        "source": job.source_path,
    }[kind]
    if path is None or not path.exists():
        raise HTTPException(404, "Output file is missing.")

    stem = Path(job.filename).stem
    # inline so the browser's built-in PDF viewer renders it in the preview
    # iframe; the frontend's download links supply their own filename.
    return FileResponse(
        path,
        media_type="application/pdf",
        headers={"Content-Disposition": f'inline; filename="{stem}-{kind}.pdf"'},
    )


# Registered last on purpose: a mount at "/" matches everything, so it must sit
# below every /api route. `html=True` serves index.html for unknown paths,
# which a single-page app needs for deep links.
if STATIC_DIR and STATIC_DIR.is_dir():
    app.mount("/", StaticFiles(directory=STATIC_DIR, html=True), name="static")
    log.info("Serving the frontend from %s", STATIC_DIR)
