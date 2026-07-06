#!/usr/bin/env bash
# TripOn runner.
#   ./run.sh --dev          dev server (hot reload, loads data/$TRIP live, no compile)
#   ./run.sh                compile + build + serve the installable PWA on the LAN
#                           (also starts the stage-5 sync relay alongside)
#   ./run.sh --build-only   compile + build only (output in dist/)
#   ./run.sh --sync-only    run only the sync relay
#   ./run.sh --https-setup  one-time mkcert setup so phones get a real PWA install
# TRIP=<name> selects the trip package under data/ (default: thailand-family-2026)
set -euo pipefail
cd "$(dirname "$0")"

TRIP="${TRIP:-thailand-family-2026}"
export TRIP
# lets the sync relay write family-added tasks back into data/$TRIP/checklist.yaml
export SYNC_TRIP_DIR="data/$TRIP"

# HTTPS is required for a real PWA install (standalone window + offline);
# ./run.sh --https-setup creates certs/. Env-gated (TRIPON_HTTPS) rather than
# file-gated inside vite.config.ts so Playwright's plain-HTTP localhost
# webServer keeps working regardless of certs/ existing.
have_certs() { [[ -f certs/cert.pem && -f certs/key.pem ]]; }
enable_https_env() {
  if have_certs; then
    export TRIPON_HTTPS=1
    export SYNC_CERT=certs/cert.pem SYNC_KEY=certs/key.pem
  fi
}

# The IP phones can actually reach: the default-route source address.
# (`hostname -I` lists docker/VM bridge IPs first on multi-homed hosts.)
lan_ip() {
  ip route get 1.1.1.1 2>/dev/null | grep -oP 'src \K[0-9.]+' \
    || hostname -I 2>/dev/null | awk '{print $1}'
}

case "${1:-}" in
  --dev)
    shift
    enable_https_env
    exec npm run dev -- --host "$@"
    ;;
  --build-only)
    exec npm run build-trip -- --trip="$TRIP"
    ;;
  --sync-only)
    enable_https_env
    exec node sync-server/server.mjs
    ;;
  --https-setup)
    shift
    exec bash tools/https-setup.sh "$@"
    ;;
  "")
    npm run build-trip -- --trip="$TRIP"
    enable_https_env

    PIDS=()
    trap 'kill "${PIDS[@]}" 2>/dev/null || true' EXIT

    node sync-server/server.mjs &
    PIDS+=($!)
    echo "[run.sh] sync relay on :${SYNC_PORT:-8787}"

    if have_certs; then
      APP_URL="https://$(lan_ip):${PORT:-4173}"
      ONBOARD_URL="http://$(lan_ip):${ONBOARD_PORT:-8080}"
      node tools/onboard-server.mjs --ca=certs/rootCA.pem \
        --app-url="$APP_URL" --port="${ONBOARD_PORT:-8080}" &
      PIDS+=($!)
      echo
      echo "[run.sh] new phone? scan / open:  $ONBOARD_URL"
      npx --no-install qrcode "$ONBOARD_URL" 2>/dev/null || true
      echo "[run.sh] already set up? app at:  $APP_URL"
      echo
    else
      echo "[run.sh] serving plain HTTP — phones get a browser shortcut, not a"
      echo "[run.sh] real app install. Run ./run.sh --https-setup once to fix."
    fi

    npm run preview -- --host --port "${PORT:-4173}"
    ;;
  *)
    grep '^#' "$0" | head -9
    exit 1
    ;;
esac
