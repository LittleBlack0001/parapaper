"""Data for the interactive bilingual reader (Phase 4).

This is a second, parallel pipeline to pdf2zh. pdf2zh takes a PDF in and gives a
flattened PDF out — the correspondence between an English paragraph and its
Chinese counterpart is discarded along the way, which is exactly the thing the
linked-highlight reader needs. So here we do it ourselves:

    PyMuPDF  -> paragraph text + bounding boxes from the ORIGINAL PDF
    DeepL    -> translate each paragraph, keeping the paragraph -> translation link
    frontend -> pdf.js renders the original; overlays map clicks back to blocks

Granularity is the paragraph, not the sentence. DeepL routinely merges or splits
sentences, so sentence-level alignment cannot be derived reliably from its
output. Paragraph alignment is exact, because we translate one paragraph per
request slot and get one result back.
"""

from __future__ import annotations

import hashlib
import json
import logging
import os
import threading
import time
from pathlib import Path
from typing import Callable, Optional

import deepl
import fitz

from . import languages
from .claude_translator import extract_terminology_and_summary, translate_blocks_claude
from .config import STORAGE_DIR, settings
from .jobs import CancelledJob, CodedError, PartialTranslation
from .translate import deepl_lang

log = logging.getLogger(__name__)

# DeepL accepts many texts per call; batching keeps a long paper down to a
# handful of round trips instead of one per paragraph.
_BATCH_SIZE = 40

# Blocks shorter than this are page furniture (page numbers, footer marks)
# more often than prose, and translating them wastes characters.
_MIN_CHARS = 3

# Rate-limit retry policy: 2s, 4s, 8s, 16s, 32s.
_MAX_RETRIES = 5
_RETRY_BASE_SECONDS = 2.0

# Enough text to identify a language, small enough to be free in practice.
_DETECT_CHARS = 250

# The word cache is append-only by nature, so it needs a ceiling or it grows
# without bound. Oldest entries are dropped first.
_WORD_CACHE_MAX = 5000


def _clean(text: str) -> str:
    """Collapse PDF line breaks into a single paragraph string.

    PDF text carries hard line breaks from typesetting; without this DeepL
    would see ragged half-lines instead of sentences.
    """
    return " ".join(text.split())


def _as_shown(page, box: tuple[float, float, float, float]) -> list[float]:
    """A box in the page as displayed, which is what pdf.js draws.

    Text positions ignore the page's rotation, so on a landscape page stored
    sideways they would mark the wrong place.
    """
    return [round(v, 2) for v in fitz.Rect(box) * page.rotation_matrix]


def _words_in(page, bbox: tuple[float, float, float, float]) -> list[dict]:
    """Per-word boxes inside a block, for hover-to-gloss on the left pane.

    PyMuPDF's "words" output is (x0, y0, x1, y1, word, block, line, word_no).
    Words are matched to their block by containment of their centre point, which
    is robust to the block rect being a hair tighter than the word rects.
    """
    x0, y0, x1, y1 = bbox
    out: list[dict] = []
    for w in page.get_text("words"):
        wx0, wy0, wx1, wy1, text = w[0], w[1], w[2], w[3], w[4]
        cx, cy = (wx0 + wx1) / 2, (wy0 + wy1) / 2
        if not (x0 <= cx <= x1 and y0 <= cy <= y1):
            continue
        # Keep the raw token for display but strip punctuation for lookup.
        clean = text.strip().strip(".,;:()[]{}\"'“”‘’!?")
        if not clean or not any(c.isalpha() for c in clean):
            continue
        out.append(
            {
                "t": clean,
                "b": _as_shown(page, (wx0, wy0, wx1, wy1)),
            }
        )
    return out


def extract_blocks(pdf_path: Path) -> list[dict]:
    """Return per-page geometry and text blocks from the original PDF."""
    doc = fitz.open(pdf_path)
    pages: list[dict] = []

    try:
        for page_index, page in enumerate(doc):
            # Use the rotated rect so coordinates match what pdf.js renders.
            rect = page.rect
            blocks: list[dict] = []

            for b in page.get_text("blocks"):
                x0, y0, x1, y1, text, _no, block_type = b[:7]
                if block_type != 0:  # 1 == image block
                    continue
                cleaned = _clean(text)
                if len(cleaned) < _MIN_CHARS:
                    continue
                # Needs at least one letter — skips pure page numbers/rules.
                if not any(ch.isalpha() for ch in cleaned):
                    continue

                blocks.append(
                    {
                        "id": f"p{page_index}b{len(blocks)}",
                        "page": page_index,
                        "bbox": _as_shown(page, (x0, y0, x1, y1)),
                        "source": cleaned,
                        "target": "",
                        "words": _words_in(page, (x0, y0, x1, y1)),
                    }
                )

            pages.append(
                {
                    "index": page_index,
                    "width": round(rect.width, 2),
                    "height": round(rect.height, 2),
                    "blocks": blocks,
                }
            )
    finally:
        doc.close()

    return pages


def _translate_batch(client, texts: list[str], source: str, target: str) -> list:
    """One DeepL call, retrying the rate limit with exponential backoff.

    The free tier rate-limits readily — it fired twice during a single testing
    session — and without this a blip part-way through a long paper threw away
    every character already paid for.
    """
    delay = _RETRY_BASE_SECONDS
    last: Optional[Exception] = None
    for attempt in range(_MAX_RETRIES):
        try:
            return client.translate_text(texts, source_lang=source, target_lang=target)
        except deepl.exceptions.TooManyRequestsException as exc:
            last = exc
            log.warning(
                "DeepL rate limit, retrying in %.0fs (attempt %d/%d)",
                delay,
                attempt + 1,
                _MAX_RETRIES,
            )
            time.sleep(delay)
            delay *= 2
        except deepl.exceptions.ConnectionException as exc:
            # Transient network trouble deserves the same treatment.
            last = exc
            log.warning("DeepL connection problem, retrying in %.0fs", delay)
            time.sleep(delay)
            delay *= 2
    raise RuntimeError(f"DeepL kept refusing the request: {last}")


def translate_blocks(
    pages: list[dict],
    source: str,
    target: str,
    on_progress: Optional[Callable[[float, str], None]] = None,
    cancel_event=None,
) -> list[dict]:
    """Fill in each block's `target` via DeepL, in batches."""
    if not settings.deepl_configured:
        raise RuntimeError("No DeepL API key configured.")

    flat = [b for page in pages for b in page["blocks"]]
    if not flat:
        return pages

    client = deepl.Translator(settings.deepl_api_key)

    done = 0
    for start in range(0, len(flat), _BATCH_SIZE):
        # Checked between batches so cancelling stops the spending promptly
        # rather than only after the whole document is done.
        if cancel_event is not None and cancel_event.is_set():
            raise CancelledJob()

        batch = flat[start : start + _BATCH_SIZE]
        try:
            results = _translate_batch(
                client, [b["source"] for b in batch], source, target
            )
        except Exception as exc:  # noqa: BLE001 - surfaced to the client
            log.exception("DeepL batch failed after %d/%d paragraphs", done, len(flat))
            # Everything up to here has already been paid for. Report how far
            # it got so the caller can decide whether the partial result is
            # worth keeping instead of silently binning it.
            raise PartialTranslation(str(exc), done, len(flat)) from exc

        # translate_text returns results in the order given, so zip is a safe
        # pairing — this is what preserves the paragraph mapping.
        for block, result in zip(batch, results):
            block["target"] = result.text

        done += len(batch)
        if on_progress:
            on_progress(done / len(flat), f"Aligning paragraphs {done} of {len(flat)}…")

    return pages


def build_reader_data(
    pdf_path: Path,
    source: str,
    target: str,
    on_progress: Optional[Callable[[float, str], None]] = None,
    cancel_event=None,
    engine: Optional[str] = None,
    anthropic_api_key: Optional[str] = None,
    file_sha256: str = "",
) -> tuple[list[dict], Optional[str]]:
    """Returns (pages, warning). A warning means the result is incomplete."""
    effective_engine = (engine or settings.engine or "deepl").strip().lower()

    if on_progress:
        on_progress(0.0, "Extracting paragraphs…")
    pages = extract_blocks(pdf_path)

    if effective_engine == "claude":
        model = os.getenv("CLAUDE_MODEL", "claude-haiku-5-5") or "claude-haiku-5-5"
        # Reuse terminology already extracted during the pdf2zh pass (cached by sha256).
        terms, summary = extract_terminology_and_summary(
            "", file_sha256, source, target, anthropic_api_key or "", model
        )
        try:
            return (
                translate_blocks_claude(
                    pages, source, target,
                    anthropic_api_key or "",
                    model, terms, summary,
                    on_progress, cancel_event,
                ),
                None,
            )
        except PartialTranslation as exc:
            for page in pages:
                for block in page["blocks"]:
                    if not block["target"]:
                        block["target"] = block["source"]
            return pages, (
                f"Claude stopped after {exc.done} of {exc.total} paragraphs "
                f"({exc}). The rest is shown untranslated — retry to finish it."
            )

    # Default: DeepL
    try:
        return translate_blocks(pages, source, target, on_progress, cancel_event), None
    except PartialTranslation as exc:
        # Keep what was paid for. Untranslated blocks fall back to their source
        # text so the reader still lines up, and the user is told plainly.
        for page in pages:
            for block in page["blocks"]:
                if not block["target"]:
                    block["target"] = block["source"]
        return pages, (
            f"DeepL stopped after {exc.done} of {exc.total} paragraphs "
            f"({exc}). The rest is shown untranslated — retry to finish it."
        )


def layout_only(
    pdf_path: Path,
    on_progress: Optional[Callable[[float, str], None]] = None,
) -> list[dict]:
    """Reader data with no translation at all — source and target are the same.

    Every paragraph's `target` is just its own text, so the reader still gets
    its blocks, geometry and linked panes without a single DeepL call.
    """
    if on_progress:
        on_progress(0.0, "Extracting paragraphs…")
    pages = extract_blocks(pdf_path)
    for page in pages:
        for block in page["blocks"]:
            block["target"] = block["source"]
    if on_progress:
        on_progress(1.0, "Done")
    return pages


def render_thumbnail(pdf_path: Path, out_path: Path, width: int = 400) -> Path:
    """Render page 1 to a PNG for the library card.

    Done here rather than in the browser: a grid of cards would otherwise mean
    parsing every PDF with pdf.js just to draw a postage stamp. Cached on disk,
    so it costs one render per paper, ever.
    """
    if out_path.exists():
        return out_path
    doc = fitz.open(pdf_path)
    try:
        page = doc[0]
        zoom = width / page.rect.width if page.rect.width else 1
        pix = page.get_pixmap(matrix=fitz.Matrix(zoom, zoom), alpha=False)
        out_path.parent.mkdir(parents=True, exist_ok=True)
        pix.save(out_path)
    finally:
        doc.close()
    return out_path


def burn_annotations(pdf_path: Path, strokes: list[dict], out_path: Path) -> Path:
    """Write a copy of the PDF with the freehand strokes drawn onto it.

    Strokes arrive in PDF points (the same space as the page), which is why the
    left pane stores them that way: no transform is needed here and marks land
    exactly where they were drawn regardless of the zoom used at the time.
    """
    doc = fitz.open(pdf_path)
    try:
        by_page: dict[int, list[dict]] = {}
        for s in strokes:
            by_page.setdefault(int(s.get("page", 0)), []).append(s)

        for page_index, page_strokes in by_page.items():
            if page_index < 0 or page_index >= doc.page_count:
                continue
            page = doc[page_index]
            for s in page_strokes:
                pts = s.get("points") or []
                if len(pts) < 2:
                    continue
                colour = _hex_to_rgb(s.get("color", "#000000"))
                width = float(s.get("width", 2))
                highlighter = s.get("tool") == "highlighter"

                annot = page.add_ink_annot([list(_pairs(pts))])
                annot.set_colors(stroke=colour)
                annot.set_border(width=width)
                if highlighter:
                    # Ink annots have no multiply blend; approximate the marker
                    # look with opacity so the text underneath stays readable.
                    annot.set_opacity(0.35)
                annot.update()

        out_path.parent.mkdir(parents=True, exist_ok=True)
        doc.save(out_path)
    finally:
        doc.close()
    return out_path


def _pairs(flat: list[float]):
    for i in range(0, len(flat) - 1, 2):
        yield (float(flat[i]), float(flat[i + 1]))


def _hex_to_rgb(value: str) -> tuple[float, float, float]:
    v = value.lstrip("#")
    if len(v) == 3:
        v = "".join(c * 2 for c in v)
    try:
        return tuple(int(v[i : i + 2], 16) / 255 for i in (0, 2, 4))  # type: ignore[return-value]
    except ValueError:
        return (0.0, 0.0, 0.0)


def detect_language(pdf_path: Path) -> Optional[str]:
    """DeepL's own guess at the document's language, as a menu id.

    Costs a couple of hundred characters against a paper that would cost tens
    of thousands, which buys the chance to catch "Chinese document, English →
    Chinese settings" *before* paying for a translation that does nothing.
    Returns None if it cannot tell.
    """
    if not settings.deepl_configured:
        return None

    doc = fitz.open(pdf_path)
    try:
        sample = ""
        # Skip the first page's masthead where possible: journal furniture is
        # often English even on a non-English paper.
        for page in doc:
            sample += " ".join(page.get_text().split())
            if len(sample) > _DETECT_CHARS:
                break
    finally:
        doc.close()

    sample = sample[:_DETECT_CHARS].strip()
    if len(sample) < 40:
        return None

    try:
        client = deepl.Translator(settings.deepl_api_key)
        # Any target will do; we only want the detected source back.
        result = client.translate_text(sample, target_lang="EN-US")
        detected = (result.detected_source_lang or "").lower()
    except Exception:  # noqa: BLE001 - detection is advisory, never fatal
        log.warning("Language detection failed", exc_info=True)
        return None

    lang = languages.from_deepl_source(detected)
    return lang.id if lang else None


# --- word gloss --------------------------------------------------------------
# Hovering is a high-frequency action, so every lookup is cached on disk and
# survives restarts. Papers reuse vocabulary heavily, so the hit rate is high
# and the DeepL cost stays near zero.
_WORD_CACHE_PATH = STORAGE_DIR / "word-cache.json"
#: Bumped when the key format changes, so stale entries are dropped rather
#: than lingering as permanent misses.
_CACHE_VERSION_KEY = "__version__"
_CACHE_VERSION = "2"
_word_cache: Optional[dict[str, str]] = None
_word_lock = threading.Lock()


def _load_word_cache() -> dict[str, str]:
    global _word_cache
    if _word_cache is None:
        try:
            loaded = json.loads(_WORD_CACHE_PATH.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            loaded = {}
        # Entries written before the key format was fixed are unreachable —
        # they were keyed on Python's per-process randomised hash() — so they
        # would sit here for ever, never hit, taking up the cache's budget.
        if loaded.get(_CACHE_VERSION_KEY) != _CACHE_VERSION:
            if loaded:
                log.info("Discarding %d stale word-cache entries.", len(loaded))
            loaded = {_CACHE_VERSION_KEY: _CACHE_VERSION}
        _word_cache = loaded
    return _word_cache


def _context_key(context: str) -> str:
    """Stable digest of a paragraph, for use in the cache key.

    Deliberately not the built-in hash(): Python randomises string hashing per
    process, so the same paragraph produced a different key after every
    restart. Every cached gloss became unreachable and was bought from DeepL
    again — a cache of 669 entries held only 259 distinct words, with common
    ones like "and" stored twenty times over.
    """
    return hashlib.sha1(context.encode("utf-8")).hexdigest()[:12]


def lookup_word(word: str, context: str, source: str, target: str) -> str:
    """Translate one word, disambiguated by the paragraph it sits in.

    The context is what makes this useful rather than a dictionary toy, and
    DeepL does not bill for context characters — only the word itself.
    """
    if not settings.deepl_configured:
        raise CodedError("deepl_key_missing", "No DeepL API key configured.")

    # Context is part of the key: the same word in a different paragraph can
    # legitimately gloss differently, which is the whole point.
    key = f"{word.lower()}␟{source}→{target}␟{_context_key(context)}"

    with _word_lock:
        cache = _load_word_cache()
        if key in cache:
            return cache[key]

    client = deepl.Translator(settings.deepl_api_key)
    result = client.translate_text(
        word,
        source_lang=source,
        target_lang=target,
        context=context or None,
    )
    text = result.text

    with _word_lock:
        cache = _load_word_cache()
        cache[key] = text
        # Python dicts keep insertion order, so the oldest keys are at the
        # front — drop from there once the cache outgrows its ceiling. The
        # version marker is the very first key, so it must be skipped or the
        # first eviction would silently invalidate the whole cache.
        while len(cache) > _WORD_CACHE_MAX:
            oldest = next(k for k in cache if k != _CACHE_VERSION_KEY)
            cache.pop(oldest)
        try:
            _WORD_CACHE_PATH.parent.mkdir(parents=True, exist_ok=True)
            tmp = _WORD_CACHE_PATH.with_suffix(".json.tmp")
            tmp.write_text(json.dumps(cache, ensure_ascii=False), encoding="utf-8")
            tmp.replace(_WORD_CACHE_PATH)
        except OSError:
            log.warning("Could not persist word cache", exc_info=True)

    return text
