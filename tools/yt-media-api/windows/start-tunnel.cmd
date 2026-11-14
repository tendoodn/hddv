@echo off
setlocal
title AutoMedia - Temporary Cloudflare Tunnel
where cloudflared >nul 2>nul
if %ERRORLEVEL% NEQ 0 (
 echo [ERROR] cloudflared not found. Install Cloudflare Tunnel client for Windows.
 echo https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/
 pause
 exit /b 1
)
echo.
echo Open start-server.cmd FIRST in another Command Prompt.
echo Your temporary API URL will end in .trycloudflare.com
echo Copy that HTTPS URL into https://tracuuhoadon.top/yt and click Connect.
echo This URL is temporary and public: avoid sharing it beyond trusted users.
echo.
cloudflared tunnel --url http://127.0.0.1:8000
pause
endlocal
