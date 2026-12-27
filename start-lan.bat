@echo off
chcp 65001 >nul
title Arabic Dub - Home Network
cd /d "%~dp0"
if exist ".venv\Scripts\python.exe" (
  ".venv\Scripts\python.exe" -u "lan\server.py"
) else (
  python -u "lan\server.py"
)
echo.
pause
