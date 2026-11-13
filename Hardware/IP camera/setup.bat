@echo off
setlocal
cd /d "%~dp0"

echo ============================================
echo  FaceCam setup - local face recognition
echo ============================================
echo.

where python >nul 2>nul
if errorlevel 1 (
  echo [fail] Python was not found on PATH.
  echo        Install Python 3.10 or newer from https://www.python.org/downloads/
  echo        and tick "Add python.exe to PATH".
  pause
  exit /b 1
)

if not exist ".venv\Scripts\python.exe" (
  echo [1/3] Creating the virtual environment in .venv ...
  python -m venv .venv
  if errorlevel 1 goto :fail
) else (
  echo [1/3] Virtual environment already exists.
)

echo [2/3] Installing dependencies (this can take a few minutes) ...
".venv\Scripts\python.exe" -m pip install --upgrade pip
".venv\Scripts\python.exe" -m pip install -r requirements.txt
if errorlevel 1 goto :fail

echo [3/3] Running the setup checks ...
".venv\Scripts\python.exe" -m facecam.doctor
echo.
echo Next steps:
echo   1. Edit config.json and set camera.url to your phone's MJPEG URL.
echo   2. Run probe.bat --host PHONE_IP  to find the working URL.
echo   3. Run enroll.bat --name YourName --allow
echo   4. Run run.bat
echo.
pause
exit /b 0

:fail
echo.
echo [fail] Setup did not finish. Read the message above.
pause
exit /b 1
