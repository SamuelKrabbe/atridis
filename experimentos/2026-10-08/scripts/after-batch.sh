#!/usr/bin/env bash
# Builds the tables and the best-of-each-duration comparison once the batch
# ends, so the figure does not wait for anyone to pick the runs by hand.
set -uo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(dirname "$HERE")"
LOG="$ROOT/runs.log"
export NODE_PATH="${NODE_PATH:-$HOME/.local/share/playwright-driver/node_modules}"

log() { echo "$(date -Is) $*" | tee -a "$LOG"; }

cd "$ROOT" || exit 1
if ! python3 "$HERE/analyze.py" >> "$LOG" 2>&1; then
  log "after-batch: analyze.py FAILED"
  exit 1
fi

best() { python3 -c "import json; print(json.load(open('best.json'))['$1'])"; }
if node "$HERE/compare.cjs" 5.3-melhores \
    "Melhor de 2 min=runs/$(best S)/solution.csv" \
    "Melhor de 6 min=runs/$(best M)/solution.csv" \
    "Melhor de 15 min=runs/$(best L)/solution.csv" >> "$LOG" 2>&1; then
  log "after-batch finished"
else
  log "after-batch: compare.cjs FAILED"
fi
