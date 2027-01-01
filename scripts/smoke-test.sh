#!/usr/bin/env bash
# Schneller Funktions- und Sicherheits-Check nach Deployment/Update.
set -uo pipefail
cd "$(dirname "$0")/.." || exit 1
# shellcheck source=scripts/dc.sh
source scripts/dc.sh   # dc = docker compose bzw. Podman/Quadlet (scripts/quadlet-ctl)
# shellcheck source=scripts/kc.sh
source scripts/kc.sh   # eigener oder zentraler Keycloak
HOST="$(grep -E '^PORTAL_HOSTNAME=' .env | cut -d= -f2)"
PORT="${PROXY_HTTPS_PORT:-8443}"
BASE="https://${HOST}:${PORT}"
CURL=(curl --noproxy "*" -sk --resolve "${HOST}:${PORT}:127.0.0.1" -o /dev/null -w '%{http_code}')
fail=0
check() { local name="$1" expect="$2" got="$3"; if [[ "$got" == "$expect" ]]; then echo "✓ $name ($got)"; else echo "✗ $name: erwartet $expect, erhalten $got"; fail=1; fi; }

check "Container-Status" "0" "$(dc_states | awk '$3 == "unhealthy"' | grep -c . || true)"
check "SPA erreichbar"            200 "$("${CURL[@]}" "$BASE/")"
check "API ohne Token -> 401"     401 "$("${CURL[@]}" "$BASE/api/me")"
check "API Health"                200 "$("${CURL[@]}" "$BASE/api/health/ready")"
if kc_zentral; then
  # Anmeldung über den zentralen Keycloak: vom Server aus erreichbar, /auth des Portals leitet nur noch um
  kc_curl=(curl --noproxy "*" -s -m 15 -o /dev/null -w '%{http_code}'); [[ -s "$KC_CA_FILE" ]] && kc_curl+=(--cacert "$KC_CA_FILE")
  check "OIDC Discovery (zentraler Keycloak)" 200 "$("${kc_curl[@]}" "$(kc_origin)/auth/realms/$(kc_realm)/.well-known/openid-configuration")"
  check "/auth leitet zum zentralen Keycloak" 302 "$("${CURL[@]}" "$BASE/auth/realms/$(kc_realm)/account/")"
else
  check "OIDC Discovery"            200 "$("${CURL[@]}" "$BASE/auth/realms/$(kc_realm)/.well-known/openid-configuration")"
  check "Keycloak-Metriken gesperrt" 404 "$("${CURL[@]}" "$BASE/auth/metrics")"
fi
check "Unbekannter Host -> 421"   421 "$(curl --noproxy "*" -sk -o /dev/null -w '%{http_code}' "https://127.0.0.1:${PORT}/")"
hdr="$(curl --noproxy "*" -skI --resolve "${HOST}:${PORT}:127.0.0.1" "$BASE/")"
for h in strict-transport-security content-security-policy x-content-type-options x-frame-options referrer-policy; do
  if grep -qi "^$h:" <<<"$hdr"; then echo "✓ Header $h"; else echo "✗ Header $h fehlt"; fail=1; fi
done
if curl --noproxy "*" -sk --tls-max 1.1 --resolve "${HOST}:${PORT}:127.0.0.1" "$BASE/" -o /dev/null 2>/dev/null; then
  echo "✗ TLS ≤ 1.1 wird akzeptiert"; fail=1; else echo "✓ TLS ≤ 1.1 abgelehnt"; fi
exit $fail
