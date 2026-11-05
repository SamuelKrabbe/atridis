#!/usr/bin/env bash
# Roda as execuções do experimento em ordem, uma por vez, pulando as já
# concluídas, para retomar um lote interrompido.
#
# Uso: run-all.sh [id-da-execução ...]   (sem ids, roda todas)
set -uo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(dirname "$HERE")"
LOG="$ROOT/runs.log"
export NODE_PATH="${NODE_PATH:-$HOME/.local/share/playwright-driver/node_modules}"

# As três mantêm a divisão 5:1:5:1 do padrão 50/10/50/10.
SHORT="50 10 50 10"
MEDIUM="150 30 150 30"
LONG="375 75 375 75"

# A1 e A2 são as execuções da 5.2. Seguem as repetições da 5.3, com as três
# durações intercaladas para a deriva da máquina na noite atingir todas igual.
RUNS=("A1 $SHORT" "A2 $LONG")
for i in $(seq 1 15); do
  RUNS+=("$(printf 'S%02d' "$i") $SHORT")
  RUNS+=("$(printf 'M%02d' "$i") $MEDIUM")
  RUNS+=("$(printf 'L%02d' "$i") $LONG")
done

log() { echo "$(date -Is) $*" | tee -a "$LOG"; }

# Porcentagem do tempo de CPU ocupada numa amostra de 3 s. O load average
# demora minutos para refletir o fim de uma execução; esta medida não.
cpu_busy() {
  local -a a b
  read -r -a a < <(grep '^cpu ' /proc/stat)
  sleep 3
  read -r -a b < <(grep '^cpu ' /proc/stat)
  local total=0 idle i
  for i in 1 2 3 4 5 6 7 8; do total=$((total + b[i] - a[i])); done
  idle=$((b[4] - a[4] + b[5] - a[5]))
  echo $((100 * (total - idle) / total))
}

# O CP-SAT usa todas as threads: máquina ocupada distorce a execução que a divide.
wait_for_idle() {
  local waited=0 busy
  while busy=$(cpu_busy); (( busy >= 10 )); do
    if (( waited >= 600 )); then
      log "WARN CPU still ${busy}% busy after ${waited}s, running anyway"
      return
    fi
    waited=$((waited + 3))
  done
}

completed() {
  local status="$ROOT/runs/$1/status.json"
  [[ -f "$status" ]] && grep -q '"status": "COMPLETED"' "$status"
}

for entry in "${RUNS[@]}"; do
  read -r id t1 t2 t3 t4 <<< "$entry"
  if (( $# )) && [[ " $* " != *" $id "* ]]; then
    continue
  fi
  if completed "$id"; then
    log "$id already completed, skipping"
    continue
  fi
  for attempt in 1 2; do
    sleep 10
    wait_for_idle
    log "$id start attempt=$attempt budgets=$t1/$t2/$t3/$t4 cpu=$(cpu_busy)%"
    if node "$HERE/solve.cjs" "$id" "$t1" "$t2" "$t3" "$t4" >> "$LOG" 2>&1; then
      log "$id ok"
      break
    fi
    log "$id FAILED attempt=$attempt"
  done
done
log "batch finished"
