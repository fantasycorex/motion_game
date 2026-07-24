@echo off
setlocal
title Stop Kawan Ceria Sofea
powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0tools\stop-game.ps1"
if errorlevel 1 (
  echo.
  pause
)
endlocal
