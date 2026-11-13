@echo off
setlocal
cd /d "%~dp0"

if not exist ".venv\Scripts\python.exe" (
  echo [fail] .venv is missing. Run setup.bat first.
  pause
  exit /b 1
)

if "%~1"=="" (
  echo Usage:
  echo   probe.bat --host 192.168.1.50
  echo   probe.bat --url http://192.168.1.50:8080/video
  echo.
  echo Without arguments it tests camera.url from config.json.
  echo.
)

".venv\Scripts\python.exe" -m facecam.probe %*
echo.
pause
