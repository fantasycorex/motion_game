$ErrorActionPreference = "Stop"

$projectRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot ".."))
$statePath = Join-Path $projectRoot ".motion-game-launcher.json"
$stdoutPath = Join-Path $projectRoot ".motion-game-launcher.log"
$stderrPath = Join-Path $projectRoot ".motion-game-launcher-error.log"
$gameUrl = "http://localhost:5183"

function Write-LauncherHeader {
    Clear-Host
    Write-Host ""
    Write-Host "  KAWAN CERIA SOFEA" -ForegroundColor Cyan
    Write-Host "  Local game launcher" -ForegroundColor DarkCyan
    Write-Host ""
}

function Test-TcpPort {
    param([int]$Port)

    $client = [Net.Sockets.TcpClient]::new()
    try {
        $result = $client.BeginConnect("127.0.0.1", $Port, $null, $null)
        if (-not $result.AsyncWaitHandle.WaitOne(250)) {
            return $false
        }
        $client.EndConnect($result)
        return $true
    }
    catch {
        return $false
    }
    finally {
        $client.Dispose()
    }
}

function Get-LauncherState {
    if (-not (Test-Path -LiteralPath $statePath)) {
        return $null
    }

    try {
        return Get-Content -LiteralPath $statePath -Raw | ConvertFrom-Json
    }
    catch {
        Remove-Item -LiteralPath $statePath -Force
        return $null
    }
}

function Test-OwnedLauncherProcess {
    param($State)

    if ($null -eq $State -or $null -eq $State.pid -or $null -eq $State.startedAtUtc) {
        return $false
    }

    $process = Get-Process -Id ([int]$State.pid) -ErrorAction SilentlyContinue
    if ($null -eq $process) {
        return $false
    }

    try {
        $expectedStart = [DateTime]::Parse([string]$State.startedAtUtc).ToUniversalTime()
        $actualStart = $process.StartTime.ToUniversalTime()
        return [Math]::Abs(($actualStart - $expectedStart).TotalSeconds) -lt 5
    }
    catch {
        return $false
    }
}

function Get-LanAddress {
    try {
        $address = Get-NetIPConfiguration |
            Where-Object {
                $null -ne $_.IPv4DefaultGateway -and
                $null -ne $_.IPv4Address -and
                $_.NetAdapter.Status -eq "Up"
            } |
            ForEach-Object { $_.IPv4Address.IPAddress } |
            Where-Object { $_ -notlike "169.254.*" -and $_ -ne "127.0.0.1" } |
            Select-Object -First 1

        if ($address) {
            return [string]$address
        }
    }
    catch {
        # Fall through to the DNS-based lookup for older Windows installations.
    }

    try {
        return [Net.Dns]::GetHostAddresses([Net.Dns]::GetHostName()) |
            Where-Object {
                $_.AddressFamily -eq [Net.Sockets.AddressFamily]::InterNetwork -and
                $_.IPAddressToString -notlike "169.254.*" -and
                $_.IPAddressToString -ne "127.0.0.1"
            } |
            Select-Object -First 1 |
            ForEach-Object { $_.IPAddressToString }
    }
    catch {
        return $null
    }
}

function Wait-ForGame {
    param(
        [Diagnostics.Process]$LauncherProcess,
        [int]$TimeoutSeconds = 90
    )

    $deadline = [DateTime]::UtcNow.AddSeconds($TimeoutSeconds)
    while ([DateTime]::UtcNow -lt $deadline) {
        if ($LauncherProcess.HasExited) {
            throw "The game services stopped while starting. See .motion-game-launcher-error.log."
        }

        try {
            $response = Invoke-WebRequest -Uri $gameUrl -UseBasicParsing -TimeoutSec 2
            if ($response.StatusCode -ge 200 -and $response.StatusCode -lt 500) {
                return
            }
        }
        catch {
            Start-Sleep -Milliseconds 500
        }
    }

    throw "The game did not become ready within $TimeoutSeconds seconds. See the launcher logs."
}

Write-LauncherHeader
Set-Location -LiteralPath $projectRoot

$nodeCommand = Get-Command node -ErrorAction SilentlyContinue
$npmCommand = Get-Command npm.cmd -ErrorAction SilentlyContinue
if ($null -eq $nodeCommand -or $null -eq $npmCommand) {
    throw "Node.js and npm are required. Install Node.js 20 or newer, then run this launcher again."
}

$nodeVersion = (& node --version).TrimStart("v")
$nodeMajor = [int]($nodeVersion.Split(".")[0])
if ($nodeMajor -lt 20) {
    throw "Node.js 20 or newer is required. Installed version: $nodeVersion"
}

$existingState = Get-LauncherState
if (Test-OwnedLauncherProcess -State $existingState) {
    Write-Host "Game services are already running." -ForegroundColor Green
}
else {
    if ($null -ne $existingState) {
        Remove-Item -LiteralPath $statePath -Force -ErrorAction SilentlyContinue
    }

    $occupiedPorts = @(3011, 5183, 5184) | Where-Object { Test-TcpPort -Port $_ }
    if ($occupiedPorts.Count -gt 0) {
        throw "Cannot start because these required ports are already in use: $($occupiedPorts -join ', ')."
    }

    if (-not (Test-Path -LiteralPath (Join-Path $projectRoot "node_modules"))) {
        Write-Host "First launch: installing dependencies..." -ForegroundColor Yellow
        & npm.cmd install
        if ($LASTEXITCODE -ne 0) {
            throw "Dependency installation failed."
        }
    }

    Write-Host "Starting the game, phone controller, and motion relay..." -ForegroundColor Yellow
    $launcherProcess = Start-Process `
        -FilePath $env:ComSpec `
        -ArgumentList @("/d", "/s", "/c", "npm run dev") `
        -WorkingDirectory $projectRoot `
        -WindowStyle Hidden `
        -RedirectStandardOutput $stdoutPath `
        -RedirectStandardError $stderrPath `
        -PassThru

    $launcherProcess.Refresh()
    @{
        pid = $launcherProcess.Id
        startedAtUtc = $launcherProcess.StartTime.ToUniversalTime().ToString("o")
        projectRoot = $projectRoot
    } | ConvertTo-Json | Set-Content -LiteralPath $statePath -Encoding UTF8

    Wait-ForGame -LauncherProcess $launcherProcess
    Write-Host "All services are ready." -ForegroundColor Green
}

$lanAddress = Get-LanAddress
$phoneUrl = if ($lanAddress) { "https://${lanAddress}:5184" } else { "https://<this-PC-IP>:5184" }

Write-Host ""
Write-Host "  Game:  $gameUrl" -ForegroundColor White
Write-Host "  Phone: $phoneUrl" -ForegroundColor Cyan
Write-Host ""
Write-Host "On the phone, use the same Wi-Fi, open the Phone URL, accept the local" -ForegroundColor Gray
Write-Host "certificate warning once, then allow camera access." -ForegroundColor Gray
Write-Host ""
Write-Host "To finish playing, double-click: Stop Kawan Ceria Sofea.cmd" -ForegroundColor Yellow
Write-Host ""

Start-Process -FilePath "explorer.exe" -ArgumentList $gameUrl
Write-Host "The game is open. You may close this launcher window." -ForegroundColor Green
Start-Sleep -Seconds 2
