@echo off
rem ---------------------------------------------------------------
rem  Smart Home IoT Simulator - local web server
rem  ES modules cannot be loaded from file://, so the page is served
rem  on http://localhost:8080. Close this window to stop the server.
rem  The app itself lives in the simulation\ folder.
rem ---------------------------------------------------------------
cd /d "%~dp0"
set PORT=8080
echo.
echo   Smart Home IoT Simulator
echo   Open: http://localhost:%PORT%/
echo   (close this window to stop)
echo.
start "" cmd /c "timeout /t 2 /nobreak >nul & start http://localhost:%PORT%/"

where python >nul 2>nul && (python simulation\tools\serve.py %PORT% & goto :eof)
where py >nul 2>nul && (py simulation\tools\serve.py %PORT% & goto :eof)
where npx >nul 2>nul && (npx --yes http-server simulation -p %PORT% -c-1 & goto :eof)

echo ERROR: neither Python nor Node.js was found.
echo Install Python from https://www.python.org/ (tick "Add to PATH") and run this file again.
pause
