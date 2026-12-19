#!/usr/bin/env bash
# =============================================================================
# Kopplung mit der Admin-Werkbank einschalten (als Dienstkonto srp in /srv/srp/app).
#
#   ./scripts/werkbank-kopplung.sh          # einrichten oder Angaben ändern (wiederholbar)
#   ./scripts/werkbank-kopplung.sh --test   # nur Verbindung prüfen
#   ./scripts/werkbank-kopplung.sh --aus    # Kopplung abschalten
#   ./scripts/werkbank-kopplung.sh --zertifikat      # nur: Werkbank darf das TLS-Zertifikat ausrollen (Push)
#   ./scripts/werkbank-kopplung.sh --zertifikat-aus  # Empfang wieder abschalten
#
# Vorher in der Werkbank (als root):  /srv/werkbank/app/install/portal-kopplung.sh
#   → legt in Keycloak das Dienstkonto servicerequest-werkbank an, gibt /api/integration/
#     für die IP dieses Servers frei und zeigt das Client-Secret an.
#
# Das Skript fragt Werkbank-Adresse, Client-Secret (verdeckt) und CA-Datei ab, prüft die
# Verbindung, legt secrets/werkbank/ an, ergänzt .env (WERKBANK_URL, COMPOSE_FILE mit
# docker-compose.werkbank.yml = ausgehendes Netz nur fürs Backend) und startet das Backend neu.
#
# TLS-Zertifikat: Die Werkbank rollt das Portal-Zertifikat selbst aus, sobald im Tresor ein neues liegt
# (Push an /api/integration/werkbank/tls, angemeldet mit ihrem Keycloak-Client werkbank-admin-api,
# nur von der IP der Werkbank). Dafür braucht das Portal kein ausgehendes Netz.
# =============================================================================
set -euo pipefail
cd "$(dirname "$0")/.."
# shellcheck source=scripts/dc.sh
source scripts/dc.sh   # dc = docker compose bzw. Podman/Quadlet (scripts/quadlet-ctl)

say()  { printf '\n\033[1;35m==> %s\033[0m\n' "$*"; }
ok()   { printf '\033[1;32m✓\033[0m %s\n' "$*"; }
warn() { printf '\033[1;33m!\033[0m %s\n' "$*"; }
die()  { printf '\033[1;31m✗ %s\033[0m\n' "$*" >&2; exit 1; }
# Ohne Treffer leer zurückgeben (sonst bricht set -e + pipefail das Skript still ab)
getenv() { { grep -E "^$1=" .env 2>/dev/null || true; } | tail -1 | cut -d= -f2-; }
set_env() { # KEY VALUE – ersetzt oder ergänzt
  local tmp; tmp=$(mktemp)
  awk -v k="$1" -v v="$2" 'BEGIN{d=0} $0 ~ "^"k"=" {print k"="v; d=1; next} {print} END{if(!d) print k"="v}' .env > "$tmp"
  cat "$tmp" > .env && rm -f "$tmp"
}
unset_env() { local tmp; tmp=$(mktemp); grep -vE "^$1=" .env > "$tmp" || true; cat "$tmp" > .env; rm -f "$tmp"; }

[[ $EUID -ne 0 ]] || die "Als Dienstkonto srp ausführen, nicht als root (z. B. sudo -iu srp)."
[[ -f .env ]] || die ".env fehlt – zuerst prod-setup.sh"
OVERRIDE=docker-compose.werkbank.yml
SECRET_DIR=secrets/werkbank

# COMPOSE_FILE: Zusatzdatei ein-/austragen, andere Einträge (z. B. WSL) bleiben
compose_files() {
  local cur; cur="$(getenv COMPOSE_FILE)"; cur="${cur:-docker-compose.yml}"
  local out=() f
  IFS=: read -ra parts <<< "$cur"
  for f in "${parts[@]}"; do [[ -n "$f" && "$f" != "$OVERRIDE" ]] && out+=("$f"); done
  [[ "$1" == add ]] && out+=("$OVERRIDE")
  local joined; joined="$(IFS=:; echo "${out[*]}")"
  if [[ "$joined" == docker-compose.yml ]]; then unset_env COMPOSE_FILE; else set_env COMPOSE_FILE "$joined"; fi
}

# Wartet auf die Prüfzeile des Backends ("werkbank coupling ok/failed", 5 s nach dem Start)
check_logs() {
  local since="$1" line
  for _ in $(seq 1 24); do
    sleep 5
    line="$(dc logs --since "$since" backend 2>/dev/null | grep -E 'werkbank coupling (ok|failed)|Kopplung bleibt aus' | tail -1 || true)"
    if [[ "$line" == *"coupling ok"* ]]; then
      ok "Backend erreicht die Werkbank: $(sed -n 's/.*"articles":\([0-9]*\).*/\1/p' <<< "$line") Lagerartikel gelesen"; return 0
    elif [[ "$line" == *"Kopplung bleibt aus"* ]]; then
      warn "Backend findet kein Client-Secret (secrets/werkbank/client_secret)"; return 1
    elif [[ -n "$line" ]]; then
      warn "Backend meldet: $(sed -n 's/.*"err":"\([^"]*\)".*/\1/p' <<< "$line")"
      case "$line" in
        *Keycloak-Token*) echo "  → Client-Secret falsch oder Dienstkonto fehlt (Werkbank: portal-kopplung.sh)" ;;
        *certificate*|*CERT*|*self-signed*) echo "  → CA-Datei passt nicht zum Zertifikat der Werkbank" ;;
        *"HTTP 401"*|*"HTTP 403"*) echo "  → Werkbank lehnt das Dienstkonto ab: INTEGRATION_ENABLED=1 und Rolle werkbank-integration prüfen" ;;
      esac
      return 1
    fi
  done
  warn "Keine Rückmeldung des Backends – sudo srp-ctl logs backend | grep werkbank"; return 1
}

# Empfang des Zertifikats einschalten: Client der Werkbank + ihre IP (aus DNS oder Eingabe)
enable_push() { # URL
  local wb_host ip cur
  wb_host="$(sed -E 's#^https://([^/:]+).*#\1#' <<< "$1")"
  ip="$(getent ahostsv4 "$wb_host" 2>/dev/null | awk 'NR==1{print $1}' || true)"
  cur="$(getenv WERKBANK_PUSH_ALLOW_CIDR)"; cur="${cur:-${ip:+$ip/32}}"
  read -r -p "Zertifikat nur von dieser IP der Werkbank annehmen [${cur:-keine Einschränkung}]: " a
  a="${a:-$cur}"; [[ -z "$a" || "$a" == */* ]] || a="$a/32"
  [[ -z "$a" || "$a" =~ ^[0-9a-fA-F.:/,\ ]+$ ]] || die "Bitte IP oder Netz, z. B. 191.0.2.50/32"
  set_env WERKBANK_PUSH_CLIENT_ID werkbank-admin-api
  if [[ -n "$a" ]]; then set_env WERKBANK_PUSH_ALLOW_CIDR "$a"; else unset_env WERKBANK_PUSH_ALLOW_CIDR; fi
  # Abholung (alt) nicht mehr nötig – die Werkbank liefert selbst
  unset_env WERKBANK_CERT_TARGET
  ok ".env: WERKBANK_PUSH_CLIENT_ID=werkbank-admin-api${a:+, WERKBANK_PUSH_ALLOW_CIDR=$a}"
}

case "${1:-}" in
  --zertifikat)
    say "Werkbank darf das TLS-Zertifikat des Portals ausrollen"
    cur_url="$(getenv WERKBANK_URL)"; host="$(getenv PORTAL_HOSTNAME)"
    read -r -p "Adresse der Werkbank [${cur_url:-https://tools.${host#*.}}]: " url
    url="${url:-${cur_url:-https://tools.${host#*.}}}"; url="${url%/}"
    [[ "$url" =~ ^https://[A-Za-z0-9.-]+(:[0-9]+)?$ ]] || die "Bitte in der Form https://tools.firma.local"
    enable_push "$url"
    dc up -d backend proxy >/dev/null
    ok "Fertig. Neues Portal-Zertifikat in der Werkbank in den Tresor laden – sie erkennt den Hostnamen, rollt es aus und prüft es."
    exit 0 ;;
  --zertifikat-aus)
    unset_env WERKBANK_PUSH_CLIENT_ID; unset_env WERKBANK_PUSH_ALLOW_CIDR
    dc up -d backend >/dev/null
    ok 'Empfang aus. Die Werkbank meldet beim nächsten Ausrollen "Empfang nicht eingeschaltet".'
    exit 0 ;;
  --aus)
    say "Kopplung abschalten"
    unset_env WERKBANK_URL; unset_env WERKBANK_CERT_TARGET; unset_env WERKBANK_CA_FILE
    unset_env WERKBANK_PUSH_CLIENT_ID; unset_env WERKBANK_PUSH_ALLOW_CIDR
    compose_files remove
    dc up -d backend >/dev/null
    ok "Aus. Lagerhinweis und Ausbuchen sind im Portal ausgeblendet (secrets/werkbank/ bleibt liegen)."
    exit 0 ;;
  --test)
    [[ -n "$(getenv WERKBANK_URL)" ]] || die "Kopplung ist nicht eingerichtet."
    since="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
    dc restart backend >/dev/null
    check_logs "$since"; exit $? ;;
  "") ;;
  *) sed -n '2,22p' "$0"; exit 2 ;;
esac

say "1/4 Angaben"
host="$(getenv PORTAL_HOSTNAME)"; domain="${host#*.}"
cur_url="$(getenv WERKBANK_URL)"
read -r -p "Adresse der Werkbank [${cur_url:-https://tools.${domain}}]: " url
url="${url:-${cur_url:-https://tools.${domain}}}"; url="${url%/}"
[[ "$url" =~ ^https://[A-Za-z0-9.-]+(:[0-9]+)?$ ]] || die "Bitte in der Form https://tools.firma.local"

secret=""
if [[ -s "$SECRET_DIR/client_secret" ]]; then
  read -r -p "Client-Secret ist schon hinterlegt. Neues eingeben? [j/N]: " a
  [[ "${a,,}" == j* ]] || secret="$(cat "$SECRET_DIR/client_secret")"
fi
if [[ -z "$secret" ]]; then
  read -r -s -p "Client-Secret von servicerequest-werkbank (aus portal-kopplung.sh der Werkbank, wird nicht angezeigt): " secret; echo
fi
secret="$(tr -d '[:space:]' <<< "$secret")"
[[ ${#secret} -ge 16 ]] || die "Client-Secret zu kurz – in der Werkbank: sudo /srv/werkbank/app/install/portal-kopplung.sh --secret"

default_ca=/etc/pki/ca-trust/extracted/pem/tls-ca-bundle.pem
[[ -s "$SECRET_DIR/ca.pem" ]] && default_ca="$SECRET_DIR/ca.pem"
echo "Das Backend vertraut nur den CAs aus dieser Datei (Vorschlag: Vertrauensspeicher des Servers, enthält die interne PKI)."
read -r -p "CA-Datei für das Zertifikat der Werkbank [${default_ca}]: " ca
ca="${ca:-$default_ca}"
[[ -r "$ca" ]] && grep -q 'BEGIN CERTIFICATE' "$ca" || die "$ca ist nicht lesbar oder kein PEM"

read -r -p "TLS-Zertifikat des Portals von der Werkbank ausrollen lassen (neues Zertifikat im Tresor → automatisch hier)? [J/n]: " a
[[ "${a,,}" == n* ]] && push=0 || push=1

say "2/4 Verbindung vom Server aus prüfen"
code="$(curl -sS --noproxy '*' --max-time 10 --cacert "$ca" -o /dev/null -w '%{http_code}' "${url}/api/integration/stock" 2>/tmp/wb-curl.$$)" || {
  err="$(cat /tmp/wb-curl.$$)"; rm -f /tmp/wb-curl.$$
  if [[ "$err" == *certificate* || "$err" == *SSL* ]]; then
    die "TLS-Prüfung fehlgeschlagen ($err). Die CA der Werkbank fehlt in $ca – CA-Kette als PEM angeben."
  fi
  die "Werkbank nicht erreichbar: $err (DNS, Firewall?)"
}
rm -f /tmp/wb-curl.$$
case "$code" in
  401) ok "Werkbank erreichbar, Schnittstelle für diese IP freigegeben" ;;
  403) die "Die Werkbank lehnt diese IP ab (HTTP 403). In der Werkbank portal-kopplung.sh mit der IP dieses Servers ausführen." ;;
  404) die "Schnittstelle nicht gefunden (HTTP 404) – Werkbank-Version zu alt? Dort: git pull && sudo ./install.sh --update" ;;
  *) warn "Unerwartete Antwort HTTP $code – es geht trotzdem weiter" ;;
esac

say "3/4 Secret, CA und .env"
install -d -m 0711 "$SECRET_DIR"
# Rootless-Docker: Container-UID 65532 liegt im subuid-Bereich → Dateien 0444, Schutz über secrets/ (0700)
umask 022
printf '%s' "$secret" > "$SECRET_DIR/.client_secret.tmp" && mv -f "$SECRET_DIR/.client_secret.tmp" "$SECRET_DIR/client_secret"
[[ "$(realpath "$ca")" == "$(realpath -m "$SECRET_DIR/ca.pem")" ]] || cp -f "$ca" "$SECRET_DIR/ca.pem"
chmod 0444 "$SECRET_DIR/client_secret" "$SECRET_DIR/ca.pem"
unset secret
set_env WERKBANK_URL "$url"
set_env WERKBANK_CA_FILE /run/werkbank/ca.pem
if [[ $push == 1 ]]; then enable_push "$url"; else unset_env WERKBANK_PUSH_CLIENT_ID; unset_env WERKBANK_PUSH_ALLOW_CIDR; fi
compose_files add
ok ".env: WERKBANK_URL=${url}, COMPOSE_FILE=$(getenv COMPOSE_FILE)"

say "4/4 Backend neu starten und Kopplung prüfen"
since="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
dc up -d backend proxy >/dev/null
if check_logs "$since"; then
  echo
  echo "Fertig. Im Portal sehen UHD und Admins jetzt in der Support-Übersicht leere Lagerartikel"
  echo "und im Ticket die Karte 'Aus dem Lager ausgeben'."
  [[ $push == 1 ]] && echo "TLS: Neues Portal-Zertifikat in der Werkbank in den Tresor laden – sie rollt es selbst aus und prüft es (Glocke)."

else
  echo "Die Einstellungen sind gespeichert. Nach der Fehlerbehebung: ./scripts/werkbank-kopplung.sh --test"
  exit 1
fi
