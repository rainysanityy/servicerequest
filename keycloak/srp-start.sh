#!/bin/bash
# Startet Keycloak mit Passwörtern aus Dateien (Podman-Secrets unter /run/secrets) statt aus .env.
# Für jede Variable X mit gesetztem X_FILE wird der Dateiinhalt nach X übernommen.
# Leeres Bootstrap-Passwort = kein Bootstrap-Konto (nach Anlage personalisierter Admins).
set -euo pipefail
aus_datei() {
  local name="$1" datei_var="${1}_FILE" wert
  local datei="${!datei_var:-}"
  [[ -n "$datei" ]] || return 0
  if [[ -r "$datei" ]]; then
    wert="$(<"$datei")"
    export "$name=${wert%$'\n'}"
  else
    echo "srp-start: $datei nicht lesbar ($name bleibt leer)" >&2
  fi
  unset "$datei_var"
}
aus_datei KC_DB_PASSWORD
aus_datei KC_BOOTSTRAP_ADMIN_PASSWORD
aus_datei KEYCLOAK_ADMIN_API_SECRET
if [[ -z "${KC_BOOTSTRAP_ADMIN_PASSWORD:-}" ]]; then
  unset KC_BOOTSTRAP_ADMIN_USERNAME KC_BOOTSTRAP_ADMIN_PASSWORD
fi
exec /opt/keycloak/bin/kc.sh "$@"
