@echo off
setlocal
cd /d "%~dp0"

if not exist ".venv\Scripts\python.exe" (
  echo [fail] .venv is missing. Run setup.bat first.
  pause
  exit /b 1
)

rem Fake ESP32 garage for testing FaceCam without the board.
rem   mock_esp32.bat --suggest-prefix        prints a random private prefix
rem   mock_esp32.bat --prefix facecam-test/ab12cd
".venv\Scripts\python.exe" -m facecam.mock_esp32 %*
echo.
pause
