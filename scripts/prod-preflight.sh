#!/usr/bin/env bash
# =============================================================================
# Go-Live-Prüfung: findet Konfigurationen, die im Produktivbetrieb nicht sein dürfen.
#   ./scripts/prod-preflight.sh            # alle Prüfungen
#   ./scripts/prod-preflight.sh --static   # nur Dateien/Konfiguration (vor dem 1. Start)
# Exit-Code 1 bei mindestens einem Fehler (✗). Warnungen (⚠) blockieren nicht.
# =============================================================================
set -uo pipefail
cd "$(dirname "$0")/.." || exit 1
# shellcheck source=scripts/dc.sh
source scripts/dc.sh   # dc = docker compose bzw. Podman/Quadlet (scripts/quadlet-ctl)

STATIC=false; [[ "${1:-}" == "--static" ]] && STATIC=true
errors=0; warnings=0; host=""
ok()   { printf '  \033[32m✓\033[0m %s\n' "$*"; }
err()  { printf '  \033[31m✗\033[0m %s\n' "$*"; errors=$((errors + 1)); }
warn() { printf '  \033[33m⚠\033[0m %s\n' "$*"; warnings=$((warnings + 1)); }
# shellcheck source=scripts/kc.sh
source scripts/kc.sh   # eigener oder zentraler Keycloak
getenv() { grep -E "^$1=" .env 2>/dev/null | head -1 | cut -d= -f2-; }
section() { printf '\n\033[1m%s\033[0m\n' "$*"; }

# ------------------------------------------------------------------ .env
section "Konfiguration (.env)"
if [[ ! -f .env ]]; then
  err ".env fehlt – ./scripts/prod-setup.sh oder ./scripts/init-secrets.sh ausführen"
else
  perm=$(stat -c %a .env)
  [[ "$perm" == 600 ]] && ok ".env Rechte 600" || err ".env hat Rechte $perm (erwartet 600: chmod 600 .env)"
  if grep -q 'CHANGE_ME' .env; then err "Platzhalter CHANGE_ME in .env: $(grep -o '^[A-Z_]*=CHANGE_ME' .env | cut -d= -f1 | tr '\n' ' ')"; else ok "keine CHANGE_ME-Platzhalter"; fi

  host=$(getenv PORTAL_HOSTNAME)
  if [[ -z "$host" || "$host" == localhost || "$host" == *example* ]]; then err "PORTAL_HOSTNAME=$host ist kein produktiver Name"
  elif [[ "$host" =~ ^[0-9]{1,3}(\.[0-9]{1,3}){3}$ ]]; then warn "PORTAL_HOSTNAME=$host ist eine IP – vorläufig; mit DNS-Eintrag den Namen setzen und prod-setup.sh erneut ausführen"
  else ok "PORTAL_HOSTNAME=$host"; fi

  dom=$(getenv ALLOWED_EMAIL_DOMAINS)
  if [[ -z "$dom" ]]; then warn "ALLOWED_EMAIL_DOMAINS leer – Selbstregistrierung mit beliebiger Domain erhält Zugriff"
  elif [[ "$dom" == *example.* ]]; then err "ALLOWED_EMAIL_DOMAINS=$dom enthält Beispiel-Domain"
  else ok "ALLOWED_EMAIL_DOMAINS=$dom"; fi

  cidr=$(getenv ADMIN_ALLOW_CIDR)
  if kc_zentral; then
    # Anmeldung über den zentralen Keycloak: die Admin-Konsole liegt dort (KC_ADMIN_CIDR), nicht im Portal
    kco=$(kc_origin)
    if [[ "$kco" =~ ^https://[A-Za-z0-9.-]+(:[0-9]+)?$ && "$kco" != *example* ]]; then ok "Anmeldung über den zentralen Keycloak: $kco"
    else err "KEYCLOAK_ORIGIN=$kco muss https://name[:port] sein (ohne Pfad, kein Beispielwert)"; fi
    if [[ ":$(getenv COMPOSE_FILE):" == *":docker-compose.keycloak-zentral.yml:"* ]]; then ok "COMPOSE_FILE enthält docker-compose.keycloak-zentral.yml"
    else err "KEYCLOAK_ORIGIN ist gesetzt, aber docker-compose.keycloak-zentral.yml fehlt in COMPOSE_FILE (./scripts/prod-setup.sh erneut ausführen)"; fi
    if [[ -s "$KC_CA_FILE" ]] && grep -q 'BEGIN CERTIFICATE' "$KC_CA_FILE"; then ok "CA-Datei für den zentralen Keycloak vorhanden ($KC_CA_FILE)"
    else err "$KC_CA_FILE fehlt oder ist kein PEM (./scripts/prod-setup.sh erneut ausführen)"; fi
  elif [[ ":$(getenv COMPOSE_FILE):" == *":docker-compose.keycloak-zentral.yml:"* ]]; then
    err "docker-compose.keycloak-zentral.yml steht in COMPOSE_FILE, aber KEYCLOAK_ORIGIN ist leer"
  elif [[ "$cidr" == all ]]; then warn "Keycloak-Admin-Konsole aus allen Netzen erreichbar – Schutz über Passwort + TOTP-Pflicht (keycloak-setup.sh); optional ADMIN_ALLOW_CIDR auf ein Admin-Netz setzen"
  elif [[ ! "$cidr" =~ ^([0-9]{1,3}\.){3}[0-9]{1,3}/[0-9]{1,2}$ ]]; then err "ADMIN_ALLOW_CIDR=$cidr ist kein IPv4-CIDR oder 'all'"
  elif [[ "$cidr" == 0.0.0.0/* || "${cidr#*/}" -lt 16 ]]; then err "ADMIN_ALLOW_CIDR=$cidr ist zu weit gefasst (Admin-Netz angeben)"
  else ok "ADMIN_ALLOW_CIDR=$cidr"; fi

  age=$(getenv BACKUP_AGE_RECIPIENT)
  if [[ "$(getenv BACKUP_MODE)" == vm ]]; then ok "Sicherung über die VM (eigene Portal-Backups aus)"
  elif [[ -z "$age" || "$age" == age1replace* ]]; then warn "Backups nicht eingerichtet (BACKUP_AGE_RECIPIENT leer, BACKUP_MODE nicht vm)"
  elif [[ "$age" =~ ^age1[0-9a-z]{58}$ ]]; then ok "BACKUP_AGE_RECIPIENT gesetzt"
    command -v age >/dev/null && ok "age installiert" || err "age nicht installiert (sudo dnf install age)"
  else err "BACKUP_AGE_RECIPIENT ist kein gültiger age-Public-Key"; fi

  ! kc_zentral && [[ -n "$(kc_bootstrap_pw)" ]] && warn "Bootstrap-Passwort noch gesetzt (secrets/keycloak_admin_password) – nach Anlage personalisierter Keycloak-Admins Bootstrap-Konto löschen und Passwort leeren: ./scripts/init-secrets.sh --bootstrap-aus"
  [[ "$(getenv DB_SSLMODE)" == disable ]] && ok "DB_SSLMODE=disable (DB nur im internen Docker-Netz)"
fi

# --------------------------------------------------------------- Secrets
section "Secrets"
for s in postgres_superuser_password portal_migrator_db_password portal_app_db_password \
         grafana_db_password grafana_oidc_secret grafana_admin_password grafana_secret_key; do
  if [[ -s "secrets/$s" ]] && (( $(wc -c < "secrets/$s") >= 24 )); then ok "secrets/$s"; else err "secrets/$s fehlt oder zu kurz"; fi
done
[[ -d secrets && "$(stat -c %a secrets)" == 700 ]] && ok "secrets/ Rechte 700" || err "secrets/ muss Rechte 700 haben"

# ------------------------------------------------------------ Zertifikat
section "TLS-Zertifikat"
crt=proxy/certs/tls.crt; key=proxy/certs/tls.key
if [[ ! -s "$crt" || ! -s "$key" ]]; then
  err "proxy/certs/tls.crt bzw. tls.key fehlen"
else
  subj=$(openssl x509 -in "$crt" -noout -subject -nameopt RFC2253 2>/dev/null | sed 's/^subject=//')
  iss=$(openssl x509 -in "$crt" -noout -issuer -nameopt RFC2253 2>/dev/null | sed 's/^issuer=//')
  if [[ "$subj" == "$iss" ]]; then warn "Server-Zertifikat ist selbstsigniert (vorläufig) – Browser zeigen eine Warnung; unter Administration → Zertifikat ein .p12 der PKI hochladen"
  else ok "ausgestellt von: $iss"; fi
  if [[ "${host:-}" =~ ^[0-9]{1,3}(\.[0-9]{1,3}){3}$ ]]; then chkopt=-checkip; else chkopt=-checkhost; fi
  if [[ -n "${host:-}" ]] && openssl x509 -in "$crt" -noout "$chkopt" "$host" 2>/dev/null | grep -q 'does match'; then ok "Zertifikat gilt für $host"
  else err "Zertifikat passt nicht zu PORTAL_HOSTNAME=${host:-?}"; fi
  if openssl x509 -in "$crt" -noout -checkend $((30 * 86400)) >/dev/null; then ok "gültig bis $(openssl x509 -in "$crt" -noout -enddate | cut -d= -f2)"
  else err "Zertifikat läuft in weniger als 30 Tagen ab"; fi
  if [[ "$(openssl x509 -in "$crt" -noout -pubkey | openssl sha256)" == "$(openssl pkey -in "$key" -pubout 2>/dev/null | openssl sha256)" ]]; then ok "privater Schlüssel passt zum Zertifikat"
  else err "privater Schlüssel passt nicht zum Zertifikat"; fi
  bits=$(openssl x509 -in "$crt" -noout -text | grep -oE 'Public-Key: \(([0-9]+) bit' | grep -oE '[0-9]+')
  alg=$(openssl x509 -in "$crt" -noout -text | grep -m1 'Public Key Algorithm' | awk -F': ' '{print $2}')
  if [[ "$alg" == rsaEncryption && "${bits:-0}" -lt 3072 ]]; then warn "RSA-Schlüssel mit $bits bit (BSI TR-02102: ≥ 3072 bit empfohlen)"; else ok "Schlüssel: $alg ${bits:-} bit"; fi
fi

# ----------------------------------------------------------- Demo-Reste
section "Demo-/Testreste"
if kc_zentral; then ok "kein Realm-Import (Anmeldung über den zentralen Keycloak)"
elif [[ -e keycloak/import/itportal-users-0.json ]]; then err "Demo-Benutzer liegen in keycloak/import/ (rm keycloak/import/itportal-users-0.json)"
else ok "keine Demo-Benutzer im Realm-Import"; fi
[[ -f backend/package-lock.json && -f frontend/package-lock.json ]] && ok "package-lock.json vorhanden (reproduzierbare Builds)" || warn "package-lock.json fehlt – Builds nicht reproduzierbar"

# ----------------------------------------------------------- Plattform
section "Plattform"
if command -v getenforce >/dev/null; then
  [[ "$(getenforce)" == Enforcing ]] && ok "SELinux enforcing" || err "SELinux ist $(getenforce) (erwartet Enforcing)"
else warn "getenforce nicht vorhanden – kein Fedora/RHEL?"; fi
if command -v firewall-cmd >/dev/null && firewall-cmd --state >/dev/null 2>&1; then ok "firewalld aktiv"; else warn "firewalld nicht aktiv/prüfbar"; fi
if [[ "$(dc_runtime)" == podman ]]; then
  if podman info --format '{{.Host.Security.Rootless}}' 2>/dev/null | grep -qx true; then ok "Podman läuft rootless (Quadlet)"
  else warn "Podman läuft nicht rootless (Härtung: fedora-hardening/scripts/harden.sh)"; fi
elif docker info --format '{{json .SecurityOptions}}' 2>/dev/null | grep -q rootless; then ok "Docker läuft rootless (Bestandsserver – Umstieg auf AlmaLinux/Podman geplant)"
else warn "Docker läuft nicht rootless (Härtung: fedora-hardening/scripts/harden.sh)"; fi
if [[ "$(getenv BACKUP_MODE)" == vm ]]; then :
elif systemctl is-enabled srp-backup.timer >/dev/null 2>&1; then ok "Backup-Timer aktiviert"; else warn "srp-backup.timer nicht aktiviert"; fi

# --------------------------------------------------------------- Laufzeit
if ! $STATIC; then
  section "Laufender Betrieb"
  if dc_states 2>/dev/null | grep -q .; then
    # Dienste im Zustand "starting" (z. B. Proxy direkt nach Reload/Neustart) bis zu 90 s abwarten
    for _ in $(seq 1 30); do
      dc_states | awk '{print $3}' | grep -qx starting || break
      sleep 3
    done
    bad=$(dc_states | awk '$1!="migrate" && ($2!="running" || ($3!="" && $3!="healthy"))')
    [[ -z "$bad" ]] && ok "alle Dienste laufen und sind healthy" || err "Dienste nicht gesund: $(echo "$bad" | tr '\n' ';')"
    pw="$(cat secrets/postgres_superuser_password 2>/dev/null)"; dbn="$(getenv PORTAL_DB_NAME)"
    demo=$(dc exec -T -e PGPASSWORD="$pw" db psql -U postgres -d "${dbn:-portal}" -tAc \
      "SELECT count(*) FROM portal.user_profiles WHERE sub LIKE 'demo-%'" 2>/dev/null | tr -d '[:space:]')
    if [[ "$demo" == 0 ]]; then ok "keine Demo-Daten in der Datenbank"
    elif [[ -n "$demo" ]]; then err "$demo Demo-Profile in der Datenbank (Demo-Daten geladen – Datenbank neu aufsetzen)"
    else warn "Datenbank nicht abfragbar"; fi
    testt=$(dc exec -T -e PGPASSWORD="$pw" db psql -U postgres -d "${dbn:-portal}" -tAc \
      "SELECT count(*) FROM portal.tickets WHERE form_data ? '_test'" 2>/dev/null | tr -d '[:space:]')
    if [[ "$testt" == 0 ]]; then ok "keine Test-Tickets (load-test-tickets.sh)"
    elif [[ -n "$testt" ]]; then err "$testt Test-Tickets vorhanden – entfernen mit ./scripts/load-test-tickets.sh --remove"; fi
    realm=$(kc_realm)
    issuer="$(kc_public_url)/realms/${realm}"
    port=$(getenv PROXY_HTTPS_PORT); port=${port:-8443}
    served=$(openssl s_client -connect "127.0.0.1:${port}" -servername "$host" </dev/null 2>/dev/null | openssl x509 2>/dev/null)
    if [[ -n "$served" ]]; then
      s_subj=$(openssl x509 -noout -subject -nameopt RFC2253 <<<"$served" | sed 's/^subject=//')
      s_iss=$(openssl x509 -noout -issuer -nameopt RFC2253 <<<"$served" | sed 's/^issuer=//')
      if [[ "$s_subj" == "$s_iss" ]]; then warn "ausgeliefertes Zertifikat ist selbstsigniert (vorläufig)"; else ok "ausgeliefertes Zertifikat: $s_iss"; fi
      openssl x509 -noout -checkend $((30 * 86400)) <<<"$served" >/dev/null && ok "ausgeliefertes Zertifikat > 30 Tage gültig" || err "ausgeliefertes Zertifikat läuft in weniger als 30 Tagen ab"
    else warn "ausgeliefertes Zertifikat nicht abrufbar"; fi
    if kc_zentral; then
      # vom Server aus, mit der hinterlegten CA-Datei (dieselbe Prüfung wie Backend und Grafana)
      if curl --noproxy "*" -s -m 15 --cacert "$KC_CA_FILE" "${issuer}/.well-known/openid-configuration" | grep -q "\"issuer\":\"${issuer}\""; then
        ok "Zentraler Keycloak erreichbar, Issuer $issuer"
      else err "Zentraler Keycloak nicht erreichbar oder Issuer stimmt nicht (erwartet $issuer) – DNS, Firewall, CA-Datei $KC_CA_FILE, KC_HOSTNAME des Clusters prüfen"; fi
      if dc logs --since 10m backend 2>/dev/null | grep -q 'auth_unavailable'; then warn "Backend meldete in den letzten 10 Minuten, dass der Anmeldedienst nicht erreichbar war (sudo srp-ctl logs backend)"; fi
    elif curl --noproxy "*" -sk --resolve "${host}:${port}:127.0.0.1" "https://${host}:${port}/auth/realms/${realm}/.well-known/openid-configuration" | grep -q "\"issuer\":\"${issuer}\""; then
      ok "Keycloak-Issuer $issuer"
    else err "Keycloak-Issuer stimmt nicht (erwartet $issuer)"; fi
  else
    warn "Stack läuft nicht – Laufzeitprüfungen übersprungen"
  fi
fi

printf '\n'
if (( errors > 0 )); then
  printf '\033[31m%d Fehler\033[0m, %d Warnungen – NICHT produktiv setzen.\n' "$errors" "$warnings"; exit 1
fi
printf '\033[32mKeine Fehler\033[0m, %d Warnungen.\n' "$warnings"
