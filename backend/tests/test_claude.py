"""Tests for the Claude translation backend.

All tests are fully mocked — no real Anthropic API calls are made.
"""

from __future__ import annotations

import json
import threading
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

import pytest

from app.claude_translator import (
    ClaudeTranslatorForPdf2zh,
    _EXPECTED_PARAMS,
    _build_system_prompt,
    _call_with_retry,
    _scrub,
    _term_cache,
    _term_lock,
    extract_terminology_and_summary,
    patch_pdf2zh,
    translate_blocks_claude,
)
from app.jobs import CancelledJob, PartialTranslation


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def _mock_response(text: str) -> MagicMock:
    """Fake anthropic.Message with a single text content block."""
    msg = MagicMock()
    msg.content = [SimpleNamespace(text=text)]
    return msg


def _make_pages(sources: list[str]) -> list[dict]:
    """Build a minimal pages structure for translate_blocks_claude."""
    return [
        {
            "blocks": [
                {
                    "id": f"b{i}",
                    "page": 0,
                    "bbox": [0, 0, 100, 20],
                    "source": s,
                    "target": "",
                    "words": [],
                }
                for i, s in enumerate(sources)
            ]
        }
    ]


# ---------------------------------------------------------------------------
# 1. Signature compatibility check
# ---------------------------------------------------------------------------

def test_converter_signature_matches():
    """patch_pdf2zh's _EXPECTED_PARAMS must exactly match the installed pdf2zh."""
    import inspect
    import pdf2zh.converter as _conv

    params = list(inspect.signature(_conv.TranslateConverter.__init__).parameters.keys())
    # params[0] is 'self'; _EXPECTED_PARAMS starts at params[1]
    for i, expected in enumerate(_EXPECTED_PARAMS, start=1):
        assert params[i] == expected, (
            f"pdf2zh signature changed — param[{i}] is {params[i]!r}, "
            f"expected {expected!r}. Update _EXPECTED_PARAMS."
        )


# ---------------------------------------------------------------------------
# 2. patch_pdf2zh is idempotent
# ---------------------------------------------------------------------------

def test_patch_idempotent():
    import pdf2zh.converter as _conv

    patch_pdf2zh()
    first = _conv.TranslateConverter.__init__
    patch_pdf2zh()
    second = _conv.TranslateConverter.__init__
    assert first is second, "patch_pdf2zh replaced __init__ on second call"


# ---------------------------------------------------------------------------
# 3. Terminology cache — same key returns cached result without API call
# ---------------------------------------------------------------------------

def test_terminology_cache_hit():
    cache_key = "abc123:en:zh"
    expected = ({"neural network": "神經網路"}, "A paper about deep learning.")
    with _term_lock:
        _term_cache[cache_key] = expected

    with patch("anthropic.Anthropic") as MockClient:
        result = extract_terminology_and_summary(
            full_text="some text",
            file_sha256="abc123",
            source="en",
            target="zh",
            api_key="sk-ant-test",
            model="claude-haiku-5-5",
        )
    MockClient.assert_not_called()
    assert result == expected


# ---------------------------------------------------------------------------
# 4. Terminology extraction — bad JSON returns empty dicts gracefully
# ---------------------------------------------------------------------------

def test_terminology_bad_json_returns_empty():
    cache_key = "badjson:en:zh"
    with _term_lock:
        _term_cache.pop(cache_key, None)

    bad_response = _mock_response("this is not JSON at all")

    with patch("anthropic.Anthropic") as MockClient:
        MockClient.return_value.messages.create.return_value = bad_response
        terms, summary = extract_terminology_and_summary(
            full_text="x",
            file_sha256="badjson",
            source="en",
            target="zh",
            api_key="sk-ant-test",
            model="claude-haiku-5-5",
        )
    assert terms == {}
    assert summary == ""


# ---------------------------------------------------------------------------
# 5. Placeholder preservation — {{v0}}, {{v1}}, … survive translation
# ---------------------------------------------------------------------------

def test_placeholder_preservation():
    """Formula placeholders must pass through the translator unchanged."""
    source = "The equation {{v0}} describes {{v1}} in detail."
    # A well-behaved model echos them back; our system prompt demands it.
    # Here we simulate the model echoing them correctly.
    expected_translation = "方程式 {{v0}} 詳細描述了 {{v1}}。"

    translator = ClaudeTranslatorForPdf2zh.__new__(ClaudeTranslatorForPdf2zh)
    translator.lang_in = "en"
    translator.lang_out = "zh"
    translator.model = "claude-haiku-5-5"
    translator._api_key = "sk-ant-test"
    translator._cache = {}
    translator._ignore_cache = False
    translator._system_prompt = _build_system_prompt("en", "zh", {}, "")
    translator._client = MagicMock()
    translator._client.messages.create.return_value = _mock_response(expected_translation)

    result = translator.translate(source)
    assert "{{v0}}" in result
    assert "{{v1}}" in result


# ---------------------------------------------------------------------------
# 6. translate_blocks_claude — makes one API call per block
# ---------------------------------------------------------------------------

def test_translate_blocks_call_count():
    sources = ["Hello", "World", "Test"]
    pages = _make_pages(sources)

    responses = [_mock_response(f"翻譯{i}") for i in range(len(sources))]
    call_idx = 0

    def fake_create(**kwargs):
        nonlocal call_idx
        r = responses[call_idx]
        call_idx += 1
        return r

    with patch("anthropic.Anthropic") as MockClient:
        MockClient.return_value.messages.create.side_effect = fake_create
        result = translate_blocks_claude(
            pages, "en", "zh", "sk-ant-test", "claude-haiku-5-5", {}, ""
        )

    all_blocks = [b for page in result for b in page["blocks"]]
    assert len(all_blocks) == 3
    assert all(b["target"].startswith("翻譯") for b in all_blocks)
    assert call_idx == 3


# ---------------------------------------------------------------------------
# 7. translate_blocks_claude — cancel_event stops the loop
# ---------------------------------------------------------------------------

def test_translate_blocks_cancel():
    cancel = threading.Event()
    cancel.set()

    pages = _make_pages(["Hello", "World"])

    with patch("anthropic.Anthropic") as MockClient:
        with pytest.raises(CancelledJob):
            translate_blocks_claude(
                pages, "en", "zh", "sk-ant-test", "claude-haiku-5-5", {}, "",
                cancel_event=cancel,
            )
    MockClient.return_value.messages.create.assert_not_called()


# ---------------------------------------------------------------------------
# 8. translate_blocks_claude — raises PartialTranslation on mid-run failure
# ---------------------------------------------------------------------------

def test_translate_blocks_partial_on_error():
    pages = _make_pages(["A", "B", "C"])
    call_count = 0

    def fake_create(**kwargs):
        nonlocal call_count
        call_count += 1
        if call_count == 2:
            raise RuntimeError("API exploded")
        return _mock_response(f"ok{call_count}")

    with patch("anthropic.Anthropic") as MockClient:
        MockClient.return_value.messages.create.side_effect = fake_create
        with pytest.raises(PartialTranslation) as exc_info:
            translate_blocks_claude(
                pages, "en", "zh", "sk-ant-test", "claude-haiku-5-5", {}, ""
            )

    assert exc_info.value.done == 1
    assert exc_info.value.total == 3


# ---------------------------------------------------------------------------
# 9. _scrub — API key is removed from error messages
# ---------------------------------------------------------------------------

def test_scrub_removes_key():
    key = "sk-ant-api03-supersecret"
    msg = f"Request failed: {key} is invalid"
    scrubbed = _scrub(msg, key)
    assert key not in scrubbed
    assert "[REDACTED]" in scrubbed


def test_scrub_no_key():
    msg = "Some innocent message"
    assert _scrub(msg, None) == msg
    assert _scrub(msg, "") == msg


# ---------------------------------------------------------------------------
# 10. Placeholder format — {{v*}} pattern matches pdf2zh expectations
# ---------------------------------------------------------------------------

def test_placeholder_format():
    translator = ClaudeTranslatorForPdf2zh.__new__(ClaudeTranslatorForPdf2zh)
    assert translator.get_formular_placeholder(0) == "{{v0}}"
    assert translator.get_formular_placeholder(3) == "{{v3}}"
    assert translator.get_rich_text_left_placeholder(0) == "{{v0}}"
    assert translator.get_rich_text_right_placeholder(0) == "{{v1}}"
    assert translator.get_rich_text_right_placeholder(2) == "{{v3}}"
