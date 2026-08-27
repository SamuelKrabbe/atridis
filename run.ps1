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

# Browser launch. UiPort follows the compose file in use: nginx publishes 8000,
# the Vite dev server 8080.
$script:UiPort = 8000
$script:OpenBrowser = $true
$script:BrowserJob = $null
$script:BrowserTimeout = 120
# The port binds well before the first page is served — nginx accepts connections
# while still starting, and Vite answers with a half-built bundle. Overridable so
# a slow machine can wait longer.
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

# Waits for the interface to answer, then opens it. Runs as a background job: a
# foreground `compose up` never returns on its own, so the wait has to happen
# alongside it rather than after it.
function Start-BrowserWatch {
    if (-not $script:OpenBrowser) { return }
    Info "Opening $(Get-UiUrl) as soon as the interface answers..."
    $script:BrowserJob = Start-Job -ScriptBlock {
        param($url, $port, $timeout, $delay)
        for ($i = 0; $i -lt $timeout; $i++) {
            $answered = $false
            try {
                $client = New-Object System.Net.Sockets.TcpClient
                $answered = $client.ConnectAsync("127.0.0.1", $port).Wait(1000)
                $client.Close()
            } catch { }
            if ($answered) {
                Start-Sleep -Seconds $delay
                Start-Process $url
                return
            }
            Start-Sleep -Seconds 1
        }
    } -ArgumentList (Get-UiUrl), $script:UiPort, $script:BrowserTimeout, $script:BrowserDelay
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

    $upOpts = @("--remove-orphans")
    if ($detach) { $upOpts += "-d" }

    # The watch starts after the build so its timeout covers only the container
    # start, not a cold image build that can take minutes.
    if ($quiet) {
        if ((Invoke-Compose @("build") -Quiet) -ne 0) { return $false }
        Start-BrowserWatch
        if ((Invoke-Compose (@("up") + $upOpts) -Quiet) -ne 0) { return $false }
    } else {
        if ((Invoke-Compose @("build")) -ne 0) { return $false }
        Start-BrowserWatch
        if ((Invoke-Compose (@("up") + $upOpts)) -ne 0) { return $false }
    }
    return $true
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
        & $rt container ls -a --filter "label=com.docker.compose.project=tcc" --format "{{.ID}}" |
            ForEach-Object { & $rt container rm -f $_ *> $null }

        Info "Removing project images..."
        & $rt image ls --filter "reference=localhost/tcc_*" --format "{{.ID}}" |
            ForEach-Object { & $rt image rm -f $_ *> $null }

        Info "Wiping intermediate multi-stage build caches..."
        & $rt image prune --external -f *> $null

        Info "Removing volumes..."
        & $rt volume ls --filter "label=com.docker.compose.project=tcc" --format "{{.Name}}" |
            ForEach-Object { & $rt volume rm $_ *> $null }

        Success "Cleaned up."
    }
    '^(help|--help|-h)$' { Show-Usage }
    default { Err "Unknown command: '$action'. Run '.\run.ps1 help' for usage." }
}

} finally {
    # Covers every exit path, so a failed start never leaves the job waiting.
    Stop-BrowserWatch
}
