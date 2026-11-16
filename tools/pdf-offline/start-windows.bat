@echo off
setlocal
cd /d "%~dp0"
set "PDF_PORT=8080"
if not "%AUTOTAX_PDF_PORT%"=="" set "PDF_PORT=%AUTOTAX_PDF_PORT%"
where powershell.exe >nul 2>nul
if errorlevel 1 (
  echo Windows PowerShell 5.1 or newer is required. No Python or Internet is needed.
  pause
  exit /b 1
)
echo Starting AutoTax PDF Offline Windows on port %PDF_PORT%...
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0start-windows.ps1" -Port %PDF_PORT%
if errorlevel 1 (
  echo Could not start AutoTax PDF. Close applications using the same port.
  pause
  exit /b 1
)
endlocal
