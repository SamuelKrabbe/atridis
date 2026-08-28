#!/usr/bin/env pwsh
# Windows counterpart to ./run (bash). Mirrors the same commands/flags/theme.

$ErrorActionPreference = "Stop"
$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $ScriptDir

# Catppuccin Mocha palette (truecolor ANSI) - matches the bash `run` script.
$Esc       = [char]27
$RESET     = "$Esc[0m"
$BOLD      = "$Esc[1m"
$ROSEWATER = "$Esc[38;2;245;224;220m"
$MAUVE     = "$Esc[38;2;203;166;247m"
$RED       = "$Esc[38;2;243;139;168m"
$PEACH     = "$Esc[38;2;250;179;135m"
$YELLOW    = "$Esc[38;2;249;226;175m"
$GREEN     = "$Esc[38;2;166;227;161m"
$TEAL      = "$Esc[38;2;148;226;213m"
$BLUE      = "$Esc[38;2;137;180;250m"
$LAVENDER  = "$Esc[38;2;180;190;254m"
$SUBTEXT   = "$Esc[38;2;186;194;222m"
$SURFACE   = "$Esc[38;2;88;91;112m"

$script:Runtime = ""
$script:ComposeExe = ""
$script:ComposeSubArgs = @()
$script:ComposeFiles = @()

# Compose derives it from the directory name; the label filters below and the
# compose files have to agree on it.
$script:ProjectName = if ($env:COMPOSE_PROJECT_NAME) { $env:COMPOSE_PROJECT_NAME } else { "tcc" }

# Host ports the compose file publishes, checked before starting. Follows the
# compose file in use, like UiPort.
$script:RequiredPorts = @(8000)

# Browser launch. UiPort follows the compose file in use: nginx publishes 8000,
# the Vite dev server 8080.
$script:UiPort = 8000
$script:OpenBrowser = $true
$script:BrowserJob = $null
$script:BrowserTimeout = 120
# Identifies the served page as ours rather than any listener on the port. Kept
# in step with the <title> in ui/index.html.
$script:UiTitleMarker = "<title>Atridis"
# Cleared once a foreground `up` returns; still set means Ctrl+C unwound out of it.
$script:ForegroundUp = $false
# The port binds before the first page is served: nginx accepts connections
# while starting, Vite answers with a half-built bundle
$script:BrowserDelay = if ($env:BROWSER_DELAY) { [int]$env:BROWSER_DELAY } else { 5 }

function Info    ($msg) { Write-Host "${BLUE}${BOLD}❯${RESET} $msg" }
function Success ($msg) { Write-Host "${GREEN}${BOLD}✓${RESET} $msg" }
function Warn    ($msg) { Write-Host "${YELLOW}${BOLD}⚠${RESET} $msg" }
function Dim     ($msg) { Write-Host "${SUBTEXT}${msg}${RESET}" }
function Err     ($msg) { Write-Host "${RED}${BOLD}✗${RESET} $msg"; exit 1 }

# PowerShell's `1..($arr.Count-1)` range operator misbehaves (counts down) when
# Count is 0 or 1, so array-tail slicing needs an explicit guard.
function Get-Tail ($arr) {
    if ($null -eq $arr -or $arr.Count -le 1) { return @() }
    return $arr[1..($arr.Count - 1)]
}

function Draw-Box ($text, $color) {
    $line = "─" * ($text.Length + 2)
    Write-Host "${color}╭${line}╮${RESET}"
    Write-Host "${color}│ ${RESET}${BOLD}${text}${RESET} ${color}│${RESET}"
    Write-Host "${color}╰${line}╯${RESET}"
}

# Numbered menu prompt. Returns "docker" or "podman".
function Select-Runtime ($heading) {
    Write-Host ""
    Draw-Box $heading $MAUVE
    Write-Host "  ${TEAL}${BOLD}1${RESET} ${ROSEWATER}Docker${RESET}"
    Write-Host "  ${TEAL}${BOLD}2${RESET} ${ROSEWATER}Podman${RESET} ${SUBTEXT}(default, rootless)${RESET}"
    Write-Host ""

    while ($true) {
        $choice = Read-Host "${LAVENDER}${BOLD}❯${RESET} Select ${SUBTEXT}[1-2]${RESET}"
        if ($choice -eq "1") { Write-Host ""; return "docker" }
        if ($choice -eq "2" -or $choice -eq "") { Write-Host ""; return "podman" }
        Warn "Invalid choice '$choice'. Enter 1 or 2."
    }
}

function Install-Podman {
    if (-not (Get-Command winget -ErrorAction SilentlyContinue)) {
        Err "winget is unavailable. Install Podman manually."
    }
    Info "Installing Podman via winget..."
    winget install --id RedHat.Podman -e --accept-source-agreements --accept-package-agreements
    if (-not (Get-Command podman -ErrorAction SilentlyContinue)) {
        Err "Podman installation via winget failed. Install it manually."
    }
    Info "Initializing Podman machine (first run only)..."
    if (-not (podman machine list --format "{{.Name}}" 2>$null)) {
        podman machine init
    }
    podman machine start
}

function Install-Docker {
    if (-not (Get-Command winget -ErrorAction SilentlyContinue)) {
        Err "winget is unavailable. Install Docker Desktop manually."
    }
    Info "Installing Docker Desktop via winget..."
    winget install --id Docker.DockerDesktop -e --accept-source-agreements --accept-package-agreements
    if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
        Err "Docker Desktop installation via winget failed. Install it manually."
    }
    Warn "Docker Desktop installed. Launch it once from the Start menu to finish setup, then re-run this script."
}

# Detect runtime and compose plugin/standalone. Lets the user pick Docker vs Podman
# whenever there's a real choice (both present, or neither present and one must be
# installed); a non-interactive session (redirected stdin) silently defaults to Podman.
function Detect-Runtime {
    $hasPodman = [bool](Get-Command podman -ErrorAction SilentlyContinue)
    $hasDocker = [bool](Get-Command docker -ErrorAction SilentlyContinue)
    $interactive = -not [Console]::IsInputRedirected

    if (-not $hasPodman -and -not $hasDocker) {
        $choice = if ($interactive) { Select-Runtime "No container runtime found - choose one to install" } else { "podman" }
        if ($choice -eq "docker") { Install-Docker } else { Install-Podman }

        $hasPodman = [bool](Get-Command podman -ErrorAction SilentlyContinue)
        $hasDocker = [bool](Get-Command docker -ErrorAction SilentlyContinue)
    }

    if ($hasPodman -and $hasDocker) {
        $script:Runtime = if ($interactive) { Select-Runtime "Both Docker and Podman found - choose which to use" } else { "podman" }
    } elseif ($hasDocker) {
        $script:Runtime = "docker"
    } elseif ($hasPodman) {
        $script:Runtime = "podman"
    } else {
        Err "No container runtime found. Install Docker Desktop or Podman."
    }

    if ($script:Runtime -eq "podman") {
        podman compose version *> $null
        if ($LASTEXITCODE -eq 0) {
            $script:ComposeExe = "podman"
            $script:ComposeSubArgs = @("compose")
        } elseif (Get-Command podman-compose -ErrorAction SilentlyContinue) {
            $script:ComposeExe = "podman-compose"
            $script:ComposeSubArgs = @()
        } else {
            Err "Podman is installed, but no podman compose provider is available."
        }
    } else {
        docker compose version *> $null
        if ($LASTEXITCODE -eq 0) {
            $script:ComposeExe = "docker"
            $script:ComposeSubArgs = @("compose")
        } elseif (Get-Command docker-compose -ErrorAction SilentlyContinue) {
            $script:ComposeExe = "docker-compose"
            $script:ComposeSubArgs = @()
        } else {
            Err "Docker is installed, but the docker compose plugin is missing."
        }
    }
}

function Check-Daemon {
    & $script:Runtime info *> $null
    if ($LASTEXITCODE -eq 0) { return }

    if ($script:Runtime -eq "podman") {
        Warn "Podman machine is not running. Starting it..."
        podman machine start *> $null
    } elseif ($script:Runtime -eq "docker") {
        Warn "Docker daemon is not running. Please start Docker Desktop."
    }

    & $script:Runtime info *> $null
    if ($LASTEXITCODE -ne 0) {
        Err "The $($script:Runtime) daemon is not running. Please start Docker Desktop or Podman machine."
    }
}

function Check-Env {
    foreach ($dir in @("api", "ui")) {
        $envFile = Join-Path $dir ".env"
        $exampleFile = Join-Path $dir "example.env"
        if ((Test-Path $dir) -and -not (Test-Path $envFile) -and (Test-Path $exampleFile)) {
            Warn "No .env found in $dir/. Auto-creating from example.env..."
            Copy-Item $exampleFile $envFile
            Success "Created $dir/.env"
        }
    }
}

function Invoke-Compose {
    param([string[]]$Args, [switch]$Quiet)
    $allArgs = @($script:ComposeSubArgs) + @($script:ComposeFiles) + @($Args)
    # Redirecting the call itself would swallow the return value along with the
    # command's output, so the quiet form silences only the command.
    if ($Quiet) { & $script:ComposeExe @allArgs *> $null } else { & $script:ComposeExe @allArgs }
    return $LASTEXITCODE
}

function Get-UiUrl { "http://localhost:$($script:UiPort)" }

function Test-PortOpen ($port) {
    try {
        $client = New-Object System.Net.Sockets.TcpClient
        $answered = $client.ConnectAsync("127.0.0.1", $port).Wait(1000)
        $client.Close()
        return $answered
    } catch { return $false }
}

# Name of whatever holds a port, for the error message. Best effort: the cmdlet
# is Windows-only and a port owned by another user shows no name at all.
function Get-PortHolder ($port) {
    try {
        $conn = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction Stop | Select-Object -First 1
        return (Get-Process -Id $conn.OwningProcess -ErrorAction Stop).ProcessName
    } catch { return "" }
}

# Our own containers already holding the port is what `up` over a running stack
# looks like; compose replaces them rather than colliding with them.
function Test-PortOwnedByProject ($port) {
    $published = & $script:Runtime ps --filter "label=com.docker.compose.project=$($script:ProjectName)" --format "{{.Ports}}" 2>$null
    return [bool]($published | Select-String -SimpleMatch ":${port}->")
}

# Compose reports a taken host port as an opaque bind error buried in the
# container output, and keeps going, so catch it here where the message can
# name the port and what holds it.
function Check-Ports {
    $busy = $false
    foreach ($port in $script:RequiredPorts) {
        if (-not (Test-PortOpen $port)) { continue }
        if (Test-PortOwnedByProject $port) { continue }
        $holder = Get-PortHolder $port
        if ($holder) { Warn "Port $port is already in use by $holder." } else { Warn "Port $port is already in use." }
        $busy = $true
    }
    if ($busy) { Err "Stop whatever holds the port(s) above, then run .\run.ps1 again." }
}

# Waits for the interface to answer, then opens it. Runs as a background job: a
# foreground `compose up` never returns on its own, so the wait has to happen
# alongside it rather than after it.
function Start-BrowserWatch {
    if (-not $script:OpenBrowser) { return }
    Info "Opening $(Get-UiUrl) as soon as the interface answers..."
    $script:BrowserJob = Start-Job -ScriptBlock {
        param($url, $timeout, $delay, $marker)
        # Something answering on the port is not proof our interface is behind
        # it: an unrelated server squatting it would get a browser opened onto
        # the wrong app.
        function Test-ServesUi {
            try {
                return (Invoke-WebRequest -Uri $url -UseBasicParsing -TimeoutSec 3).Content -like "*$marker*"
            } catch { return $false }
        }
        $settled = $false
        for ($i = 0; $i -lt $timeout; $i++) {
            if (Test-ServesUi) {
                # First answer only means the port bound: nginx accepts
                # connections while starting and Vite serves a half-built
                # bundle, so confirm it once more after the delay rather than
                # handing that to a browser.
                if (-not $settled) {
                    $settled = $true
                    Start-Sleep -Seconds $delay
                    $i += $delay
                    continue
                }
                Start-Process $url
                return
            }
            $settled = $false
            Start-Sleep -Seconds 1
        }
    } -ArgumentList (Get-UiUrl), $script:BrowserTimeout, $script:BrowserDelay, $script:UiTitleMarker
}

function Stop-BrowserWatch {
    if ($script:BrowserJob) {
        Stop-Job $script:BrowserJob -ErrorAction SilentlyContinue
        Remove-Job $script:BrowserJob -Force -ErrorAction SilentlyContinue
        $script:BrowserJob = $null
    }
}

# Detached mode returns before the containers are listening, so the watch has to
# be waited out rather than cut short.
function Wait-BrowserWatch {
    if ($script:BrowserJob) {
        Wait-Job $script:BrowserJob -Timeout ($script:BrowserTimeout + 10) | Out-Null
        Stop-BrowserWatch
    }
}

function Run-UpFlow {
    param([string[]]$Args)
    $detach = $Args -contains "-d" -or $Args -contains "--detach"
    $quiet = $Args -contains "-q" -or $Args -contains "--quiet"

    # Every `up` builds first, so it means "start what was just built". Without
    # this, podman keeps the running container and goes on serving the old
    # bundle after a source change; docker compose recreates on its own.
    $upOpts = @("--remove-orphans", "--force-recreate")
    if ($detach) { $upOpts += "-d" }

    # The watch starts after the build so its timeout covers only the container
    # start, not a cold image build that can take minutes.
    if ($quiet) {
        if ((Invoke-Compose @("build") -Quiet) -ne 0) { return $false }
        Start-BrowserWatch
        # Detached mode leaves the containers up on purpose, so Ctrl+C there is
        # nothing more than the script's own exit.
        if (-not $detach) { $script:ForegroundUp = $true; Dim "Ctrl+C stops the containers." }
        $rc = Invoke-Compose (@("up") + $upOpts) -Quiet
    } else {
        if ((Invoke-Compose @("build")) -ne 0) { return $false }
        Start-BrowserWatch
        if (-not $detach) { $script:ForegroundUp = $true; Dim "Ctrl+C stops the containers." }
        $rc = Invoke-Compose (@("up") + $upOpts)
    }
    # Only an unwind past this point (Ctrl+C) leaves the flag set.
    $script:ForegroundUp = $false
    return ($rc -eq 0)
}

function Show-Usage {
    Draw-Box "TCC Runner" $MAUVE
    Write-Host ""
    Write-Host "${BOLD}Commands:${RESET}"
    Write-Host "  ${TEAL}up, -u, --up${RESET}              Build and start containers"
    Write-Host "  ${TEAL}down, -d, --down${RESET}          Stop and remove containers"
    Write-Host "  ${TEAL}restart, -r, --restart${RESET}    Restart containers"
    Write-Host "  ${TEAL}logs, -l, --logs${RESET}          Follow logs (optional: service name)"
    Write-Host "  ${TEAL}clean, -c, --clean${RESET}        Stop and completely wipe project assets"
    Write-Host "  ${TEAL}help, -h, --help${RESET}          Show this help usage menu"
    Write-Host ""
    Write-Host "${BOLD}Modes:${RESET}"
    Write-Host "  ${PEACH}dev, --dev${RESET}                Prefix any command to use docker-compose.dev.yaml instead (hot-reload)"
    Write-Host ""
    Write-Host "${BOLD}Options (for up & restart):${RESET}"
    Write-Host "  ${YELLOW}-d, --detach${RESET}              Run containers in the background"
    Write-Host "  ${YELLOW}-q, --quiet${RESET}               Execute build/up with hidden output"
    Write-Host "  ${YELLOW}-n, --no-open${RESET}             Do not open the interface in a browser"
    Write-Host ""
    Write-Host "  ${SUBTEXT}Usage:${RESET}   .\run.ps1 [dev] [command] [options]"
    Write-Host "  ${SUBTEXT}Example:${RESET} .\run.ps1 up -d"
    Write-Host "  ${SUBTEXT}Example:${RESET} .\run.ps1 dev up"
}

$allArgs = @($args)

Detect-Runtime
Write-Host "${SUBTEXT}runtime${RESET} ${BOLD}${TEAL}$($script:Runtime)${RESET} ${SURFACE}·${RESET} ${SUBTEXT}compose${RESET} ${BOLD}${TEAL}$($script:ComposeExe) $($script:ComposeSubArgs -join ' ')${RESET}`n"
Check-Daemon
Check-Env

if ($allArgs.Count -gt 0 -and ($allArgs[0] -eq "dev" -or $allArgs[0] -eq "--dev")) {
    $script:ComposeFiles = @("-f", "docker-compose.dev.yaml")
    $script:UiPort = 8080
    # Dev also publishes redis, which prod keeps to the internal network.
    $script:RequiredPorts = @(8080, 6379)
    Info "Dev mode: using docker-compose.dev.yaml (hot-reload dev servers)"
    $allArgs = Get-Tail $allArgs
}

# Pulled out before the action is read, so `.\run.ps1 --no-open` still means up.
if ($allArgs -contains "-n" -or $allArgs -contains "--no-open") {
    $script:OpenBrowser = $false
    $allArgs = @($allArgs | Where-Object { $_ -ne "-n" -and $_ -ne "--no-open" })
}

$action = if ($allArgs.Count -gt 0) { $allArgs[0] } else { "up" }

try {

switch -Regex ($action) {
    '^(up|--up|-u)$' {
        Check-Ports
        Info "Building and starting containers..."
        if (-not (Run-UpFlow $allArgs)) { Err "Failed to start containers." }
        if ($allArgs -contains "-d" -or $allArgs -contains "--detach") {
            Wait-BrowserWatch
            Success "Containers started in detached mode."
        } else {
            Stop-BrowserWatch
            Success "Containers stopped."
        }
    }
    '^(down|--down|-d)$' {
        Warn "Stopping containers..."
        # Some podman-compose builds (the pip-installed one, unlike the native
        # `podman compose` provider) reject --remove-orphans on `down` even
        # though they accept it on `up`; this project's dev/prod compose files
        # share service names 1:1, so it has no effect here anyway.
        Invoke-Compose @("down")
        Success "Containers stopped."
    }
    '^(restart|--restart|-r)$' {
        Warn "Restarting containers..."
        Invoke-Compose @("down")
        Check-Ports
        Info "Building and starting containers..."
        if (-not (Run-UpFlow $allArgs)) { Err "Failed to restart containers." }
        if ($allArgs -contains "-d" -or $allArgs -contains "--detach") {
            Wait-BrowserWatch
            Success "Containers restarted in detached mode."
        } else {
            Stop-BrowserWatch
            Success "Containers stopped."
        }
    }
    '^(logs|--logs|-l)$' {
        Info "Following logs... (Ctrl+C to exit)"
        # An empty service name is an argument compose rejects, not a wildcard.
        if ($allArgs.Count -gt 1) {
            Invoke-Compose @("logs", "-f", $allArgs[1])
        } else {
            Invoke-Compose @("logs", "-f")
        }
    }
    '^(clean|--clean|-c)$' {
        Warn "Stopping containers..."
        Invoke-Compose @("down", "--remove-orphans") *> $null

        $rt = $script:Runtime

        Info "Removing project containers..."
        & $rt container ls -a --filter "label=com.docker.compose.project=$($script:ProjectName)" --format "{{.ID}}" |
            ForEach-Object { & $rt container rm -f $_ *> $null }

        Info "Removing project images..."
        & $rt image ls --filter "reference=localhost/$($script:ProjectName)_*" --format "{{.ID}}" |
            ForEach-Object { & $rt image rm -f $_ *> $null }

        Info "Wiping intermediate multi-stage build caches..."
        & $rt image prune --external -f *> $null

        Info "Removing volumes..."
        & $rt volume ls --filter "label=com.docker.compose.project=$($script:ProjectName)" --format "{{.Name}}" |
            ForEach-Object { & $rt volume rm $_ *> $null }

        Success "Cleaned up."
    }
    '^(help|--help|-h)$' { Show-Usage }
    default { Err "Unknown command: '$action'. Run '.\run.ps1 help' for usage." }
}

} finally {
    # Covers every exit path, so a failed start never leaves the job waiting.
    Stop-BrowserWatch
    # Ctrl+C reaches compose too and it stops the containers itself; this only
    # removes what it leaves behind, so the next `up` starts from a clean slate.
    if ($script:ForegroundUp) {
        Warn "Interrupted. Shutting down containers..."
        Invoke-Compose @("down") *> $null
        Success "Containers stopped."
    }
}
