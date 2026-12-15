@echo off
title Giants Gym Attendance Sync - Install
cd /d "%~dp0"
echo.
echo  Giants Gym Attendance Sync - install
echo  ------------------------------------
where py >nul 2>nul
if errorlevel 1 (
  echo  Python is not on this laptop yet. Installing it now ^(needs internet^)...
  where winget >nul 2>nul
  if errorlevel 1 (
    echo.
    echo  Could not install automatically. A web page will open:
    echo  download Python 3, run it, TICK "Add python.exe to PATH", then Install.
    echo  After that, double-click 1-Install.bat again.
    start https://www.python.org/downloads/windows/
    pause
    exit /b 1
  )
  winget install -e --id Python.Python.3.12 --accept-package-agreements --accept-source-agreements
  echo.
  echo  Python is installed. Close this window and double-click 1-Install.bat once more.
  pause
  exit /b 0
)
echo  Python found. Installing the fingerprint-machine library...
py -m pip install --upgrade --disable-pip-version-check pyzk
if errorlevel 1 (
  echo.
  echo  Something went wrong. Check the internet connection and try again.
  pause
  exit /b 1
)
echo.
echo  Done. Next:
echo   1. Open settings.ini in Notepad, paste your sync key and check device_ip.
echo   2. Double-click 2-Test connection.bat
echo.
pause
