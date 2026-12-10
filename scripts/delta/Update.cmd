@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0"
set "ELROOT=%~dp0."
if not exist "%ELROOT%\EasyLauncher.exe" set "ELROOT=%~dp0.."
if not exist "%ELROOT%\EasyLauncher.exe" (
  echo Extract this update beside EasyLauncher.exe first.
  pause
  exit /b 1
)
tasklist /FI "IMAGENAME eq EasyLauncher.exe" /NH | find /I "EasyLauncher.exe" >nul
if not errorlevel 1 (
  echo Close EasyLauncher, including its tray icon, and retry.
  pause
  exit /b 1
)
set "ELECTRON_RUN_AS_NODE=1"
cmd /c exit 0
"%ELROOT%\EasyLauncher.exe" "%~dp0update.js" "%ELROOT%" > "%~dp0update-result.txt" 2>&1
set "ELRESULT=%ERRORLEVEL%"
type "%~dp0update-result.txt"
pause
exit /b %ELRESULT%
