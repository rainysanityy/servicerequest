#!/usr/bin/env bash
# =============================================================================
# Update des Portals im Produktivbetrieb (als Dienstkonto srp in /srv/srp/app).
#
#   ./scripts/update.sh v1.2.0            # /srv/srp/app ist ein Git-Klon: Tag auschecken
#   ./scripts/update.sh /pfad/zur/quelle  # sonst: neue Version aus diesem Verzeichnis übernehmen
#
# Ablauf: Prüfung → verschlüsseltes Backup → neue Version → Images bauen → Neustart
# (Migrationen laufen automatisch) → Smoke-Test. .env, secrets/, proxy/certs/ und das
# hochgeladene Zertifikat (Volume tls) bleiben unverändert.
# Rückweg: ./scripts/update.sh <alte Version> und bei Schemaänderungen restore.sh.
# =============================================================================
set -euo pipefail
cd "$(dirname "$0")/.."
# shellcheck source=scripts/dc.sh
source scripts/dc.sh   # dc = docker compose bzw. Podman/Quadlet (scripts/quadlet-ctl)
# shellcheck source=scripts/kc.sh
source scripts/kc.sh   # eigener oder zentraler Keycloak
target="${1:?Version (Git-Tag) oder Quellverzeichnis angeben}"
getenv() { grep -E "^$1=" .env | head -1 | cut -d= -f2-; }
say() { printf '\n\033[1;35m==> %s\033[0m\n' "$*"; }

[[ $EUID -ne 0 ]] || { echo "Als Dienstkonto srp ausführen, nicht als root."; exit 1; }
[[ -f .env ]] || { echo ".env fehlt – zuerst prod-setup.sh"; exit 1; }

say "1/5 Prüfung vor dem Update"
./scripts/prod-preflight.sh --static

say "2/5 Verschlüsseltes Backup"
if [[ -n "$(getenv BACKUP_AGE_RECIPIENT)" && "$(getenv BACKUP_AGE_RECIPIENT)" != age1replace* ]]; then ./scripts/backup.sh
elif [[ "$(getenv BACKUP_MODE)" == vm ]]; then echo "• Sicherung über die VM – vor dem Update einen VM-Snapshot anlegen!"
else echo "⚠ Backups nicht eingerichtet – Update ohne Sicherung"; fi

say "3/5 Neue Version übernehmen: $target"
before="$(git rev-parse --short HEAD 2>/dev/null || echo unbekannt)"
cfg=frontend/public/config.json
cfg_saved="$(mktemp)"; cp "$cfg" "$cfg_saved"
if [[ -d .git && ! -d "$target" ]]; then
  git checkout --quiet -- "$cfg"   # lokale Anpassung (Support-Kontakt) wird unten wieder eingespielt
  git fetch --tags --quiet origin
  git -c advice.detachedHead=false checkout --quiet "$target"
elif [[ -d "$target" ]]; then
  rsync -a --delete \
    --exclude .git --exclude .env --exclude 'secrets/' --exclude 'proxy/certs/tls.*' \
    --exclude 'keycloak/import/itportal-users-0.json' --exclude 'frontend/public/config.json' \
    "${target%/}/" ./
else
  echo "'$target' ist weder ein Git-Tag (kein Git-Klon) noch ein Verzeichnis."; exit 1
fi
if command -v jq >/dev/null; then
  tmp="$(mktemp)"
  jq --slurpfile old "$cfg_saved" '.supportPhone = $old[0].supportPhone | .supportHours = $old[0].supportHours' "$cfg" > "$tmp" && cat "$tmp" > "$cfg"
  rm -f "$tmp"
fi
rm -f "$cfg_saved"
kc_write_frontend_config   # Adresse der Anmeldung aus .env (KEYCLOAK_ORIGIN), die Datei kommt frisch aus der neuen Version
echo "  $before → $(git rev-parse --short HEAD 2>/dev/null || echo "$target")"

say "4/5 Bauen und neu starten"
if grep -qE '^USE_PREBUILT=1' .env; then ./scripts/fetch-prebuilt.sh; fi   # Netz ohne npm-Zugang
./scripts/init-secrets.sh >/dev/null   # neue Secrets ergänzen (z. B. Grafana), vorhandene bleiben
./scripts/build-ca.sh
./scripts/fix-mount-perms.sh   # umask 027: Repo-Dateien für Container-Benutzer lesbar
dc build --pull   # Bezugsquellen aus .env (KEYCLOAK_IMAGE, BACKEND_RUNTIME)
# Code-Stand für die Anzeige im Portal (Startseite unten)
PORTAL_COMMIT="$(git rev-parse --short HEAD 2>/dev/null || true)"
PORTAL_COMMIT_DATE="$(git log -1 --format=%cI 2>/dev/null || true)"
export PORTAL_COMMIT PORTAL_COMMIT_DATE
dc up -d --remove-orphans
# nginx löst die Upstream-Namen nur beim Start auf: neu erstellte Frontend-/Backend-Container haben neue
# IP-Adressen -> ohne Reload antwortet ein weiterlaufender Proxy mit 502. Reload ist unterbrechungsfrei.
dc exec -T proxy nginx -s reload >/dev/null 2>&1 || dc restart proxy
./scripts/grafana-db-role.sh
host=$(getenv PORTAL_HOSTNAME); port=$(getenv PROXY_HTTPS_PORT); port=${port:-8443}
for _ in $(seq 1 60); do
  code=$(curl --noproxy "*" -sk --resolve "${host}:${port}:127.0.0.1" -o /dev/null -w '%{http_code}' "https://${host}:${port}/api/health/ready" || true)
  [[ "$code" == 200 ]] && break; sleep 5
done

say "5/5 Abnahme"
PROXY_HTTPS_PORT="$port" ./scripts/smoke-test.sh
./scripts/prod-preflight.sh || true
echo "✓ Update abgeschlossen"
