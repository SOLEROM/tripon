#!/usr/bin/env bash
# One-time HTTPS setup (plan2 decision #4 workaround, generalized to Android):
# browsers only do a real PWA install — standalone window + service worker —
# from a secure origin. This creates a local mkcert CA, trusts it on this
# machine, and issues a cert for this host's names/IPs into certs/.
# run.sh picks certs/ up automatically on its next run.
#
#   ./run.sh --https-setup [extra-hostname-or-ip ...]
#
# Re-run if the server's LAN IP changes (the cert pins the IPs it was issued for).
set -euo pipefail
cd "$(dirname "$0")/.."

if ! command -v mkcert >/dev/null 2>&1; then
  echo "mkcert is not installed. Install it first:" >&2
  echo "  Debian/Ubuntu: sudo apt install mkcert libnss3-tools" >&2
  echo "  macOS:         brew install mkcert" >&2
  exit 1
fi

mkcert -install

names=("$(hostname)" "$(hostname).local" localhost 127.0.0.1)
# every non-loopback IPv4 on this machine (LAN + bridges — extras are harmless)
while read -r ip; do
  [[ -n "$ip" ]] && names+=("$ip")
done < <(hostname -I 2>/dev/null | tr ' ' '\n' | grep -E '^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$' || true)
names+=("$@")

mkdir -p certs
mkcert -cert-file certs/cert.pem -key-file certs/key.pem "${names[@]}"
cp "$(mkcert -CAROOT)/rootCA.pem" certs/rootCA.pem
chmod 600 certs/key.pem

echo
echo "[https-setup] done — cert covers: ${names[*]}"
echo "[https-setup] next: ./run.sh  (serves over HTTPS + prints the phone-onboarding URL)"
