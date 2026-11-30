#!/usr/bin/env bash
# Rootless Docker + gehärtete umask 027: git legt Dateien ohne Leserecht für "other" an (0640/0750).
#  - COPY im Image-Build übernimmt diese Rechte -> nginx (101), Backend (65532), Keycloak (1000)
#    können ihre eigene Konfiguration nicht lesen ("unhealthy").
#  - Eingebundene Ordner (db/init, keycloak/import) erscheinen für postgres (70) usw. als fremd.
# Daher: Repo-Inhalt a+rX. Ausgenommen bleiben Geheimnisse (secrets/, .env*, proxy/certs/) – die setzen
# init-secrets.sh/prod-setup.sh selbst (0444-Dateien in 0700-Ordnern). /srv/srp ist für andere Host-Benutzer gesperrt.
set -euo pipefail
cd "$(dirname "$0")/.."
find . \( -path ./.git -o -path ./secrets -o -path ./proxy/certs -o -name '.env' -o -name '.env.*' -o -name node_modules \) -prune \
  -o -exec chmod a+rX {} +
chmod 0700 secrets proxy/certs 2>/dev/null || true
