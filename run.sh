#!/usr/bin/env bash

set -uo pipefail

# Catppuccin Mocha palette (truecolor ANSI)
RESET=$'\033[0m'
BOLD=$'\033[1m'
ROSEWATER=$'\033[38;2;245;224;220m'
MAUVE=$'\033[38;2;203;166;247m'
RED=$'\033[38;2;243;139;168m'
PEACH=$'\033[38;2;250;179;135m'
YELLOW=$'\033[38;2;249;226;175m'
GREEN=$'\033[38;2;166;227;161m'
TEAL=$'\033[38;2;148;226;213m'
BLUE=$'\033[38;2;137;180;250m'
LAVENDER=$'\033[38;2;180;190;254m'
SUBTEXT=$'\033[38;2;186;194;222m'
SURFACE=$'\033[38;2;88;91;112m'

# Global Runtime Variables (populated by detect_runtime)
RUNTIME=""
COMPOSE_CMD=""
COMPOSE_FILES=""
SELECTED_RUNTIME=""

# Compose derives it from the directory name; the label filters below and the
# compose files have to agree on it.
PROJECT_NAME="${COMPOSE_PROJECT_NAME:-tcc}"

# Host ports the compose file publishes, checked before starting. Follows the
# compose file in use, like UI_PORT.
REQUIRED_PORTS=(8000)

# Browser launch. UI_PORT follows the compose file in use: nginx publishes 8000,
# the Vite dev server 8080.
UI_PORT=8000
OPEN_BROWSER=1
BROWSER_PID=""
BROWSER_TIMEOUT=120
# Identifies the served page as ours rather than any listener on the port. Kept
# in step with the <title> in ui/index.html.
UI_TITLE_MARKER="<title>Atridis"
INTERRUPTED=0
# The port binds before the first page is served: nginx accepts connections
# while starting, Vite answers with a half-built bundle
BROWSER_DELAY="${BROWSER_DELAY:-5}"

info()    { echo -e "${BLUE}${BOLD}❯${RESET} $*"; }
success() { echo -e "${GREEN}${BOLD}✓${RESET} $*"; }
warn()    { echo -e "${YELLOW}${BOLD}⚠${RESET} $*"; }
error()   { echo -e "${RED}${BOLD}✗${RESET} $*"; exit 1; }
dim()     { echo -e "${SUBTEXT}$*${RESET}"; }

# Draws a rounded box around a single line of text (Catppuccin-tinted border).
box() {
  local text="$1" color="${2:-$MAUVE}"
  local line=""
  local i
  for (( i = 0; i < ${#text} + 2; i++ )); do line+="─"; done
  echo -e "${color}╭${line}╮${RESET}"
  echo -e "${color}│ ${RESET}${BOLD}${text}${RESET}   ${color}│${RESET}"
  echo -e "${color}╰${line}╯${RESET}"
}

# Numbered menu prompt. Sets $SELECTED_RUNTIME to "docker" or "podman".
prompt_runtime_choice() {
  local heading="$1"
  echo
  box "$heading" "$MAUVE"
  echo -e "  ${TEAL}${BOLD}1${RESET} ${ROSEWATER}Docker${RESET}"
  echo -e "  ${TEAL}${BOLD}2${RESET} ${ROSEWATER}Podman${RESET} ${SUBTEXT}(default, rootless)${RESET}"
  echo

  local choice
  while true; do
    read -rp "$(echo -e "${LAVENDER}${BOLD}❯${RESET} Select ${SUBTEXT}[1-2]${RESET}: ")" choice
    case "$choice" in
      1) SELECTED_RUNTIME="docker"; break ;;
      2|"") SELECTED_RUNTIME="podman"; break ;;
      *) warn "Invalid choice '${choice}'. Enter 1 or 2." ;;
    esac
  done
  echo
}

# Package manager detection (Linux) / Homebrew (macOS)
pkg_manager() {
  if command -v apt-get &>/dev/null; then echo "apt"
  elif command -v dnf &>/dev/null; then echo "dnf"
  elif command -v yum &>/dev/null; then echo "yum"
  elif command -v zypper &>/dev/null; then echo "zypper"
  elif command -v pacman &>/dev/null; then echo "pacman"
  elif command -v apk &>/dev/null; then echo "apk"
  elif command -v brew &>/dev/null; then echo "brew"
  else echo ""
  fi
}

# Install docker (+ compose plugin) using whatever package manager is available.
install_docker() {
  local pm; pm="$(pkg_manager)"
  info "Installing Docker via ${pm:-<none detected>}..."

  case "$pm" in
    apt)
      sudo apt-get update && sudo apt-get install -y docker.io || return 1
      command -v docker-compose &>/dev/null || sudo apt-get install -y docker-compose-plugin \
        || sudo apt-get install -y docker-compose
      ;;
    dnf)
      sudo dnf install -y docker docker-compose-plugin || sudo dnf install -y docker docker-compose || return 1
      ;;
    yum)
      sudo yum install -y docker docker-compose-plugin || sudo yum install -y docker docker-compose || return 1
      ;;
    zypper)
      sudo zypper --non-interactive install docker docker-compose || return 1
      ;;
    pacman)
      sudo pacman -Sy --noconfirm docker docker-compose || return 1
      ;;
    apk)
      sudo apk add --no-cache docker docker-cli-compose || sudo apk add --no-cache docker docker-compose || return 1
      ;;
    brew)
      brew install --cask docker || return 1
      warn "Docker Desktop installed. Launch it once from Applications to finish setup, then re-run ./run.sh."
      ;;
    *)
      error "No supported package manager found (looked for apt-get, dnf, yum, zypper, pacman, apk, brew). Please install Docker manually."
      ;;
  esac

  if command -v systemctl &>/dev/null; then
    # Best-effort: enabling the service can fail in non-systemd-PID1
    # environments (containers, WSL1, chroots) even though the package
    # installed fine. check_daemon() handles starting/diagnosing the
    # daemon afterward, so don't let this gate install success.
    sudo systemctl enable --now docker &>/dev/null || true
  fi

  return 0
}

# Install podman (+ podman-compose) using whatever package manager is available.
# Podman is preferred as the default choice: rootless, no persistent daemon to babysit.
install_podman() {
  local pm; pm="$(pkg_manager)"
  info "Installing Podman via ${pm:-<none detected>}..."

  case "$pm" in
    apt)
      sudo apt-get update && sudo apt-get install -y podman || return 1
      command -v podman-compose &>/dev/null || sudo apt-get install -y podman-compose \
        || pip3 install --user podman-compose
      ;;
    dnf)
      sudo dnf install -y podman podman-compose || return 1
      ;;
    yum)
      sudo yum install -y podman podman-compose || return 1
      ;;
    zypper)
      sudo zypper --non-interactive install podman podman-compose || return 1
      ;;
    pacman)
      sudo pacman -Sy --noconfirm podman podman-compose || return 1
      ;;
    apk)
      sudo apk add --no-cache podman podman-compose || return 1
      ;;
    brew)
      brew install podman || return 1
      command -v podman-compose &>/dev/null || pip3 install --user podman-compose
      podman machine inspect &>/dev/null || podman machine init
      podman machine start
      ;;
    *)
      error "No supported package manager found (looked for apt-get, dnf, yum, zypper, pacman, apk, brew). Please install Docker or Podman manually."
      ;;
  esac
}

# Detect runtime and compose plugin/standalone. Lets the user pick Docker vs Podman
# whenever there's a real choice to make (both present, or neither present and one
# must be installed); a non-interactive shell (e.g. CI) silently defaults to Podman.
detect_runtime() {
  local has_podman=0 has_docker=0
  command -v podman &>/dev/null && has_podman=1
  command -v docker &>/dev/null && has_docker=1

  if (( ! has_podman && ! has_docker )); then
    if [[ -t 0 ]]; then
      prompt_runtime_choice "No container runtime found — choose one to install"
    else
      SELECTED_RUNTIME="podman"
    fi

    if [[ "$SELECTED_RUNTIME" == "docker" ]]; then
      install_docker || error "Automatic installation failed. Please install Docker manually."
    else
      install_podman || error "Automatic installation failed. Please install Podman manually."
    fi

    has_podman=0; has_docker=0
    command -v podman &>/dev/null && has_podman=1
    command -v docker &>/dev/null && has_docker=1
  fi

  if (( has_podman && has_docker )); then
    if [[ -t 0 ]]; then
      prompt_runtime_choice "Both Docker and Podman found — choose which to use"
    else
      SELECTED_RUNTIME="podman"
    fi
    RUNTIME="$SELECTED_RUNTIME"
  elif (( has_docker )); then
    RUNTIME="docker"
  elif (( has_podman )); then
    RUNTIME="podman"
  else
    error "No container runtime found. Please install Docker Desktop or Podman."
  fi

  if [[ "$RUNTIME" == "podman" ]]; then
    if podman compose version &>/dev/null; then
      COMPOSE_CMD="podman compose"
    elif command -v podman-compose &>/dev/null; then
      COMPOSE_CMD="podman-compose"
    else
      warn "podman-compose is missing. Attempting to install it..."
      pip3 install --user podman-compose &>/dev/null
      if command -v podman-compose &>/dev/null; then
        COMPOSE_CMD="podman-compose"
      else
        error "Podman is installed, but podman-compose could not be installed automatically."
      fi
    fi
  else
    if docker compose version &>/dev/null; then
      COMPOSE_CMD="docker compose"
    elif command -v docker-compose &>/dev/null; then
      COMPOSE_CMD="docker-compose"
    else
      error "Docker is installed, but the docker compose plugin is missing."
    fi
  fi
}

check_daemon() {
  if $RUNTIME info &>/dev/null; then
    return
  fi

  if [[ "$RUNTIME" == "docker" ]]; then
    warn "Docker daemon is not running. Attempting to start it..."
    if command -v systemctl &>/dev/null; then
      sudo systemctl enable --now docker &>/dev/null
    fi
    if ! $RUNTIME info &>/dev/null && ! groups | grep -qw docker; then
      local current_user; current_user="${USER:-$(id -un)}"
      warn "Adding $current_user to the 'docker' group so it can run without sudo..."
      sudo usermod -aG docker "$current_user"
      error "Group membership updated. Please log out/in (or run 'newgrp docker') and re-run ./run.sh."
    fi
  elif [[ "$RUNTIME" == "podman" ]] && [[ "$(uname -s)" == "Darwin" ]]; then
    warn "Podman machine is not running. Starting it..."
    podman machine start &>/dev/null
  fi

  if ! $RUNTIME info &>/dev/null; then
    error "The $RUNTIME daemon is not running. Please start Docker Desktop or your container engine."
  fi
}

check_env() {
  for dir in api ui; do
    if [[ -d "$dir" ]]; then
      if [[ ! -f "$dir/.env" && -f "$dir/example.env" ]]; then
        warn "No .env found in $dir/. Auto-creating from example.env..."
        cp "$dir/example.env" "$dir/.env"
        success "Created $dir/.env"
      fi
    fi
  done
}

ui_url() { echo "http://localhost:${UI_PORT}"; }

# True once something answers on a local TCP port. Uses bash's own /dev/tcp so
# no extra tool is required, falling back to curl for the builds compiled
# without net redirections.
port_open() {
  local port="$1"
  if (exec 3<>"/dev/tcp/127.0.0.1/${port}") 2>/dev/null; then
    return 0
  fi
  command -v curl &>/dev/null \
    && curl -sS -o /dev/null --max-time 2 "http://127.0.0.1:${port}/" &>/dev/null
}

# Name of whatever holds a port, for the error message. Best effort: neither
# tool is guaranteed, and a port owned by another user shows no name at all.
port_holder() {
  local port="$1" listener=""
  if command -v ss &>/dev/null; then
    listener="$(ss -tlnpH "sport = :${port}" 2>/dev/null | head -1)"
  elif command -v lsof &>/dev/null; then
    listener="$(lsof -nP -iTCP:"${port}" -sTCP:LISTEN 2>/dev/null | sed -n 2p)"
  fi
  echo "$listener" | grep -oE '"[^"]+"' | head -1 | tr -d '"'
}

# Our own containers already holding the port is what `up` over a running stack
# looks like; compose replaces them rather than colliding with them.
port_owned_by_project() {
  $RUNTIME ps --filter "label=com.docker.compose.project=${PROJECT_NAME}" \
    --format "{{.Ports}}" 2>/dev/null | grep -q ":${1}->"
}

# Compose reports a taken host port as an opaque rootlessport bind error buried
# in the container output, and keeps going, so catch it here where the message
# can name the port and what holds it.
check_ports() {
  local port holder busy=0
  for port in "${REQUIRED_PORTS[@]}"; do
    port_open "$port" || continue
    port_owned_by_project "$port" && continue
    holder="$(port_holder "$port")"
    warn "Port ${port} is already in use${holder:+ by ${holder}}."
    busy=1
  done
  (( busy )) && error "Stop whatever holds the port(s) above, then run ./run.sh again."
  return 0
}

# Something answering on the port is not proof our interface is behind it: an
# unrelated server squatting it would get a browser opened onto the wrong app.
serves_ui() {
  if ! command -v curl &>/dev/null; then
    port_open "$UI_PORT"
    return
  fi
  curl -sS --max-time 3 "$(ui_url)" 2>/dev/null | grep -q "$UI_TITLE_MARKER"
}

# Hands a URL to the desktop's own opener.
open_url() {
  local url="$1"

  # launchd reparents the browser, so this one can be waited on
  if [[ "$(uname -s)" == "Darwin" ]]; then
    open "$url" &>/dev/null
    return
  fi

  local opener
  if [[ -n "${WSL_DISTRO_NAME:-}" ]]; then
    # xdg-open exists inside WSL but has no browser of its own to hand the URL
    # to, so go out to the Windows side instead
    if command -v wslview &>/dev/null; then opener="wslview"; else opener="explorer.exe"; fi
  elif command -v xdg-open &>/dev/null; then
    opener="xdg-open"
  else
    return 1
  fi

  # Detached mode exits moments later and takes the terminal's session with it;
  # setsid keeps the browser out of the SIGHUP that follows
  if command -v setsid &>/dev/null; then
    setsid "$opener" "$url" &>/dev/null &
  else
    "$opener" "$url" &>/dev/null &
  fi
}

# Waits for the interface to answer, then opens it. Runs as a background job:
# a foreground `compose up` never returns on its own, so the wait has to happen
# alongside it rather than after it.
wait_then_open() {
  local url; url="$(ui_url)"
  local waited=0 settled=0
  while (( waited < BROWSER_TIMEOUT )); do
    if serves_ui; then
      # First answer only means the port bound: nginx accepts connections while
      # starting and Vite serves a half-built bundle, so confirm it once more
      # after the delay rather than handing that to a browser.
      if (( ! settled )); then
        settled=1
        sleep "$BROWSER_DELAY"
        waited=$(( waited + BROWSER_DELAY ))
        continue
      fi
      if open_url "$url"; then
        success "Opened ${url} in your browser."
      else
        warn "No browser opener found. Open ${url} yourself."
      fi
      return 0
    fi
    settled=0
    sleep 1
    waited=$(( waited + 1 ))
  done
  warn "The interface did not answer within ${BROWSER_TIMEOUT}s. Open $(ui_url) once it does."
}

start_browser_watch() {
  (( OPEN_BROWSER )) || return 0
  # No terminal means no desktop session to open a browser in (CI, cron)
  [[ -t 1 ]] || return 0
  info "Opening $(ui_url) as soon as the interface answers..."
  wait_then_open &
  BROWSER_PID=$!
}

stop_browser_watch() {
  [[ -n "$BROWSER_PID" ]] || return 0
  kill "$BROWSER_PID" &>/dev/null
  wait "$BROWSER_PID" &>/dev/null
  BROWSER_PID=""
}

# Detached mode returns before the containers are listening, so the watch has to
# be waited out rather than cut short.
wait_browser_watch() {
  [[ -n "$BROWSER_PID" ]] || return 0
  wait "$BROWSER_PID" &>/dev/null
  BROWSER_PID=""
}

# Ctrl+C reaches compose too — it shares the terminal's process group — and it
# stops the containers itself. This only keeps the exit quiet and removes what
# it leaves behind, so the next `up` starts from a clean slate.
on_interrupt() {
  INTERRUPTED=1
  trap - INT TERM
  echo
  warn "Interrupted. Shutting down containers..."
  stop_browser_watch
  $COMPOSE_CMD $COMPOSE_FILES down >/dev/null 2>&1
  success "Containers stopped."
  exit 130
}

run() {
  local detach=0
  local quiet=0

  for arg in "$@"; do
    case "$arg" in
      -d|--detach) detach=1 ;;
      -q|--quiet) quiet=1 ;;
    esac
  done

  # Every `up` builds first, so it means "start what was just built". Without
  # this, podman keeps the running container and goes on serving the old bundle
  # after a source change; docker compose recreates on its own.
  local up_opts=("--remove-orphans" "--force-recreate")
  if (( detach )); then
    up_opts+=("-d")
  fi

  # The watch starts after the build so its timeout covers only the container
  # start, not a cold image build that can take minutes
  if (( quiet )); then
    $COMPOSE_CMD $COMPOSE_FILES build >/dev/null 2>&1 || return 1
    start_browser_watch
    # Detached mode leaves the containers up on purpose, so Ctrl+C there is
    # nothing more than the script's own exit.
    (( detach )) || { trap on_interrupt INT TERM; dim "Ctrl+C stops the containers."; }
    $COMPOSE_CMD $COMPOSE_FILES up "${up_opts[@]}" >/dev/null 2>&1 || return 1
    return
  fi

  $COMPOSE_CMD $COMPOSE_FILES build || return 1
  start_browser_watch
  (( detach )) || { trap on_interrupt INT TERM; dim "Ctrl+C stops the containers."; }
  $COMPOSE_CMD $COMPOSE_FILES up "${up_opts[@]}" || return 1
}

usage() {
  box "TCC Runner" "$MAUVE"
  echo
  echo -e "${BOLD}Commands:${RESET}"
  echo -e "  ${TEAL}up, -u, --up${RESET}              Build and start containers"
  echo -e "  ${TEAL}down, -d, --down${RESET}          Stop and remove containers"
  echo -e "  ${TEAL}restart, -r, --restart${RESET}    Restart containers"
  echo -e "  ${TEAL}logs, -l, --logs${RESET}          Follow logs (optional: service name)"
  echo -e "  ${TEAL}clean, -c, --clean${RESET}        Stop and completely wipe project assets"
  echo -e "  ${TEAL}help, -h, --help${RESET}          Show this help usage menu"
  echo
  echo -e "${BOLD}Modes:${RESET}"
  echo -e "  ${PEACH}dev, --dev${RESET}                Prefix any command to use docker-compose.dev.yaml instead (hot-reload)"
  echo
  echo -e "${BOLD}Options (for up & restart):${RESET}"
  echo -e "  ${YELLOW}-d, --detach${RESET}              Run containers in the background"
  echo -e "  ${YELLOW}-q, --quiet${RESET}               Execute build/up with hidden output"
  echo -e "  ${YELLOW}-n, --no-open${RESET}             Do not open the interface in a browser"
  echo
  echo -e "  ${SUBTEXT}Usage:${RESET}   ./run.sh [dev] [command] [options]"
  echo -e "  ${SUBTEXT}Example:${RESET} ./run.sh up -d"
  echo -e "  ${SUBTEXT}Example:${RESET} ./run.sh dev up"
}

main() {
  clear
  # Covers every exit path, so a failed start never leaves the watch waiting
  trap stop_browser_watch EXIT
  detect_runtime
  echo -e "${SUBTEXT}runtime${RESET} ${BOLD}${TEAL}${RUNTIME}${RESET} ${SURFACE}·${RESET} ${SUBTEXT}compose${RESET} ${BOLD}${TEAL}${COMPOSE_CMD}${RESET}\n"
  check_daemon
  check_env

  if [[ "${1:-}" == "dev" || "${1:-}" == "--dev" ]]; then
    COMPOSE_FILES="-f docker-compose.dev.yaml"
    UI_PORT=8080
    # Dev also publishes redis, which prod keeps to the internal network.
    REQUIRED_PORTS=(8080 6379)
    info "Dev mode: using docker-compose.dev.yaml (hot-reload dev servers)"
    shift
  fi

  # Pulled out before the action is read, so `./run.sh --no-open` still means up
  local passthrough=()
  for arg in "$@"; do
    case "$arg" in
      -n | --no-open) OPEN_BROWSER=0 ;;
      *) passthrough+=("$arg") ;;
    esac
  done
  if (( ${#passthrough[@]} )); then set -- "${passthrough[@]}"; else set --; fi

  local action="${1:-up}"
  case "$action" in
    up | --up | -u)
      check_ports
      info "Building and starting containers..."
      run "$@" || (( INTERRUPTED )) || error "Failed to start containers."
      if [[ " $* " =~ " -d " || " $* " =~ " --detach " ]]; then
        wait_browser_watch
        success "Containers started in detached mode."
      else
        stop_browser_watch
        success "Containers stopped."
      fi
      ;;
    down | --down | -d)
      warn "Stopping containers..."
      # Some podman-compose builds (the pip/apt-fallback one, unlike the
      # native `podman compose` plugin) reject --remove-orphans on `down`
      # even though they accept it on `up`; this project's dev/prod compose
      # files share service names 1:1, so it has no effect here anyway.
      $COMPOSE_CMD $COMPOSE_FILES down || error "Failed to stop containers."
      success "Containers stopped."
      ;;
    restart | --restart | -r)
      warn "Restarting containers..."
      $COMPOSE_CMD $COMPOSE_FILES down || error "Failed to stop containers before restart."
      check_ports
      info "Building and starting containers..."
      run "$@" || (( INTERRUPTED )) || error "Failed to restart containers."
      if [[ " $* " =~ " -d " || " $* " =~ " --detach " ]]; then
        wait_browser_watch
        success "Containers restarted in detached mode."
      else
        stop_browser_watch
        success "Containers stopped."
      fi
      ;;
    logs | --logs | -l)
      info "Following logs... ${SUBTEXT}(Ctrl+C to exit)${RESET}"
      # An empty service name is an argument compose rejects, not a wildcard
      if [[ -n "${2:-}" ]]; then
        $COMPOSE_CMD $COMPOSE_FILES logs -f "$2"
      else
        $COMPOSE_CMD $COMPOSE_FILES logs -f
      fi
      ;;
    clean | --clean | -c)
      warn "Stopping containers..."
      $COMPOSE_CMD $COMPOSE_FILES down --remove-orphans >/dev/null 2>&1 || true

      info "Removing project containers..."
      $RUNTIME container ls -a --filter "label=com.docker.compose.project=${PROJECT_NAME}" --format "{{.ID}}" \
        | xargs -r $RUNTIME container rm -f >/dev/null 2>&1

      info "Removing project images..."
      $RUNTIME image ls --filter "reference=localhost/${PROJECT_NAME}_*" --format "{{.ID}}" \
        | xargs -r $RUNTIME image rm -f >/dev/null 2>&1

      info "Wiping intermediate multi-stage build caches..."
      $RUNTIME image prune --external -f >/dev/null 2>&1

      if [[ "$RUNTIME" == "podman" ]] && command -v buildah &>/dev/null; then
        buildah prune -f >/dev/null 2>&1
      fi

      info "Removing volumes..."
      $RUNTIME volume ls --filter "label=com.docker.compose.project=${PROJECT_NAME}" --format "{{.Name}}" \
        | xargs -r $RUNTIME volume rm >/dev/null 2>&1

      success "Cleaned up."
      ;;
    help | --help | -h) usage ;;
    *) error "Unknown command: '${1}'. Run './run.sh help' for usage." ;;
  esac
}

main "$@"
