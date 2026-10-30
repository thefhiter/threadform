@echo off
rem Threadform launcher: opens the studio, starting a local server first if needed.
cd /d "%~dp0"
powershell -NoProfile -Command "try { Invoke-WebRequest http://127.0.0.1:9113/ -UseBasicParsing -TimeoutSec 2 | Out-Null; exit 0 } catch { exit 1 }"
if %errorlevel%==0 goto open
if not exist node_modules (
  echo Installing dependencies...
  call npm install
)
if not exist dist\index.html (
  echo Building Threadform...
  call npm run build
)
start "Threadform server" /min cmd /c "npx vite preview --port 9113 --strictPort"
timeout /t 3 /nobreak >nul
:open
start "" http://127.0.0.1:9113/
