#!/usr/bin/env bash
# =============================================================================
#  Richtet die stündliche Server-Prüfung für Administration → Sicherheit ein (als root; harden.sh ruft
#  das automatisch auf, nach Updates erneut ausführen):
#    sudo /srv/srp/app/fedora-hardening/scripts/install-security-report.sh
#  - kopiert verify.sh und security-report.sh nach /usr/local/libexec/srp (root-eigen, 0755)
#  - Bericht nach /var/lib/srp-security/report.json (root-eigen, für das Backend nur lesend eingebunden)
#  - systemd-Timer srp-security-report.timer (stündlich), erster Bericht sofort
#  - prüft dabei auch, ob auf GitHub ein neuerer Portal-Stand liegt (Hinweis in Administration → Übersicht;
#    eingespielt wird nichts automatisch)
# =============================================================================
set -euo pipefail
[[ $EUID -eq 0 ]] || { echo "Bitte mit sudo ausführen."; exit 1; }
HERE="$(cd "$(dirname "$0")" && pwd)"
LIBEXEC=/usr/local/libexec/srp
OUT_DIR=/var/lib/srp-security
APP_DIR="$(cd "$HERE/../.." && pwd)"     # Portal-Ordner (für den Update-Hinweis in der Administration)
# Aus einem separaten Klon aufgerufen (ohne .env)? Dann gehört der Bericht zum eingerichteten Portal.
[[ ! -f "$APP_DIR/.env" && -f /srv/srp/app/.env ]] && APP_DIR=/srv/srp/app

install -d -m 0755 -o root -g root "$LIBEXEC" "$OUT_DIR"
install -m 0755 -o root -g root "$HERE/verify.sh" "$LIBEXEC/verify.sh"
install -m 0755 -o root -g root "$HERE/security-report.sh" "$LIBEXEC/security-report.sh"
# AIDE-Prüfung mit Abgleich nach Paketupdates (Prüfsummen der eingespielten Skripte festhalten)
"$HERE/install-aide-abgleich.sh" || echo "WARN: AIDE-Abgleich konnte nicht eingerichtet werden"
[[ -x /usr/local/sbin/aide-abgleich ]] && /usr/local/sbin/aide-abgleich --eigene "$LIBEXEC/verify.sh" "$LIBEXEC/security-report.sh"

cat > /etc/systemd/system/srp-security-report.service <<UNIT
[Unit]
Description=IT-Service-Portal: Server-Prüfung für Administration -> Sicherheit (nur lesend)
After=network-online.target

[Service]
Type=oneshot
Environment=OUT_DIR=$OUT_DIR
Environment=APP_DIR=$APP_DIR
ExecStart=$LIBEXEC/security-report.sh
Nice=10
IOSchedulingClass=idle
PrivateTmp=yes
UNIT

cat > /etc/systemd/system/srp-security-report.timer <<'UNIT'
[Unit]
Description=IT-Service-Portal: Server-Prüfung stündlich

[Timer]
OnBootSec=5min
OnUnitActiveSec=1h
RandomizedDelaySec=5min
Persistent=true

[Install]
WantedBy=timers.target
UNIT

command -v restorecon >/dev/null && restorecon -R "$LIBEXEC" "$OUT_DIR" /etc/systemd/system/srp-security-report.* 2>/dev/null || true
systemctl daemon-reload
systemctl enable --now srp-security-report.timer >/dev/null
systemctl start srp-security-report.service || true
echo "✓ Server-Prüfung eingerichtet – Bericht $OUT_DIR/report.json (stündlich)."
# Ins laufende Portal einbinden: nur SECURITY_REPORT_DIR in der .env setzen (Datei bleibt dieselbe, Besitzer srp) –
# KEIN prod-setup.sh nötig. Wirksam nach Neustart des Backends.
ENVF="${APP_DIR}/.env"
if [[ -f "$ENVF" ]]; then
  if grep -q "^SECURITY_REPORT_DIR=${OUT_DIR}\$" "$ENVF"; then
    echo "  Portal: Bericht ist bereits eingebunden (SECURITY_REPORT_DIR in ${ENVF})."
  else
    tmp=$(mktemp)
    awk -v v="$OUT_DIR" 'BEGIN{d=0} /^SECURITY_REPORT_DIR=/{print "SECURITY_REPORT_DIR=" v; d=1; next} {print} END{if(!d) print "SECURITY_REPORT_DIR=" v}' "$ENVF" > "$tmp"
    cat "$tmp" > "$ENVF"; rm -f "$tmp"
    u=$(stat -c %U "$ENVF"); uid=$(id -u "$u")
    echo "  Portal: SECURITY_REPORT_DIR in ${ENVF} gesetzt. Backend neu starten (keine Neueinrichtung nötig):"
    echo "    cd $(dirname "$ENVF") && sudo -u ${u} XDG_RUNTIME_DIR=/run/user/${uid} DOCKER_HOST=unix:///run/user/${uid}/docker.sock docker compose up -d backend"
  fi
else
  echo "  Portal noch nicht eingerichtet: prod-setup.sh bindet den Bericht bei der Einrichtung automatisch ein."
fi
