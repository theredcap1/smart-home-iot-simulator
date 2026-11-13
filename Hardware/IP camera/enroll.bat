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
  echo   enroll.bat --name Houssem --allow
  echo   enroll.bat --name Houssem --allow --images me1.jpg me2.jpg
  echo   enroll.bat --name Intruder --deny
  echo   enroll.bat --name Houssem --allow --append
  echo.
  echo Add --no-window to enroll without the OpenCV preview window.
  pause
  exit /b 1
)

".venv\Scripts\python.exe" -m facecam.enroll %*
echo.
pause
