# shellcheck shell=bash
# Gemeinsame Hilfe der Betriebsskripte rund um Keycloak. Einbinden NACH dem Wechsel in den Projektordner
# und nach scripts/dc.sh:  source scripts/kc.sh
#
# Das Portal meldet entweder über seinen eigenen Keycloak an (Dienst keycloak, KEYCLOAK_ORIGIN leer) oder
# über den zentralen Keycloak-Cluster (Repo keycloak, KEYCLOAK_ORIGIN=https://login.firma.de in .env).
kc_getenv() { { grep -E "^$1=" .env 2>/dev/null || true; } | tail -1 | cut -d= -f2-; }
# Adresse des zentralen Keycloak (leer = eigener Keycloak im Portal)
kc_origin() { kc_getenv KEYCLOAK_ORIGIN; }
kc_zentral() { [[ -n "$(kc_origin)" ]]; }
kc_realm() { local r; r="$(kc_getenv KEYCLOAK_REALM)"; echo "${r:-itportal}"; }
# Adresse, unter der ein Container im Netz des Backends die Keycloak-API erreicht
kc_url() { if kc_zentral; then echo "$(kc_origin)/auth"; else echo "http://keycloak:8080/auth"; fi; }
# Öffentliche Adresse der Anmeldung (Issuer ohne /realms/…)
kc_public_url() { if kc_zentral; then echo "$(kc_origin)/auth"; else echo "https://$(kc_getenv PORTAL_HOSTNAME)/auth"; fi; }
# CA-Datei, der die Container beim zentralen Keycloak vertrauen (legt prod-setup.sh an)
KC_CA_FILE=secrets/keycloak-zentral/ca.pem

kc_bootstrap_pw() {
  if [[ -s secrets/keycloak_admin_password ]]; then tr -d '\n' < secrets/keycloak_admin_password
  else kc_getenv KEYCLOAK_ADMIN_PASSWORD; fi
}

# Setzt KC_ADMIN_USER, KC_ADMIN_PASSWORD und ggf. KC_ADMIN_OTP (exportiert).
#   eigener Keycloak:    Bootstrap-Konto aus .env/secrets, sonst Abfrage
#   zentraler Keycloak:  immer ein Master-Admin des Clusters – aus der Umgebung oder per Abfrage
#                        (am Anfang kc-bootstrap, Kennwort auf knoten1 in /etc/keycloak/geheim/kc-bootstrap)
kc_admin_login() {
  if ! kc_zentral; then
    KC_ADMIN_USER="${KC_ADMIN_USER:-$(kc_getenv KEYCLOAK_ADMIN_USER)}"
    KC_ADMIN_PASSWORD="${KC_ADMIN_PASSWORD:-$(kc_bootstrap_pw)}"
  fi
  if [[ -z "${KC_ADMIN_PASSWORD:-}" ]]; then
    [[ "${NONINTERACTIVE:-0}" != 1 ]] || { echo "✗ KC_ADMIN_USER und KC_ADMIN_PASSWORD fehlen (NONINTERACTIVE=1)" >&2; return 1; }
    if kc_zentral; then
      echo "Dafür ist ein Admin-Konto des zentralen Keycloak nötig (Realm master). Am Anfang ist das kc-bootstrap,"
      echo "das Kennwort steht auf dem ersten Keycloak-Knoten in /etc/keycloak/geheim/kc-bootstrap."
    fi
    read -r -p "Keycloak-Master-Admin${KC_ADMIN_USER:+ [$KC_ADMIN_USER]}: " _kc_u; KC_ADMIN_USER="${_kc_u:-${KC_ADMIN_USER:-}}"
    read -r -s -p "Kennwort (wird nicht gespeichert): " KC_ADMIN_PASSWORD; echo
    if [[ -z "${KC_ADMIN_OTP:-}" ]]; then
      read -r -p "Einmalcode (nur falls das Konto TOTP eingerichtet hat, sonst leer): " KC_ADMIN_OTP
    fi
  fi
  [[ -n "${KC_ADMIN_USER:-}" && -n "${KC_ADMIN_PASSWORD:-}" ]] || { echo "✗ Anmeldename oder Kennwort fehlt" >&2; return 1; }
  [[ -z "${KC_ADMIN_OTP:-}" || "$KC_ADMIN_OTP" =~ ^[0-9]{6,8}$ ]] || { echo "✗ Einmalcode: 6 bis 8 Ziffern" >&2; return 1; }
  export KC_ADMIN_USER KC_ADMIN_PASSWORD KC_ADMIN_OTP="${KC_ADMIN_OTP:-}"
}

# Führt ein Node-Skript (von stdin) im Backend-Image aus, im Netz des Backends – wie "dc run backend".
# Weitere Argumente (-e NAME …) werden durchgereicht. Beim zentralen Keycloak bekommt der Container die
# CA-Datei mit (Kopie, weil der laufende Backend-Container das Original für sich gekennzeichnet hat).
kc_node() {
  local args=(-e "KC_URL=$(kc_url)" -e "KC_REALM=$(kc_realm)" -e KC_ADMIN_USER -e KC_ADMIN_PASSWORD -e KC_ADMIN_OTP) ca="" rc=0
  export KC_ADMIN_OTP="${KC_ADMIN_OTP:-}"
  if kc_zentral; then
    [[ -s "$KC_CA_FILE" ]] || { echo "✗ $KC_CA_FILE fehlt – zuerst ./scripts/prod-setup.sh (legt die CA-Datei des zentralen Keycloak an)" >&2; return 1; }
    ca="$(mktemp "$PWD/secrets/.kc-ca.XXXXXX")"
    cat "$KC_CA_FILE" > "$ca"; chmod 0444 "$ca"
    args+=(-v "${ca}:/kc-ca.pem:ro,Z" -e NODE_EXTRA_CA_CERTS=/kc-ca.pem)
  fi
  dc run --rm --no-deps -T "${args[@]}" "$@" backend --input-type=module - || rc=$?
  [[ -z "$ca" ]] || rm -f "$ca"
  return "$rc"
}

# frontend/public/config.json: Adresse der Anmeldung für die Oberfläche (leer = /auth auf dem Portal selbst).
# Die Datei wird ins Frontend-Image gebaut – nach einer Änderung neu bauen (prod-setup.sh/update.sh tun das).
kc_write_frontend_config() {
  local cfg=frontend/public/config.json url="" tmp
  kc_zentral && url="$(kc_origin)/auth"
  tmp="$(mktemp)"
  if command -v jq >/dev/null 2>&1; then
    jq --arg u "$url" --arg r "$(kc_realm)" '.keycloakUrl = $u | .realm = $r' "$cfg" > "$tmp"
  elif command -v python3 >/dev/null 2>&1; then
    python3 -I - "$cfg" "$url" "$(kc_realm)" > "$tmp" <<'PY'
import json, sys
d = json.load(open(sys.argv[1], encoding='utf-8'))
d['keycloakUrl'] = sys.argv[2]; d['realm'] = sys.argv[3]
json.dump(d, sys.stdout, ensure_ascii=False, indent=2); print()
PY
  else
    rm -f "$tmp"
    if [[ -n "$url" ]]; then echo "✗ jq oder python3 fehlt – keycloakUrl in $cfg nicht gesetzt" >&2; return 1; fi
    return 0
  fi
  [[ -s "$tmp" ]] || { rm -f "$tmp"; echo "✗ $cfg konnte nicht geschrieben werden" >&2; return 1; }
  cat "$tmp" > "$cfg"; rm -f "$tmp"
}

# COMPOSE_FILE in .env: Zusatzdatei ein- oder austragen (add|remove DATEI), andere Einträge bleiben
kc_compose_file() {
  local mode="$1" file="$2" cur out=() f joined tmp
  cur="$(kc_getenv COMPOSE_FILE)"; cur="${cur:-docker-compose.yml}"
  IFS=: read -ra parts <<< "$cur"
  for f in "${parts[@]}"; do [[ -n "$f" && "$f" != "$file" ]] && out+=("$f"); done
  [[ "$mode" == add ]] && out+=("$file")
  joined="$(IFS=:; echo "${out[*]}")"
  tmp="$(mktemp)"
  grep -vE '^COMPOSE_FILE=' .env > "$tmp" || true
  [[ "$joined" == docker-compose.yml ]] || echo "COMPOSE_FILE=${joined}" >> "$tmp"
  cat "$tmp" > .env; rm -f "$tmp"
}
