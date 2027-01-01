#!/usr/bin/env bash
# =============================================================================
# Wiederherstellung aus einem verschlüsselten Backup.
# Aufruf: ./scripts/restore.sh <backup-verzeichnis> <age-identity-datei>
# ACHTUNG: überschreibt die aktuellen Datenbanken. Vorher Wartungsfenster ankündigen.
# =============================================================================
set -euo pipefail
cd "$(dirname "$0")/.."
# shellcheck source=scripts/dc.sh
source scripts/dc.sh   # dc = docker compose bzw. Podman/Quadlet (scripts/quadlet-ctl)
set -a; source .env; set +a

SRC="${1:?Backup-Verzeichnis angeben}"
KEY="${2:?age-Identity-Datei (privater Schlüssel) angeben}"

( cd "$SRC" && sha256sum -c SHA256SUMS ) || { echo "Prüfsummen ungültig – Abbruch"; exit 1; }

read -r -p "Datenbanken wirklich überschreiben? Tippen Sie RESTORE: " c
[[ "$c" == "RESTORE" ]] || { echo "Abgebrochen"; exit 1; }

# Mit zentralem Keycloak (KEYCLOAK_ORIGIN) gibt es hier keine Keycloak-Datenbank – Konten stellt der Cluster wieder her
if [[ -n "${KEYCLOAK_ORIGIN:-}" ]]; then dc stop proxy backend; else dc stop proxy backend keycloak; fi

restore() { # $1=service $2=db $3=user
  age -d -i "$KEY" "${SRC}/${2}.dump.age" \
    | dc exec -T "$1" pg_restore -U "$3" -d "$2" --clean --if-exists --single-transaction
}
restore db "${PORTAL_DB_NAME:-portal}" postgres
if [[ -n "${KEYCLOAK_ORIGIN:-}" ]]; then
  echo "• Keycloak-Datenbank: entfällt (zentraler Keycloak ${KEYCLOAK_ORIGIN} – dort: keycloak-ctl db-import <Sicherung>)"
elif [[ -f "${SRC}/keycloak.dump.age" ]]; then
  restore keycloak-db keycloak keycloak
else
  echo "! ${SRC}/keycloak.dump.age fehlt – Keycloak-Datenbank bleibt unverändert"
fi

# Hochgeladenes TLS-Zertifikat zurückspielen (falls gesichert)
if [[ -f "${SRC}/tls.tar.age" ]]; then
  if [[ "$(dc_runtime)" == podman ]]; then
    # Podman (Quadlet): gestoppte Container gibt es nicht mehr – direkt ins Volume entpacken
    age -d -i "$KEY" "${SRC}/tls.tar.age" | podman run --rm -i --user 0 --entrypoint tar \
      -v "$("$DC_QC" volume tls)":/tls "$("$DC_QC" image db)" -xf - -C /tls && echo "✓ TLS-Zertifikat wiederhergestellt"
  else
    cid="$(dc ps -aq backend)"
    age -d -i "$KEY" "${SRC}/tls.tar.age" | docker cp -a - "${cid}:/tls" && echo "✓ TLS-Zertifikat wiederhergestellt"
  fi
fi

# Rechte der App-Rolle nach dem Restore sicherstellen
dc run --rm migrate
dc up -d
echo "✓ Wiederherstellung abgeschlossen – Funktionstest gemäß Betriebskonzept durchführen"
