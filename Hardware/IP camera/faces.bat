@echo off
setlocal
cd /d "%~dp0"

if not exist ".venv\Scripts\python.exe" (
  echo [fail] .venv is missing. Run setup.bat first.
  pause
  exit /b 1
)

if "%~1"=="" (
  ".venv\Scripts\python.exe" -m facecam.faces list
) else (
  ".venv\Scripts\python.exe" -m facecam.faces %*
)
echo.
pause
