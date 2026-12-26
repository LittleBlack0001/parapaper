"""Word lookup: a failure names its reason, and boxes match the page as shown."""

import deepl
import fitz
import pytest
from fastapi.testclient import TestClient

from app import config, main, reader
from app.jobs import Job


@pytest.fixture
def ask(monkeypatch, tmp_path):
    job = Job(id="wordtest", filename="p.pdf", source="en", target="zh-hant")
    monkeypatch.setattr(main.store, "get", lambda job_id: job)
    monkeypatch.setattr(reader, "_WORD_CACHE_PATH", tmp_path / "words.json")
    monkeypatch.setattr(reader, "_word_cache", None)
    monkeypatch.setattr(config.settings, "deepl_api_key", "test-key")

    def post():
        return TestClient(main.app).post(
            "/api/jobs/wordtest/word", json={"word": "biomarkers", "context": "a"}
        )

    return post


@pytest.mark.parametrize(
    "error, code",
    [
        (deepl.AuthorizationException("Authorization failure, check auth_key"), "deepl_key_rejected"),
        (deepl.QuotaExceededException("Quota for this billing period has been exceeded"), "deepl_quota"),
        (deepl.TooManyRequestsException("Too many requests"), None),
    ],
)
def test_a_failed_lookup_names_its_reason(ask, monkeypatch, error, code):
    def fail(*args, **kwargs):
        raise error

    monkeypatch.setattr(deepl.Translator, "translate_text", fail)
    res = ask()
    assert res.status_code == 502
    assert res.json()["code"] == code


def test_a_missing_key_names_its_reason(ask, monkeypatch):
    monkeypatch.setattr(config.settings, "deepl_api_key", "")
    assert ask().json()["code"] == "deepl_key_missing"


@pytest.mark.parametrize("rotation", [0, 90, 180, 270])
def test_boxes_match_the_page_as_displayed(tmp_path, rotation):
    # Draw the page the way the browser does and look for ink under each box.
    doc = fitz.open()
    page = doc.new_page(width=600, height=400)
    page.insert_text((60, 80), "Biomarkers help doctors find a disease early in most patients.")
    page.set_rotation(rotation)
    path = tmp_path / "p.pdf"
    doc.save(path)

    block = reader.extract_blocks(path)[0]["blocks"][0]
    shown = fitz.open(path)[0]
    for box in [block["bbox"], block["words"][0]["b"]]:
        assert fitz.Rect(box) in shown.rect + (-1, -1, 1, 1)
        clip = shown.get_pixmap(clip=fitz.Rect(box))
        assert min(clip.samples) < 128, "no text under the box"
