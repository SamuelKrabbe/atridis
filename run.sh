#!/usr/bin/env bash

set -uo pipefail

# The compose files, api/ and ui/ are all found relative to the repository root
cd "$(dirname "${BASH_SOURCE[0]}")" || exit 1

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

# Compose would otherwise take the checkout's directory name, which the label
# filters below and `clean`'s image names could not match.
PROJECT_NAME="${COMPOSE_PROJECT_NAME:-atridis}"
export COMPOSE_PROJECT_NAME="$PROJECT_NAME"

# Host ports the compose file publishes, checked before starting. Follows the
# compose file in use, like UI_PORT.
REQUIRED_PORTS=(8000)

# How the messages name this script, so their advice works in dev mode too
RUNNER="./run.sh"

# Browser launch. UI_PORT follows the compose file in use: nginx publishes 8000,
# the Vite dev server 8080.
UI_PORT=8000
OPEN_BROWSER=1
WATCH_PID=""
BROWSER_TIMEOUT=120
# Identifies the served page as ours rather than any listener on the port. Kept
# in step with the <title> in ui/index.html.
UI_TITLE_MARKER="<title>Atridis"
INTERRUPTED=0
# The port binds before the first page is served: nginx accepts connections
# while starting, Vite answers with a half-built bundle
BROWSER_DELAY="${BROWSER_DELAY:-5}"

VERBOSE=0
# Build and container output, rewritten on every up; -v sends it to the
# terminal instead. Per user, since another user's log in a shared /tmp can be
# neither truncated nor appended to.
RUN_LOG="${TMPDIR:-/tmp}/atridis-run-${UID}.log"
PROGRESS_PID=""

# Docker Hub stalls or drops a token or manifest request now and then. These are
# the messages a retry clears, unlike a Dockerfile or code error.
TRANSIENT_REGISTRY_ERRORS='DeadlineExceeded|context deadline exceeded|i/o timeout|TLS handshake timeout|connection reset by peer|Client\.Timeout exceeded|503 Service Unavailable'
REGISTRY_RETRIES=2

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
  echo -e "${color}│ ${RESET}${BOLD}${text}${RESET} ${color}│${RESET}"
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

# Compose v1 still ships in some apt archives, and on a current Engine it dies
# with KeyError: 'ContainerConfig' whenever it recreates a container.
has_compose_v2() {
  docker compose version &>/dev/null && return 0
  local version
  version="$(docker-compose --version 2>/dev/null)" || return 1
  [[ ! "$version" =~ [Vv]ersion\ v?1\. ]]
}

# Install docker (+ compose plugin) using whatever package manager is available.
install_docker() {
  local pm; pm="$(pkg_manager)"
  info "Installing Docker via ${pm:-<none detected>}..."

  case "$pm" in
    apt)
      sudo apt-get update && sudo apt-get install -y docker.io || return 1
      # Ubuntu's own archive ships Compose v2 as docker-compose-v2;
      # docker-compose-plugin exists only in Docker's apt repository
      has_compose_v2 || sudo apt-get install -y docker-compose-v2 \
        || sudo apt-get install -y docker-compose-plugin \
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
    elif has_compose_v2; then
      COMPOSE_CMD="docker-compose"
    elif command -v docker-compose &>/dev/null; then
      error "Found $(docker-compose --version), but Atridis needs Compose v2. Install docker-compose-v2 (Ubuntu) or docker-compose-plugin (Docker's repository), then run ${RUNNER} again."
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
      local current_user answer
      current_user="${USER:-$(id -un)}"
      [[ -t 0 ]] || error "Docker needs $current_user in the 'docker' group. Run 'sudo usermod -aG docker $current_user', log out and back in, then run ${RUNNER} again."
      # Membership is root-equivalent on this machine, so it is the user's call
      warn "Docker needs $current_user in the 'docker' group, which grants root-level access to this machine."
      read -rp "$(echo -e "${LAVENDER}${BOLD}❯${RESET} Add $current_user to the group now? ${SUBTEXT}[y/N]${RESET}: ")" answer
      [[ "$answer" =~ ^[yY] ]] || error "Not added. Run ${RUNNER} again once Docker works without sudo."
      sudo usermod -aG docker "$current_user"
      error "Group membership updated. Please log out/in (or run 'newgrp docker') and re-run ${RUNNER}."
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
  (( busy )) && error "Stop whatever holds the port(s) above, then run ${RUNNER} again."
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

# Waits for the interface to answer, then says so and opens it. Runs as a
# background job: a foreground `compose up` never returns on its own, so the
# wait has to happen alongside it rather than after it.
wait_for_ui() {
  local hint="$1" url; url="$(ui_url)"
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
      success "Atridis is running at ${BOLD}${url}${RESET}"
      dim "  ${hint}"
      # No terminal means no desktop session to open a browser in (CI, cron)
      if (( OPEN_BROWSER )) && [[ -t 1 ]]; then
        if open_url "$url"; then
          success "Opened it in your browser."
        else
          warn "No browser opener found. Open ${url} yourself."
        fi
      fi
      return 0
    fi
    settled=0
    sleep 1
    waited=$(( waited + 1 ))
  done
  warn "The interface did not answer within ${BROWSER_TIMEOUT}s. Open ${url} once it does."
}

start_ready_watch() {
  info "Waiting for the interface to answer..."
  wait_for_ui "$1" &
  WATCH_PID=$!
}

stop_ready_watch() {
  [[ -n "$WATCH_PID" ]] || return 0
  kill "$WATCH_PID" &>/dev/null
  wait "$WATCH_PID" &>/dev/null
  WATCH_PID=""
}

# Detached mode returns before the containers are listening, so the watch has to
# be waited out rather than cut short.
wait_ready_watch() {
  [[ -n "$WATCH_PID" ]] || return 0
  wait "$WATCH_PID" &>/dev/null
  WATCH_PID=""
}

# Redraws one status line with a spinner and the seconds elapsed. Runs as a
# background job while the step it describes runs in the foreground, so Ctrl+C
# still reaches that step.
draw_progress() {
  local label="$1" started="$2" i=0
  local frames=(⠋ ⠙ ⠹ ⠸ ⠼ ⠴ ⠦ ⠧ ⠇ ⠏)
  while true; do
    printf '\r\033[K%s%s%s %s... %s%ss%s' "$TEAL" "${frames[i % 10]}" "$RESET" \
      "$label" "$SUBTEXT" "$(( SECONDS - started ))" "$RESET"
    i=$(( i + 1 ))
    sleep 0.1
  done
}

stop_progress() {
  [[ -n "$PROGRESS_PID" ]] || return 0
  kill "$PROGRESS_PID" &>/dev/null
  wait "$PROGRESS_PID" &>/dev/null
  PROGRESS_PID=""
  printf '\r\033[K'
}

# Runs one step, reporting it as "doing" while it runs and "done" once it
# succeeds. Quiet by default: the output goes to the log, and a terminal shows
# a single line counting the seconds.
run_step() {
  local doing="$1" finished="$2"
  shift 2
  local started=$SECONDS rc
  if (( VERBOSE )); then
    info "${doing}..."
    "$@"
    rc=$?
  else
    if [[ -t 1 ]]; then
      draw_progress "$doing" "$started" &
      PROGRESS_PID=$!
    else
      info "${doing}..."
    fi
    "$@" >>"$RUN_LOG" 2>&1
    rc=$?
    stop_progress
  fi
  (( rc == 0 )) && success "${finished} ${SUBTEXT}($(( SECONDS - started ))s)${RESET}"
  return "$rc"
}

# A run_step that tries again when its only fault was the registry. Telling
# that needs the attempt's output in the log, so a verbose run gets one try.
run_registry_step() {
  local attempt=0 mark
  while true; do
    mark=$(wc -c <"$RUN_LOG")
    run_step "$@" && return 0
    (( ! VERBOSE && attempt < REGISTRY_RETRIES )) || return 1
    # Process substitution, not a pipe: grep -q quitting early would SIGPIPE
    # tail and pipefail would turn a match into a failure
    grep -qE "$TRANSIENT_REGISTRY_ERRORS" < <(tail -c "+$(( mark + 1 ))" "$RUN_LOG") \
      || return 1
    attempt=$(( attempt + 1 ))
    warn "The image registry did not answer in time. Retrying (${attempt}/${REGISTRY_RETRIES})..."
    sleep 5
  done
}

# A quiet step that fails has printed nothing, so its log is the only account
# of what went wrong
show_log_tail() {
  (( VERBOSE )) && return 0
  echo
  dim "Last lines of ${RUN_LOG}:"
  tail -n 30 "$RUN_LOG" | sed 's/^/  /'
  echo
}

# Ctrl+C reaches compose too — it shares the terminal's process group — and it
# stops the containers itself. This only keeps the exit quiet and removes what
# it leaves behind, so the next `up` starts from a clean slate.
on_interrupt() {
  INTERRUPTED=1
  trap - INT TERM
  echo
  warn "Interrupted. Shutting down containers..."
  stop_ready_watch
  $COMPOSE_CMD $COMPOSE_FILES down >/dev/null 2>&1
  success "Containers stopped."
  exit 130
}

run() {
  local detach=0
  for arg in "$@"; do
    case "$arg" in
      -d|--detach) detach=1 ;;
    esac
  done

  # Every `up` builds first, so it means "start what was just built". Without
  # this, podman keeps the running container and goes on serving the old bundle
  # after a source change; docker compose recreates on its own.
  local up_opts=("--remove-orphans" "--force-recreate")

  (( VERBOSE )) || dim "Build and server output goes to ${RUN_LOG} (-v shows it here)."
  run_registry_step "Building images" "Images built" $COMPOSE_CMD $COMPOSE_FILES build \
    || { show_log_tail; return 1; }

  # The watch starts after the build so its timeout covers only the container
  # start, not a cold image build that can take minutes
  if (( detach )); then
    # redis is pulled here, not built, so a first start meets the registry too
    run_registry_step "Starting containers" "Containers started" \
      $COMPOSE_CMD $COMPOSE_FILES up "${up_opts[@]}" -d || { show_log_tail; return 1; }
    start_ready_watch "${RUNNER} down stops it · ${RUNNER} logs follows the server output"
    return
  fi

  # Detached mode leaves the containers up on purpose, so only a foreground
  # run needs Ctrl+C to take them down
  trap on_interrupt INT TERM
  if (( VERBOSE )); then
    start_ready_watch "Ctrl+C stops it"
    $COMPOSE_CMD $COMPOSE_FILES up "${up_opts[@]}" || return 1
  else
    start_ready_watch "Ctrl+C stops it · ${RUNNER} logs follows the server output"
    $COMPOSE_CMD $COMPOSE_FILES up "${up_opts[@]}" >>"$RUN_LOG" 2>&1 \
      || { (( INTERRUPTED )) || show_log_tail; return 1; }
  fi
}

usage() {
  box "Atridis" "$MAUVE"
  echo
  echo -e "${BOLD}Commands:${RESET}"
  echo -e "  ${TEAL}up, -u, --up${RESET}              Build and start containers (the default)"
  echo -e "  ${TEAL}down, -d, --down${RESET}          Stop and remove containers"
  echo -e "  ${TEAL}restart, -r, --restart${RESET}    Rebuild and restart containers"
  echo -e "  ${TEAL}status, -s, --status${RESET}      Show the containers and whether the interface answers"
  echo -e "  ${TEAL}logs, -l, --logs${RESET}          Follow logs (optional: service name)"
  echo -e "  ${TEAL}clean, -c, --clean${RESET}        Stop and completely wipe project assets"
  echo -e "  ${TEAL}help, -h, --help${RESET}          Show this help usage menu"
  echo
  echo -e "${BOLD}Modes:${RESET}"
  echo -e "  ${PEACH}dev, --dev${RESET}                Prefix any command to use docker-compose.dev.yaml instead (hot-reload)"
  echo
  echo -e "${BOLD}Options (for up & restart):${RESET}"
  echo -e "  ${YELLOW}-d, --detach${RESET}              Run containers in the background"
  echo -e "  ${YELLOW}-v, --verbose${RESET}             Show build and server output here instead of in ${RUN_LOG}"
  echo -e "  ${YELLOW}-n, --no-open${RESET}             Do not open the interface in a browser"
  echo
  echo -e "  ${SUBTEXT}Usage:${RESET}   ./run.sh [dev] [command] [options]"
  echo -e "  ${SUBTEXT}Example:${RESET} ./run.sh up -d"
  echo -e "  ${SUBTEXT}Example:${RESET} ./run.sh dev up"
}

main() {
  # Covers every exit path, so a failed start never leaves a background job behind
  trap 'stop_progress; stop_ready_watch' EXIT

  local dev=0
  if [[ "${1:-}" == "dev" || "${1:-}" == "--dev" ]]; then
    dev=1
    COMPOSE_FILES="-f docker-compose.dev.yaml"
    UI_PORT=8080
    # Dev also publishes redis, which prod keeps to the internal network.
    REQUIRED_PORTS=(8080 6379)
    RUNNER="./run.sh dev"
    shift
  fi

  # Pulled out before the action is read, so `./run.sh --no-open` still means up
  local passthrough=()
  for arg in "$@"; do
    case "$arg" in
      -n | --no-open) OPEN_BROWSER=0 ;;
      -v | --verbose) VERBOSE=1 ;;
      *) passthrough+=("$arg") ;;
    esac
  done
  if (( ${#passthrough[@]} )); then set -- "${passthrough[@]}"; else set --; fi

  # Settled before the runtime is detected, so help or a typo never offers to
  # install one
  local action="${1:-up}"
  case "$action" in
    help | --help | -h) usage; return ;;
    up | --up | -u | restart | --restart | -r) [[ -t 1 ]] && clear ;;
    down | --down | -d | status | --status | -s | logs | --logs | -l | clean | --clean | -c) ;;
    *) error "Unknown command: '${action}'. Run './run.sh help' for usage." ;;
  esac

  detect_runtime
  echo -e "${SUBTEXT}runtime${RESET} ${BOLD}${TEAL}${RUNTIME}${RESET} ${SURFACE}·${RESET} ${SUBTEXT}compose${RESET} ${BOLD}${TEAL}${COMPOSE_CMD}${RESET}\n"
  check_daemon
  check_env
  (( dev )) && info "Dev mode: using docker-compose.dev.yaml (hot-reload dev servers)"

  case "$action" in
    up | --up | -u)
      check_ports
      : >"$RUN_LOG"
      run "$@" || (( INTERRUPTED )) || error "Failed to start containers."
      if [[ " $* " =~ " -d " || " $* " =~ " --detach " ]]; then
        wait_ready_watch
      else
        stop_ready_watch
        success "Containers stopped."
      fi
      ;;
    down | --down | -d)
      # Some podman-compose builds (the pip/apt-fallback one, unlike the
      # native `podman compose` plugin) reject --remove-orphans on `down`
      # even though they accept it on `up`; this project's dev/prod compose
      # files share service names 1:1, so it has no effect here anyway.
      run_step "Stopping containers" "Containers stopped" $COMPOSE_CMD $COMPOSE_FILES down \
        || { show_log_tail; error "Failed to stop containers."; }
      ;;
    restart | --restart | -r)
      : >"$RUN_LOG"
      run_step "Stopping containers" "Containers stopped" $COMPOSE_CMD $COMPOSE_FILES down \
        || { show_log_tail; error "Failed to stop containers before restart."; }
      check_ports
      run "$@" || (( INTERRUPTED )) || error "Failed to restart containers."
      if [[ " $* " =~ " -d " || " $* " =~ " --detach " ]]; then
        wait_ready_watch
      else
        stop_ready_watch
        success "Containers stopped."
      fi
      ;;
    status | --status | -s)
      $COMPOSE_CMD $COMPOSE_FILES ps
      echo
      if serves_ui; then
        success "Atridis is answering at ${BOLD}$(ui_url)${RESET}"
      else
        warn "Nothing answers at $(ui_url). ${RUNNER} starts it."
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
      # podman-compose names them localhost/<project>_<service>, Compose v2
      # <project>-<service>
      local ref
      for ref in "localhost/${PROJECT_NAME}_*" "${PROJECT_NAME}_*" "${PROJECT_NAME}-*"; do
        $RUNTIME image ls --filter "reference=${ref}" --format "{{.ID}}" 2>/dev/null
      done | sort -u | xargs -r $RUNTIME image rm -f >/dev/null 2>&1

      # --external is podman's own flag, and buildah only backs podman
      if [[ "$RUNTIME" == "podman" ]]; then
        info "Wiping intermediate multi-stage build caches..."
        podman image prune --external -f >/dev/null 2>&1
        command -v buildah &>/dev/null && buildah prune -f >/dev/null 2>&1
      fi

      info "Removing volumes..."
      $RUNTIME volume ls --filter "label=com.docker.compose.project=${PROJECT_NAME}" --format "{{.Name}}" \
        | xargs -r $RUNTIME volume rm >/dev/null 2>&1

      success "Cleaned up."
      ;;
  esac
}

main "$@"
