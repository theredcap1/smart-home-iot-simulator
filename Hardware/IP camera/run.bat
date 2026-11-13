@echo off
setlocal
cd /d "%~dp0"

if not exist ".venv\Scripts\python.exe" (
  echo [fail] .venv is missing. Run setup.bat first.
  pause
  exit /b 1
)

echo Starting FaceCam - terminal view + http://localhost:8090
echo Press Ctrl+C to stop.
echo.
".venv\Scripts\python.exe" -m facecam %*
echo.
pause
