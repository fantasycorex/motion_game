@echo off
title Kawan Ceria Sofea - Motion Game (Desktop)
cd /d "%~dp0"
echo ========================================================
echo   Launching Kawan Ceria Sofea Motion Game (Desktop)
echo ========================================================
echo.

powershell -NoProfile -ExecutionPolicy Bypass -Command "$ErrorActionPreference='SilentlyContinue'; try { $r = (Invoke-WebRequest -Uri 'http://127.0.0.1:5183/' -UseBasicParsing -TimeoutSec 1).StatusCode; if ($r -eq 200) { exit 0 } else { exit 1 } } catch { exit 1 }"

if %ERRORLEVEL% EQU 0 (
    echo [Launcher] Detected background game server is already active on port 5183.
    echo [Launcher] Launching Electron desktop window directly...
    echo.
    call npm run desktop
) else (
    echo [Launcher] Starting game server and Electron desktop window...
    echo.
    call npm run dev:desktop
)

pause
