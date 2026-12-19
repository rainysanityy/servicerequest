#!/usr/bin/env bash
# =============================================================================
# Keycloak-Nacharbeiten für den Produktivbetrieb (idempotent):
#   - Zwei-Faktor-Pflicht (TOTP) für UHD und Administration (Flow "browser-mfa")
#   - optional erstes Portal-Admin-Konto anlegen
#
#   ./scripts/keycloak-setup.sh                         # nur MFA-Pflicht
#   ./scripts/keycloak-setup.sh 91234567 max.admin@firma.de "Max" "Admin"   # Benutzername = Personalnummer
#
# Läuft im Backend-Image (Node) im internen Docker-Netz – kein Zugriff aus dem
# Admin-Netz nötig. Anmeldung mit KEYCLOAK_ADMIN_USER/-PASSWORD aus .env oder,
# nach Löschung des Bootstrap-Kontos, mit KC_ADMIN_USER/KC_ADMIN_PASSWORD aus der Umgebung.
# =============================================================================
set -euo pipefail
cd "$(dirname "$0")/.."

if [[ -n "${DEMO_DC:-}" ]]; then read -r -a dc <<<"$DEMO_DC"; else dc=("$PWD/scripts/quadlet-ctl" compose); fi
getenv() { grep -E "^$1=" .env 2>/dev/null | head -1 | cut -d= -f2-; }
kc_bootstrap_pw() { if [[ -s secrets/keycloak_admin_password ]]; then tr -d '\n' < secrets/keycloak_admin_password; else getenv KEYCLOAK_ADMIN_PASSWORD; fi; }

KC_ADMIN_USER="${KC_ADMIN_USER:-$(getenv KEYCLOAK_ADMIN_USER)}"
KC_ADMIN_PASSWORD="${KC_ADMIN_PASSWORD:-$(kc_bootstrap_pw)}"
if [[ -z "$KC_ADMIN_PASSWORD" ]]; then
  read -r -p "Keycloak-Master-Admin: " KC_ADMIN_USER
  read -r -s -p "Passwort: " KC_ADMIN_PASSWORD; echo
fi
export KC_ADMIN_USER KC_ADMIN_PASSWORD
KC_REALM="$(getenv KEYCLOAK_REALM)"; KC_REALM="${KC_REALM:-itportal}"; export KC_REALM
PORTAL_HOSTNAME="${PORTAL_HOSTNAME:-$(getenv PORTAL_HOSTNAME)}"; export PORTAL_HOSTNAME
ALLOWED_EMAIL_DOMAINS="${ALLOWED_EMAIL_DOMAINS:-$(getenv ALLOWED_EMAIL_DOMAINS)}"; export ALLOWED_EMAIL_DOMAINS
GRAFANA_OIDC_SECRET="$(cat secrets/grafana_oidc_secret 2>/dev/null || true)"; export GRAFANA_OIDC_SECRET
export FIRST_ADMIN_USERNAME="${1:-}" FIRST_ADMIN_EMAIL="${2:-}" FIRST_ADMIN_FIRSTNAME="${3:-Portal}" FIRST_ADMIN_LASTNAME="${4:-Admin}"

"${dc[@]}" run --rm --no-deps -T \
  -e KC_URL=http://keycloak:8080/auth -e KC_REALM -e PORTAL_HOSTNAME -e ALLOWED_EMAIL_DOMAINS -e KC_ADMIN_USER -e KC_ADMIN_PASSWORD -e GRAFANA_OIDC_SECRET \
  -e FIRST_ADMIN_USERNAME -e FIRST_ADMIN_EMAIL -e FIRST_ADMIN_FIRSTNAME -e FIRST_ADMIN_LASTNAME \
  backend --input-type=module - < scripts/keycloak-setup.mjs
