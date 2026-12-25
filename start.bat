@echo off
REM Parapaper - double-click to start.
REM
REM Sets up Python, dependencies and the web interface on first run, then
REM serves everything on one port. No Docker, no admin rights.
setlocal
cd /d "%~dp0"

where uv >nul 2>&1
if errorlevel 1 (
  echo Installing uv, the Python installer ^(no admin needed^)...
  powershell -NoProfile -ExecutionPolicy Bypass -Command "irm https://astral.sh/uv/install.ps1 | iex"
  set "PATH=%USERPROFILE%\.local\bin;%PATH%"
  where uv >nul 2>&1
  if errorlevel 1 (
    echo.
    echo Could not install uv. See https://docs.astral.sh/uv/
    goto :fail
  )
)

if not exist "backend\.venv" (
  echo Creating the Python environment. This happens once...
  REM pdf2zh 1.9.x does not support Python 3.13+, so pin the interpreter.
  uv venv --python 3.12 "backend\.venv" || goto :fail
)

echo Checking dependencies...
uv pip install --quiet --python "backend\.venv" -r "backend\requirements.txt" || goto :fail

if not exist "frontend\dist\index.html" (
  where npm >nul 2>&1
  if errorlevel 1 (
    echo.
    echo The web interface is not built and Node.js is not installed.
    echo Either install Node.js from https://nodejs.org and run this again,
    echo or download a release that ships frontend\dist already built.
    goto :fail
  )
  echo Building the web interface. This happens once...
  pushd frontend
  call npm ci && call npm run build
  popd
  if not exist "frontend\dist\index.html" goto :fail
)

REM One process serves both the API and the interface, so there is one port
REM to remember and no reverse proxy.
set "STATIC_DIR=%CD%\frontend\dist"

echo.
echo   Parapaper is starting on http://localhost:8000
echo   Close this window to stop.
echo.

REM Wait for the server: opened any earlier, the page only says it cannot connect.
REM No -WindowStyle Hidden: it shares this window, and would hide it too.
start "" /b powershell -NoProfile -Command "$ProgressPreference = 'SilentlyContinue'; foreach ($i in 1..180) { try { $null = Invoke-WebRequest http://127.0.0.1:8000/api/health -UseBasicParsing -TimeoutSec 2; Start-Process http://localhost:8000; break } catch { Start-Sleep 1 } }"
"backend\.venv\Scripts\python.exe" -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --app-dir backend
goto :eof

:fail
echo.
echo Startup failed. See the messages above.
pause
exit /b 1
