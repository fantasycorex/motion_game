@echo off
setlocal
title Kawan Ceria Sofea Launcher
powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0tools\launch-game.ps1"
if errorlevel 1 (
  echo.
  echo The launcher could not start the game.
  pause
)
endlocal
