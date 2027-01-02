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
jesc() { local v="${1//\\/\\\\}"; v="${v//\"/\\\"}"; v="${v//[$'\t\r\n']/ }"; printf '%s' "$v" | tr -d '\000-\037'; }
add() { printf '{"section":"%s","title":"%s","status":"%s","detail":"%s"}\n' "$1" "$(jesc "$2")" "$3" "$(jesc "${4:-}")" >> "$tmp"; }

# Neustart nach Kernel-/Bibliotheks-Update nötig?
if command -v needs-restarting >/dev/null 2>&1; then
  if needs-restarting -r >/dev/null 2>&1; then add "Updates & Integrität" "Neustart nach Updates" pass "nicht erforderlich"
  else add "Updates & Integrität" "Neustart nach Updates" warn "erforderlich – Server zu einem passenden Zeitpunkt neu starten"; fi
fi
# Ausstehende Sicherheitsupdates: dnf check-upgrade --security (Exit 100 = Updates vorhanden, 0 = keine).
# Gezählt werden nur Paketzeilen (name.arch version repo) – keine Kopf- oder Hinweiszeilen.
if command -v dnf >/dev/null 2>&1; then
  out=$(dnf -q check-upgrade --security 2>/dev/null); rc=$?
  if [[ $rc -eq 0 ]]; then
    add "Updates & Integrität" "Sicherheitsupdates" pass "alle installiert"
  elif [[ $rc -eq 100 ]]; then
    pk=$(awk 'NF>=3 && $1 ~ /\.[a-z0-9_]+$/ {print $1}' <<<"$out" | sort -u)
    n=$(grep -c . <<<"$pk")
    names=$(head -5 <<<"$pk" | sed 's/\.[^.]*$//' | paste -sd, - | sed 's/,/, /g')
    add "Updates & Integrität" "Sicherheitsupdates" warn "${n} Paket(e) mit Sicherheitsupdate offen (${names}$( (( n > 5 )) && echo ', …')) – installieren mit: sudo dnf upgrade --security"
  else
    add "Updates & Integrität" "Sicherheitsupdates" info "nicht prüfbar (Paketquellen nicht erreichbar)"
  fi
fi
# Plattenplatz
for m in / /srv /home /var /var/log /var/log/audit /var/log/remote; do
  mountpoint -q "$m" 2>/dev/null || [[ "$m" == / ]] || continue
  use=$(df -P "$m" | awk 'NR==2{gsub("%","",$5); print $5}')
  st=pass; (( use >= 80 )) && st=warn; (( use >= 90 )) && st=fail
  add "Betrieb" "Plattenplatz $m" "$st" "${use} % belegt (Hinweis ab 80 %, Abweichung ab 90 %)"
done
# Uhrzeit synchron (für TOTP und Protokolle)
off=$(chronyc tracking 2>/dev/null | awk -F': ' '/System time/{print $2}' | awk '{print $1}')
if [[ -n "$off" ]]; then
  st=$(awk -v o="$off" 'BEGIN{print (o<1 && o>-1) ? "pass" : "fail"}')
  add "Betrieb" "Uhrzeit (NTP)" "$st" "Abweichung ${off} s (Soll: unter 1 s)"
fi
# Fehlgeschlagene SSH-Anmeldungen der letzten 24 h
if command -v journalctl >/dev/null 2>&1; then
  ssh_fail=$(journalctl -u sshd --since "-24h" -q 2>/dev/null | grep -cE "Failed|Invalid user" || true)
  st=pass; (( ssh_fail > 50 )) && st=warn
  add "SSH" "Fehlgeschlagene SSH-Anmeldungen (24 h)" "$st" "${ssh_fail} Fehlversuch(e)"
fi
# Letzter AIDE-Lauf ohne Abweichung. aide-abgleich übernimmt Änderungen aus signierten Paketupdates selbst
# und schreibt sein Ergebnis nach /var/lib/aide-abgleich/status (zeilenweise gelesen, nie als Shell eingelesen).
AIDE_STATUS=/var/lib/aide-abgleich/status
aide_st() { sed -n "s/^$1=//p" "$AIDE_STATUS" 2>/dev/null | head -1; }
if [[ -f "$AIDE_STATUS" ]] && systemctl list-unit-files aide-check.service >/dev/null 2>&1; then
  a_erg=$(aide_st ERGEBNIS); a_n=$(aide_st GEAENDERT); a_off=$(aide_st OFFEN); a_pk=$(aide_st PAKETE)
  a_bsp=$(aide_st OFFEN_BEISPIELE); a_prot=$(aide_st PROTOKOLL); a_zeit=$(aide_st ZEIT)
  a_wann=$(date -d "@${a_zeit:-0}" '+%d.%m.%Y %H:%M' 2>/dev/null)
  case "$a_erg" in
    sauber)      add "Updates & Integrität" "Letzte AIDE-Integritätsprüfung" pass "keine Veränderungen gefunden (${a_wann})" ;;
    uebernommen) add "Updates & Integrität" "Letzte AIDE-Integritätsprüfung" pass "${a_n} Änderung(en) nach Paketupdates geprüft (rpm -V, ${a_pk} signierte Pakete) und am ${a_wann} übernommen – Protokoll: sudo less ${a_prot}" ;;
    manuell)     add "Updates & Integrität" "Letzte AIDE-Integritätsprüfung" pass "Stand am ${a_wann} von Hand übernommen – Protokoll: sudo less ${a_prot}" ;;
    offen)       add "Updates & Integrität" "Letzte AIDE-Integritätsprüfung" warn "${a_off} von ${a_n} Änderung(en) nicht durch Paketupdates erklärbar (${a_bsp}) – prüfen: sudo less ${a_prot}; nach Kontrolle übernehmen: sudo aide-abgleich --uebernehmen" ;;
    *)           add "Updates & Integrität" "Letzte AIDE-Integritätsprüfung" warn "AIDE-Prüfung fehlgeschlagen (${a_wann}) – sudo journalctl -u aide-check" ;;
  esac
elif systemctl list-unit-files aide-check.service >/dev/null 2>&1; then
  res=$(systemctl show aide-check.service -p Result --value 2>/dev/null)
  case "$res" in
    success) add "Updates & Integrität" "Letzte AIDE-Integritätsprüfung" pass "keine Veränderungen gefunden" ;;
    exit-code)
      if [[ -x /usr/local/sbin/aide-abgleich ]]; then
        add "Updates & Integrität" "Letzte AIDE-Integritätsprüfung" warn "Letzter Lauf (vor dem Abgleich) fand Änderungen – einmalig ansehen und übernehmen: sudo aide-abgleich --uebernehmen (danach gleicht sich AIDE nach Updates selbst ab)"
      else
        add "Updates & Integrität" "Letzte AIDE-Integritätsprüfung" warn "Dateien wurden verändert – prüfen mit: sudo journalctl -u aide-check (nach Updates normal; Abgleich nach Paketupdates einrichten: sudo fedora-hardening/scripts/install-aide-abgleich.sh)"
      fi ;;
    *) add "Updates & Integrität" "Letzte AIDE-Integritätsprüfung" info "noch nicht gelaufen" ;;
  esac
fi

# --- Bericht schreiben (atomar) -----------------------------------------------
{
  printf '{"generatedAt":"%s","hostname":"%s","checks":[' "$(date -Is)" "$(jesc "$(hostname -f 2>/dev/null || hostname)")"
  paste -sd, "$tmp"
  printf ']}\n'
} > "$tmp.json"
install -m 0644 "$tmp.json" "$OUT_DIR/report.json"
