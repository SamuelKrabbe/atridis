#!/usr/bin/env bash

set -uo pipefail

# O compose, api/ e ui/ são buscados a partir da raiz do repositório
cd "$(dirname "${BASH_SOURCE[0]}")" || exit 1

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

RUNTIME=""
COMPOSE_CMD=""
COMPOSE_FILES=""
SELECTED_RUNTIME=""

# Sem isto o compose usaria o nome do diretório do clone, e os filtros de label
# abaixo e os nomes de imagem do `clean` não casariam.
PROJECT_NAME="${COMPOSE_PROJECT_NAME:-atridis}"
export COMPOSE_PROJECT_NAME="$PROJECT_NAME"

# Portas que o compose publica no host; acompanha o arquivo em uso, como UI_PORT.
REQUIRED_PORTS=(8000)

# Como as mensagens chamam este script, para as dicas valerem também no modo dev
RUNNER="./run.sh"

# UI_PORT acompanha o compose em uso: nginx na 8000, servidor do Vite na 8080.
UI_PORT=8000
OPEN_BROWSER=1
WATCH_PID=""
BROWSER_TIMEOUT=120
# O uvicorn carrega o OR-Tools depois de o nginx já servir a interface.
API_TIMEOUT=30
# Distingue a nossa página de outro servidor qualquer na porta. Acompanha o
# <title> de ui/index.html.
UI_TITLE_MARKER="<title>Atridis"
INTERRUPTED=0
# A porta abre antes de a página ficar pronta: o nginx aceita conexões ao
# iniciar e o Vite serve um bundle pela metade.
BROWSER_DELAY="${BROWSER_DELAY:-5}"

VERBOSE=0
# Saída do build e dos contêineres, sobrescrita a cada up (-v a mostra no
# terminal). Um arquivo por usuário: num /tmp compartilhado não dá para
# truncar nem acrescentar ao log de outro.
RUN_LOG="${TMPDIR:-/tmp}/atridis-run-${UID}.log"
PROGRESS_PID=""

# Falhas passageiras do Docker Hub (token ou manifesto) que uma nova tentativa
# resolve; erro de Dockerfile ou de código não entra aqui.
TRANSIENT_REGISTRY_ERRORS='DeadlineExceeded|context deadline exceeded|i/o timeout|TLS handshake timeout|connection reset by peer|Client\.Timeout exceeded|503 Service Unavailable'
REGISTRY_RETRIES=2

info()    { echo -e "${BLUE}${BOLD}❯${RESET} $*"; }
success() { echo -e "${GREEN}${BOLD}✓${RESET} $*"; }
warn()    { echo -e "${YELLOW}${BOLD}⚠${RESET} $*"; }
error()   { echo -e "${RED}${BOLD}✗${RESET} $*"; exit 1; }
dim()     { echo -e "${SUBTEXT}$*${RESET}"; }

# Sem terminal interativo a resposta é não, então nada se instala sem alguém
# aceitar.
confirm() {
  [[ -t 0 ]] || return 1
  local answer
  read -rp "$(echo -e "${LAVENDER}${BOLD}❯${RESET} $1 ${SUBTEXT}[y/N]${RESET}: ")" answer
  [[ "$answer" =~ ^[yY] ]]
}

confirm_install() {
  local what="$1" pm="$2" how="sudo $2"
  [[ "$pm" == brew ]] && how="brew"
  [[ -n "$pm" ]] || error "No supported package manager found (looked for apt-get, dnf, yum, zypper, pacman, apk, brew). Please install ${what} manually."
  confirm "Install ${what} with ${how}?" || error "${what} not installed. Install Docker or Podman, then run ${RUNNER} again."
}

box() {
  local text="$1" color="${2:-$MAUVE}"
  local line=""
  local i
  for (( i = 0; i < ${#text} + 2; i++ )); do line+="─"; done
  echo -e "${color}╭${line}╮${RESET}"
  echo -e "${color}│ ${RESET}${BOLD}${text}${RESET} ${color}│${RESET}"
  echo -e "${color}╰${line}╯${RESET}"
}

# Define $SELECTED_RUNTIME como "docker" ou "podman".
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

# O Compose v1 ainda vem em alguns repositórios apt e, num Engine atual, falha
# com KeyError: 'ContainerConfig' ao recriar um contêiner.
has_compose_v2() {
  docker compose version &>/dev/null && return 0
  local version
  version="$(docker-compose --version 2>/dev/null)" || return 1
  [[ ! "$version" =~ [Vv]ersion\ v?1\. ]]
}

install_docker() {
  local pm; pm="$(pkg_manager)"
  confirm_install Docker "$pm"
  info "Installing Docker via ${pm}..."

  case "$pm" in
    apt)
      sudo apt-get update && sudo apt-get install -y docker.io || return 1
      # O repositório do Ubuntu traz o Compose v2 como docker-compose-v2;
      # docker-compose-plugin só existe no repositório apt da Docker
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
  esac

  if command -v systemctl &>/dev/null; then
    # Melhor esforço: habilitar o serviço pode falhar onde o PID 1 não é systemd
    # (contêineres, WSL1, chroots) mesmo com o pacote instalado. O check_daemon()
    # cuida de iniciar e diagnosticar o daemon depois.
    sudo systemctl enable --now docker &>/dev/null || true
  fi

  return 0
}

install_podman() {
  local pm; pm="$(pkg_manager)"
  confirm_install Podman "$pm"
  info "Installing Podman via ${pm}..."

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
  esac
}

# Pergunta Docker ou Podman sempre que há escolha real (ambos instalados, ou
# nenhum); sem terminal interativo (ex.: CI), usa Podman se houver os dois e
# nunca instala.
detect_runtime() {
  local has_podman=0 has_docker=0
  command -v podman &>/dev/null && has_podman=1
  command -v docker &>/dev/null && has_docker=1

  if (( ! has_podman && ! has_docker )); then
    [[ -t 0 ]] || error "No container runtime found. Install Docker or Podman, then run ${RUNNER} again."
    prompt_runtime_choice "No container runtime found — choose one to install"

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
      local manual="Install podman-compose with your package manager (e.g. 'sudo apt install podman-compose' or 'sudo dnf install podman-compose') or with 'pipx install podman-compose', then run ${RUNNER} again."
      warn "podman-compose is missing."
      confirm "Install it with pip3 install --user podman-compose?" || error "$manual"
      local pip_output
      # Distros com Python gerenciado (PEP 668) recusam o pip --user.
      if ! pip_output="$(pip3 install --user podman-compose 2>&1)"; then
        echo "$pip_output" | tail -n 5 | sed 's/^/  /'
        error "$manual"
      fi
      command -v podman-compose &>/dev/null \
        || error "podman-compose was installed but is not on PATH (usually ~/.local/bin). Add it to PATH, then run ${RUNNER} again."
      COMPOSE_CMD="podman-compose"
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
    warn "Docker daemon is not running."
    if command -v systemctl &>/dev/null && confirm "Start it, and at every boot, with sudo systemctl enable --now docker?"; then
      sudo systemctl enable --now docker &>/dev/null
    fi
    if ! $RUNTIME info &>/dev/null && ! groups | grep -qw docker; then
      local current_user
      current_user="${USER:-$(id -un)}"
      [[ -t 0 ]] || error "Docker needs $current_user in the 'docker' group. Run 'sudo usermod -aG docker $current_user', log out and back in, then run ${RUNNER} again."
      # Quem está no grupo docker tem acesso equivalente a root: a decisão é do usuário
      warn "Docker needs $current_user in the 'docker' group, which grants root-level access to this machine."
      confirm "Add $current_user to the group now with sudo usermod?" || error "Not added. Run ${RUNNER} again once Docker works without sudo."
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

ui_url() { echo "http://localhost:${UI_PORT}"; }

# Primeiro número de versão (1.2 ou 1.2.3) na entrada.
first_version() { grep -oE '[0-9]+(\.[0-9]+)+' | head -1; }

# Sucesso se a versão $1 é anterior a $2, comparando campo a campo.
version_lt() {
  local IFS=.
  local -a have=($1) need=($2)
  local i
  for (( i = 0; i < ${#need[@]}; i++ )); do
    (( ${have[i]:-0} < need[i] )) && return 0
    (( ${have[i]:-0} > need[i] )) && return 1
  done
  return 1
}

# Versões antigas sobem sem erro e falham depois, longe da causa: só avisa.
check_versions() {
  [[ "$RUNTIME" == "podman" ]] || return 0
  local version
  version="$(podman version --format '{{.Client.Version}}' 2>/dev/null | first_version)"
  if [[ -n "$version" ]] && version_lt "$version" 4.0; then
    warn "Podman ${version} is older than 4.0. Its containers find each other by name only with the dnsname plugin (package podman-plugins), so the server may not reach Redis. Upgrade Podman if Atridis fails to start."
  fi
  version="$($COMPOSE_CMD version 2>/dev/null | grep -i 'podman-compose' | first_version)"
  if [[ -n "$version" ]] && version_lt "$version" 1.0.6; then
    warn "podman-compose ${version} ignores 'init: true', which the server needs to clean up finished optimizer runs. Upgrade it to 1.0.6 or later, e.g. 'pipx install podman-compose'."
  fi
}

# “Eis que estou à porta e bato: se alguém ouvir a minha voz e me abrir a porta,
# entrarei em sua casa e cearemos, eu com ele e ele comigo.”
# Ap 3,20

# Sucesso se algo responde na porta TCP local. Usa o /dev/tcp do bash, sem
# depender de outra ferramenta; recorre ao curl nos bash compilados sem
# redirecionamento de rede.
port_open() {
  local port="$1"
  if (exec 3<>"/dev/tcp/127.0.0.1/${port}") 2>/dev/null; then
    return 0
  fi
  command -v curl &>/dev/null \
    && curl -sS -o /dev/null --max-time 2 "http://127.0.0.1:${port}/" &>/dev/null
}

# Nome de quem ocupa a porta, para a mensagem de erro. Melhor esforço: nenhuma
# das ferramentas é garantida, e porta de outro usuário não mostra nome.
port_holder() {
  local port="$1" listener=""
  if command -v ss &>/dev/null; then
    listener="$(ss -tlnpH "sport = :${port}" 2>/dev/null | head -1)"
  elif command -v lsof &>/dev/null; then
    listener="$(lsof -nP -iTCP:"${port}" -sTCP:LISTEN 2>/dev/null | sed -n 2p)"
  fi
  echo "$listener" | grep -oE '"[^"]+"' | head -1 | tr -d '"'
}

# Contêineres do próprio projeto na porta é o caso de `up` sobre uma pilha em
# execução: o compose os substitui, não há conflito.
port_owned_by_project() {
  $RUNTIME ps --filter "label=com.docker.compose.project=${PROJECT_NAME}" \
    --format "{{.Ports}}" 2>/dev/null | grep -q ":${1}->"
}

# O compose trata porta ocupada como um erro opaco de bind do rootlessport no
# meio da saída e segue em frente; a checagem fica aqui para a mensagem poder
# nomear a porta e quem a ocupa.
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

# Algo respondendo na porta não prova que é a nossa interface: um servidor
# alheio faria o navegador abrir o app errado.
serves_ui() {
  if ! command -v curl &>/dev/null; then
    port_open "$UI_PORT"
    return
  fi
  curl -sS --max-time 3 "$(ui_url)" 2>/dev/null | grep -q "$UI_TITLE_MARKER"
}

open_url() {
  local url="$1"

  # No macOS o launchd adota o navegador, então `open` pode rodar em primeiro plano
  if [[ "$(uname -s)" == "Darwin" ]]; then
    open "$url" &>/dev/null
    return
  fi

  local opener
  if [[ -n "${WSL_DISTRO_NAME:-}" ]]; then
    # O xdg-open existe no WSL mas não tem navegador próprio; usa o lado Windows
    if command -v wslview &>/dev/null; then opener="wslview"; else opener="explorer.exe"; fi
  elif command -v xdg-open &>/dev/null; then
    opener="xdg-open"
  else
    return 1
  fi

  # No modo detached o script termina logo e leva a sessão do terminal; o setsid
  # tira o navegador do SIGHUP que vem em seguida
  if command -v setsid &>/dev/null; then
    setsid "$opener" "$url" &>/dev/null &
  else
    "$opener" "$url" &>/dev/null &
  fi
}

# Espera a interface responder, avisa e a abre. Roda em segundo plano: o
# `compose up` em primeiro plano nunca retorna, então a espera tem de ser
# paralela.
wait_for_ui() {
  local hint="$1" url; url="$(ui_url)"
  local waited=0 settled=0
  while (( waited < BROWSER_TIMEOUT )); do
    if serves_ui; then
      # A primeira resposta só prova que a porta abriu (ver BROWSER_DELAY); confirma
      # de novo após o atraso.
      if (( ! settled )); then
        settled=1
        sleep "$BROWSER_DELAY"
        waited=$(( waited + BROWSER_DELAY ))
        continue
      fi
      success "Atridis is running at ${BOLD}${url}${RESET}"
      dim "  ${hint}"
      # Sem terminal não há sessão de desktop para abrir um navegador (CI, cron)
      if (( OPEN_BROWSER )) && [[ -t 1 ]]; then
        if open_url "$url"; then
          success "Opened it in your browser."
        else
          warn "No browser opener found. Open ${url} yourself."
        fi
      fi
      check_api
      return 0
    fi
    settled=0
    sleep 1
    waited=$(( waited + 1 ))
  done
  warn "The interface did not answer within ${BROWSER_TIMEOUT}s. Open ${url} once it does."
}

# A interface sobe mesmo com o servidor fora; sem isto a falha só apareceria no
# primeiro clique.
check_api() {
  command -v curl &>/dev/null || return 0
  local code="" deadline=$(( SECONDS + API_TIMEOUT ))
  while (( SECONDS < deadline )); do
    # Com o Redis fora, o /health só responde depois das novas tentativas do cliente.
    code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 10 "$(ui_url)/api/health")"
    [[ "$code" == "200" ]] && return 0
    sleep 1
  done
  if [[ "$code" == "503" ]]; then
    warn "The server is up but cannot reach Redis. '${RUNNER} logs redis' shows why."
  else
    warn "The interface is up, but the server is not answering. '${RUNNER} logs api' shows why."
  fi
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

# O modo detached retorna antes de os contêineres escutarem, então a espera tem
# de ser concluída, não interrompida.
wait_ready_watch() {
  [[ -n "$WATCH_PID" ]] || return 0
  wait "$WATCH_PID" &>/dev/null
  WATCH_PID=""
}

# Redesenha uma linha de status com spinner e segundos decorridos. Roda em
# segundo plano enquanto o passo roda em primeiro, para o Ctrl+C alcançá-lo.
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

# Executa um passo, mostrando "doing" enquanto roda e "done" ao terminar bem.
# Por padrão a saída vai para o log e o terminal mostra uma linha com os
# segundos.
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

# Um run_step que repete quando a única falha foi o registry. Saber isso exige
# a saída da tentativa no log, então com -v roda uma vez só.
run_registry_step() {
  local attempt=0 mark
  while true; do
    mark=$(wc -c <"$RUN_LOG")
    run_step "$@" && return 0
    (( ! VERBOSE && attempt < REGISTRY_RETRIES )) || return 1
    # Substituição de processo, não pipe: se o grep -q sair cedo, o tail recebe
    # SIGPIPE e o pipefail transformaria o acerto em falha
    grep -qE "$TRANSIENT_REGISTRY_ERRORS" < <(tail -c "+$(( mark + 1 ))" "$RUN_LOG") \
      || return 1
    attempt=$(( attempt + 1 ))
    warn "The image registry did not answer in time. Retrying (${attempt}/${REGISTRY_RETRIES})..."
    sleep 5
  done
}

# Um passo silencioso que falha não imprimiu nada: o log é o único relato do
# que deu errado
show_log_tail() {
  (( VERBOSE )) && return 0
  echo
  dim "Last lines of ${RUN_LOG}:"
  tail -n 30 "$RUN_LOG" | sed 's/^/  /'
  echo
  explain_failure
}

# Traduz as falhas mais comuns do log numa ação; as demais ficam só no log.
explain_failure() {
  local hint=""
  if grep -qi "no space left on device" "$RUN_LOG"; then
    hint="The disk is full. Free some space ('${RUNTIME} system prune' removes unused images), then run ${RUNNER} again."
  elif grep -qiE "toomanyrequests|pull rate limit" "$RUN_LOG"; then
    hint="Docker Hub refused the download: too many pulls from this network. Wait a few hours, or sign in with '${RUNTIME} login docker.io'."
  elif grep -qiE "temporary failure in name resolution|no such host|network is unreachable|connection refused.*(docker\.io|registry)" "$RUN_LOG"; then
    hint="The image registry could not be reached. Check the internet connection, then run ${RUNNER} again."
  elif grep -qiE "address already in use|port is already allocated" "$RUN_LOG"; then
    hint="A port Atridis needs (${REQUIRED_PORTS[*]}) was taken while starting. Stop whatever holds it, then run ${RUNNER} again."
  fi
  [[ -n "$hint" ]] && warn "$hint"
  return 0
}

# O podman não tem daemon: contêineres com `restart: unless-stopped` só voltam
# após um reboot pelo serviço podman-restart do usuário.
offer_start_at_boot() {
  [[ "$RUNTIME" == "podman" && "$(uname -s)" == "Linux" ]] || return 0
  command -v systemctl &>/dev/null || return 0
  # Só a unidade que filtra por should-start-on-boot religa `restart: unless-stopped`.
  systemctl --user cat podman-restart.service 2>/dev/null | grep -q "should-start-on-boot" || return 0
  systemctl --user is-enabled podman-restart.service &>/dev/null && return 0
  if confirm "Start Atridis again after a reboot? This enables podman-restart.service for your user."; then
    if systemctl --user enable podman-restart.service &>/dev/null; then
      success "Atridis will start again when you log in after a reboot."
    else
      warn "Could not enable podman-restart.service."
    fi
  else
    dim "  To do it later: systemctl --user enable podman-restart.service"
  fi
}

# O Ctrl+C também chega ao compose (mesmo grupo de processos do terminal), que
# para os contêineres sozinho. Aqui só se silencia a saída e se remove o que
# sobra, para o próximo `up` partir do zero.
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

  # Todo `up` faz build antes, então significa "subir o que acabou de ser
  # construído". Sem isto o podman mantém o contêiner em execução e segue
  # servindo o bundle antigo após uma mudança no código; o docker compose recria
  # sozinho.
  local up_opts=("--remove-orphans" "--force-recreate")

  (( VERBOSE )) || dim "Build and server output goes to ${RUN_LOG} (-v shows it here)."
  run_registry_step "Building images" "Images built" $COMPOSE_CMD $COMPOSE_FILES build \
    || { show_log_tail; return 1; }

  # A espera começa depois do build, para o timeout cobrir só a subida dos
  # contêineres e não um build a frio, que leva minutos
  if (( detach )); then
    # o redis é baixado, não construído, então a primeira subida também depende do
    # registry
    run_registry_step "Starting containers" "Containers started" \
      $COMPOSE_CMD $COMPOSE_FILES up "${up_opts[@]}" -d || { show_log_tail; return 1; }
    start_ready_watch "${RUNNER} down stops it · ${RUNNER} logs follows the server output"
    return
  fi

  # O modo detached deixa os contêineres no ar de propósito; só o primeiro plano
  # precisa do Ctrl+C para derrubá-los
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
  echo -e "  ${TEAL}down, --down${RESET}              Stop and remove containers"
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
  # Cobre toda saída, para uma subida que falha nunca deixar tarefa em segundo plano
  trap 'stop_progress; stop_ready_watch' EXIT

  local dev=0
  if [[ "${1:-}" == "dev" || "${1:-}" == "--dev" ]]; then
    dev=1
    COMPOSE_FILES="-f docker-compose.dev.yaml"
    UI_PORT=8080
    # O dev também publica o redis; o prod o mantém na rede interna.
    REQUIRED_PORTS=(8080 6379)
    RUNNER="./run.sh dev"
    shift
  fi

  # Retirados antes de ler a ação, para `./run.sh --no-open` continuar significando up
  local passthrough=()
  for arg in "$@"; do
    case "$arg" in
      -n | --no-open) OPEN_BROWSER=0 ;;
      -v | --verbose) VERBOSE=1 ;;
      *) passthrough+=("$arg") ;;
    esac
  done
  if (( ${#passthrough[@]} )); then set -- "${passthrough[@]}"; else set --; fi

  # Resolvida antes de detectar o runtime, para ajuda ou comando errado nunca
  # oferecer instalar um
  local action="${1:-up}"
  case "$action" in
    help | --help | -h) usage; return ;;
    up | --up | -u | restart | --restart | -r) [[ -t 1 ]] && clear ;;
    down | --down | status | --status | -s | logs | --logs | -l | clean | --clean | -c) ;;
    *) error "Unknown command: '${action}'. Run './run.sh help' for usage." ;;
  esac

  detect_runtime
  echo -e "${SUBTEXT}runtime${RESET} ${BOLD}${TEAL}${RUNTIME}${RESET} ${SURFACE}·${RESET} ${SUBTEXT}compose${RESET} ${BOLD}${TEAL}${COMPOSE_CMD}${RESET}\n"
  check_daemon
  check_versions
  (( dev )) && info "Dev mode: using docker-compose.dev.yaml (hot-reload dev servers)"

  case "$action" in
    up | --up | -u)
      check_ports
      : >"$RUN_LOG"
      run "$@" || (( INTERRUPTED )) || error "Failed to start containers."
      if [[ " $* " =~ " -d " || " $* " =~ " --detach " ]]; then
        wait_ready_watch
        offer_start_at_boot
      else
        stop_ready_watch
        success "Containers stopped."
      fi
      ;;
    down | --down)
      # Sem --remove-orphans: o podman-compose do fallback pip/apt o rejeita no `down`.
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
        offer_start_at_boot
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
      # Nome de serviço vazio é um argumento que o compose rejeita, não um curinga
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
      # O podman-compose nomeia as imagens localhost/<projeto>_<serviço>; o Compose
      # v2, <projeto>-<serviço>
      local ref
      for ref in "localhost/${PROJECT_NAME}_*" "${PROJECT_NAME}_*" "${PROJECT_NAME}-*"; do
        $RUNTIME image ls --filter "reference=${ref}" --format "{{.ID}}" 2>/dev/null
      done | sort -u | xargs -r $RUNTIME image rm -f >/dev/null 2>&1

      info "Removing volumes..."
      $RUNTIME volume ls --filter "label=com.docker.compose.project=${PROJECT_NAME}" --format "{{.Name}}" \
        | xargs -r $RUNTIME volume rm >/dev/null 2>&1

      success "Cleaned up."
      ;;
  esac
}

main "$@"
