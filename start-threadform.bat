@echo off
rem Threadform launcher: builds once, starts a local server and opens the studio.
cd /d "%~dp0"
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
start "" http://127.0.0.1:9113/
