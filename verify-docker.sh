#!/usr/bin/env bash
# Smoke test for the Parapaper container.
#
# Run from the repository root, after Docker is installed:
#   bash /path/to/verify-docker.sh
#
# Stops at the first failure and says which stage broke, because the build and
# the runtime fail for completely different reasons.

set -u
cd "$(dirname "$0")" 2>/dev/null || true
[ -f Dockerfile ] || { echo "Run this from the repository root (no Dockerfile here)."; exit 1; }

pass() { echo "  PASS  $1"; }
fail() { echo "  FAIL  $1"; echo; echo ">>> Stopped. Send me the output above."; exit 1; }

echo "=== 0. Docker is alive ==============================================="
docker version >/dev/null 2>&1 || fail "docker daemon not reachable (is Docker Desktop running?)"
pass "docker daemon reachable"

echo
echo "=== 1. Build (the big unknown — 5-15 min, ~2GB) ======================"
echo "    Watch for: pip trying to COMPILE a package instead of using a wheel."
echo "    python:3.12-slim has no gcc, so a source build will fail here."
echo
docker compose build 2>&1 | tee /tmp/pt-build.log
# tee hides the exit code, so ask docker directly.
docker image inspect paper-translator:latest >/dev/null 2>&1 \
  || fail "build did not produce paper-translator:latest — see /tmp/pt-build.log"
pass "image built"

echo
echo "=== 2. Key must be present before starting ==========================="
if [ ! -f backend/.env ]; then
  echo "  No .env yet. Creating from the example — PUT YOUR DEEPL KEY IN IT."
  cp backend/.env.example backend/.env
  fail "edit backend/.env, set DEEPL_API_KEY=..., then run this script again"
fi
grep -qE '^DEEPL_API_KEY=.+' backend/.env || fail "backend/.env exists but DEEPL_API_KEY is empty"
pass "backend/.env has a key"

echo
echo "=== 3. Start ========================================================="
docker compose up -d || fail "compose up failed"
echo -n "  waiting for health"
for i in $(seq 1 60); do
  if curl -fsS -m 2 http://localhost:8000/api/health >/dev/null 2>&1; then break; fi
  echo -n "."; sleep 2
done
echo
curl -fsS -m 5 http://localhost:8000/api/health >/dev/null 2>&1 \
  || { docker compose logs --tail 40; fail "never became healthy"; }
pass "container healthy"

echo
echo "=== 4. The key actually reached the app =============================="
H=$(curl -s http://localhost:8000/api/health)
echo "  $H"
echo "$H" | grep -q '"deeplConfigured":true' \
  || fail "deeplConfigured is false — the key did not reach the container"
pass "deeplConfigured: true"

echo
echo "=== 5. Container-only paths (these are the ones I could not run) ====="
echo "$H" | grep -q '"canSetKey":false' \
  || fail "canSetKey should be FALSE in a container — IN_CONTAINER detection failed"
pass "canSetKey: false  (container detected)"

echo
echo "=== 6. One port serves both the app and the API ======================"
for p in / /manifest.webmanifest /sw.js /icon-192.png \
         /pdfjs/standard_fonts/LiberationSans-Regular.ttf \
         /api/health /api/library /api/languages; do
  C=$(curl -s -m 10 -o /dev/null -w "%{http_code}" "http://localhost:8000$p")
  [ "$C" = "200" ] && pass "200  $p" || fail "$C  $p"
done
echo "  (if /api/* had failed, the static mount was shadowing the API routes)"

echo
echo "=== 7. Storage is on the volume, not in the image ===================="
docker compose exec -T paper-translator sh -c 'test -d /data && touch /data/.probe && echo ok' 2>/dev/null \
  | grep -q ok || fail "/data not writable inside the container"
docker volume ls | grep -q papers || fail "the 'papers' volume was not created"
pass "/data writable and backed by the papers volume"

echo
echo "======================================================================"
echo "  Automated checks passed."
echo
echo "  Now do the one thing a script cannot: open http://localhost:8000"
echo "  and translate a REAL PDF end to end. That exercises the layout"
echo "  model and the font cache, which is where a slim image usually"
echo "  breaks — and it is the part nothing above touches."
echo
echo "======================================================================"
