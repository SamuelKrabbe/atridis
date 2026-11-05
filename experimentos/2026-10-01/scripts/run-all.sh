#!/usr/bin/env bash
# Roda as execuções do experimento em ordem, uma por vez, pulando as já
# concluídas, para retomar um lote interrompido.
set -uo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(dirname "$HERE")"
LOG="$ROOT/runs.log"
export NODE_PATH="${NODE_PATH:-$HOME/.local/share/playwright-driver/node_modules}"

SHORT="50 10 50 10"
LONG="150 30 150 30"

# Curtas e longas intercaladas, para a deriva da máquina atingir os dois grupos.
RUNS=(
  "A1 $SHORT" "A2 $LONG"
  "S01 $SHORT" "S02 $SHORT" "S03 $SHORT" "L1 $LONG"
  "S04 $SHORT" "S05 $SHORT" "S06 $SHORT" "L2 $LONG"
  "S07 $SHORT" "S08 $SHORT" "S09 $SHORT" "L3 $LONG"
  "S10 $SHORT"
)

log() { echo "$(date -Is) $*" | tee -a "$LOG"; }

load1() { cut -d' ' -f1 /proc/loadavg; }

# O CP-SAT usa todas as threads: máquina ocupada distorce a execução que a divide.
wait_for_idle() {
  local waited=0
  while awk -v l="$(load1)" 'BEGIN { exit !(l > 2.0) }'; do
    if (( waited >= 600 )); then
      log "WARN load still $(load1) after ${waited}s, running anyway"
      return
    fi
    sleep 15
    waited=$((waited + 15))
  done
}

completed() {
  local status="$ROOT/runs/$1/status.json"
  [[ -f "$status" ]] && grep -q '"status": "COMPLETED"' "$status"
}

for entry in "${RUNS[@]}"; do
  read -r id t1 t2 t3 t4 <<< "$entry"
  if completed "$id"; then
    log "$id already completed, skipping"
    continue
  fi
  for attempt in 1 2; do
    sleep 20
    wait_for_idle
    log "$id start attempt=$attempt budgets=$t1/$t2/$t3/$t4 load=$(load1)"
    if node "$HERE/solve.cjs" "$id" "$t1" "$t2" "$t3" "$t4" >> "$LOG" 2>&1; then
      log "$id ok load=$(load1)"
      break
    fi
    log "$id FAILED attempt=$attempt"
  done
done
log "batch finished"
