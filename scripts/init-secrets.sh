#!/usr/bin/env bash
# =============================================================================
# Erzeugt zufällige Secrets (Dateien in secrets/, als Podman-Secrets eingebunden) – vor dem 1. Start
# und bei jedem Update (ergänzt nur Fehlendes, übernimmt alte Keycloak-Werte aus .env).
# Bereits vorhandene Secrets werden NICHT überschrieben.
# =============================================================================
set -euo pipefail
cd "$(dirname "$0")/.."

umask 077

# --bootstrap-aus: Bootstrap-Passwort von Keycloak leeren (nach Anlage personalisierter Admins)
if [[ "${1:-}" == --bootstrap-aus ]]; then
  f=secrets/keycloak_admin_password
  [[ -e "$f" ]] && chmod u+w "$f"
  : > "$f"; chmod 0444 "$f"
  sed -i '/^KEYCLOAK_ADMIN_PASSWORD=/d' .env 2>/dev/null || true
  echo "✓ Bootstrap-Passwort geleert – wirkt beim nächsten Keycloak-Start (Konto in Keycloak selbst löschen)"
  exit 0
fi
mkdir -p secrets
chmod 700 secrets

gen() { openssl rand -base64 48 | tr -d '/+=\n' | cut -c1-40; }

for name in postgres_superuser_password portal_migrator_db_password portal_app_db_password \
            grafana_db_password grafana_oidc_secret grafana_admin_password grafana_secret_key; do
  f="secrets/${name}"
  if [[ -s "$f" ]]; then
    echo "• $f existiert bereits – unverändert"
  else
    gen > "$f"
    echo "✓ $f erzeugt"
  fi
  # Rootless-Docker: Container-UIDs (z. B. 70/65532) liegen im subuid-Bereich und
  # müssen die Datei lesen können. Schutz erfolgt über das Verzeichnis (0700).
  chmod 0444 "$f"
done

neue_env=no
if [[ ! -f .env ]]; then
  cp .env.example .env
  chmod 600 .env
  neue_env=yes
  echo "✓ .env aus Vorlage erstellt"
  echo "  → PORTAL_HOSTNAME, ADMIN_ALLOW_CIDR, ALLOWED_EMAIL_DOMAINS und BACKUP_AGE_RECIPIENT in .env anpassen!"
else
  echo "• .env existiert bereits – unverändert"
fi

# Keycloak-Passwörter liegen als Secret-Dateien vor, nicht mehr in .env.
# Ältere Installationen: vorhandene Werte aus .env übernehmen (DB-Passwort muss gleich bleiben!) und Zeile entfernen.
env_wert() { grep -E "^$1=" .env 2>/dev/null | tail -1 | cut -d= -f2- || true; }
uebernehmen() {   # SECRET-DATEI ENV-NAME LEER_ERLAUBT
  local f="secrets/$1" v
  v="$(env_wert "$2")"
  [[ "$v" == *CHANGE_ME* ]] && v=""
  if [[ -e "$f" ]]; then
    echo "• $f existiert bereits – unverändert"
  elif [[ -n "$v" ]]; then
    printf '%s' "$v" > "$f"; echo "✓ $f aus .env übernommen"
  elif [[ "$3" == leer && "$neue_env" == no ]] && ! grep -qE "^$2=" .env; then
    : > "$f"; echo "✓ $f leer angelegt ($2 war schon aus .env entfernt)"
  else
    gen > "$f"; echo "✓ $f erzeugt"
  fi
  chmod 0444 "$f"
  if grep -qE "^$2=" .env; then
    sed -i "/^$2=/d" .env
    echo "✓ $2 aus .env entfernt (steht jetzt in $f)"
  fi
}
uebernehmen keycloak_db_password      KEYCLOAK_DB_PASSWORD      nie
uebernehmen keycloak_admin_api_secret KEYCLOAK_ADMIN_API_SECRET nie
uebernehmen keycloak_admin_password   KEYCLOAK_ADMIN_PASSWORD   leer
