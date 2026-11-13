@echo off
setlocal
cd /d "%~dp0"

if not exist ".venv\Scripts\python.exe" (
  echo [fail] .venv is missing. Run setup.bat first.
  pause
  exit /b 1
)

echo This publishes a real command to the garage topic on HiveMQ.
echo.
set STATE=on
if not "%~1"=="" set STATE=%~1

choice /c YN /m "Send garage %STATE% now"
if errorlevel 2 (
  echo cancelled
  pause
  exit /b 0
)

".venv\Scripts\python.exe" -m facecam.test_garage --state %STATE%
echo.
pause
