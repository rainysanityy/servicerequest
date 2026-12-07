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

install -d -m 0755 -o root -g root "$LIBEXEC" "$OUT_DIR"
install -m 0755 -o root -g root "$HERE/verify.sh" "$LIBEXEC/verify.sh"
install -m 0755 -o root -g root "$HERE/security-report.sh" "$LIBEXEC/security-report.sh"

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
echo "  Danach als srp in /srv/srp/app: ./scripts/prod-setup.sh (bindet den Bericht ins Portal ein)"
