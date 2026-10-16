"""The language menu — the single source of truth for both ends.

DeepL's own codes are full of traps that would be easy to get wrong twice if
the frontend kept its own copy of this table:

  * `EN` is a valid *source* but NOT a valid *target* — it must be EN-GB/EN-US.
  * `PT` likewise: target must be PT-BR or PT-PT.
  * `ZH` as a *target* means SIMPLIFIED Chinese. Traditional is ZH-HANT.
  * `ZH` is the only Chinese *source* code — it does not distinguish script.

So each menu entry carries its own source and target code, and the frontend
just renders `id` + `label`.

The list is deliberately short: these are the languages whose round-trip on
terminology-heavy academic prose was verified, and all are left-to-right, which
pdf2zh's layout rebuilding can actually handle.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Optional


@dataclass(frozen=True)
class Language:
    id: str
    label: str
    #: DeepL code to use when this is the ORIGINAL language.
    source: str
    #: DeepL code to use when this is the TRANSLATION language.
    target: str


# Each label is the language's own name for itself (its endonym), never a gloss
# in someone else's language. The interface is localised now, so a German
# reader would otherwise be shown "Deutsch 德文" — a Chinese annotation that
# means nothing to them. Endonyms are also what every language menu the user
# has ever seen does, and they stay correct whatever the UI language is.
# 繁體中文 / 简体中文 need no change: those already are Chinese's own names.
LANGUAGES: tuple[Language, ...] = (
    Language("en", "English", "EN", "EN-US"),
    Language("zh-hant", "繁體中文", "ZH", "ZH-HANT"),
    Language("zh-hans", "简体中文", "ZH", "ZH-HANS"),
    Language("ja", "日本語", "JA", "JA"),
    Language("ko", "한국어", "KO", "KO"),
    Language("de", "Deutsch", "DE", "DE"),
    Language("fr", "Français", "FR", "FR"),
    Language("es", "Español", "ES", "ES"),
    Language("it", "Italiano", "IT", "IT"),
    Language("pt-br", "Português (Brasil)", "PT", "PT-BR"),
    Language("nl", "Nederlands", "NL", "NL"),
    Language("pl", "Polski", "PL", "PL"),
    Language("ru", "Русский", "RU", "RU"),
    Language("tr", "Türkçe", "TR", "TR"),
    Language("vi", "Tiếng Việt", "VI", "VI"),
    Language("id", "Bahasa Indonesia", "ID", "ID"),
)

_BY_ID = {lang.id: lang for lang in LANGUAGES}

# Older .env files (and the Phase 1 default) used DeepL-ish codes rather than
# menu ids. Keep them working rather than silently falling back to English.
_ALIASES = {
    "zh-tw": "zh-hant",
    "zh_hant": "zh-hant",
    "zh-cn": "zh-hans",
    "zh_hans": "zh-hans",
    "zh": "zh-hant",
    "en-us": "en",
    "en-gb": "en",
    "pt": "pt-br",
    "auto": "en",
}


def resolve(value: str, fallback: str) -> Language:
    """Look up a menu id, tolerating legacy codes and casing."""
    key = (value or "").strip().lower()
    key = _ALIASES.get(key, key)
    return _BY_ID.get(key) or _BY_ID[fallback]


def get(lang_id: str) -> Optional[Language]:
    return _BY_ID.get((lang_id or "").strip().lower())


def from_deepl_source(code: str) -> Optional[Language]:
    """Map a DeepL `detected_source_lang` back onto a menu entry.

    DeepL reports Chinese only as `ZH` — it does not say which script — so this
    answers Traditional, matching the app's default. That makes detection good
    enough to catch "this document is Chinese, not English" without pretending
    to know more than DeepL told us.
    """
    key = (code or "").strip().lower()
    if not key:
        return None
    if key == "zh":
        return _BY_ID["zh-hant"]
    if key == "pt":
        return _BY_ID["pt-br"]
    if key.startswith("en"):
        return _BY_ID["en"]
    return _BY_ID.get(key) or _BY_ID.get(key.split("-")[0])


def to_dict(lang: Language) -> dict:
    # Deliberately does not expose the DeepL codes: the client never needs
    # them, and not sending them keeps this table the only place they live.
    return {"id": lang.id, "label": lang.label}
