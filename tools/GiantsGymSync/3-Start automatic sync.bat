@echo off
title Giants Gym Attendance Sync - Start
cd /d "%~dp0"
set "STARTUP=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup"
set "VBS=%STARTUP%\Giants Gym Attendance Sync.vbs"
> "%VBS%" echo Set sh = CreateObject("WScript.Shell")
>> "%VBS%" echo sh.CurrentDirectory = "%~dp0"
>> "%VBS%" echo sh.Run "pyw ""%~dp0sync.py""", 0, False
wscript "%VBS%"
echo.
echo  Automatic sync is ON.
echo  It runs quietly in the background and starts by itself whenever Windows starts.
echo  To check it, open 5-View log.bat after a few minutes.
echo.
pause
