#!/usr/bin/env bash
# Runs every solve of the experiment in order, one at a time, skipping runs
# that already completed so an interrupted batch can resume.
#
# Usage: run-all.sh [run-id ...]   (no ids runs them all)
set -uo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(dirname "$HERE")"
LOG="$ROOT/runs.log"
export NODE_PATH="${NODE_PATH:-$HOME/.local/share/playwright-driver/node_modules}"

# All three keep the 5:1:5:1 split of the default 50/10/50/10.
SHORT="50 10 50 10"
MEDIUM="150 30 150 30"
LONG="375 75 375 75"

# A1 and A2 are the 5.2 runs. The 5.3 repetitions follow, the three durations
# interleaved so drift in the machine over the night hits each one alike.
RUNS=("A1 $SHORT" "A2 $LONG")
for i in $(seq 1 15); do
  RUNS+=("$(printf 'S%02d' "$i") $SHORT")
  RUNS+=("$(printf 'M%02d' "$i") $MEDIUM")
  RUNS+=("$(printf 'L%02d' "$i") $LONG")
done

log() { echo "$(date -Is) $*" | tee -a "$LOG"; }

# Share of CPU time spent busy over a 3 s sample, in percent. The load
# average lags a finished run by minutes; this does not.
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

# CP-SAT takes every thread, so a busy machine skews the run it shares.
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
