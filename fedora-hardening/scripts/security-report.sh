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
for m in / /srv /var; do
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
# Letzter AIDE-Lauf ohne Abweichung
if systemctl list-unit-files aide-check.service >/dev/null 2>&1; then
  res=$(systemctl show aide-check.service -p Result --value 2>/dev/null)
  case "$res" in
    success) add "Updates & Integrität" "Letzte AIDE-Integritätsprüfung" pass "keine Veränderungen gefunden" ;;
    exit-code) add "Updates & Integrität" "Letzte AIDE-Integritätsprüfung" warn "Dateien wurden verändert – prüfen mit: sudo journalctl -u aide-check (nach Updates normal; danach Datenbank erneuern: sudo aide --update)" ;;
    *) add "Updates & Integrität" "Letzte AIDE-Integritätsprüfung" info "noch nicht gelaufen" ;;
  esac
fi

# --- Portal-Updates (Administration → Übersicht) ---------------------------------
# Holt als Eigentümer des Portal-Ordners (srp) den Stand von GitHub und vergleicht – nur lesend:
# Es wird nichts eingespielt. Das Update selbst bleibt: git pull && ./scripts/prod-setup.sh (als srp).
APP_DIR="${APP_DIR:-/srv/srp/app}"
update_json='null'
if [[ -d "$APP_DIR/.git" ]] && command -v git >/dev/null 2>&1; then
  owner=$(stat -c %U "$APP_DIR")
  asown() { if [[ "$owner" == root ]]; then "$@"; else runuser -u "$owner" -- "$@"; fi; }
  gitp() { asown git -c safe.directory="$APP_DIR" -C "$APP_DIR" "$@"; }
  clean() { tr -d '\000-\037' | cut -c1-200; }
  # Proxy wie in der Anmeldeumgebung des Dienstkontos (http(s)_proxy aus /etc/environment bzw. Profil)
  fetch_err=""
  if ! fetch_out=$(runuser -l "$owner" -c "timeout 60 git -C '$APP_DIR' fetch -q 2>&1" 2>&1); then
    fetch_err=$(printf '%s\n' "$fetch_out" | { grep -m1 -iE 'fatal|error|could not|unable' || printf '%s\n' "$fetch_out" | head -1; } | clean)
  fi
  up=$(gitp rev-parse --abbrev-ref --symbolic-full-name '@{u}' 2>/dev/null) || up=origin/main
  head=$(gitp rev-parse --short HEAD 2>/dev/null)
  headdate=$(gitp log -1 --format=%cI HEAD 2>/dev/null)
  remote=$(gitp rev-parse --short "$up" 2>/dev/null)
  behind=$(gitp rev-list --count "HEAD..$up" 2>/dev/null) || behind=0
  hostscripts=false
  [[ -n "$(gitp diff --name-only "HEAD...$up" -- fedora-hardening 2>/dev/null)" ]] && hostscripts=true
  commits=$(gitp log --no-merges -20 --format='%h%x1f%cI%x1f%s' "HEAD..$up" 2>/dev/null | while IFS=$'\x1f' read -r h d subj; do
    printf '{"hash":"%s","date":"%s","subject":"%s"},' "$(jesc "$h")" "$(jesc "$d")" "$(jesc "$(printf '%s' "$subj" | clean)")"
  done)
  update_json=$(printf '{"checkedAt":"%s","branch":"%s","current":"%s","currentDate":"%s","remote":"%s","behind":%d,"hostScripts":%s,"fetchError":"%s","commits":[%s]}' \
    "$(date -Is)" "$(jesc "$up")" "$(jesc "$head")" "$(jesc "$headdate")" "$(jesc "$remote")" "${behind:-0}" "$hostscripts" "$(jesc "$fetch_err")" "${commits%,}")
fi

# --- Bericht schreiben (atomar) -----------------------------------------------
{
  printf '{"generatedAt":"%s","hostname":"%s","update":%s,"checks":[' "$(date -Is)" "$(jesc "$(hostname -f 2>/dev/null || hostname)")" "$update_json"
  paste -sd, "$tmp"
  printf ']}\n'
} > "$tmp.json"
install -m 0644 "$tmp.json" "$OUT_DIR/report.json"
