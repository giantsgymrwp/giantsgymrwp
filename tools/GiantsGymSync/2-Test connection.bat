@echo off
title Giants Gym Attendance Sync - Test
cd /d "%~dp0"
py sync.py --test
echo.
pause
