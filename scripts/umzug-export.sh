#!/usr/bin/env bash
# =============================================================================
#  Umzug des Portals auf einen neuen Server (AlmaLinux 10 + Podman) – Teil 1: Export
#
#  Auf dem BISHERIGEN Portal-Server ausführen, aus dem Portal-Ordner (vorher dort "git pull" als srp):
#    sudo /srv/srp/app/scripts/umzug-export.sh
#
#  Funktioniert mit der bisherigen Installation (Fedora, rootless Docker) und mit Podman/Quadlet.
#  Hält Proxy, Oberfläche, Backend, Keycloak und Grafana an (damit nichts mehr geschrieben wird) und schreibt
#  /root/srp-umzug-<datum>.tar mit:
#    portal.dump, keycloak.dump   beide Datenbanken (pg_dump -Fc)
#    konfig.tar                   .env, secrets/, proxy/certs/, Support-Kontakt (config.json), Nutzer-Import
#    tls.tar                      hochgeladenes Zertifikat (Administration → Zertifikat), falls vorhanden
#
#  Die Datei enthält ALLE Schlüssel und Kennwörter des Portals: nur per scp direkt auf den neuen Server kopieren,
#  danach hier und dort löschen (shred -u). Teil 2 auf dem neuen Server:
#    sudo /srv/srp/app/scripts/umzug-import.sh /tmp/srp-umzug-….tar
#
#  Das bisherige Portal bleibt danach angehalten (sonst zwei Portale mit getrennten Daten).
#  Wieder starten, falls der Umzug abgebrochen wird:  als srp im Portal-Ordner  docker compose up -d
# =============================================================================
set -euo pipefail
[[ $EUID -eq 0 ]] || { echo "Bitte mit sudo ausführen"; exit 1; }
ok()  { printf '  \033[32m✓\033[0m %s\n' "$*"; }
die() { printf '\033[31m✗\033[0m %s\n' "$*" >&2; exit 1; }
SRP_USER="${SRP_USER:-srp}"
APP_DIR="$(cd "$(dirname "$(readlink -f "$0")")/.." && pwd)"
[[ -f "${APP_DIR}/.env" ]] || die "${APP_DIR}/.env fehlt – ist das der eingerichtete Portal-Ordner?"
SRP_UID="$(id -u "$SRP_USER")"; SRP_HOME="$(getent passwd "$SRP_USER" | cut -d: -f6)"
# Befehle als Dienstkonto im Portal-Ordner (Docker: DOCKER_HOST, Podman: Benutzer-systemd)
as_srp() {
  runuser -u "$SRP_USER" -- env -i HOME="$SRP_HOME" USER="$SRP_USER" LOGNAME="$SRP_USER" \
    PATH=/usr/local/bin:/usr/bin:/usr/sbin:/bin:/sbin XDG_RUNTIME_DIR="/run/user/${SRP_UID}" \
    DBUS_SESSION_BUS_ADDRESS="unix:path=/run/user/${SRP_UID}/bus" DOCKER_HOST="unix:///run/user/${SRP_UID}/docker.sock" \
    bash -c 'cd "$1" && shift && source scripts/dc.sh && "$@"' umzug "$APP_DIR" "$@"
}
RT="$(as_srp dc_runtime)"
ok "Laufzeit: ${RT}"
set -a; # shellcheck disable=SC1091
source "${APP_DIR}/.env"; set +a

read -r -p "Das Portal auf diesem Server wird angehalten und exportiert – zum Fortfahren JA eingeben: " a
[[ "$a" == JA ]] || die "Abgebrochen."

out="/root/srp-umzug-$(date +%Y%m%d-%H%M).tar"
tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT; chmod 700 "$tmp"
umask 077

# Mit zentralem Keycloak (KEYCLOAK_ORIGIN) hat das Portal keine eigene Keycloak-Datenbank
if [[ -n "${KEYCLOAK_ORIGIN:-}" ]]; then
  as_srp dc stop proxy frontend backend grafana >/dev/null 2>&1 || true
  ok "Portal angehalten (Datenbank läuft weiter)"
  as_srp dc exec -T db pg_dump -U postgres -d "${PORTAL_DB_NAME:-portal}" -Fc > "${tmp}/portal.dump"
  [[ -s "${tmp}/portal.dump" ]] || die "Datenbank-Export leer"
  ok "Portal-Datenbank exportiert ($(du -h "${tmp}/portal.dump" | cut -f1)); Konten bleiben im zentralen Keycloak ${KEYCLOAK_ORIGIN}"
else
  as_srp dc stop proxy frontend backend keycloak grafana >/dev/null 2>&1 || true
  ok "Portal angehalten (Datenbanken laufen weiter)"
  as_srp dc exec -T db pg_dump -U postgres -d "${PORTAL_DB_NAME:-portal}" -Fc > "${tmp}/portal.dump"
  as_srp dc exec -T keycloak-db pg_dump -U keycloak -d keycloak -Fc > "${tmp}/keycloak.dump"
  [[ -s "${tmp}/portal.dump" && -s "${tmp}/keycloak.dump" ]] || die "Datenbank-Export leer"
  ok "Datenbanken exportiert ($(du -h "${tmp}/portal.dump" | cut -f1), $(du -h "${tmp}/keycloak.dump" | cut -f1))"
fi

files=(.env secrets proxy/certs frontend/public/config.json)
[[ -f "${APP_DIR}/keycloak/import/itportal-users-0.json" ]] && files+=(keycloak/import/itportal-users-0.json)
# -h: secrets kann ein Verweis auf die entschlüsselte Ablage in /run sein (geheimnisse.sh)
tar -C "$APP_DIR" -chf "${tmp}/konfig.tar" "${files[@]}"
ok "Konfiguration und Secrets: ${files[*]}"

# hochgeladenes Zertifikat aus dem Volume tls (über einen kurzlebigen Container mit dem db-Image)
if [[ "$RT" == podman ]]; then
  vol="$(as_srp "${APP_DIR}/scripts/quadlet-ctl" volume tls)"; img="$(as_srp "${APP_DIR}/scripts/quadlet-ctl" image db)"
  as_srp podman run --rm --user 0 --entrypoint tar -v "${vol}:/tls:ro" "$img" -cf - -C /tls . > "${tmp}/tls.tar" 2>/dev/null || rm -f "${tmp}/tls.tar"
else
  cid="$(as_srp dc ps -aq backend | head -n1)"
  [[ -n "$cid" ]] && as_srp docker cp -a "${cid}:/tls/." - > "${tmp}/tls.tar" 2>/dev/null || rm -f "${tmp}/tls.tar"
fi
[[ -s "${tmp}/tls.tar" ]] && ok "Hochgeladenes Zertifikat gesichert" || { rm -f "${tmp}/tls.tar"; ok "Kein hochgeladenes Zertifikat"; }

( cd "$tmp" && sha256sum ./*.dump ./*.tar > SHA256SUMS )
tar -C "$tmp" -cf "$out" .
chmod 600 "$out"
ok "Export: ${out} ($(du -h "$out" | cut -f1))"
echo
echo "Weiter: scp ${out} <admin>@<neuer-server>:/tmp/   dann dort:"
echo "  sudo /srv/srp/app/scripts/umzug-import.sh /tmp/$(basename "$out")"
echo "Danach die Datei hier und dort löschen: sudo shred -u ${out}"
echo "Abbruch/Rückweg: Portal hier wieder starten (als srp: docker compose up -d bzw. sudo srp-ctl quadlet-ctl up)."
