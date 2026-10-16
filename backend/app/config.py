"""Settings loaded from backend/.env.

Secrets live only here and in the process environment — they are never sent to
the browser. /api/health reports whether a key is present, never its value.
"""

from __future__ import annotations

import logging
import os
from dataclasses import dataclass
from pathlib import Path

from dotenv import load_dotenv

log = logging.getLogger(__name__)

BACKEND_DIR = Path(__file__).resolve().parent.parent

load_dotenv(BACKEND_DIR / ".env")

# Overridable so a container can mount it as a volume — translated papers must
# outlive the image they were made in.
STORAGE_DIR = Path(os.getenv("STORAGE_DIR", BACKEND_DIR / "storage"))

#: When set, the built frontend is served from here by the same process, so a
#: container needs one port and no reverse proxy.
STATIC_DIR = Path(os.getenv("STATIC_DIR")) if os.getenv("STATIC_DIR") else None


def _in_container() -> bool:
    """True when running inside a container.

    Two things behave differently there and both mislead the user if we guess
    wrong: this process cannot see the host's LAN address, and requests from
    the host arrive from the bridge gateway rather than loopback.
    """
    if Path("/.dockerenv").exists():
        return True
    try:
        return "docker" in Path("/proc/1/cgroup").read_text() or Path("/run/.containerenv").exists()
    except OSError:
        return False


IN_CONTAINER = _in_container()



# Deliberately not frozen: the key can be set from the first-run screen, and
# other modules hold a reference to this one instance (`from .config import
# settings`). Mutating in place means they all see the new value; rebinding the
# module attribute would leave them on the stale object.
@dataclass
class Settings:
    deepl_api_key: str
    anthropic_api_key: str
    claude_model: str
    engine: str
    #: Default menu ids (see app/languages.py), not DeepL codes. Legacy values
    #: like TARGET=zh-TW are still accepted and mapped on resolve().
    target: str
    source: str
    cors_origins: list[str]
    max_upload_mb: int
    threads: int

    @property
    def deepl_configured(self) -> bool:
        return bool(self.deepl_api_key.strip())

    @property
    def anthropic_configured(self) -> bool:
        return bool(self.anthropic_api_key.strip())


def _int_env(name: str, default: int) -> int:
    try:
        return int(os.getenv(name, "") or default)
    except ValueError:
        return default


def load_settings() -> Settings:
    origins = os.getenv("CORS_ORIGINS", "http://localhost:5173")
    return Settings(
        deepl_api_key=os.getenv("DEEPL_API_KEY", "").strip(),
        anthropic_api_key=os.getenv("ANTHROPIC_API_KEY", "").strip(),
        claude_model=os.getenv("CLAUDE_MODEL", "claude-haiku-5-5").strip() or "claude-haiku-5-5",
        engine=os.getenv("ENGINE", "deepl").strip().lower(),
        target=os.getenv("TARGET", "zh-TW").strip(),
        source=os.getenv("SOURCE", "en").strip(),
        cors_origins=[o.strip() for o in origins.split(",") if o.strip()],
        max_upload_mb=_int_env("MAX_UPLOAD_MB", 50),
        threads=_int_env("PDF2ZH_THREADS", 4),
    )


settings = load_settings()

ENV_PATH = BACKEND_DIR / ".env"


def save_deepl_key(key: str) -> None:
    """Persist a DeepL key to backend/.env and apply it immediately.

    Rewrites only the DEEPL_API_KEY line so anything else in the file — other
    settings, comments — survives untouched. The file is written with 0600
    where the platform supports it, because it now holds a credential.
    """
    key = key.strip()
    lines: list[str] = []
    if ENV_PATH.exists():
        lines = ENV_PATH.read_text(encoding="utf-8").splitlines()

    replaced = False
    for i, line in enumerate(lines):
        if line.lstrip().startswith("DEEPL_API_KEY="):
            lines[i] = f"DEEPL_API_KEY={key}"
            replaced = True
            break
    if not replaced:
        lines.append(f"DEEPL_API_KEY={key}")

    ENV_PATH.parent.mkdir(parents=True, exist_ok=True)
    ENV_PATH.write_text("\n".join(lines) + "\n", encoding="utf-8")
    try:
        os.chmod(ENV_PATH, 0o600)
    except OSError:
        # Windows and some filesystems ignore this; not worth failing over.
        pass

    # Update the live settings and the process environment together, so a
    # restart is not needed to start translating.
    os.environ["DEEPL_API_KEY"] = key
    settings.deepl_api_key = key
