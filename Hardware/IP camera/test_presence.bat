@echo off
setlocal
cd /d "%~dp0"

if not exist ".venv\Scripts\python.exe" (
  echo [fail] .venv is missing. Run setup.bat first.
  pause
  exit /b 1
)

".venv\Scripts\python.exe" -m facecam.test_presence
echo.
".venv\Scripts\python.exe" -m facecam.test_gate
echo.
pause
