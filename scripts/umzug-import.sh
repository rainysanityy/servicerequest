#!/usr/bin/env bash
# =============================================================================
#  Umzug des Portals auf einen neuen Server (AlmaLinux 10 + Podman) – Teil 2: Import
#
#  Auf dem NEUEN Server, nachdem
#    1. fedora-hardening/scripts/harden.sh gelaufen ist (Dienstkonto srp, rootless Podman, srp-ctl) und
#    2. das Repository nach /srv/srp/app geklont ist (Eigentümer srp), aber prod-setup.sh NICHT lief:
#
#    sudo /srv/srp/app/scripts/umzug-import.sh /tmp/srp-umzug-<datum>.tar
#
#  Übernimmt .env, Secrets, Zertifikate und Support-Kontakt, baut die Images, spielt beide Datenbanken und
#  das hochgeladene Zertifikat ein und startet das Portal (Migrationen laufen dabei). Gleicher Hostname wie
#  bisher: danach nur DNS bzw. IP umstellen. Ein vorhandenes Portal auf diesem Server wird nicht überschrieben.
# =============================================================================
set -euo pipefail
[[ $EUID -eq 0 ]] || { echo "Bitte mit sudo ausführen"; exit 1; }
ok()  { printf '  \033[32m✓\033[0m %s\n' "$*"; }
die() { printf '\033[31m✗\033[0m %s\n' "$*" >&2; exit 1; }
SRC="${1:?Exportdatei angeben (srp-umzug-….tar)}"
[[ -f "$SRC" ]] || die "${SRC} nicht gefunden"
SRP_USER="${SRP_USER:-srp}"
APP_DIR="$(cd "$(dirname "$(readlink -f "$0")")/.." && pwd)"
[[ -f "${APP_DIR}/docker-compose.yml" ]] || die "Portal-Ordner ${APP_DIR} unvollständig"
id "$SRP_USER" &>/dev/null || die "Dienstkonto ${SRP_USER} fehlt – zuerst fedora-hardening/scripts/harden.sh"
SRP_UID="$(id -u "$SRP_USER")"; SRP_HOME="$(getent passwd "$SRP_USER" | cut -d: -f6)"
command -v podman >/dev/null || die "Podman fehlt – zuerst fedora-hardening/scripts/harden.sh (AlmaLinux 10)"
if [[ -f "${APP_DIR}/.env" ]] && runuser -u "$SRP_USER" -- env XDG_RUNTIME_DIR="/run/user/${SRP_UID}" \
     podman ps -q --filter label=io.werkbank.compose.project=srp 2>/dev/null | grep -q .; then
  die "Auf diesem Server läuft bereits ein Portal – Import abgebrochen, nichts geändert."
fi
PROXY_ENV=()
if [[ -r /etc/profile.d/90-proxy.sh ]]; then
  while IFS='=' read -r k v; do
    [[ "$k" =~ ^(http_proxy|https_proxy|no_proxy|HTTP_PROXY|HTTPS_PROXY|NO_PROXY)$ ]] && PROXY_ENV+=("${k}=${v//\"/}")
  done < <(sed -n 's/^export[[:space:]]\+//p' /etc/profile.d/90-proxy.sh | tr ' ' '\n')
fi
as_srp() {
  runuser -u "$SRP_USER" -- env -i HOME="$SRP_HOME" USER="$SRP_USER" LOGNAME="$SRP_USER" \
    PATH="${APP_DIR}/scripts:/usr/local/bin:/usr/bin:/usr/sbin:/bin:/sbin" XDG_RUNTIME_DIR="/run/user/${SRP_UID}" \
    DBUS_SESSION_BUS_ADDRESS="unix:path=/run/user/${SRP_UID}/bus" "${PROXY_ENV[@]}" \
    bash -c 'cd "$1" && shift && "$@"' umzug "$APP_DIR" "$@"
}
qc() { as_srp "${APP_DIR}/scripts/quadlet-ctl" "$@"; }
systemctl start "user@${SRP_UID}.service" 2>/dev/null || true

tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT; chmod 711 "$tmp"
tar -C "$tmp" -xf "$SRC"
( cd "$tmp" && sha256sum -c --quiet SHA256SUMS ) || die "Prüfsummen der Exportdatei stimmen nicht"
ok "Exportdatei geprüft"

umask 027
tar -C "$APP_DIR" -xf "${tmp}/konfig.tar"
chown -R "${SRP_USER}:${SRP_USER}" "$APP_DIR"
chmod 600 "${APP_DIR}/.env"; chmod 700 "${APP_DIR}/secrets" "${APP_DIR}/proxy/certs" 2>/dev/null || true
restorecon -RF "$APP_DIR" 2>/dev/null || true
# Bericht der Server-Prüfung: auf dem neuen Server erst nach install-security-report.sh vorhanden
if ! [[ -d /var/lib/srp-security ]]; then
  sed -i 's#^SECURITY_REPORT_DIR=.*#SECURITY_REPORT_DIR=./security-report#' "${APP_DIR}/.env"
fi
ok "Konfiguration, Secrets und Zertifikate übernommen"

# Export von einem älteren Stand: Keycloak-Passwörter aus .env in secrets/ übernehmen
as_srp ./scripts/init-secrets.sh >/dev/null
as_srp ./scripts/build-ca.sh >/dev/null
as_srp ./scripts/fix-mount-perms.sh >/dev/null
echo "  Images bauen (5–15 Minuten, Ausgabe: /var/log/srp-umzug-build.log) …"
qc build --pull > /var/log/srp-umzug-build.log 2>&1 || { tail -n 30 /var/log/srp-umzug-build.log; die "Build fehlgeschlagen"; }
ok "Images gebaut"

# Export eines Portals mit zentralem Keycloak: keine eigene Keycloak-Datenbank
if [[ -f "${tmp}/keycloak.dump" ]]; then qc up db keycloak-db; else qc up db; fi
qc wait 300 || die "Datenbanken nicht bereit (sudo srp-ctl status)"
set -a; # shellcheck disable=SC1091
source "${APP_DIR}/.env"; set +a
# leere Datenbanken (nur Rollen aus db/init) mit dem Export füllen
qc exec db pg_restore -U postgres -d "${PORTAL_DB_NAME:-portal}" --clean --if-exists \
  --single-transaction < "${tmp}/portal.dump" || die "Import der Portal-Datenbank fehlgeschlagen"
if [[ -f "${tmp}/keycloak.dump" ]]; then
  qc exec keycloak-db pg_restore -U keycloak -d keycloak --clean --if-exists --single-transaction \
    < "${tmp}/keycloak.dump" || die "Import der Keycloak-Datenbank fehlgeschlagen"
fi
ok "Datenbanken eingespielt"

if [[ -f "${tmp}/tls.tar" ]]; then
  as_srp podman volume create --ignore "$(qc volume tls)" >/dev/null
  as_srp podman run --rm -i --user 0 --entrypoint tar -v "$(qc volume tls):/tls" "$(qc image db)" -xf - -C /tls < "${tmp}/tls.tar"
  ok "Hochgeladenes Zertifikat übernommen"
fi

qc up
qc wait 600 || { qc ps; die "Nicht alle Dienste sind healthy – sudo srp-ctl logs <dienst>"; }
as_srp ./scripts/grafana-db-role.sh || echo "  ! grafana-db-role.sh fehlgeschlagen – später: sudo srp-ctl ./scripts/grafana-db-role.sh"
qc ps
ok "Portal läuft auf diesem Server"
echo
echo "Weiter:"
echo "  1. Prüfen: sudo srp-ctl ./scripts/smoke-test.sh  und  sudo srp-ctl ./scripts/prod-preflight.sh"
echo "  2. DNS bzw. IP von ${PORTAL_HOSTNAME:-dem Portal-Namen} auf diesen Server umstellen."
echo "  3. Server-Prüfung einrichten: sudo fedora-hardening/scripts/install-security-report.sh"
echo "  4. Exportdatei löschen: sudo shred -u ${SRC}  (auch auf dem alten Server)"
