#!/usr/bin/env bash
# =============================================================================
# Portal-Konten (Realm itportal) auflisten oder ein temporäres Passwort setzen.
#   ./scripts/reset-password.sh              # Benutzer auflisten
#   ./scripts/reset-password.sh max.muster   # neues temporäres Passwort (wird abgefragt)
# Beim nächsten Login muss der Benutzer ein eigenes Passwort wählen (ggf. TOTP einrichten).
# =============================================================================
set -euo pipefail
cd "$(dirname "$0")/.."
# shellcheck source=scripts/dc.sh
source scripts/dc.sh   # dc = docker compose bzw. Podman/Quadlet (scripts/quadlet-ctl)
# shellcheck source=scripts/kc.sh
source scripts/kc.sh   # eigener oder zentraler Keycloak
getenv() { grep -E "^$1=" .env 2>/dev/null | head -1 | cut -d= -f2-; }
if kc_zentral; then
  echo "Das Portal meldet über den zentralen Keycloak an ($(kc_origin)) – dieses Skript arbeitet nur mit dem" >&2
  echo "eigenen Keycloak des Portals. Kennwort zurücksetzen: im Portal unter Administration → Benutzer & Rollen" >&2
  echo "oder in der Admin-Konsole $(kc_origin)/auth/admin/ (Realm $(kc_realm))." >&2
  exit 1
fi
KCU="$(getenv KEYCLOAK_ADMIN_USER)"; KCU="${KCU:-kc-bootstrap}"
KCP="$(kc_bootstrap_pw)"
REALM="$(getenv KEYCLOAK_REALM)"; REALM="${REALM:-itportal}"
[[ -n "$KCP" ]] || { echo "Bootstrap-Passwort fehlt (secrets/keycloak_admin_password leer)" >&2; exit 1; }

kc() { dc exec -T keycloak /opt/keycloak/bin/kcadm.sh "$@" --config /tmp/kcadm.cfg; }
trap 'dc exec -T keycloak rm -f /tmp/kcadm.cfg >/dev/null 2>&1 || true' EXIT
kc config credentials --server http://localhost:8080/auth --realm master --user "$KCU" --password "$KCP" >/dev/null

if [[ -z "${1:-}" ]]; then
  echo "Konten im Realm $REALM:"
  kc get users -r "$REALM" --fields username,email,enabled --format csv --noquotes | sed 's/^/  /'
  exit 0
fi

read -r -s -p "Neues temporäres Passwort für $1: " pw1; echo
read -r -s -p "Wiederholen: " pw2; echo
[[ "$pw1" == "$pw2" && ${#pw1} -ge 12 ]] || { echo "Passwörter ungleich oder kürzer als 12 Zeichen." >&2; exit 1; }
kc set-password -r "$REALM" --username "$1" --new-password "$pw1" --temporary
echo "✓ Temporäres Passwort für $1 gesetzt – beim nächsten Login ändern."
