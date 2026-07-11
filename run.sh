#!/usr/bin/env bash
# TripOn runner.
#   ./run.sh                compile + build + serve the installable PWA on the LAN
#                           (also starts the stage-5 sync relay alongside)
#   ./run.sh --dev          dev server (hot reload, loads the trip live, no compile)
#   ./run.sh --build-only   compile + build only (output in dist/)
#   ./run.sh --sync-only    run only the sync relay
#   ./run.sh --https-setup  one-time mkcert setup so phones get a real PWA install
#
# Every mode targets the committed demo1 template at the repo root by default.
# Pass --trip <name> (or --trip=<name>, or TRIP=<name>) to target a real trip
# package under data/<name> instead — data/ is gitignored, it holds personal
# documents that must never be committed.
#   ./run.sh --trip thailand2026
#   ./run.sh --trip thailand2026 --dev
#
# A trip dir with raw material (booking PDFs, planning docs, …) but no
# trip.yaml yet hasn't been authored into a package — run the compiler first:
#   compiler/run.unattended data/thailand2026
set -euo pipefail
cd "$(dirname "$0")"

# Optional config (.env ← .env.example): export everything it sets so the
# relay, the vite build (which bakes SYNC_PORT into the app) and this script
# all see the same values.
if [[ -f .env ]]; then set -a; source .env; set +a; fi

# --trip <name> may appear anywhere; strip it out, keep the mode flag in $@.
TRIP="${TRIP:-demo1}"
ARGS=()
while [[ $# -gt 0 ]]; do
  case "$1" in
    --trip) TRIP="${2:-}"; shift 2 ;;
    --trip=*) TRIP="${1#--trip=}"; shift ;;
    *) ARGS+=("$1"); shift ;;
  esac
done
if [[ ${#ARGS[@]} -gt 0 ]]; then set -- "${ARGS[@]}"; else set --; fi
export TRIP

# The package dir the sync relay writes back into: real trips live under
# data/<name> (gitignored); the demo1 template lives at the repo root.
if [[ -d "data/$TRIP" ]]; then
  export SYNC_TRIP_DIR="data/$TRIP"
else
  export SYNC_TRIP_DIR="$TRIP"
fi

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

# The relay port must be free before we spend minutes building an app that
# has that port baked in (syncClient's RELAY_PORT). Fail fast with the fix.
require_free_sync_port() {
  local port="${SYNC_PORT:-8787}"
  if (exec 3<>"/dev/tcp/127.0.0.1/$port") 2>/dev/null; then
    exec 3>&- || true
    echo
    echo "[run.sh] port $port is already in use — the sync relay cannot start."
    echo "[run.sh] A previous run.sh still running? Stop it and rerun. Another"
    echo "[run.sh] program owning the port? Set SYNC_PORT=<free port> in .env"
    echo "[run.sh] (see .env.example) and rerun: the build bakes the port into"
    echo "[run.sh] the app, so phones pick it up on their next auto-update."
    echo
    exit 1
  fi
}

# --dev / --build-only / the default build all need a compiled trip.yaml.
# A trip dir with raw material dropped in (booking PDFs, planning docs, …)
# but no trip.yaml yet hasn't been through the authoring step — fail fast
# with that diagnosis instead of a buried Zod/YAML parse error.
require_trip_yaml() {
  if [[ -f "$SYNC_TRIP_DIR/trip.yaml" ]]; then return; fi
  echo
  if [[ -d "$SYNC_TRIP_DIR" ]]; then
    echo "[run.sh] \"$TRIP\" has not been compiled into a trip package yet."
    echo "[run.sh] $SYNC_TRIP_DIR/ has raw material (documents, PDFs, …) but no trip.yaml."
  else
    echo "[run.sh] no trip package \"$TRIP\" — looked in data/$TRIP/ and $TRIP/"
  fi
  echo "[run.sh] author it first: compiler/run.unattended $SYNC_TRIP_DIR"
  echo "[run.sh] (raw docs -> trip.yaml + checklist.yaml + documents/ + trivia/; see"
  echo "[run.sh] compiler/compilePrompt.md and compiler/compileTrivia.md for the workflow)."
  echo
  exit 1
}

case "${1:-}" in
  --dev)
    shift
    require_trip_yaml
    enable_https_env
    exec npm run dev -- --host "$@"
    ;;
  --build-only)
    require_trip_yaml
    exec npm run build-trip -- --trip="$TRIP"
    ;;
  --sync-only)
    require_free_sync_port
    enable_https_env
    exec node sync-server/server.mjs
    ;;
  --https-setup)
    shift
    exec bash tools/https-setup.sh "$@"
    ;;
  "")
    require_trip_yaml
    require_free_sync_port
    npm run build-trip -- --trip="$TRIP"
    enable_https_env

    PIDS=()
    trap 'kill "${PIDS[@]}" 2>/dev/null || true' EXIT

    node sync-server/server.mjs &
    PIDS+=($!)
    echo "[run.sh] sync relay on :${SYNC_PORT:-8787}"

    if have_certs; then
      APP_URL="https://$(lan_ip):${PORT:-4173}"
      onboard_port="${ONBOARD_PORT:-8080}"
      if (exec 3<>"/dev/tcp/127.0.0.1/$onboard_port") 2>/dev/null; then
        exec 3>&- || true
        echo
        echo "[run.sh] onboarding port $onboard_port is already in use by another"
        echo "[run.sh] program — NOT starting the CA-install page (its QR would point"
        echo "[run.sh] at that other app). Set ONBOARD_PORT=<free port> in .env (see"
        echo "[run.sh] .env.example) and rerun. The trip app itself is unaffected:"
        echo "[run.sh] already set up? app at:  $APP_URL"
        echo
      else
        ONBOARD_URL="http://$(lan_ip):$onboard_port"
        node tools/onboard-server.mjs --ca=certs/rootCA.pem \
          --app-url="$APP_URL" --port="$onboard_port" &
        PIDS+=($!)
        echo
        echo "[run.sh] new phone? scan / open:  $ONBOARD_URL"
        npx --no-install qrcode "$ONBOARD_URL" 2>/dev/null || true
        echo "[run.sh] already set up? app at:  $APP_URL"
        echo
      fi
    else
      echo "[run.sh] serving plain HTTP — phones get a browser shortcut, not a"
      echo "[run.sh] real app install. Run ./run.sh --https-setup once to fix."
    fi

    npm run preview -- --host --port "${PORT:-4173}"
    ;;
  *)
    awk '/^#/{print; next} {exit}' "$0"
    exit 1
    ;;
esac
