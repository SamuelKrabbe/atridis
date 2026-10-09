#!/usr/bin/env bash
# Starts the overnight batch: brings the already built stack up without
# rebuilding it, so the runs use the images tested before the batch was
# scheduled, then runs every solve with sleep blocked.
set -uo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(dirname "$HERE")"
LOG="$ROOT/runs.log"

echo "$(date -Is) night batch: code $(git -C "$ROOT" rev-parse --short HEAD)," \
  "api image $(podman inspect --format '{{.Image}}' atridis_api_1 | cut -c1-12)" >> "$LOG"
podman start atridis_redis_1 atridis_api_1 atridis_ui_1 >> "$LOG" 2>&1
sleep 15

exec systemd-inhibit --what=sleep:idle --who=atridis --why="chapter 5 night batch" \
  bash -c "bash '$HERE/run-all.sh'; bash '$HERE/after-batch.sh'"
