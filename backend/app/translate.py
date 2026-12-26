"""Thin wrapper over pdf2zh's Python API.

Everything here is written against the real pdf2zh 1.9.11 API:

    high_level.translate(files=[...], output=<dir>, lang_in=, lang_out=,
                         service=, thread=, callback=, model=, envs=)

It writes ``{output}/{stem}-mono.pdf`` and ``{output}/{stem}-dual.pdf`` and
returns a list of ``(mono, dual)`` path tuples.
"""

from __future__ import annotations

import json
import logging
import os
import threading
from asyncio import CancelledError
from pathlib import Path
from typing import Callable, Optional

import fitz  # PyMuPDF — already a dependency via pdf2zh
from pdf2zh import high_level
from pdf2zh.doclayout import ModelInstance, OnnxModel

from .claude_translator import (
    CANCEL_EVENT_ENV,
    StopTranslating,
    _scrub,
    extract_terminology_and_summary,
    patch_pdf2zh,
)
from .config import settings
from .jobs import CancelledJob, CodedError

log = logging.getLogger(__name__)

# --- Language codes ---------------------------------------------------------
# pdf2zh hands lang_out straight to the DeepL client as `target_lang`, so it
# must be a code DeepL itself accepts. DeepL's Traditional Chinese code is
# "zh-Hant".
#
# This mapping is load-bearing: pdf2zh's own DeepL lang_map turns a bare "zh"
# into "zh-Hans" — SIMPLIFIED Chinese. Passing "zh" or "zh-TW" through would
# silently produce the wrong script (or a 400 from DeepL), so we translate the
# user-facing "zh-TW" into DeepL's "zh-Hant" here.
_DEEPL_LANG = {
    "zh-tw": "zh-Hant",
    "zh-hant": "zh-Hant",
    "zh-hk": "zh-Hant",
    "zh-cn": "zh-Hans",
    "zh-hans": "zh-Hans",
}

_model_lock = threading.Lock()


def deepl_lang(code: str) -> str:
    return _DEEPL_LANG.get(code.strip().lower(), code)


def get_model() -> OnnxModel:
    """Load the DocLayout-YOLO model once, lazily.

    The first call downloads ~50MB from Hugging Face. The lock stops two
    concurrent jobs from racing to download/parse it.
    """
    with _model_lock:
        if ModelInstance.value is None:
            log.info("Loading DocLayout-YOLO model (first run downloads it)…")
            ModelInstance.value = OnnxModel.load_available()
        return ModelInstance.value


def _friendly_error(exc: Exception) -> RuntimeError:
    """Turn DeepL/library errors into something actionable in the UI."""
    text = str(exc)
    low = text.lower()

    if "auth" in low and ("403" in low or "key" in low or "forbidden" in low):
        return CodedError(
            "deepl_key_rejected",
            "DeepL rejected the API key. Check DEEPL_API_KEY in backend/.env — "
            "free keys end in ':fx'.",
        )
    if "quota" in low or "456" in low:
        return CodedError("deepl_quota", "DeepL quota exceeded for this billing period.")
    if "too many requests" in low or "429" in low:
        return RuntimeError("DeepL is rate-limiting the requests. Wait a moment and retry.")
    if "connection" in low or "timed out" in low or "timeout" in low:
        return RuntimeError(f"Network problem reaching the translation engine: {text}")
    return RuntimeError(text or exc.__class__.__name__)


def _claude_friendly_error(exc: Exception, api_key: Optional[str]) -> RuntimeError:
    """Turn Claude API errors into actionable messages, scrubbing the key."""
    text = _scrub(str(exc), api_key)
    low = text.lower()

    if "authentication" in low or "invalid x-api-key" in low or "401" in low:
        return CodedError(
            "anthropic_key_rejected",
            "Claude rejected the API key. Check that the key is correct "
            "(starts with 'sk-ant-').",
        )
    if "credit" in low or "billing" in low or "quota" in low:
        return RuntimeError(
            "Claude account has insufficient credits. Check your Anthropic billing."
        )
    if "529" in low or "overloaded" in low:
        return RuntimeError(
            "Claude is currently overloaded. The request was retried but still failed."
        )
    if "connection" in low or "timeout" in low:
        return RuntimeError(f"Network problem reaching Claude: {text}")
    return RuntimeError(text or exc.__class__.__name__)


def _extract_full_text(pdf_path: Path) -> str:
    """Extract all text from a PDF for terminology analysis."""
    doc = fitz.open(pdf_path)
    try:
        return " ".join(page.get_text() for page in doc)
    finally:
        doc.close()


def translate_pdf(
    source_path: Path,
    output_dir: Path,
    lang_in: str,
    lang_out: str,
    on_progress: Optional[Callable[[float, str], None]] = None,
    # pdf2zh types this as asyncio.Event but only ever calls .is_set(), so a
    # threading.Event fits — and is the right primitive here, since the job runs
    # on a thread pool and asyncio.Event.set() is not thread-safe.
    cancel_event=None,
    engine: Optional[str] = None,
    anthropic_api_key: Optional[str] = None,
    file_sha256: str = "",
) -> tuple[Path, Path]:
    """Translate one PDF, returning (mono_path, dual_path).

    `lang_in`/`lang_out` are engine codes — DeepL codes for the deepl engine,
    plain ISO codes for Claude. The caller owns the mapping.
    `on_progress` is called with (fraction 0..1, stage label).
    `engine` defaults to settings.engine. `anthropic_api_key` takes precedence
    over the server-side ANTHROPIC_API_KEY env var.
    """
    effective_engine = (engine or settings.engine or "deepl").strip().lower()

    output_dir.mkdir(parents=True, exist_ok=True)

    if on_progress:
        on_progress(0.0, "Loading layout model…")
    layout_model = get_model()

    if on_progress:
        on_progress(0.0, "Analysing layout and translating…")

    def callback(progress) -> None:
        # pdf2zh calls this with a tqdm instance once per page.
        try:
            total = getattr(progress, "total", None)
            done = getattr(progress, "n", 0)
            if total:
                on_progress(
                    min(done / total, 0.99), f"Translating page {done} of {total}…"
                )
        except Exception:  # noqa: BLE001 - progress must never break the job
            log.debug("Progress callback failed", exc_info=True)

    # ------------------------------------------------------------------ DeepL
    if effective_engine == "deepl":
        if not settings.deepl_configured:
            raise CodedError(
                "deepl_key_missing",
                "No DeepL API key configured. Add DEEPL_API_KEY to backend/.env and "
                "restart the backend.",
            )
        patch_pdf2zh()  # idempotent — makes a rejected key or a cancel stop the run
        try:
            results = high_level.translate(
                files=[str(source_path)],
                output=str(output_dir),
                lang_in=lang_in,
                lang_out=lang_out,
                service="deepl",
                thread=settings.threads,
                callback=callback if on_progress else None,
                cancellation_event=cancel_event,
                model=layout_model,
                envs={
                    "DEEPL_AUTH_KEY": settings.deepl_api_key,
                    CANCEL_EVENT_ENV: cancel_event,
                },
            )
        except CancelledError as exc:
            raise CancelledJob() from exc
        except (Exception, StopTranslating) as exc:
            log.exception("pdf2zh/DeepL failed for %s", source_path.name)
            raise _friendly_error(exc) from exc

    # ----------------------------------------------------------------- Claude
    elif effective_engine == "claude":
        if not anthropic_api_key:
            raise CodedError(
                "anthropic_key_missing",
                "No Anthropic API key available. Supply one in the engine picker or "
                "set ANTHROPIC_API_KEY in backend/.env.",
            )

        patch_pdf2zh()  # idempotent — registers ClaudeTranslatorForPdf2zh

        # Extract full text for terminology analysis (uses shared cache by sha256).
        if on_progress:
            on_progress(0.0, "Extracting terminology…")
        full_text = _extract_full_text(source_path)
        model = os.getenv("CLAUDE_MODEL", "claude-haiku-5-5") or "claude-haiku-5-5"
        terms, summary = extract_terminology_and_summary(
            full_text, file_sha256, lang_in, lang_out, anthropic_api_key, model
        )

        if on_progress:
            on_progress(0.01, "Analysing layout and translating…")

        envs = {
            "ANTHROPIC_API_KEY": anthropic_api_key,
            "CLAUDE_MODEL": model,
            "_CLAUDE_TERMS": json.dumps(terms),
            "_CLAUDE_SUMMARY": summary,
            CANCEL_EVENT_ENV: cancel_event,
        }

        try:
            results = high_level.translate(
                files=[str(source_path)],
                output=str(output_dir),
                lang_in=lang_in,
                lang_out=lang_out,
                service="claude",
                thread=settings.threads,
                callback=callback if on_progress else None,
                cancellation_event=cancel_event,
                model=layout_model,
                envs=envs,
            )
        except CancelledError as exc:
            raise CancelledJob() from exc
        except (Exception, StopTranslating) as exc:
            log.exception("pdf2zh/Claude failed for %s", source_path.name)
            raise _claude_friendly_error(exc, anthropic_api_key) from exc

    else:
        raise RuntimeError(
            f"Unknown engine {effective_engine!r}. Supported: 'deepl', 'claude'."
        )

    if not results:
        raise RuntimeError("pdf2zh returned no output files.")

    mono_str, dual_str = results[0]
    mono, dual = Path(mono_str), Path(dual_str)

    missing = [p.name for p in (mono, dual) if not p.exists()]
    if missing:
        raise RuntimeError(f"pdf2zh did not produce: {', '.join(missing)}")

    if on_progress:
        on_progress(1.0, "Done")
    return mono, dual
