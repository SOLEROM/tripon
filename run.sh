#!/usr/bin/env bash
# TripOn runner.
#   ./run.sh --dev          dev server (hot reload, loads data/$TRIP live, no compile)
#   ./run.sh                compile + build + serve the installable PWA on the LAN
#                           (also starts the stage-5 sync relay alongside)
#   ./run.sh --build-only   compile + build only (output in dist/)
#   ./run.sh --sync-only    run only the sync relay
# TRIP=<name> selects the trip package under data/ (default: thailand-family-2026)
set -euo pipefail
cd "$(dirname "$0")"

TRIP="${TRIP:-thailand-family-2026}"
export TRIP

case "${1:-}" in
  --dev)
    shift
    exec npm run dev -- --host "$@"
    ;;
  --build-only)
    exec npm run build-trip -- --trip="$TRIP"
    ;;
  --sync-only)
    exec node sync-server/server.mjs
    ;;
  "")
    npm run build-trip -- --trip="$TRIP"
    node sync-server/server.mjs &
    RELAY_PID=$!
    trap 'kill "$RELAY_PID" 2>/dev/null || true' EXIT
    echo "[run.sh] sync relay on :${SYNC_PORT:-8787} (pid $RELAY_PID)"
    npm run preview -- --host --port "${PORT:-4173}"
    ;;
  *)
    grep '^#' "$0" | head -8
    exit 1
    ;;
esac
