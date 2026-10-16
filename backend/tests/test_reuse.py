"""Reusing an earlier translation must respect the engine that produced it.

Before engines were selectable, "same file, same languages" meant "same
result", and a re-upload reused the stored translation for free. With DeepL
and Claude both available that is no longer true: re-uploading a paper with
Claude selected used to hand back the DeepL translation, silently.
"""

from app.jobs import JobStore


def _done(store: JobStore, *, sha: str, source: str, target: str, engine: str):
    job = store.create(filename="paper.pdf")
    store.update(
        job.id, sha256=sha, source=source, target=target, engine=engine,
        status="done", reader_pages=[],
    )
    return job


def test_same_engine_reuses(tmp_path):
    store = JobStore(tmp_path)
    first = _done(store, sha="abc", source="en", target="zh-hant", engine="deepl")
    assert store.find_reusable("abc", "en", "zh-hant", "deepl").id == first.id


def test_other_engine_does_not_reuse(tmp_path):
    store = JobStore(tmp_path)
    _done(store, sha="abc", source="en", target="zh-hant", engine="deepl")
    assert store.find_reusable("abc", "en", "zh-hant", "claude") is None


def test_untranslated_paper_ignores_engine(tmp_path):
    # Same language in and out runs no engine, so either choice can share it.
    store = JobStore(tmp_path)
    first = _done(store, sha="abc", source="en", target="en", engine="deepl")
    assert store.find_reusable("abc", "en", "en", "claude").id == first.id


def test_engine_survives_a_restart(tmp_path):
    store = JobStore(tmp_path)
    job = _done(store, sha="abc", source="en", target="zh-hant", engine="claude")
    meta = store.get(job.id)._meta()
    assert meta["engine"] == "claude"
