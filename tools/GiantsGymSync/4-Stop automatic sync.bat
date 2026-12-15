@echo off
title Giants Gym Attendance Sync - Stop
cd /d "%~dp0"
del "%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\Giants Gym Attendance Sync.vbs" >nul 2>nul
py sync.py --stop
echo  Automatic sync is OFF and will not start with Windows.
echo  Double-click 3-Start automatic sync.bat to turn it on again.
pause
