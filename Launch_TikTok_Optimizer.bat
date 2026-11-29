@echo off
title TikTok Optimizer
cd /d "%~dp0"

:: Check if server is already running
netstat -ano | findstr ":8765" >nul
if %errorlevel% neq 0 (
    echo Starting TikTok Optimizer Engine...
    start /b "" python server.py
    timeout /t 1 /nobreak >nul
)

:: Launch App in Native Window Mode using Edge
if exist "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe" (
    start "" "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe" --app="http://127.0.0.1:8765" --window-size=1120,740
) else if exist "C:\Program Files\Microsoft\Edge\Application\msedge.exe" (
    start "" "C:\Program Files\Microsoft\Edge\Application\msedge.exe" --app="http://127.0.0.1:8765" --window-size=1120,740
) else (
    start "" "http://127.0.0.1:8765"
)
exit
