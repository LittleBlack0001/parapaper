"""Key problems carry a code, so the browser can say them in the reader's language.

The English text stays as `detail`/`error` for other clients and the log; the
code is what the frontend looks up. A key must never appear in either.
"""

import time

from fastapi.testclient import TestClient

from app import main
from app.jobs import CodedError, JobStore
from app.translate import _claude_friendly_error, _friendly_error

FAKE_KEY = "sk-ant-api03-fake-test-key"
PDF = ("paper.pdf", b"%PDF-1.4 not really a pdf", "application/pdf")


def _upload(**form):
    client = TestClient(main.app)
    return client.post("/api/translate", files={"file": PDF}, data=form)


def test_missing_deepl_key_is_coded(monkeypatch):
    monkeypatch.setattr(main.settings, "deepl_api_key", "")
    res = _upload(source="en", target="zh-hant", engine="deepl")
    assert res.status_code == 503
    assert res.json()["code"] == "deepl_key_missing"
    assert "DEEPL_API_KEY" in res.json()["detail"]


def test_missing_anthropic_key_is_coded(monkeypatch):
    monkeypatch.setattr(main.settings, "anthropic_api_key", "")
    res = _upload(source="en", target="zh-hant", engine="claude")
    assert res.status_code == 503
    assert res.json()["code"] == "anthropic_key_missing"


def test_rejected_claude_key_is_coded_and_scrubbed():
    exc = Exception(f"Error code: 401 - invalid x-api-key {FAKE_KEY}")
    err = _claude_friendly_error(exc, FAKE_KEY)
    assert isinstance(err, CodedError)
    assert err.code == "anthropic_key_rejected"
    assert FAKE_KEY not in str(err)


def test_rejected_deepl_key_is_coded():
    err = _friendly_error(Exception("Authorization failure, check auth_key (403)"))
    assert isinstance(err, CodedError)
    assert err.code == "deepl_key_rejected"


def test_other_failures_have_no_code():
    err = _claude_friendly_error(Exception("something else broke"), FAKE_KEY)
    assert getattr(err, "code", None) is None


def test_job_records_the_code(tmp_path):
    store = JobStore(tmp_path)
    job = store.create(filename="paper.pdf")

    def work(_job):
        raise CodedError("anthropic_key_rejected", "Claude rejected the API key.")

    store.submit(job, work)
    deadline = time.monotonic() + 5
    while store.get(job.id).status != "error" and time.monotonic() < deadline:
        time.sleep(0.02)

    data = store.get(job.id).to_dict()
    assert data["status"] == "error"
    assert data["errorCode"] == "anthropic_key_rejected"
    assert data["error"] == "Claude rejected the API key."
