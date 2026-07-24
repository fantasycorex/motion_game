$ErrorActionPreference = "Stop"

$projectRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot ".."))
$statePath = Join-Path $projectRoot ".motion-game-launcher.json"

Write-Host ""
Write-Host "  KAWAN CERIA SOFEA" -ForegroundColor Cyan
Write-Host "  Stopping local game services..." -ForegroundColor Gray
Write-Host ""

if (-not (Test-Path -LiteralPath $statePath)) {
    Write-Host "The launcher does not have a running game to stop." -ForegroundColor Yellow
    exit 0
}

try {
    $state = Get-Content -LiteralPath $statePath -Raw | ConvertFrom-Json
    $process = Get-Process -Id ([int]$state.pid) -ErrorAction SilentlyContinue

    if ($null -ne $process) {
        $expectedStart = [DateTime]::Parse([string]$state.startedAtUtc).ToUniversalTime()
        $actualStart = $process.StartTime.ToUniversalTime()
        if ([Math]::Abs(($actualStart - $expectedStart).TotalSeconds) -ge 5) {
            throw "The saved process ID now belongs to another program, so it was not stopped."
        }

        & taskkill.exe /PID $process.Id /T /F | Out-Null
        if ($LASTEXITCODE -ne 0) {
            throw "Windows could not stop the game process."
        }
    }

    Remove-Item -LiteralPath $statePath -Force
    Write-Host "Game services stopped." -ForegroundColor Green
}
catch {
    Write-Error $_
    exit 1
}

Start-Sleep -Seconds 2
