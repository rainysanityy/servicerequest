#!/usr/bin/env bash
# =============================================================================
# Keycloak für das Portal einrichten bzw. abgleichen (idempotent):
#   - Rollen, Gruppen und Clients des Portals anlegen, falls sie im Realm fehlen (zentraler Keycloak)
#   - Zwei-Faktor-Pflicht (TOTP) für UHD und Administration (Flow "browser-mfa")
#   - Grafana-Client, Registrierungsformular, Sprache
#   - optional erstes Portal-Admin-Konto anlegen
#
#   ./scripts/keycloak-setup.sh                         # nur abgleichen
#   ./scripts/keycloak-setup.sh 91234567 max.admin@firma.de "Max" "Admin"   # Benutzername = Personalnummer
#
# Läuft im Backend-Image (Node) im Netz des Backends – kein Zugriff aus dem Admin-Netz nötig.
#
# Eigener Keycloak im Portal: Anmeldung mit KEYCLOAK_ADMIN_USER/-PASSWORD aus .env bzw. secrets/ oder,
# nach Löschung des Bootstrap-Kontos, mit KC_ADMIN_USER/KC_ADMIN_PASSWORD aus der Umgebung.
# Zentraler Keycloak (KEYCLOAK_ORIGIN in .env): fragt nach einem Master-Admin des Clusters (oder
# KC_ADMIN_USER/KC_ADMIN_PASSWORD/KC_ADMIN_OTP aus der Umgebung). Die IP dieses Servers muss dort in
# KC_ADMIN_CIDR stehen, der Realm muss angelegt sein (sudo keycloak-ctl realm-anlegen).
# =============================================================================
set -euo pipefail
cd "$(dirname "$0")/.."
# shellcheck source=scripts/dc.sh
source scripts/dc.sh
# shellcheck source=scripts/kc.sh
source scripts/kc.sh
# Demo/WSL: DEMO_DC="docker compose -f … -f …" statt scripts/quadlet-ctl
if [[ -n "${DEMO_DC:-}" ]]; then read -r -a _demo_dc <<<"$DEMO_DC"; dc() { "${_demo_dc[@]}" "$@"; }; fi

kc_admin_login
PORTAL_HOSTNAME="${PORTAL_HOSTNAME:-$(kc_getenv PORTAL_HOSTNAME)}"; export PORTAL_HOSTNAME
ALLOWED_EMAIL_DOMAINS="${ALLOWED_EMAIL_DOMAINS:-$(kc_getenv ALLOWED_EMAIL_DOMAINS)}"; export ALLOWED_EMAIL_DOMAINS
GRAFANA_OIDC_SECRET="$(cat secrets/grafana_oidc_secret 2>/dev/null || true)"; export GRAFANA_OIDC_SECRET
# Vorlage und Secret für Rollen, Gruppen und Clients des Portals (nur nötig, wenn sie im Realm noch fehlen)
PORTAL_REALM_JSON="$(cat keycloak/import/itportal-realm.json)"; export PORTAL_REALM_JSON
KEYCLOAK_ADMIN_API_SECRET="$(tr -d '\n' < secrets/keycloak_admin_api_secret 2>/dev/null || true)"; export KEYCLOAK_ADMIN_API_SECRET
export FIRST_ADMIN_USERNAME="${1:-}" FIRST_ADMIN_EMAIL="${2:-}" FIRST_ADMIN_FIRSTNAME="${3:-Portal}" FIRST_ADMIN_LASTNAME="${4:-Admin}"

kc_node -e PORTAL_HOSTNAME -e ALLOWED_EMAIL_DOMAINS -e GRAFANA_OIDC_SECRET -e PORTAL_REALM_JSON -e KEYCLOAK_ADMIN_API_SECRET \
  -e FIRST_ADMIN_USERNAME -e FIRST_ADMIN_EMAIL -e FIRST_ADMIN_FIRSTNAME -e FIRST_ADMIN_LASTNAME \
  < scripts/keycloak-setup.mjs
