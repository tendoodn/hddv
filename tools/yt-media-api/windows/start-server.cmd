@echo off
setlocal
cd /d "%~dp0"
title AutoMedia Server - Windows
where py >nul 2>nul
if %ERRORLEVEL% NEQ 0 (
 echo [ERROR] Python not found. Install Python 3.12 or 3.13 from python.org.
 pause
 exit /b 1
)
where node >nul 2>nul
if %ERRORLEVEL% NEQ 0 (
 echo [ERROR] Node.js 22+ not found. Install from https://nodejs.org .
 pause
 exit /b 1
)
where ffmpeg >nul 2>nul
if %ERRORLEVEL% NEQ 0 (
 echo [ERROR] FFmpeg not found. Install and add ffmpeg\bin to PATH.
 pause
 exit /b 1
)
if not exist ".venv\Scripts\python.exe" (
 echo [INFO] Creating a private Python environment...
 py -3 -m venv ".venv"
 if %ERRORLEVEL% NEQ 0 (echo [ERROR] Failed to create virtual environment & pause & exit /b 1)
)
echo [INFO] Installing/upgrading AutoMedia dependencies...
".venv\Scripts\python.exe" -m pip install -U "yt-dlp[default]>=2025.11.12" "fastapi>=0.115,<1" "uvicorn[standard]>=0.34,<1"
if %ERRORLEVEL% NEQ 0 (echo [ERROR] Could not install dependencies. Check Internet connection & pause & exit /b 1)
set MAX_DURATION_SECONDS=1800
set MAX_FILE_MB=150
set MAX_WORKERS=1
set FILE_TTL_SECONDS=600
set ALLOWED_ORIGINS=https://tracuuhoadon.top,https://tracuuhoadon.pages.dev
echo.
echo [OK] AutoMedia API will listen on http://127.0.0.1:8000/api/health
echo      Leave this window open while using the downloader.
echo.
".venv\Scripts\python.exe" -m uvicorn app:app --host 127.0.0.1 --port 8000 --no-server-header
echo Server stopped. Press any key to exit.
pause >nul
endlocal
