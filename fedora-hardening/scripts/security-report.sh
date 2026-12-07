#!/usr/bin/env bash
# =============================================================================
#  Server-Prüfung für Administration → Sicherheit (läuft als root per systemd-Timer, nur lesend).
#  Führt verify.sh aus, ergänzt Betriebsprüfungen und schreibt /var/lib/srp-security/report.json.
#  Das Backend bindet den Ordner nur lesend ein – der Container erhält dadurch keinen Zugriff auf den Host.
#  Läuft aus /usr/local/libexec/srp (root-eigen): Das Dienstkonto srp kann das als root ausgeführte
#  Skript und den Berichtsordner nicht verändern.
# =============================================================================
set -uo pipefail
OUT_DIR="${OUT_DIR:-/var/lib/srp-security}"
HERE="$(cd "$(dirname "$0")" && pwd)"
umask 022
install -d -m 0755 "$OUT_DIR"
tmp="$(mktemp)"; trap 'rm -f "$tmp" "$tmp.json"' EXIT

VERIFY_JSON="$tmp" "$HERE/verify.sh" >/dev/null 2>&1 || true

# --- Zusätzliche Betriebsprüfungen --------------------------------------------
jesc() { local v="${1//\\/\\\\}"; v="${v//\"/\\\"}"; printf '%s' "$v"; }
add() { printf '{"section":"%s","title":"%s","status":"%s","detail":"%s"}\n' "$1" "$(jesc "$2")" "$3" "$(jesc "${4:-}")" >> "$tmp"; }

# Neustart nach Kernel-/Bibliotheks-Update nötig?
if command -v needs-restarting >/dev/null 2>&1; then
  if needs-restarting -r >/dev/null 2>&1; then add "Updates & Integrität" "Kein Neustart ausstehend" pass
  else add "Updates & Integrität" "Kein Neustart ausstehend" warn "Neustart nach Updates erforderlich (needs-restarting -r)"; fi
fi
# Ausstehende Sicherheitsupdates (Cache, keine Netzabfrage)
if command -v dnf >/dev/null 2>&1; then
  if ! out=$(dnf -q -C updateinfo list --security 2>/dev/null); then
    add "Updates & Integrität" "Keine offenen Sicherheitsupdates" warn "nicht prüfbar (Paket-Cache fehlt – dnf makecache)"
  elif n=$(grep -c . <<<"$out"); [[ "$n" -eq 0 ]]; then add "Updates & Integrität" "Keine offenen Sicherheitsupdates" pass "laut lokalem Paket-Cache"
  else add "Updates & Integrität" "Keine offenen Sicherheitsupdates" warn "$n Sicherheitsupdate(s) offen (dnf updateinfo list --security)"; fi
fi
# Plattenplatz
for m in / /srv /var; do
  mountpoint -q "$m" 2>/dev/null || [[ "$m" == / ]] || continue
  use=$(df -P "$m" | awk 'NR==2{gsub("%","",$5); print $5}')
  st=pass; (( use >= 80 )) && st=warn; (( use >= 90 )) && st=fail
  add "Betrieb" "Plattenplatz $m" "$st" "${use} % belegt"
done
# Uhrzeit synchron (für TOTP und Protokolle)
off=$(chronyc tracking 2>/dev/null | awk -F': ' '/System time/{print $2}' | awk '{print $1}')
if [[ -n "$off" ]]; then
  st=$(awk -v o="$off" 'BEGIN{print (o<1 && o>-1) ? "pass" : "fail"}')
  add "Betrieb" "Uhrzeit genau (< 1 s Abweichung)" "$st" "Abweichung ${off} s"
fi
# Fehlgeschlagene SSH-Anmeldungen der letzten 24 h
if command -v journalctl >/dev/null 2>&1; then
  ssh_fail=$(journalctl -u sshd --since "-24h" -q 2>/dev/null | grep -cE "Failed|Invalid user" || true)
  st=pass; (( ssh_fail > 50 )) && st=warn
  add "SSH" "Fehlgeschlagene SSH-Anmeldungen (24 h)" "$st" "${ssh_fail}"
fi
# Letzter AIDE-Lauf ohne Abweichung
if systemctl list-unit-files aide-check.service >/dev/null 2>&1; then
  res=$(systemctl show aide-check.service -p Result --value 2>/dev/null)
  [[ "$res" == success ]] && add "Updates & Integrität" "Letzte AIDE-Prüfung ohne Befund" pass \
    || add "Updates & Integrität" "Letzte AIDE-Prüfung ohne Befund" warn "Ergebnis: ${res:-unbekannt} (journalctl -u aide-check)"
fi

# --- Bericht schreiben (atomar) -----------------------------------------------
{
  printf '{"generatedAt":"%s","hostname":"%s","checks":[' "$(date -Is)" "$(jesc "$(hostname -f 2>/dev/null || hostname)")"
  paste -sd, "$tmp"
  printf ']}\n'
} > "$tmp.json"
install -m 0644 "$tmp.json" "$OUT_DIR/report.json"
