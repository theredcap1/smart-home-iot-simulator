@echo off
setlocal
cd /d "%~dp0"

if not exist ".venv\Scripts\python.exe" (
  echo [fail] .venv is missing. Run setup.bat first.
  pause
  exit /b 1
)

rem Measure recognition scores. Run once as yourself, then once with --impostor (someone else).
".venv\Scripts\python.exe" -m facecam.calibrate %*
echo.
pause
