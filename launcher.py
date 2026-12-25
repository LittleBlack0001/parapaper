"""Double-click launcher: set up if needed, pick a free port, open the browser.

Built into `paper.exe` by `build-exe.py`, but it runs the same as a plain
script — `python launcher.py` does exactly what the .exe does, which is what
makes the .exe auditable rather than a black box.

Deliberately stdlib-only. It has to run *before* the environment it installs
exists, so it cannot import anything from it.
"""

from __future__ import annotations

import http.client
import os
import socket
import ssl
import subprocess
import sys
import threading
import time
import urllib.request
import webbrowser
from pathlib import Path

#: Tried in order. 8000 first so the address stays familiar between runs;
#: the rest are fallbacks for when something else already holds it.
PORT_CANDIDATES = (8000, 8001, 8002, 8010, 8080, 8888)

#: The interface the server binds. Shared with the free-port check on purpose:
#: testing a different address than the server binds is what made an occupied
#: port look free.
SERVER_HOST = "127.0.0.1"

#: What uv is asked to fetch when no usable Python is already installed.
PYTHON_VERSION = "3.12"

#: pdf2zh 1.9.11 declares Requires-Python >=3.10,<3.13, so these are the only
#: ones it installs on — an existing 3.8 or 3.9 used to be picked and then fail
#: at `pip install`. Newest first, because a version still receiving security
#: fixes is the better default.
SUPPORTED_PYTHONS = ("3.12", "3.11", "3.10")

APP_NAME = "Parapaper"


def kill_with_parent(proc: subprocess.Popen) -> None:
    """Tie the server's lifetime to this process on Windows.

    Closing the console window does not reliably reach a grandchild, so the
    server would keep holding its port after the window was gone — leaving the
    next launch to fall back to another port for no visible reason. A job
    object with KILL_ON_JOB_CLOSE makes the kernel do the cleanup, even if this
    process is killed outright.

    Best effort: if any of it fails, the app still runs, it is just untidy on
    exit.
    """
    if sys.platform != "win32":
        return
    try:
        import ctypes
        from ctypes import wintypes

        k32 = ctypes.WinDLL("kernel32", use_last_error=True)
        job = k32.CreateJobObjectW(None, None)
        if not job:
            return

        # JOBOBJECT_EXTENDED_LIMIT_INFORMATION, only the field we need.
        class Info(ctypes.Structure):
            _fields_ = [("data", ctypes.c_byte * 144)]

        info = Info()
        JobObjectExtendedLimitInformation = 9
        JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE = 0x2000
        # LimitFlags sits at offset 16 of the basic limit struct.
        ctypes.memmove(
            ctypes.byref(info, 16),
            ctypes.byref(wintypes.DWORD(JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE)),
            4,
        )
        if not k32.SetInformationJobObject(
            job, JobObjectExtendedLimitInformation,
            ctypes.byref(info), ctypes.sizeof(info),
        ):
            return

        PROCESS_SET_QUOTA, PROCESS_TERMINATE = 0x0100, 0x0001
        handle = k32.OpenProcess(PROCESS_SET_QUOTA | PROCESS_TERMINATE, False, proc.pid)
        if handle:
            k32.AssignProcessToJobObject(job, handle)
            k32.CloseHandle(handle)
        # The job handle is intentionally left open: closing it kills the child,
        # which is exactly what should happen when this process goes away.
    except Exception:
        pass


def app_root() -> Path:
    """The repo directory, whether running as a script or as a frozen exe."""
    if getattr(sys, "frozen", False):
        # PyInstaller: sys.executable is paper.exe, which sits at the root.
        return Path(sys.executable).resolve().parent
    return Path(__file__).resolve().parent


def say(msg: str = "") -> None:
    print(msg, flush=True)


def fail(msg: str) -> int:
    say()
    say(f"  {msg}")
    say()
    # A window that vanishes takes the error with it.
    try:
        input("  Press Enter to close. ")
    except EOFError:
        pass
    return 1


def port_is_free(port: int) -> bool:
    """True when the server would actually be able to bind `port`.

    Tests SERVER_HOST, not localhost, and the difference is not academic:
    Windows lets you bind 127.0.0.1 while another process holds 0.0.0.0 on the
    same port. Checking localhost therefore reported "free" for a port uvicorn
    then failed to bind, and the app died at startup with a raw WinError 10048.

    SO_REUSEADDR is deliberately *not* set: the question is whether the port is
    genuinely available, and that option would let the bind succeed against a
    socket in TIME_WAIT that a server could not then use.
    """
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        try:
            s.bind((SERVER_HOST, port))
            return True
        except OSError:
            return False


def find_port() -> int:
    """A usable port: a familiar one if possible, otherwise whatever is free.

    Everyone's machine has something different already running — another dev
    server, a company agent, a previous copy of this app — so a hardcoded 8000
    fails for a fraction of people with a message they cannot act on.
    """
    for port in PORT_CANDIDATES:
        if port_is_free(port):
            return port
    # Nothing on the shortlist: let the OS hand out an ephemeral port.
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind((SERVER_HOST, 0))
        return s.getsockname()[1]


def run(
    cmd: list[str], cwd: Path | None = None, env: dict[str, str] | None = None
) -> bool:
    try:
        return subprocess.run(cmd, cwd=cwd, env=env, check=False).returncode == 0
    except OSError:
        return False


def have(program: str) -> bool:
    from shutil import which

    return which(program) is not None


def ensure_uv() -> str | None:
    """Path to uv, installing it into the user profile if it is missing."""
    from shutil import which

    found = which("uv")
    if found:
        return found

    say("  Installing uv (the Python installer) — no admin rights needed...")
    if sys.platform == "win32":
        ok = run([
            "powershell", "-NoProfile", "-ExecutionPolicy", "Bypass",
            "-Command", "irm https://astral.sh/uv/install.ps1 | iex",
        ])
    else:
        ok = run(["sh", "-c", "curl -LsSf https://astral.sh/uv/install.sh | sh"])
    if not ok:
        return None

    # The installer extends PATH for *new* shells, so look where it put it.
    local_bin = Path.home() / ".local" / "bin"
    os.environ["PATH"] = f"{local_bin}{os.pathsep}{os.environ.get('PATH', '')}"
    return which("uv")


def venv_python(root: Path) -> Path:
    venv = root / "backend" / ".venv"
    return venv / ("Scripts/python.exe" if sys.platform == "win32" else "bin/python")


def existing_python() -> str | None:
    """A Python already on this machine that pdf2zh can run on.

    Checked before downloading one. Most people already have a usable Python,
    and fetching a second copy is both wasteful and — as the "minor version
    link" failure this fallback exists for showed — one more thing that can
    break halfway and leave setup wedged.
    """
    from shutil import which

    candidates: list[str] = []
    for version in SUPPORTED_PYTHONS:
        if sys.platform == "win32":
            # The launcher itself is frozen, so `py` is the reliable way to
            # ask Windows what is registered.
            candidates.append(f"py -{version}")
            candidates.append(
                str(Path.home() / "AppData/Local/Programs/Python"
                    / f"Python{version.replace('.', '')}/python.exe")
            )
        else:
            candidates.append(f"python{version}")

    for candidate in candidates:
        parts = candidate.split()
        exe = which(parts[0]) if len(parts) > 1 else (
            candidate if Path(candidate).exists() else which(candidate)
        )
        if not exe:
            continue
        cmd = [exe, *parts[1:], "-c", "import sys; print('%d.%d' % sys.version_info[:2])"]
        try:
            out = subprocess.run(cmd, capture_output=True, text=True, timeout=15)
        except (OSError, subprocess.SubprocessError):
            continue
        if out.returncode == 0 and out.stdout.strip() in SUPPORTED_PYTHONS:
            return " ".join([exe, *parts[1:]])
    return None


def pip_ca_bundle(py: Path) -> str | None:
    """pip's own root certificates plus the ones Windows already trusts.

    Antivirus that inspects HTTPS (Kaspersky, for one) re-signs downloads with
    a root it installed in Windows. Browsers accept that; pip before 24.2 only
    looks at its built-in list, so every download fails with
    CERTIFICATE_VERIFY_FAILED. Verification stays on: this only makes pip trust
    what the machine's owner already does.

    Both lists, because Windows fetches public roots on demand and its store
    can lack one that pip needs. None means "leave pip as it is".
    """
    if sys.platform != "win32":
        return None
    try:
        builtin = subprocess.run(
            [str(py), "-c", "import pip._vendor.certifi as c; print(c.contents())"],
            capture_output=True, text=True, encoding="utf-8", timeout=30, check=True,
            env={**os.environ, "PYTHONUTF8": "1"},
        ).stdout
        # The default context keeps only roots Windows trusts for web servers.
        system = ssl.create_default_context().get_ca_certs(binary_form=True)
        path = py.parent.parent / "ca-bundle.pem"
        path.write_text(
            builtin + "\n" + "".join(ssl.DER_cert_to_PEM_cert(c) for c in system),
            encoding="utf-8",
        )
        return str(path)
    except (OSError, ssl.SSLError, subprocess.SubprocessError, UnicodeError):
        return None


def ensure_backend(root: Path) -> bool:
    venv_dir = root / "backend" / ".venv"
    py = venv_python(root)

    if not py.exists():
        say("  Creating the Python environment. This happens once...")
        made = False

        # Prefer a Python that is already here over downloading another.
        found = existing_python()
        if found:
            parts = found.split()
            say(f"  Using the Python already installed ({parts[0]}).")
            made = run([*parts, "-m", "venv", str(venv_dir)])

        if not made:
            uv = ensure_uv()
            if uv:
                made = run([uv, "venv", "--python", PYTHON_VERSION, str(venv_dir)])
                if not made:
                    # A half-finished download leaves uv unable to use the
                    # version it thinks it has; re-fetching repairs it.
                    say("  Retrying the Python download...")
                    run([uv, "python", "install", PYTHON_VERSION, "--reinstall"])
                    made = run([uv, "venv", "--python", PYTHON_VERSION, str(venv_dir)])

        if not made or not py.exists():
            say()
            say(f"  Could not set up Python {'/'.join(SUPPORTED_PYTHONS[:3])}.")
            say("  Install one from https://www.python.org/downloads/ and run this again.")
            return False

    say()
    say("  Checking dependencies. The first run downloads a few hundred MB,")
    say("  so this can take several minutes. Progress is shown below.")
    say()
    req = str(root / "backend" / "requirements.txt")
    from shutil import which

    # Output is deliberately NOT suppressed. This is by far the longest step,
    # and a silent one reads as a hung program — the single most common reason
    # someone kills a setup that was working.
    uv = which("uv")
    if uv and run([uv, "pip", "install", "--python", str(py), "-r", req]):
        return True
    if uv:
        say()
        say("  uv could not install the dependencies; falling back to pip...")
    # pip is slower but always present inside the venv we just made. UTF-8 mode
    # because older pips otherwise read requirements.txt in the Windows code
    # page, and crash on the first character it cannot represent.
    env = {**os.environ, "PYTHONUTF8": "1"}
    bundle = pip_ca_bundle(py)
    if bundle:
        env.setdefault("PIP_CERT", bundle)
    return run([str(py), "-m", "pip", "install", "-r", req], env=env)


def ensure_frontend(root: Path) -> bool:
    if (root / "frontend" / "dist" / "index.html").exists():
        return True

    if not have("npm"):
        say("  The web interface is not built, and Node.js is not installed.")
        say("  Install it from https://nodejs.org and run this again, or")
        say("  download a release that ships frontend/dist already built.")
        return False

    say("  Building the web interface. This happens once, and takes a minute...")
    fe = root / "frontend"
    npm = "npm.cmd" if sys.platform == "win32" else "npm"
    return run([npm, "ci"], cwd=fe) and run([npm, "run", "build"], cwd=fe)


def wait_for_health(port: int, timeout: float = 180.0) -> bool:
    """Poll until the API answers, so the browser never opens on a dead page."""
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        try:
            conn = http.client.HTTPConnection("127.0.0.1", port, timeout=2)
            conn.request("GET", "/api/health")
            if conn.getresponse().status == 200:
                return True
        except (OSError, http.client.HTTPException):
            pass
        finally:
            try:
                conn.close()
            except Exception:
                pass
        time.sleep(0.5)
    return False


def main() -> int:
    root = app_root()
    if not (root / "backend" / "requirements.txt").exists():
        return fail(
            f"Could not find the app files next to this program.\n"
            f"  Keep paper.exe in the {APP_NAME} folder rather than moving it out."
        )

    say(f"  {APP_NAME}")
    say()

    if not ensure_backend(root):
        return fail("Setup failed. See the messages above.")
    if not ensure_frontend(root):
        return fail("Setup failed. See the messages above.")

    port = find_port()
    if port != PORT_CANDIDATES[0]:
        say(f"  Port {PORT_CANDIDATES[0]} is in use, so this run uses {port}.")

    env = {
        **os.environ,
        # One process serves the API and the interface, so there is a single
        # port and no reverse proxy.
        "STATIC_DIR": str(root / "frontend" / "dist"),
        "PYTHONIOENCODING": "utf-8",
    }

    url = f"http://localhost:{port}"
    say()
    say(f"  Starting on {url}")
    say("  Close this window to stop.")
    say()

    server = subprocess.Popen(
        [
            str(venv_python(root)), "-m", "uvicorn", "app.main:app",
            "--host", SERVER_HOST, "--port", str(port),
            "--app-dir", str(root / "backend"),
        ],
        env=env,
    )
    kill_with_parent(server)

    def open_when_ready() -> None:
        if wait_for_health(port):
            webbrowser.open(url)
        else:
            say("  The server did not start in time; open the address by hand.")

    threading.Thread(target=open_when_ready, daemon=True).start()

    try:
        return server.wait()
    except KeyboardInterrupt:
        server.terminate()
        try:
            server.wait(timeout=10)
        except subprocess.TimeoutExpired:
            server.kill()
        return 0


if __name__ == "__main__":
    raise SystemExit(main())
