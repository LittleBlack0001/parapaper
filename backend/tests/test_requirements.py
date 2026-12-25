"""requirements.txt has to install on a Windows whose code page is not UTF-8."""

from pathlib import Path


def test_requirements_is_ascii():
    # Older pips decode this file with the locale code page. An em dash in a
    # comment was enough to abort the install on a Traditional Chinese Windows.
    raw = (Path(__file__).resolve().parents[1] / "requirements.txt").read_bytes()
    bad = [n for n, line in enumerate(raw.splitlines(), 1) if not line.isascii()]
    assert not bad, f"non-ASCII characters on line(s) {bad}"


def test_installed_deepl_still_has_translator():
    # pdf2zh builds one too, so this cannot be avoided by changing our own code.
    import deepl

    assert hasattr(deepl, "Translator"), "deepl 2.x removed Translator; see requirements.txt"
