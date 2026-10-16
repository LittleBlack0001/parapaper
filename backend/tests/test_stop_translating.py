"""pdf2zh must stop on a failure no retry can fix, and on Cancel.

pdf2zh wraps each paragraph in tenacity's @retry(wait=wait_fixed(1)) with no
stop condition. With a fake Claude key the job retried every paragraph once a
second for ever, never failed, and ignored Cancel. These tests run the guard
under that same decorator (minus the wait) to prove it now gets out.
"""

import threading
from asyncio import CancelledError

import anthropic
import httpx
import pytest
from tenacity import retry, stop_after_attempt, wait_fixed

from app.claude_translator import StopTranslating, _guard_translator

FAKE_KEY = "sk-ant-api03-fake"


def _auth_error() -> anthropic.AuthenticationError:
    request = httpx.Request("POST", "https://api.anthropic.com/v1/messages")
    response = httpx.Response(401, request=request)
    return anthropic.AuthenticationError(
        "Error code: 401 - invalid x-api-key", response=response, body=None
    )


class _Translator:
    """Stands in for a pdf2zh translator; counts how often it is called."""

    def __init__(self, error: BaseException | None = None) -> None:
        self.error = error
        self.calls = 0

    def translate(self, text: str, ignore_cache: bool = False) -> str:
        self.calls += 1
        if self.error is not None:
            # As our Claude translator does: scrubbed RuntimeError, real cause.
            raise RuntimeError(str(self.error)) from self.error
        return text.upper()


def _pdf2zh_worker(translator):
    # pdf2zh's worker, with no wait and a safety stop so a regression fails
    # the test instead of hanging it.
    @retry(wait=wait_fixed(0), stop=stop_after_attempt(50))
    def worker(s: str) -> str:
        return translator.translate(s)

    return worker


def test_rejected_key_stops_instead_of_retrying():
    t = _Translator(_auth_error())
    _guard_translator(t, None)
    with pytest.raises(StopTranslating):
        _pdf2zh_worker(t)("Hello")
    assert t.calls == 1


def test_later_paragraphs_fail_without_another_request():
    t = _Translator(_auth_error())
    _guard_translator(t, None)
    worker = _pdf2zh_worker(t)
    for text in ("one", "two", "three"):
        with pytest.raises(StopTranslating):
            worker(text)
    assert t.calls == 1


def test_stop_message_carries_no_key():
    t = _Translator(_auth_error())
    _guard_translator(t, None)
    with pytest.raises(StopTranslating) as info:
        t.translate("Hello")
    assert FAKE_KEY not in str(info.value)
    assert "401" in str(info.value)


def test_transient_failures_are_still_retried():
    class Flaky(_Translator):
        def translate(self, text, ignore_cache=False):
            self.calls += 1
            if self.calls < 3:
                raise RuntimeError("connection reset")
            return "ok"

    t = Flaky()
    _guard_translator(t, None)
    assert _pdf2zh_worker(t)("Hello") == "ok"
    assert t.calls == 3


def test_cancel_stops_the_retry_loop():
    cancel = threading.Event()
    t = _Translator(RuntimeError("network down"))
    _guard_translator(t, cancel)
    cancel.set()
    with pytest.raises(CancelledError):
        _pdf2zh_worker(t)("Hello")
    assert t.calls == 0


def test_successful_translation_passes_through():
    t = _Translator()
    _guard_translator(t, threading.Event())
    assert _pdf2zh_worker(t)("hello") == "HELLO"
