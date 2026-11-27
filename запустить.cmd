@echo off
setlocal
cd /d "%~dp0"
echo Starting PROTOKOL...
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0run.ps1"
if errorlevel 1 (
  echo.
  echo Failed to start. Check that Python 3.11+ is installed.
  pause
)
