@echo off
cd /d "%~dp0"
if exist sync.log (start notepad sync.log) else (echo No log yet. Start the automatic sync first. & pause)
