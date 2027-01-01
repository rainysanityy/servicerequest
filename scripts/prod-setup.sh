#!/usr/bin/env bash
# =============================================================================
# Produktiv-Einrichtung des IT-Service-Portals (geführt, wiederholbar).
#
# Voraussetzung: Server mit fedora-hardening/scripts/harden.sh gehärtet,
# Projekt unter /srv/srp/app, Aufruf als Dienstkonto srp (srp-ctl richtet die Umgebung ein):
#
#   sudo srp-ctl ./scripts/prod-setup.sh
#
# AlmaLinux 10: Container laufen mit rootless Podman als systemd-Dienste (Quadlet, scripts/quadlet-ctl).
# Bestandsserver mit rootless Docker funktionieren weiter (gleiche Aufrufe).
#
# Ohne Rückfragen (z. B. Ansible): Werte als Umgebungsvariablen übergeben und
# NONINTERACTIVE=1 setzen – PORTAL_HOSTNAME, ALLOWED_EMAIL_DOMAINS, ADMIN_ALLOW_CIDR,
# BACKUP_AGE_RECIPIENT, CERT_FILE, KEY_FILE, FIRST_ADMIN_USERNAME, FIRST_ADMIN_EMAIL,
# FIRST_ADMIN_FIRSTNAME, FIRST_ADMIN_LASTNAME, SUPPORT_PHONE, SUPPORT_HOURS.
#
# Anmeldung: über den zentralen Keycloak-Cluster (Repo keycloak, empfohlen – der Cluster wird vor dem Portal
# installiert, dort "sudo keycloak-ctl realm-anlegen") oder über einen eigenen Keycloak im Portal (Demo, Test).
# Ohne Rückfragen: KEYCLOAK_ORIGIN=https://login.firma.de (leer = eigener Keycloak), KEYCLOAK_CA_FILE,
# KC_ADMIN_USER, KC_ADMIN_PASSWORD und ggf. KC_ADMIN_OTP eines Master-Admins des Clusters.
# =============================================================================
set -euo pipefail
cd "$(dirname "$0")/.."
# shellcheck source=scripts/dc.sh
source scripts/dc.sh   # dc = docker compose bzw. Podman/Quadlet (scripts/quadlet-ctl)
# shellcheck source=scripts/kc.sh
source scripts/kc.sh   # eigener oder zentraler Keycloak

say()  { printf '\n\033[1;35m==> %s\033[0m\n' "$*"; }
die()  { printf '\033[1;31m✗ %s\033[0m\n' "$*" >&2; exit 1; }
getenv() { grep -E "^$1=" .env 2>/dev/null | head -1 | cut -d= -f2-; }
set_env() {
  local tmp; tmp=$(mktemp)
  awk -v k="$1" -v v="$2" 'BEGIN{done=0} $0 ~ "^"k"=" {print k"="v; done=1; next} {print} END{if(!done) print k"="v}' .env > "$tmp"
  cat "$tmp" > .env && rm -f "$tmp"
}
# ask VAR "Frage" "Vorgabe" "Regex" "Fehlermeldung"
ask() {
  local var=$1 q=$2 def=$3 re=$4 msg=$5 val
  val="${!var:-}"
  while :; do
    if [[ -z "$val" ]]; then
      [[ "${NONINTERACTIVE:-0}" == 1 ]] && die "$var fehlt (NONINTERACTIVE=1)"
      read -r -p "$q${def:+ [$def]}: " val; val="${val:-$def}"
    fi
    if [[ "$val" =~ $re ]]; then printf -v "$var" '%s' "$val"; return; fi
    echo "  $msg"; val=""
    [[ "${NONINTERACTIVE:-0}" == 1 ]] && die "$var ungültig"
  done
}

HOST_RE='^([a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+|[0-9]{1,3}(\.[0-9]{1,3}){3})$'
is_ip() { [[ "$1" =~ ^[0-9]{1,3}(\.[0-9]{1,3}){3}$ ]]; }
# Zertifikat gilt für Name bzw. IP?
cert_matches() { if is_ip "$2"; then openssl x509 -in "$1" -noout -checkip "$2" 2>/dev/null | grep -q 'does match'
                 else openssl x509 -in "$1" -noout -checkhost "$2" 2>/dev/null | grep -q 'does match'; fi; }
DOMS_RE='^[a-z0-9.-]+\.[a-z]{2,}(,[a-z0-9.-]+\.[a-z]{2,})*$'
CIDR_RE='^(all|([0-9]{1,3}\.){3}[0-9]{1,3}/(1[6-9]|2[0-9]|3[0-2]))$'
AGE_RE='^(age1[0-9a-z]{58})?$'   # leer = Backups vorerst aus
KC_ORIGIN_RE='^https://[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?(:[0-9]{1,5})?$'

# ------------------------------------------------------------- 0. Vorprüfung
[[ $EUID -ne 0 ]] || die "Nicht als root ausführen – als Dienstkonto srp: sudo srp-ctl ./scripts/prod-setup.sh"
if [[ "$(dc_runtime)" == podman ]]; then
  podman info >/dev/null 2>&1 || die "Podman nicht nutzbar. Aufruf über: sudo srp-ctl ./scripts/prod-setup.sh (Härtung gelaufen?)"
  command -v python3 >/dev/null && python3 -c 'import yaml' 2>/dev/null || die "python3-pyyaml fehlt (sudo dnf install python3-pyyaml)"
else
  docker info >/dev/null 2>&1 || die "Docker nicht erreichbar. XDG_RUNTIME_DIR und DOCKER_HOST gesetzt? Aufruf über: sudo srp-ctl ./scripts/prod-setup.sh"
  docker compose version >/dev/null 2>&1 || die "docker compose fehlt."
fi
for c in openssl curl awk; do command -v "$c" >/dev/null || die "$c fehlt"; done
# Schutz: ein frischer Klon ohne .env darf ein laufendes Portal nicht überschreiben – die Compose-Projekte heißen
# überall "srp", "docker compose up" bzw. Quadlet würde die laufenden Container mit neuen Secrets ersetzen.
PROD_DIR="${PROD_DIR:-/srv/srp/app}"
if [[ ! -f .env && "$(pwd -P)" != "$(cd "$PROD_DIR" 2>/dev/null && pwd -P)" ]]; then
  if [[ "$(dc_runtime)" == podman ]]; then running=$(podman ps -q --filter label=io.werkbank.compose.project=srp 2>/dev/null | wc -l)
  else running=$(docker ps -q --filter label=com.docker.compose.project=srp 2>/dev/null | wc -l); fi
  if [[ -f "$PROD_DIR/.env" || "$running" -gt 0 ]]; then
    die "Hier ($(pwd -P)) ist kein eingerichtetes Portal, aber in ${PROD_DIR} läuft bereits eines (${running} Container). Abgebrochen, nichts geändert.
  Erneut einrichten/ändern:  sudo srp-ctl ./scripts/prod-setup.sh   (übernimmt die gespeicherten Werte als Vorgabe)
  Aktualisieren:             sudo srp-ctl ./scripts/update.sh <Version oder Quellverzeichnis>
  Nur Härtung:               sudo fedora-hardening/scripts/harden.sh bzw. verify.sh – fragt nichts ab"
  fi
fi

# ------------------------------------------------------ 1. Secrets und .env
say "1/7 Secrets und Grundkonfiguration"
./scripts/init-secrets.sh
cur() { local v; v=$(getenv "$1"); [[ "$v" == *example* || "$v" == *CHANGE_ME* || "$v" == age1replace* ]] && v=""; echo "$v"; }

ask PORTAL_HOSTNAME "Adresse des Portals: FQDN (z. B. servicedesk.firma.de) oder vorläufig die IP des Servers" "$(cur PORTAL_HOSTNAME)" "$HOST_RE" "Bitte einen vollqualifizierten Hostnamen in Kleinbuchstaben oder eine IPv4-Adresse angeben."
ask ALLOWED_EMAIL_DOMAINS "E-Mail-Domains für Selbstregistrierung (kommagetrennt)" "$(cur ALLOWED_EMAIL_DOMAINS)" "$DOMS_RE" "Format: firma.de oder firma.de,firma-gruppe.de"

# Anmeldung: zentraler Keycloak-Cluster oder eigener Keycloak im Portal
kc_before="$(cur KEYCLOAK_ORIGIN)"
if [[ -z "${KEYCLOAK_ORIGIN+x}" ]]; then
  if [[ "${NONINTERACTIVE:-0}" == 1 ]]; then KEYCLOAK_ORIGIN="$kc_before"
  else
    echo "Anmeldung: Adresse des zentralen Keycloak (z. B. https://login.firma.de, ohne /auth)."
    echo "  Der Keycloak-Cluster muss schon laufen und den Realm haben (dort: sudo keycloak-ctl realm-anlegen)."
    echo "  Ein Minus (-) richtet stattdessen einen eigenen Keycloak in diesem Portal ein (Demo, Test)."
    while :; do
      read -r -p "Zentraler Keycloak${kc_before:+ [$kc_before]}: " KEYCLOAK_ORIGIN
      KEYCLOAK_ORIGIN="${KEYCLOAK_ORIGIN:-$kc_before}"; KEYCLOAK_ORIGIN="${KEYCLOAK_ORIGIN%/}"; KEYCLOAK_ORIGIN="${KEYCLOAK_ORIGIN%/auth}"
      [[ "$KEYCLOAK_ORIGIN" == - ]] && KEYCLOAK_ORIGIN="" && break
      [[ "$KEYCLOAK_ORIGIN" =~ $KC_ORIGIN_RE ]] && break
      echo "  Bitte in der Form https://login.firma.de oder ein Minus (-) für den eigenen Keycloak."
    done
  fi
fi
KEYCLOAK_ORIGIN="${KEYCLOAK_ORIGIN%/}"
[[ -z "$KEYCLOAK_ORIGIN" || "$KEYCLOAK_ORIGIN" =~ $KC_ORIGIN_RE ]] || die "KEYCLOAK_ORIGIN muss https://name[:port] sein (ohne /auth)"
[[ "$KEYCLOAK_ORIGIN" != "https://${PORTAL_HOSTNAME}" ]] || die "KEYCLOAK_ORIGIN ist die Adresse des Portals selbst – gemeint ist der Keycloak-Cluster (z. B. https://login.firma.de)"
# Wechsel bei einem Portal, das schon mit eigenem Keycloak läuft: Konten ziehen nicht von selbst um
if [[ -n "$KEYCLOAK_ORIGIN" && -z "$kc_before" ]] && dc_states 2>/dev/null | grep -qE '^keycloak(-db)? running'; then
  echo "  ! Dieses Portal läuft bisher mit eigenem Keycloak. Mit dem Wechsel melden sich alle über ${KEYCLOAK_ORIGIN} an;"
  echo "    die Konten des eigenen Keycloak werden NICHT übernommen (Umzug: MIGRATIONSPLAN.md im Repo keycloak)."
  [[ "${NONINTERACTIVE:-0}" == 1 ]] || { read -r -p "  Zum Fortfahren JA eingeben: " a; [[ "$a" == JA ]] || die "Abgebrochen."; }
fi

if [[ -n "$KEYCLOAK_ORIGIN" ]]; then
  realm="$(kc_realm)"
  # Vertrauen: Backend und Grafana prüfen das Zertifikat des Keycloak nur gegen die CAs aus dieser Datei
  default_ca=/etc/pki/ca-trust/extracted/pem/tls-ca-bundle.pem
  [[ -r "$default_ca" ]] || default_ca=/etc/ssl/certs/ca-certificates.crt
  [[ -s "$KC_CA_FILE" ]] && default_ca="$KC_CA_FILE"
  if [[ -z "${KEYCLOAK_CA_FILE:-}" ]]; then
    if [[ "${NONINTERACTIVE:-0}" == 1 ]]; then KEYCLOAK_CA_FILE="$default_ca"
    else
      echo "  CA-Datei (PEM) für das Zertifikat des Keycloak. Vorschlag: Vertrauensspeicher dieses Servers (enthält die interne PKI)."
      read -r -p "  CA-Datei [${default_ca}]: " KEYCLOAK_CA_FILE; KEYCLOAK_CA_FILE="${KEYCLOAK_CA_FILE:-$default_ca}"
    fi
  fi
  [[ -r "$KEYCLOAK_CA_FILE" ]] && grep -q 'BEGIN CERTIFICATE' "$KEYCLOAK_CA_FILE" || die "$KEYCLOAK_CA_FILE ist nicht lesbar oder kein PEM"
  # Erreichbar, Realm vorhanden, Issuer richtig?
  kc_err="$(mktemp)"; kc_body="$(mktemp)"
  code="$(curl -sS --noproxy '*' --max-time 15 --cacert "$KEYCLOAK_CA_FILE" -o "$kc_body" -w '%{http_code}' \
    "${KEYCLOAK_ORIGIN}/auth/realms/${realm}/.well-known/openid-configuration" 2>"$kc_err")" || {
    e="$(cat "$kc_err")"; rm -f "$kc_err" "$kc_body"
    if [[ "$e" == *certificate* || "$e" == *SSL* ]]; then die "TLS-Prüfung fehlgeschlagen ($e). Die CA des Keycloak-Zertifikats fehlt in $KEYCLOAK_CA_FILE – CA-Kette als PEM angeben."; fi
    die "Zentraler Keycloak nicht erreichbar: $e (DNS, Firewall, KC_CLIENT_CIDR des Clusters?)"
  }
  case "$code" in
    200) grep -q "\"issuer\":\"${KEYCLOAK_ORIGIN}/auth/realms/${realm}\"" "$kc_body" \
           || { rm -f "$kc_err" "$kc_body"; die "Der Keycloak unter ${KEYCLOAK_ORIGIN} nennt eine andere Adresse als Aussteller. KC_HOSTNAME des Clusters muss zu ${KEYCLOAK_ORIGIN} passen."; } ;;
    404) rm -f "$kc_err" "$kc_body"; die "Keycloak erreichbar, aber der Realm ${realm} fehlt. Auf einem Keycloak-Knoten: sudo keycloak-ctl realm-anlegen" ;;
    *)   rm -f "$kc_err" "$kc_body"; die "Unerwartete Antwort des Keycloak (HTTP $code) unter ${KEYCLOAK_ORIGIN}/auth/realms/${realm}" ;;
  esac
  rm -f "$kc_err" "$kc_body"
  # Einrichtung und Nutzerverwaltung brauchen die Admin-API – der Cluster lässt sie nur aus KC_ADMIN_CIDR zu
  code="$(curl -s --noproxy '*' --max-time 15 --cacert "$KEYCLOAK_CA_FILE" -o /dev/null -w '%{http_code}' \
    "${KEYCLOAK_ORIGIN}/auth/realms/master/.well-known/openid-configuration" || true)"
  [[ "$code" == 200 ]] || die "Der Keycloak lässt diesen Server nicht an den Admin-Bereich (HTTP $code). Auf den Keycloak-Knoten die IP dieses Servers in KC_ADMIN_CIDR aufnehmen (/root/keycloak-install.conf), dann dort: sudo ./keycloak-install.sh --update"
  echo "✓ Zentraler Keycloak erreichbar: ${KEYCLOAK_ORIGIN} (Realm ${realm})"
  # je Container eine eigene Kopie (SELinux-Kennzeichnung je Container); 0444 im 0700-Ordner secrets/
  for d in secrets/keycloak-zentral secrets/keycloak-zentral-grafana; do
    install -d -m 0711 "$d"
    if [[ "$(realpath "$KEYCLOAK_CA_FILE")" != "$(realpath -m "$d/ca.pem")" ]]; then
      [[ ! -e "$d/ca.pem" ]] || chmod u+w "$d/ca.pem"
      cat "$KEYCLOAK_CA_FILE" > "$d/.ca.pem.tmp" && mv -f "$d/.ca.pem.tmp" "$d/ca.pem"
    fi
    chmod 0444 "$d/ca.pem"
  done
  ADMIN_ALLOW_CIDR="${ADMIN_ALLOW_CIDR:-$(cur ADMIN_ALLOW_CIDR)}"; ADMIN_ALLOW_CIDR="${ADMIN_ALLOW_CIDR:-all}"   # ohne Wirkung: keine Admin-Konsole im Portal
else
  ask ADMIN_ALLOW_CIDR "Keycloak-Admin-Konsole erreichbar aus (CIDR, z. B. 10.20.30.0/24, oder 'all' = alle Netze)" "$(cur ADMIN_ALLOW_CIDR | sed 's#^10.10.0.0/24$##')" "$CIDR_RE" "Format: 10.20.30.0/24 (Präfix /16 bis /32) oder all"
fi
if [[ "${NONINTERACTIVE:-0}" == 1 ]]; then BACKUP_AGE_RECIPIENT="${BACKUP_AGE_RECIPIENT:-}"
else
  ask BACKUP_AGE_RECIPIENT "age-Public-Key für eigene Portal-Backups (age1…, leer = Sicherung über die VM)" "$(cur BACKUP_AGE_RECIPIENT)" "$AGE_RE" "Format: age1… (58 Zeichen) oder leer lassen"
fi
if [[ -z "$BACKUP_AGE_RECIPIENT" ]]; then BACKUP_MODE=vm; echo "  • Sicherung über die VM (Snapshots/Backup der Virtualisierung) – eigene Portal-Backups aus"
else BACKUP_MODE=age; fi

set_env PORTAL_HOSTNAME "$PORTAL_HOSTNAME"
set_env ALLOWED_EMAIL_DOMAINS "$ALLOWED_EMAIL_DOMAINS"
set_env ADMIN_ALLOW_CIDR "$ADMIN_ALLOW_CIDR"
set_env BACKUP_AGE_RECIPIENT "$BACKUP_AGE_RECIPIENT"
set_env BACKUP_MODE "$BACKUP_MODE"
set_env KEYCLOAK_ORIGIN "$KEYCLOAK_ORIGIN"
if [[ -n "$KEYCLOAK_ORIGIN" ]]; then kc_compose_file add docker-compose.keycloak-zentral.yml
else kc_compose_file remove docker-compose.keycloak-zentral.yml; fi
kc_write_frontend_config
chmod 600 .env
echo "✓ .env aktualisiert"

# Support-Kontakt im Portal (Startseite/Hilfe)
if command -v jq >/dev/null; then
  cfg=frontend/public/config.json
  SUPPORT_PHONE="${SUPPORT_PHONE:-}"; SUPPORT_HOURS="${SUPPORT_HOURS:-}"
  if [[ "${NONINTERACTIVE:-0}" != 1 ]]; then
    [[ -n "$SUPPORT_PHONE" ]] || read -r -p "Telefonnummer des Service-Desks [$(jq -r .supportPhone "$cfg")]: " SUPPORT_PHONE
    [[ -n "$SUPPORT_HOURS" ]] || read -r -p "Servicezeiten-Ersatztext (die Zeiten je Tag pflegen Sie in Administration → SLA & Servicezeiten) [$(jq -r .supportHours "$cfg")]: " SUPPORT_HOURS
  fi
  [[ -z "$SUPPORT_PHONE" || "$SUPPORT_PHONE" =~ ^[0-9+\ /()-]{3,40}$ ]] || die "Telefonnummer enthält ungültige Zeichen"
  [[ ${#SUPPORT_HOURS} -le 80 ]] || die "Servicezeiten zu lang"
  tmp=$(mktemp)
  jq --arg p "$SUPPORT_PHONE" --arg h "$SUPPORT_HOURS" \
     '(if $p != "" then .supportPhone = $p else . end) | (if $h != "" then .supportHours = $h else . end)' "$cfg" > "$tmp"
  cat "$tmp" > "$cfg" && rm -f "$tmp"
fi

# ------------------------------------------------------------ 2. Zertifikat
say "2/7 TLS-Zertifikat"
mkdir -p proxy/certs
selfsigned=false
if [[ -s proxy/certs/tls.crt ]]; then
  s=$(openssl x509 -in proxy/certs/tls.crt -noout -subject -nameopt RFC2253 | sed 's/^subject=//')
  i=$(openssl x509 -in proxy/certs/tls.crt -noout -issuer -nameopt RFC2253 | sed 's/^issuer=//')
  [[ "$s" == "$i" ]] && selfsigned=true
fi
install_cert() {
  [[ -r "$CERT_FILE" && -r "${KEY_FILE:-}" ]] || die "Zertifikat oder Schlüssel nicht lesbar"
  cert_matches "$CERT_FILE" "$PORTAL_HOSTNAME" || die "Zertifikat gilt nicht für $PORTAL_HOSTNAME"
  [[ "$(openssl x509 -in "$CERT_FILE" -noout -pubkey | openssl sha256)" == "$(openssl pkey -in "$KEY_FILE" -pubout | openssl sha256)" ]] \
    || die "Schlüssel passt nicht zum Zertifikat"
  chmod 0700 proxy/certs
  install -m 0444 "$CERT_FILE" proxy/certs/tls.crt
  install -m 0444 "$KEY_FILE" proxy/certs/tls.key
  echo "✓ Zertifikat eingespielt: $(openssl x509 -in proxy/certs/tls.crt -noout -subject -enddate | tr '\n' ' ')"
}
host_ok=false
[[ -s proxy/certs/tls.crt ]] && cert_matches proxy/certs/tls.crt "$PORTAL_HOSTNAME" && host_ok=true

if [[ -n "${CERT_FILE:-}" ]]; then
  install_cert
elif [[ $host_ok == true && $selfsigned == false ]]; then
  echo "• vorhandenes Zertifikat bleibt: $(openssl x509 -in proxy/certs/tls.crt -noout -enddate)"
elif [[ $host_ok == true ]]; then
  echo "• vorläufiges (selbstsigniertes) Zertifikat bleibt – später unter Administration → Zertifikat ersetzen"
else
  ans=n
  if [[ "${NONINTERACTIVE:-0}" != 1 ]]; then
    read -r -p "Zertifikat (PEM) jetzt einspielen? Ohne Zertifikat wird ein vorläufiges erzeugt [j/N]: " ans
  fi
  if [[ "$ans" =~ ^[jJyY] ]]; then
    echo "Zertifikat inkl. Zwischenzertifikate und privater Schlüssel (PEM, unverschlüsselt):"
    read -r -p "  Pfad Zertifikat (fullchain): " CERT_FILE
    read -r -p "  Pfad privater Schlüssel:     " KEY_FILE
    install_cert
  else
    ./scripts/gen-selfsigned-cert.sh "$PORTAL_HOSTNAME"
    echo "  Vorläufiges Zertifikat: Browser zeigen bis zum Austausch eine Warnung."
    echo "  Später ersetzen: Portal → Administration → Zertifikat → .p12 hochladen (ohne Neustart)."
  fi
fi

# ----------------------------------------------------------- 3. Demo-Reste
say "3/7 Demo-Inhalte entfernen"
if [[ -e keycloak/import/itportal-users-0.json ]]; then
  mv keycloak/import/itportal-users-0.json "keycloak/demo-users/.entfernt-$(date +%F).json"
  echo "✓ Demo-Benutzer aus dem Realm-Import entfernt"
else
  echo "• keine Demo-Benutzer im Realm-Import"
fi

# ------------------------------------------------------- 4. Go-Live-Prüfung
say "4/7 Konfigurationsprüfung"
./scripts/prod-preflight.sh --static || die "Bitte die Fehler oben beheben und das Skript erneut starten."

# ------------------------------------------------------- 5. Bauen + Starten
say "5/7 Images bauen und Dienste starten"
# Erreichbarkeit der Registries prüfen (Proxys sperren gcr.io/quay.io teils) – 200/401 = erreichbar
reach() { local c; c=$(curl -s -m 10 -o /dev/null -w '%{http_code}' "$1" || true); [[ "$c" == 200 || "$c" == 401 ]]; }
if kc_zentral; then :   # kein Keycloak-Image nötig
elif reach https://quay.io/v2/; then set_env KEYCLOAK_IMAGE quay.io/keycloak/keycloak
else set_env KEYCLOAK_IMAGE docker.io/keycloak/keycloak; echo "  • quay.io nicht erreichbar – Keycloak-Image von Docker Hub"; fi
if reach https://gcr.io/v2/; then set_env BACKEND_RUNTIME distroless
else set_env BACKEND_RUNTIME alpine; echo "  • gcr.io nicht erreichbar – Backend auf node:22-alpine (Docker Hub, ohne npm) statt distroless"; fi
# npm: HTTPS bevorzugt, sonst HTTP (Integrität über package-lock-Hashes). Eigener Spiegel in .env bleibt
# erhalten. Ohne jeden npm-Zugang: fertige Bündel aus der CI (Branch "prebuilt", Bezug über github.com).
cur_npm=$(grep -E '^NPM_REGISTRY=' .env 2>/dev/null | cut -d= -f2- || true)
set_env USE_PREBUILT 0
if [[ -n "$cur_npm" && "$cur_npm" != *registry.npmjs.org* ]]; then
  echo "  • npm-Spiegel aus .env: $cur_npm"
elif reach https://registry.npmjs.org/-/ping; then set_env NPM_REGISTRY https://registry.npmjs.org/
elif reach http://registry.npmjs.org/-/ping; then
  set_env NPM_REGISTRY http://registry.npmjs.org/
  echo "  • npmjs nur über HTTP erreichbar – Pakete per HTTP, Prüfung über package-lock-Hashes"
else
  echo "  • registry.npmjs.org gesperrt – nutze die in der CI gebauten und getesteten Bündel"
  set_env USE_PREBUILT 1
fi
if [[ "$(grep -E '^USE_PREBUILT=' .env | cut -d= -f2)" == 1 ]]; then ./scripts/fetch-prebuilt.sh
else ./scripts/fetch-prebuilt.sh --clean; fi
if reach https://dl-cdn.alpinelinux.org/alpine/; then set_env APK_HTTP 0; else set_env APK_HTTP 1; fi
./scripts/build-ca.sh
# Server-Prüfung (Administration -> Sicherheit): Bericht des root-Timers einbinden, sonst leerer Platzhalter
if [[ -d /var/lib/srp-security ]]; then set_env SECURITY_REPORT_DIR /var/lib/srp-security
else set_env SECURITY_REPORT_DIR ./security-report
  echo "  • Server-Prüfung nicht eingerichtet – optional: sudo fedora-hardening/scripts/install-security-report.sh"; fi
./scripts/fix-mount-perms.sh   # umask 027: Repo-Dateien für Container-Benutzer lesbar
dc build --pull
# Code-Stand für die Anzeige im Portal (Startseite unten)
PORTAL_COMMIT="$(git rev-parse --short HEAD 2>/dev/null || true)"
PORTAL_COMMIT_DATE="$(git log -1 --format=%cI 2>/dev/null || true)"
export PORTAL_COMMIT PORTAL_COMMIT_DATE
if kc_zentral; then dc up -d --remove-orphans; else dc up -d; fi
# nginx löst die Upstream-Namen nur beim Start auf: neu erstellte Frontend-/Backend-Container haben neue
# IP-Adressen -> ohne Reload antwortet ein weiterlaufender Proxy mit 502. Reload ist unterbrechungsfrei.
dc exec -T proxy nginx -s reload >/dev/null 2>&1 || dc restart proxy
port=$(getenv PROXY_HTTPS_PORT); port=${port:-8443}
if kc_zentral; then
  echo "• warte auf das Portal (max. 5 Min.) …"
  for _ in $(seq 1 60); do
    code=$(curl --noproxy "*" -sk --resolve "${PORTAL_HOSTNAME}:${port}:127.0.0.1" -o /dev/null -w '%{http_code}' \
      "https://${PORTAL_HOSTNAME}:${port}/api/health/ready" || true)
    [[ "$code" == 200 ]] && break; sleep 5
  done
  [[ "$code" == 200 ]] || { dc ps; die "Portal nicht erreichbar – Logs: sudo srp-ctl logs backend"; }
else
  echo "• warte auf Keycloak und Portal (max. 5 Min.) …"
  for _ in $(seq 1 60); do
    code=$(curl --noproxy "*" -sk --resolve "${PORTAL_HOSTNAME}:${port}:127.0.0.1" -o /dev/null -w '%{http_code}' \
      "https://${PORTAL_HOSTNAME}:${port}/auth/realms/$(kc_realm)/.well-known/openid-configuration" || true)
    [[ "$code" == 200 ]] && break; sleep 5
  done
  [[ "$code" == 200 ]] || { dc ps; die "Keycloak nicht erreichbar – Logs: sudo srp-ctl logs keycloak"; }
fi
dc ps
./scripts/grafana-db-role.sh

# ------------------------------------------- 6. Keycloak: MFA + erster Admin
say "6/7 Keycloak: Zwei-Faktor-Pflicht und erstes Portal-Admin-Konto"
if kc_zentral; then echo "• Rollen, Gruppen und Clients des Portals entstehen jetzt im zentralen Keycloak ($(kc_origin), Realm $(kc_realm))."; fi
if [[ -z "${FIRST_ADMIN_USERNAME:-}" && "${NONINTERACTIVE:-0}" != 1 ]]; then
  read -r -p "Personalnummer des ersten Portal-Admins (8 Ziffern, leer = überspringen): " FIRST_ADMIN_USERNAME
  if [[ -n "$FIRST_ADMIN_USERNAME" ]]; then
    read -r -p "  E-Mail: " FIRST_ADMIN_EMAIL
    read -r -p "  Vorname: " FIRST_ADMIN_FIRSTNAME
    read -r -p "  Nachname: " FIRST_ADMIN_LASTNAME
  fi
fi
./scripts/keycloak-setup.sh "${FIRST_ADMIN_USERNAME:-}" "${FIRST_ADMIN_EMAIL:-}" "${FIRST_ADMIN_FIRSTNAME:-Portal}" "${FIRST_ADMIN_LASTNAME:-Admin}"

# ------------------------------------------------------------- 7. Abnahme
say "7/7 Funktions- und Sicherheitsprüfung"
PROXY_HTTPS_PORT="$port" ./scripts/smoke-test.sh || die "Smoke-Test fehlgeschlagen"
./scripts/prod-preflight.sh || true

c_subj=$(openssl x509 -in proxy/certs/tls.crt -noout -subject -nameopt RFC2253 | sed 's/^subject=//')
c_iss=$(openssl x509 -in proxy/certs/tls.crt -noout -issuer -nameopt RFC2253 | sed 's/^issuer=//')
if [[ "$c_subj" == "$c_iss" ]]; then
  CERT_NOTE="Vorläufiges Zertifikat aktiv – später unter Administration → Zertifikat (.p12) ersetzen."
else
  CERT_NOTE="Zertifikat aktiv: ${c_iss}"
fi
cat <<EOF

=====================================================================
 Portal läuft:  https://${PORTAL_HOSTNAME}
 Kennzahlen:    https://${PORTAL_HOSTNAME}/grafana/  (Portal-Admins und UHD, Anmeldung mit dem Portal-Konto)

 ${CERT_NOTE}

 Noch von Hand (siehe docs/GO-LIVE.md):
  1. Als erster Portal-Admin anmelden: Passwort ändern, TOTP-App einrichten.
$(if kc_zentral; then cat <<KC
  2. Anmeldung läuft über den zentralen Keycloak: $(kc_origin)/auth (Realm $(kc_realm)).
     Persönliche Keycloak-Admins legen Sie dort an (auf einem Knoten: sudo keycloak-ctl admin-anlegen),
     danach das Startkonto kc-bootstrap entfernen (sudo keycloak-ctl erststart-entfernen).
KC
else cat <<KC
  2. Keycloak-Admin-Konsole ($([[ $ADMIN_ALLOW_CIDR == all ]] && echo "aus allen Netzen, TOTP-Pflicht" || echo "nur aus ${ADMIN_ALLOW_CIDR}")):
     https://${PORTAL_HOSTNAME}/auth/admin/  → im Realm "master" personalisierte
     Admin-Konten (mit OTP) anlegen, danach Bootstrap-Konto "$(getenv KEYCLOAK_ADMIN_USER)" löschen
     und das Bootstrap-Passwort leeren: ./scripts/init-secrets.sh --bootstrap-aus
KC
fi)
  3. Backup: $([[ $BACKUP_MODE == vm ]] && echo "über die VM – Wiederherstellung einer VM-Sicherung einmal testen" || echo "sudo systemctl start srp-backup.service && ls -l $(getenv BACKUP_DIR)")
     Restore einmal in einer Testumgebung durchspielen (scripts/restore.sh).
  4. sudo fedora-hardening/scripts/verify.sh  → keine Abweichungen
  5. Prüfliste docs/GO-LIVE.md abarbeiten und Freigabe dokumentieren.
=====================================================================
EOF
