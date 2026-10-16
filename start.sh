#!/usr/bin/env bash
# Parapaper - run to start.
#
# Sets up Python, dependencies and the web interface on first run, then serves
# everything on one port. No Docker, no admin rights.
set -euo pipefail
cd "$(dirname "$0")"

if ! command -v uv >/dev/null 2>&1; then
  echo "Installing uv, the Python installer (no admin needed)..."
  curl -LsSf https://astral.sh/uv/install.sh | sh
  export PATH="$HOME/.local/bin:$PATH"
  command -v uv >/dev/null 2>&1 || {
    echo "Could not install uv. See https://docs.astral.sh/uv/"; exit 1; }
fi

if [ ! -d backend/.venv ]; then
  echo "Creating the Python environment. This happens once..."
  # pdf2zh 1.9.x does not support Python 3.13+, so pin the interpreter.
  uv venv --python 3.12 backend/.venv
fi

echo "Checking dependencies..."
uv pip install --quiet --python backend/.venv -r backend/requirements.txt

if [ ! -f frontend/dist/index.html ]; then
  command -v npm >/dev/null 2>&1 || {
    echo
    echo "The web interface is not built and Node.js is not installed."
    echo "Either install Node.js from https://nodejs.org and run this again,"
    echo "or download a release that ships frontend/dist already built."
    exit 1; }
  echo "Building the web interface. This happens once..."
  ( cd frontend && npm ci && npm run build )
fi

# One process serves both the API and the interface, so there is one port to
# remember and no reverse proxy.
export STATIC_DIR="$PWD/frontend/dist"

PY=backend/.venv/bin/python
[ -x "$PY" ] || PY=backend/.venv/Scripts/python.exe   # Git Bash on Windows

echo
echo "  Parapaper is starting on http://localhost:8000"
echo "  Press Ctrl+C to stop."
echo

exec "$PY" -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --app-dir backend
