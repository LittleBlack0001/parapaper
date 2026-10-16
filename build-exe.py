"""Builds paper.exe from launcher.py.

    python build-exe.py

Only the *launcher* is compiled, not the app. The result is a few megabytes
that sets up and starts the real thing, rather than a few hundred megabytes
trying to entomb Python, PyMuPDF and onnxruntime — which is both enormous and
fragile, because those carry native libraries that resist being frozen.

Requires PyInstaller. It is not in requirements.txt: only someone cutting a
release needs it, and users who run from source never do.

    pip install pyinstaller     (or: uv tool install pyinstaller)
"""

from __future__ import annotations

import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
ICON = ROOT / "frontend" / "public" / "icon.ico"
NAME = "paper"


def main() -> int:
    if not ICON.exists():
        print(f"Missing {ICON}. Run: python frontend/scripts/make-icons.py")
        return 1

    cmd = [
        sys.executable, "-m", "PyInstaller",
        "--onefile",
        # A console, on purpose: first run installs Python and builds the
        # interface, which takes minutes. A silent window would look hung, and
        # closing the console is also how you stop the server.
        "--console",
        f"--name={NAME}",
        f"--icon={ICON}",
        "--distpath", str(ROOT),
        "--workpath", str(ROOT / "build" / "work"),
        "--specpath", str(ROOT / "build"),
        # The launcher is stdlib-only; excluding these keeps the binary small
        # and stops PyInstaller dragging in anything it finds installed.
        "--exclude-module", "numpy",
        "--exclude-module", "PIL",
        "--exclude-module", "fitz",
        "--noconfirm",
        str(ROOT / "launcher.py"),
    ]

    print("Building...")
    if subprocess.run(cmd, cwd=ROOT).returncode != 0:
        return 1

    shutil.rmtree(ROOT / "build", ignore_errors=True)

    exe = ROOT / (f"{NAME}.exe" if sys.platform == "win32" else NAME)
    if not exe.exists():
        print("PyInstaller reported success but produced no binary.")
        return 1

    print()
    print(f"  {exe.name}  ({exe.stat().st_size / 1_000_000:.1f} MB)")
    print()
    print("  Note: PyInstaller binaries are a common antivirus false positive.")
    print("  Attach this to a GitHub Release rather than committing it; the")
    print("  .gitignore already keeps it out of the repository.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
