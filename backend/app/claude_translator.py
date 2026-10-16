"""Claude translation backend for Parapaper.

Two entry points:
  - patch_pdf2zh()                 monkey-patch pdf2zh's converter so the pdf2zh
                                   pipeline can use service="claude"
  - translate_blocks_claude(...)   paragraph-level translation for the reader
                                   pipeline (mirrors translate_blocks in reader.py)

Terminology extraction (extract_terminology_and_summary) is called once per PDF
file (keyed by SHA-256 + language pair) and the result is shared between both
pipelines so the same document is never analysed twice.
"""

from __future__ import annotations

import inspect
import json
import logging
import threading
import time
from asyncio import CancelledError
from typing import Callable, Optional

import anthropic
import deepl

from .jobs import CancelledJob, PartialTranslation

log = logging.getLogger(__name__)

# ---------------------------------------------------------------------------
# Constants
# ---------------------------------------------------------------------------

_DEFAULT_MODEL = "claude-haiku-5-5"

# No more than this many Claude requests running simultaneously across all jobs.
_MAX_CONCURRENT = 3
_semaphore = threading.Semaphore(_MAX_CONCURRENT)

_MAX_RETRIES = 6
_RETRY_BASE = 1.0          # seconds; doubled each attempt
_RETRY_JITTER = 0.1        # added to every sleep so parallel workers don't pile up
_RETRY_STATUSES = {429, 529}

# Paragraph batch size for the reader pipeline. Smaller than DeepL's 40 because
# each Claude call carries a larger system prompt.
_BATCH_SIZE = 20

# ---------------------------------------------------------------------------
# Key scrubbing — requirement: key must never appear in logs or error messages
# ---------------------------------------------------------------------------

def _scrub(msg: str, api_key: Optional[str]) -> str:
    """Replace api_key value in msg with [REDACTED] before logging or raising."""
    if api_key:
        msg = msg.replace(api_key, "[REDACTED]")
    return msg


# ---------------------------------------------------------------------------
# Retry helper
# ---------------------------------------------------------------------------

def _call_with_retry(fn: Callable, api_key: str):
    """Acquire the global semaphore, call fn(), retry on 429/529.

    Raises RuntimeError (with key scrubbed) after _MAX_RETRIES failures.
    """
    delay = _RETRY_BASE
    last: Optional[Exception] = None

    for attempt in range(_MAX_RETRIES):
        try:
            with _semaphore:
                return fn()
        except anthropic.RateLimitError as exc:
            last = exc
            log.warning(
                "Claude rate-limited (429), retrying in %.1fs (attempt %d/%d)",
                delay, attempt + 1, _MAX_RETRIES,
            )
            time.sleep(delay + _RETRY_JITTER)
            delay *= 2
        except anthropic.APIStatusError as exc:
            if exc.status_code in _RETRY_STATUSES:
                last = exc
                log.warning(
                    "Claude API status %d, retrying in %.1fs (attempt %d/%d)",
                    exc.status_code, delay, attempt + 1, _MAX_RETRIES,
                )
                time.sleep(delay + _RETRY_JITTER)
                delay *= 2
            else:
                raise RuntimeError(_scrub(str(exc), api_key)) from exc
        except anthropic.APIError as exc:
            raise RuntimeError(_scrub(str(exc), api_key)) from exc

    raise RuntimeError(
        f"Claude API kept refusing after {_MAX_RETRIES} attempts: "
        + _scrub(str(last), api_key)
    )


# ---------------------------------------------------------------------------
# Terminology / summary cache  (shared between both pipelines)
# ---------------------------------------------------------------------------

# key: "{file_sha256}:{source}:{target}"  →  (terms_dict, summary_str)
_term_cache: dict[str, tuple[dict[str, str], str]] = {}
_term_lock = threading.Lock()

_TERM_PROMPT_TEMPLATE = (
    "You are analyzing an academic paper. Extract:\n"
    "1. A terminology table of up to 30 key technical terms/phrases with their "
    "translations from {source} to {target}.\n"
    "2. A brief summary (<=200 words) of the paper's main topic and contribution.\n\n"
    "Respond with valid JSON only — no markdown code fences, no extra text:\n"
    '{{"terms": {{"source term": "target translation", ...}}, "summary": "..."}}\n\n'
    "Paper text:\n{sample}"
)


def extract_terminology_and_summary(
    full_text: str,
    file_sha256: str,
    source: str,
    target: str,
    api_key: str,
    model: str,
) -> tuple[dict[str, str], str]:
    """Return (terminology_dict, summary_str), cached by file_sha256+languages.

    Never raises — on any error returns ({}, "") so callers always get a usable
    (if empty) result. The empty result is safe: translation proceeds without
    terminology guidance.
    """
    cache_key = f"{file_sha256}:{source}:{target}"
    with _term_lock:
        if cache_key in _term_cache:
            log.info("Terminology cache hit for %s", file_sha256[:12])
            return _term_cache[cache_key]

    log.info("Extracting terminology from document (%d chars)…", len(full_text))
    sample = full_text[:12000]
    prompt = _TERM_PROMPT_TEMPLATE.format(source=source, target=target, sample=sample)
    client = anthropic.Anthropic(api_key=api_key)

    def _call():
        return client.messages.create(
            model=model,
            max_tokens=1024,
            messages=[{"role": "user", "content": prompt}],
        )

    try:
        response = _call_with_retry(_call, api_key)
        raw = response.content[0].text.strip()
        # Strip any markdown fences the model might add despite instructions.
        if raw.startswith("```"):
            raw = raw.split("\n", 1)[-1]
            raw = raw.rsplit("```", 1)[0].strip()
        parsed = json.loads(raw)
        terms: dict[str, str] = parsed.get("terms") or {}
        summary: str = str(parsed.get("summary") or "")
    except json.JSONDecodeError as exc:
        log.warning("Terminology extraction returned invalid JSON (%s); continuing without", exc)
        terms, summary = {}, ""
    except Exception as exc:  # noqa: BLE001
        log.warning("Terminology extraction failed (%s); continuing without",
                    _scrub(str(exc), api_key))
        terms, summary = {}, ""

    with _term_lock:
        _term_cache[cache_key] = (terms, summary)
    log.info("Extracted %d terms, summary %d chars", len(terms), len(summary))
    return terms, summary


# ---------------------------------------------------------------------------
# System-prompt builder
# ---------------------------------------------------------------------------

def _build_system_prompt(
    source: str,
    target: str,
    terms: dict[str, str],
    summary: str,
) -> str:
    parts: list[str] = [
        f"You are a professional academic translator. "
        f"Translate from {source} to {target}. "
        f"Output the translation only — no explanation, no commentary, no preamble.",
        "CRITICAL: Keep all formula placeholders ({{v0}}, {{v1}}, …) and "
        "citation markers ([1], [2], …) EXACTLY as they appear in the source. "
        "Do not translate, reorder, merge, or omit them.",
    ]
    if summary:
        parts.append(f"Paper context: {summary}")
    if terms:
        table = "\n".join(
            f"  {k} → {v}" for k, v in list(terms.items())[:30]
        )
        parts.append(f"Terminology (use these translations consistently):\n{table}")
    return "\n\n".join(parts)


# ---------------------------------------------------------------------------
# pdf2zh translator class
# ---------------------------------------------------------------------------

class ClaudeTranslatorForPdf2zh:
    """Translator plugin for pdf2zh's TranslateConverter.

    Implements the same interface that BaseTranslator exposes to
    TranslateConverter (translate, do_translate, get_*_placeholder) without
    inheriting from it — inheritance would drag in pdf2zh's TranslationCache
    keyed on the translator name, which conflicts with our own caching logic.
    """

    name = "claude"

    def __init__(
        self,
        lang_in: str,
        lang_out: str,
        model: Optional[str] = None,
        envs: Optional[dict] = None,
        ignore_cache: bool = False,
        **kwargs,
    ) -> None:
        envs = envs or {}
        self.lang_in = lang_in
        self.lang_out = lang_out
        self.model = model or envs.get("CLAUDE_MODEL") or _DEFAULT_MODEL
        self._api_key: str = envs.get("ANTHROPIC_API_KEY") or ""

        try:
            terms: dict[str, str] = json.loads(envs.get("_CLAUDE_TERMS") or "{}")
        except (json.JSONDecodeError, TypeError):
            terms = {}
        summary: str = envs.get("_CLAUDE_SUMMARY") or ""

        self._system_prompt = _build_system_prompt(lang_in, lang_out, terms, summary)
        self._client = anthropic.Anthropic(api_key=self._api_key)
        self._cache: dict[str, str] = {}
        self._ignore_cache = ignore_cache

    # BaseTranslator interface ------------------------------------------------

    def translate(self, text: str, ignore_cache: bool = False) -> str:
        if not (self._ignore_cache or ignore_cache):
            cached = self._cache.get(text)
            if cached is not None:
                return cached
        result = self.do_translate(text)
        self._cache[text] = result
        return result

    def do_translate(self, text: str) -> str:
        api_key = self._api_key

        def _call():
            return self._client.messages.create(
                model=self.model,
                max_tokens=min(4096, max(512, len(text) * 4)),
                system=[
                    {
                        "type": "text",
                        "text": self._system_prompt,
                        "cache_control": {"type": "ephemeral"},
                    }
                ],
                messages=[{"role": "user", "content": f"Translate:\n\n{text}"}],
            )

        try:
            response = _call_with_retry(_call, api_key)
            return response.content[0].text.strip()
        except Exception as exc:  # noqa: BLE001
            raise RuntimeError(_scrub(str(exc), api_key)) from exc

    # Placeholder interface — use {{v*}} (LLM-safe, same as OpenAITranslator) -

    def get_formular_placeholder(self, id: int) -> str:  # noqa: A002
        return "{{v" + str(id) + "}}"

    def get_rich_text_left_placeholder(self, id: int) -> str:  # noqa: A002
        return self.get_formular_placeholder(id)

    def get_rich_text_right_placeholder(self, id: int) -> str:  # noqa: A002
        return self.get_formular_placeholder(id + 1)


# ---------------------------------------------------------------------------
# pdf2zh monkey-patch
# ---------------------------------------------------------------------------

# The 13 positional parameters of TranslateConverter.__init__ (after self) that
# our patch depends on. If pdf2zh upgrades and changes the signature, the
# startup check below will raise immediately rather than failing silently.
_EXPECTED_PARAMS = [
    "rsrcmgr", "vfont", "vchar", "thread", "layout",
    "lang_in", "lang_out", "service", "noto_name", "noto",
    "envs", "prompt", "ignore_cache",
]

# Saved before patching — exposed at module level so tests can inspect it.
_orig_converter_init: Optional[Callable] = None

#: envs entry that carries the job's cancel event into the patched converter.
#: Taken out again before pdf2zh sees envs: its translators save every envs
#: entry to their config file, and an Event cannot be written there.
CANCEL_EVENT_ENV = "_CANCEL_EVENT"


class StopTranslating(BaseException):
    """A failure no retry can fix, raised so that pdf2zh actually stops.

    pdf2zh runs every paragraph under tenacity's @retry(wait=wait_fixed(1))
    with no stop condition, and tenacity retries any Exception. A rejected key
    was therefore retried once a second for ever: the job never failed, and
    Cancel did nothing, because that loop never looks at the cancel flag.
    tenacity lets through a BaseException that is not an Exception — which is
    also how pdf2zh's own CancelledError escapes — so this is one.
    """


def _is_unfixable(exc: BaseException) -> bool:
    """True for failures that sending the same request again cannot fix."""
    seen: BaseException | None = exc
    while seen is not None:
        if isinstance(seen, anthropic.APIStatusError):
            # A bad key, no credit, a model that does not exist. Timeouts,
            # conflicts and rate limits can still clear up on their own.
            return 400 <= seen.status_code < 500 and seen.status_code not in (408, 409, 429)
        if isinstance(seen, (deepl.AuthorizationException, deepl.QuotaExceededException)):
            return True
        seen = seen.__cause__
    return False


def _guard_translator(translator, cancel_event) -> None:
    """Make pdf2zh's per-paragraph retry loop stoppable; see StopTranslating.

    The first unfixable failure is remembered and every other paragraph fails
    straight away, without another request — they are all queued on a thread
    pool that pdf2zh drains before the error can surface.
    """
    inner = translator.translate
    stopped: list[str] = []  # first unfixable failure, shared by all threads

    def translate(text: str, *args, **kwargs) -> str:
        if cancel_event is not None and cancel_event.is_set():
            raise CancelledError("task cancelled")
        if stopped:
            raise StopTranslating(stopped[0])
        try:
            return inner(text, *args, **kwargs)
        except Exception as exc:
            if not _is_unfixable(exc):
                raise
            if not stopped:
                stopped.append(str(exc))
            raise StopTranslating(stopped[0]) from exc

    translator.translate = translate


def _check_converter_signature(init_fn: Callable) -> None:
    """Assert TranslateConverter.__init__ still has the exact signature we depend on.

    Called at patch time so a pdf2zh upgrade that would break the integration
    fails loudly at startup rather than producing silent mistranslations.
    """
    sig = inspect.signature(init_fn)
    params = list(sig.parameters.keys())  # includes 'self' at index 0
    for i, expected_name in enumerate(_EXPECTED_PARAMS, start=1):
        got = params[i] if len(params) > i else "<missing>"
        if got != expected_name:
            raise RuntimeError(
                f"pdf2zh.converter.TranslateConverter.__init__ signature has changed — "
                f"expected param[{i}]={expected_name!r}, got {got!r}. "
                f"Update the Claude monkey-patch in app/claude_translator.py "
                f"before upgrading pdf2zh."
            )


def patch_pdf2zh() -> None:
    """Register ClaudeTranslatorForPdf2zh with pdf2zh's TranslateConverter.

    Also guards every service's translator (Claude and DeepL alike) so that a
    failure no retry can fix, or a cancel, actually ends the run; see
    StopTranslating. The job's cancel event travels in envs under
    CANCEL_EVENT_ENV.

    Idempotent — safe to call multiple times.
    Verifies the converter's __init__ signature on first call so a pdf2zh
    upgrade that changes it fails loudly at startup.
    """
    global _orig_converter_init
    import pdf2zh.converter as _conv  # late import — pdf2zh is heavy

    if getattr(_conv.TranslateConverter, "_claude_patched", False):
        return

    _check_converter_signature(_conv.TranslateConverter.__init__)
    _orig_converter_init = _conv.TranslateConverter.__init__
    orig = _orig_converter_init

    def _patched(
        self,
        rsrcmgr,
        vfont=None,
        vchar=None,
        thread: int = 0,
        layout: dict = {},  # noqa: B006 — mirrors pdf2zh's own default
        lang_in: str = "",
        lang_out: str = "",
        service: str = "",
        noto_name: str = "",
        noto=None,
        envs: Optional[dict] = None,
        prompt=None,
        ignore_cache: bool = False,
    ) -> None:
        svc_name = service.split(":", 1)[0]
        svc_model = service.split(":", 1)[1] if ":" in service else None
        envs = dict(envs or {})
        cancel_event = envs.pop(CANCEL_EVENT_ENV, None)

        if svc_name == "claude":
            # Call the original with service="google" to initialise all of
            # TranslateConverter's infrastructure (vfont, vchar, thread, layout,
            # noto_name, noto, thread-pool executor). GoogleTranslator.__init__
            # only creates a requests.Session — no API key required.
            orig(
                self, rsrcmgr, vfont, vchar, thread, layout,
                lang_in, lang_out, "google", noto_name, noto,
                None, prompt, ignore_cache,
            )
            # Replace the Google placeholder with our Claude translator.
            self.translator = ClaudeTranslatorForPdf2zh(
                lang_in, lang_out,
                svc_model,
                envs=envs,
                ignore_cache=ignore_cache,
            )
        else:
            orig(
                self, rsrcmgr, vfont, vchar, thread, layout,
                lang_in, lang_out, service, noto_name, noto,
                envs, prompt, ignore_cache,
            )
        _guard_translator(self.translator, cancel_event)

    _conv.TranslateConverter.__init__ = _patched
    _conv.TranslateConverter._claude_patched = True
    log.debug("pdf2zh patched to support service='claude'")


# ---------------------------------------------------------------------------
# Reader-pipeline translation
# ---------------------------------------------------------------------------

def translate_blocks_claude(
    pages: list[dict],
    source: str,
    target: str,
    api_key: str,
    model: str,
    terms: dict[str, str],
    summary: str,
    on_progress: Optional[Callable[[float, str], None]] = None,
    cancel_event=None,
) -> list[dict]:
    """Translate block["source"] into block["target"] for all blocks via Claude.

    Mirrors translate_blocks() in reader.py. Applies Anthropic prompt caching
    on the system prompt (terminology + instructions) so the same document's
    repeated calls share the cached prefix.

    Raises CancelledJob when cancel_event fires.
    Raises PartialTranslation when Claude fails mid-document so that already-
    translated paragraphs are not discarded.
    """
    system_prompt = _build_system_prompt(source, target, terms, summary)
    client = anthropic.Anthropic(api_key=api_key)
    flat = [b for page in pages for b in page["blocks"]]
    if not flat:
        return pages

    total = len(flat)
    done = 0

    for start in range(0, total, _BATCH_SIZE):
        if cancel_event is not None and cancel_event.is_set():
            raise CancelledJob()

        batch = flat[start: start + _BATCH_SIZE]

        for block in batch:
            if cancel_event is not None and cancel_event.is_set():
                raise CancelledJob()

            text = block["source"]

            def _call(t: str = text) -> object:
                return client.messages.create(
                    model=model,
                    max_tokens=min(2048, max(256, len(t) * 4)),
                    system=[
                        {
                            "type": "text",
                            "text": system_prompt,
                            "cache_control": {"type": "ephemeral"},
                        }
                    ],
                    messages=[{"role": "user", "content": f"Translate:\n\n{t}"}],
                )

            try:
                response = _call_with_retry(_call, api_key)
                block["target"] = response.content[0].text.strip()
            except Exception as exc:  # noqa: BLE001
                raise PartialTranslation(
                    f"Claude failed after {done}/{total} paragraphs: "
                    + _scrub(str(exc), api_key),
                    done,
                    total,
                ) from exc

            done += 1

        if on_progress:
            on_progress(done / total, f"Aligning paragraphs {done} of {total}…")

    return pages
