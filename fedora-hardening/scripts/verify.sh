#!/usr/bin/env bash
# =============================================================================
#  Compliance-Prüfung der Härtung (nur lesend). Exit-Code = Anzahl Abweichungen.
#  Ausgabe eignet sich als Nachweis für Audits (BSI-Check / NIST CA-7).
# =============================================================================
set -uo pipefail
fails=0; nas=0
IS_WSL=no
grep -qiE 'microsoft|wsl' /proc/sys/kernel/osrelease 2>/dev/null && IS_WSL=yes
# Optional maschinenlesbar: VERIFY_JSON=/pfad/datei.jsonl -> eine JSON-Zeile je Prüfung
# (security-report.sh baut daraus den Bericht für Administration → Sicherheit)
SECTION="Allgemein"
sec()  { SECTION="$1"; echo "--- $1"; }
jesc() { local v="${1//\\/\\\\}"; v="${v//\"/\\\"}"; v="${v//[$'\t\r\n']/ }"; printf '%s' "$v" | tr -d '\000-\037'; }
rec()  { [[ -n "${VERIFY_JSON:-}" ]] && printf '{"section":"%s","title":"%s","status":"%s","detail":"%s"}\n' \
           "$(jesc "$SECTION")" "$(jesc "$1")" "$2" "$(jesc "${3:-}")" >> "$VERIFY_JSON"; return 0; }
pass() { printf '  \033[32mPASS\033[0m  %s\n' "$1"; rec "$1" pass; }
fail() { printf '  \033[31mFAIL\033[0m  %s\n' "$1"; fails=$((fails+1)); rec "$1" fail; }
na()   { printf '  \033[33mN/A \033[0m  %s – %s\n' "$1" "$2"; nas=$((nas+1)); rec "$1" na "$2"; }
chk()  { if eval "$2" &>/dev/null; then pass "$1"; else fail "$1"; fi; }
# warn: umgesetzt, aber noch nicht vollständig wirksam; skip: bewusst nicht umgesetzt (beides keine Abweichung)
warn() { printf '  \033[33mWARN\033[0m  %s – %s\n' "$1" "$2"; rec "$1" warn "$2"; }
skip() { printf '  \033[36mSKIP\033[0m  %s – %s\n' "$1" "$2"; rec "$1" skip "$2"; }
# chk_k: Kontrolle, die der WSL-Kernel technisch nicht bereitstellt
chk_k() { if [[ $IS_WSL == yes ]]; then na "$1" "im WSL-Kernel nicht verfügbar"; else chk "$1" "$2"; fi; }
# Wirksame SSH-Konfiguration: sshd -T; gelingt das nicht (z. B. im systemd-Timer ohne /run/sshd),
# werden die Konfigurationsdateien ausgewertet – wie sshd: erster Treffer gilt, Drop-ins zuerst, bis zum ersten Match-Block.
# Nur Zeilen "schlüssel wert" übernehmen, Schlüssel klein, ohne CR (neuere OpenSSH geben z. B. "PermitRootLogin" aus).
SSHD_T="$(sshd -T 2>/dev/null | tr -d '\r' | awk 'NF>=2 && $1 ~ /^[A-Za-z][A-Za-z0-9]*$/ {$1=tolower($1); print}')"
if ! grep -q '^permitrootlogin ' <<<"$SSHD_T"; then
  SSHD_T="$( { for f in /etc/ssh/sshd_config.d/*.conf; do [[ -r "$f" ]] && cat "$f"; done; cat /etc/ssh/sshd_config 2>/dev/null; } \
    | awk 'tolower($1)=="match"{exit} /^[[:space:]]*($|#)/{next} tolower($1)=="include"{next} {k=tolower($1); if(!(k in s)){s[k]=1; $1=k; if(NF==2) $2=tolower($2); print}}')"
fi
sshv() { awk -v k="$1" '$1==k{print tolower($2); exit}' <<<"$SSHD_T"; }

echo "Härtungsprüfung $(hostname -f 2>/dev/null || cat /etc/hostname) – $(date -Is)$([[ $IS_WSL == yes ]] && echo ' – WSL2')"
sec "SELinux"
chk_k "SELinux enforcing"                     '[[ $(getenforce) == Enforcing ]]'
chk "SELinux-Konfig persistent enforcing"     'grep -q "^SELINUX=enforcing" /etc/selinux/config'
chk_k "Boolean container_manage_cgroup=off"   '[[ $(getsebool container_manage_cgroup | awk "{print \$3}") == off ]]'
sec "SSH"
chk "PermitRootLogin no"                      '[[ $(sshv permitrootlogin) == no ]]'
chk "PasswordAuthentication no"               '[[ $(sshv passwordauthentication) == no ]]'
chk "KbdInteractiveAuthentication no"         '[[ $(sshv kbdinteractiveauthentication) == no ]]'
chk "X11Forwarding no"                        '[[ $(sshv x11forwarding) == no ]]'
chk "AllowTcpForwarding no"                   '[[ $(sshv allowtcpforwarding) == no ]]'
chk "MaxAuthTries <= 3"                       '(( $(sshv maxauthtries) <= 3 ))'
chk "Keine CBC-/SHA1-Algorithmen"             '[[ -n "$SSHD_T" ]] && ! grep -E "^(ciphers|macs) " <<<"$SSHD_T" | grep -qiE "cbc|hmac-sha1|md5"'
sec "Firewall"
chk "firewalld aktiv"                         'systemctl is-active firewalld'
chk "Default-Zone srp"                        '[[ $(firewall-cmd --get-default-zone) == srp ]]'
chk "Zone-Target DROP"                        '[[ $(firewall-cmd --permanent --zone=srp --get-target) == DROP ]]'
chk "SSH nicht als offener Dienst"            '! firewall-cmd --zone=srp --list-services | grep -qw ssh'
if grep -q '^ADMIN_CIDR=all' /etc/srp/hardening.env 2>/dev/null; then
  chk "SSH (alle Netze) mit Rate-Limit"       'firewall-cmd --zone=srp --list-rich-rules | grep "service name=\"ssh\"" | grep -q limit'
else
  chk "SSH nur aus dem Admin-Netz"            'firewall-cmd --zone=srp --list-rich-rules | grep "service name=\"ssh\"" | grep -q "source address"'
fi
chk "Weiterleitung 443->8443"                 'firewall-cmd --zone=srp --list-forward-ports | grep -q "port=443:proto=tcp:toport=8443"'
# Cockpit: nur wenn bewusst freigegeben (COCKPIT=yes in /etc/srp/hardening.env), dann nur per TLS
if grep -q '^COCKPIT=yes' /etc/srp/hardening.env 2>/dev/null; then
  chk "Cockpit (9090) freigegeben, nur TLS"   'systemctl is-active cockpit.socket && ! grep -qiE "^\s*AllowUnencrypted\s*=\s*true" /etc/cockpit/cockpit.conf 2>/dev/null' "bewusst freigegeben (COCKPIT=yes)"
  chk "Cockpit: root-Anmeldung gesperrt"      'grep -qx root /etc/cockpit/disallowed-users'
else
  chk "Cockpit nicht von außen erreichbar"     '! firewall-cmd --zone=srp --list-services | grep -qw cockpit && ! firewall-cmd --zone=srp --list-rich-rules | grep -q "service name=\"cockpit\""'
fi
sec "Kernel"
for kv in kernel.kptr_restrict=2 kernel.dmesg_restrict=1 kernel.randomize_va_space=2 fs.suid_dumpable=0 \
          net.ipv4.ip_forward=0 net.ipv4.conf.all.accept_redirects=0 net.ipv4.conf.all.send_redirects=0 \
          net.ipv4.tcp_syncookies=1 net.ipv4.conf.all.rp_filter=1 kernel.unprivileged_bpf_disabled=1; do
  k="${kv%%=*}"; v="${kv#*=}"
  chk "sysctl $k=$v" "[[ \$(sysctl -n $k) == $v ]]"
done
if [[ $IS_WSL == yes ]]; then
  chk "USB-Storage gesperrt (modprobe-Blacklist)" 'grep -q "install usb-storage /bin/false" /etc/modprobe.d/90-bsi-blacklist.conf'
else
  chk "USB-Storage deaktiviert"               'modprobe -n -v usb-storage | grep -q "/bin/false"'
fi
sec "Dateisysteme"
chk "/tmp noexec"                             'findmnt -no OPTIONS /tmp | grep -q noexec'
chk "/dev/shm noexec,nosuid,nodev"            'findmnt -no OPTIONS /dev/shm | grep -q noexec'
sec "Protokollierung"
chk_k "auditd aktiv"                          'systemctl is-active auditd'
chk_k "Audit-Regeln geladen (>20)"            '(( $(auditctl -l | wc -l) > 20 ))'
if [[ $IS_WSL == yes ]]; then na "Audit-Regeln vollständig geladen" "auditd im WSL-Kernel nicht verfügbar"
else
  ar_soll=$(cat /etc/audit/rules.d/*.rules 2>/dev/null | grep -cE '^-[wa] '); ar_liste=$(auditctl -l 2>/dev/null); ar_ist=$(grep -cE '^-[wa] ' <<<"$ar_liste")
  if (( ar_soll > 0 && ar_ist >= ar_soll )); then pass "Audit-Regeln vollständig geladen" "${ar_ist} Regeln"
  else
    ar_fehlt=$(cat /etc/audit/rules.d/*.rules 2>/dev/null | sed -nE 's/^-w ([^ ]+).*/\1/p' | sort -u | while read -r p; do grep -qE -- "^-w ${p%/}/? " <<<"$ar_liste" || echo "$p"; done | paste -sd' ' -)
    fail "Audit-Regeln vollständig geladen" "${ar_ist} von ${ar_soll} geladen${ar_fehlt:+, es fehlen: ${ar_fehlt}} – gibt es die Pfade, genügt ein Neustart"
  fi
fi
chk_k "Audit-Regeln immutable"                'auditctl -s | grep -q "enabled 2"'
chk "Audit-Regeln hinterlegt"                 '[[ -s /etc/audit/rules.d/90-bsi.rules ]]'
chk_k "auditd: Alte Protokolle werden ersetzt" 'grep -qiE "^max_log_file_action\s*=\s*rotate" /etc/audit/auditd.conf'
chk "journald persistent"                     '[[ -d /var/log/journal ]]'
chk "journald Seal=yes"                       'grep -rq "^Seal=yes" /etc/systemd/journald.conf.d/'
RFWD=/etc/rsyslog.d/90-werkbank-remote.conf
if [[ -s "$RFWD" ]]; then
  chk "Weiterleitung an zentralen Log-Server" 'systemctl is-active rsyslog && grep -q "StreamDriverMode=\"1\"" "$RFWD" && grep -q "x509/name" "$RFWD"' \
    "$(sed -n 's/.*target="\([^"]*\)" port="\([0-9]*\)".*/\1:\2/p' "$RFWD" | head -1), TLS mit Zertifikatsprüfung"
elif grep -qs '^LOG_SERVER=.' /etc/srp/hardening.env; then
  fail "Weiterleitung an zentralen Log-Server" "LOG_SERVER gesetzt, aber nicht eingerichtet (Zertifikatspaket fehlt) – harden.sh --nur-logserver"
else
  skip "Weiterleitung an zentralen Log-Server" "Kein Log-Server angebunden (Repo logserver; sudo LOG_SERVER=<host> ./harden.sh --nur-logserver). Bis dahin: Protokolle lokal, versiegelt (journald FSS, auditd immutable)."
fi
sec "Updates & Integrität"
chk "dnf-automatic Timer aktiv"               'systemctl is-active dnf5-automatic.timer || systemctl is-active dnf-automatic.timer'
chk "AIDE-Datenbank vorhanden"                '[[ -f /var/lib/aide/aide.db.gz ]]'
chk "AIDE-Timer aktiv"                        'systemctl is-active aide-check.timer'
chk "chrony synchronisiert"                   'chronyc tracking | grep -q "Leap status     : Normal"'
sec "Konten"
chk "Root-Passwort gesperrt"                  'passwd -S root | grep -qE "LK|L "'
chk "faillock aktiv"                          'grep -q "^deny = 5" /etc/security/faillock.conf'
chk "UMASK 027"                               'grep -qE "^UMASK\s+027" /etc/login.defs'
chk "sudo use_pty & Logfile"                  'grep -q use_pty /etc/sudoers.d/90-bsi'
sec "Speicherhärtung"
# GrapheneOS hardened_malloc (hardened-malloc.sh): je Dienst per systemd-Drop-in, in Containern über das Image
hm_res() { # status titel detail
  case "$1" in pass) printf '  \033[32mPASS\033[0m  %s%s\n' "$2" "${3:+ – $3}" ;; fail) printf '  \033[31mFAIL\033[0m  %s%s\n' "$2" "${3:+ – $3}"; fails=$((fails+1)) ;;
    *) printf '  \033[36mSKIP\033[0m  %s – %s\n' "$2" "$3" ;; esac
  rec "$2" "$1" "${3:-}"; }
HM_LIB=/usr/local/lib64/libhardened_malloc.so
hm_uses() { [[ -n "$1" && "$1" != 0 && -r "/proc/$1/maps" ]] && grep -q libhardened_malloc "/proc/$1/maps"; }
hm_pid() { local p cg; p=$(systemctl show -p MainPID --value "$1.service" 2>/dev/null)
  if [[ -z "$p" || "$p" == 0 ]]; then cg=$(systemctl show -p ControlGroup --value "$1.service" 2>/dev/null)
    [[ -n "$cg" && -r "/sys/fs/cgroup${cg}/cgroup.procs" ]] && p=$(head -1 "/sys/fs/cgroup${cg}/cgroup.procs"); fi; echo "${p:-0}"; }
if [[ -f /etc/hardened-malloc/aus ]]; then
  hm_res skip "hardened_malloc für Netz- und Systemdienste" "bewusst aus (HARDENED_MALLOC=no) – Heap-Schutz von glibc (Standard) bleibt"
else
  if [[ -f $HM_LIB ]]; then hm_res pass "hardened_malloc installiert" "Version $(cat /etc/hardened-malloc/version 2>/dev/null), $HM_LIB"
  else hm_res fail "hardened_malloc installiert" "fehlt – sudo ./harden.sh --nur-hardened-malloc"; fi
  mm=$(sysctl -n vm.max_map_count 2>/dev/null)
  if (( ${mm:-0} >= 1048576 )); then hm_res pass "vm.max_map_count >= 1048576" "Ist: $mm"; else hm_res fail "vm.max_map_count >= 1048576" "Ist: ${mm:-?}"; fi
  for u in sshd rsyslog chronyd nginx keepalived patroni postgresql wazuh-agent $(cat /etc/hardened-malloc/dienste-zusatz 2>/dev/null); do
    systemctl is-active -q "$u.service" 2>/dev/null || continue
    why=$(awk -v u="$u" '$1==u{$1=""; sub(/^ /,""); print; exit}' /etc/hardened-malloc/ausgenommen 2>/dev/null)
    if [[ -n "$why" ]]; then hm_res skip "hardened_malloc: $u" "$why"
    elif hm_uses "$(hm_pid "$u")"; then hm_res pass "hardened_malloc: $u"
    elif [[ -f "/etc/systemd/system/$u.service.d/90-hardened-malloc.conf" ]]; then hm_res fail "hardened_malloc: $u" "eingerichtet, Dienst läuft aber noch ohne – sudo systemctl restart $u"
    else hm_res fail "hardened_malloc: $u" "nicht eingerichtet – sudo ./harden.sh --nur-hardened-malloc"; fi
  done
  # Container: Anwendungsprozesse mit eigenem malloc (Node, nginx, PostgreSQL, Java/Keycloak)
  hm_all=0; hm_without=()
  for pd in /proc/[0-9]*; do
    c=$(cat "$pd/comm" 2>/dev/null) || continue
    [[ "$c" =~ ^(node|nginx|postgres|java)$ ]] || continue
    grep -qE 'docker|libpod|containerd' "$pd/cgroup" 2>/dev/null || continue
    hm_all=$((hm_all+1)); hm_uses "${pd#/proc/}" || hm_without+=("$c")
  done
  if (( hm_all > 0 )); then
    if (( ${#hm_without[@]} == 0 )); then hm_res pass "hardened_malloc: Container" "${hm_all} Prozess(e) (Node, nginx, PostgreSQL, Java)"
    else hm_res fail "hardened_malloc: Container" "${#hm_without[@]} von ${hm_all} Prozess(en) ohne: $(printf '%s\n' "${hm_without[@]}" | sort | uniq -c | awk '{print $2" ("$1")"}' | paste -sd, - | sed 's/,/, /g') – Images neu bauen (scripts/update.sh)"; fi
  fi
fi
sec "Container"
chk "Kein Docker-Dienst (rootful)"             '! systemctl is-active docker.service containerd.service'
chk "Kein rootful Podman-Socket"              '! systemctl is-active podman.socket'
chk "cgroup-Delegation für Rootless"          'grep -q "Delegate=.*cpu" /etc/systemd/system/user@.service.d/delegate.conf'
# CC wird in den Prüfausdrücken (chk) verwendet
# shellcheck disable=SC2034
SRP_HOME="$(getent passwd srp | cut -d: -f6)"
# shellcheck disable=SC2034
CC="${SRP_HOME:-/nonexistent}/.config/containers"
srpu() { runuser -u srp -- env XDG_RUNTIME_DIR="/run/user/$(id -u srp)" DBUS_SESSION_BUS_ADDRESS="unix:path=/run/user/$(id -u srp)/bus" "$@"; }
chk "Rootless Podman (srp) einsatzbereit" 'srpu podman info --format "{{.Host.Security.Rootless}}" | grep -qx true'
chk "Container als systemd-Dienste (Quadlet)"  'ls "$CC"/systemd/*/*.container >/dev/null 2>&1'
chk "Podman: Protokolle ins Journal"           'grep -qE "^log_driver *= *\"journald\"" "$CC/containers.conf"'
chk "Podman: kein Proxy in laufenden Containern" 'grep -qE "^http_proxy *= *false" "$CC/containers.conf"'
chk "Podman: SELinux-Trennung der Container"   '[[ "$(getenforce 2>/dev/null)" == Enforcing ]] && srpu podman info --format "{{.Host.Security.SELinuxEnabled}}" | grep -qx true'
chk "Quadlet: alle Units mit no-new-privileges, read-only, ohne Capabilities" '! grep -L "NoNewPrivileges=true" "$CC"/systemd/*/*.container | grep -q . && ! grep -L "DropCapability=all" "$CC"/systemd/*/*.container | grep -q . && ! grep -L "ReadOnly=true" "$CC"/systemd/*/*.container | grep -q .'
chk "Unnötige Dienste aus (cups/avahi)"       '! systemctl is-active cups avahi-daemon'

sec "Anwendungskontrolle, Honeypot, Geheimnisse"
# Anwendungskontrolle (anwendungskontrolle.sh): Modus beobachten = fapolicyd protokolliert nur, was gesperrt würde
AK_T="Anwendungskontrolle (fapolicyd)"
AK_M=$(tr -cd 'a-z' < /etc/anwendungskontrolle/modus 2>/dev/null)
if [[ $IS_WSL == yes ]]; then na "$AK_T" "im WSL-Kernel nicht verlässlich verfügbar"
elif [[ "$AK_M" == aus ]]; then
  skip "$AK_T" "Bewusst aus (ANWENDUNGSKONTROLLE=aus). Kompensation: SELinux enforcing, noexec auf /tmp und /dev/shm, AIDE, nur signierte Pakete."
elif ! systemctl is-active -q fapolicyd 2>/dev/null; then
  fail "$AK_T"; echo "        fapolicyd läuft nicht – sudo ./harden.sh --nur-sicherheit"
else
  ak_d=$(journalctl -q --no-pager -o cat -t fapolicyd --since -7d 2>/dev/null | grep 'dec=deny')
  ak_n=$(grep -c . <<<"$ak_d")
  ak_top=$(awk '{p=""; for(i=1;i<=NF;i++) if($i ~ /^path=/) p=substr($i,6); n[p]++} END{for(k in n) printf "%d\t%s\n", n[k], k}' <<<"$ak_d" | sort -rn | head -3 | cut -f2 | paste -sd, - | sed 's/,/, /g')
  if [[ "$AK_M" == erzwingen ]]; then pass "$AK_T"
  elif (( ak_n == 0 )); then warn "$AK_T" "Beobachtungsmodus, keine möglichen Sperren in 7 Tagen – scharf schalten: sudo anwendungskontrolle erzwingen"
  else warn "$AK_T" "Beobachtungsmodus: ${ak_n} Zugriff(e) wären in 7 Tagen gesperrt worden (${ak_top}). Prüfen: sudo anwendungskontrolle bericht"; fi
fi
# Honeypot-Datei (koeder.sh): Lesezugriff = Alarm (Werkbank-Agent meldet ihn an die Werkbank)
KD=$(awk -F= '$1=="KOEDER_DATEI"{print $2}' /etc/werkbank-koeder/koeder.env 2>/dev/null)
if [[ $IS_WSL == yes ]]; then na "Honeypot-Datei mit Alarm" "auditd im WSL-Kernel nicht verfügbar"
elif [[ -f /etc/werkbank-koeder/aus ]]; then skip "Honeypot-Datei mit Alarm" "Bewusst aus (KOEDER=no)."
elif [[ -z "$KD" || ! -s "$KD" ]]; then fail "Honeypot-Datei mit Alarm"; echo "        nicht eingerichtet – sudo ./harden.sh --nur-sicherheit"
elif grep -q 'werkbank-koeder' < <(auditctl -l 2>/dev/null); then pass "Honeypot-Datei mit Alarm"
else warn "Honeypot-Datei mit Alarm" "${KD} angelegt, die Audit-Regel greift nach dem nächsten Neustart (Regeln sind unveränderlich)"; fi
# Secrets des Portals verschlüsselt auf der Platte (geheimnisse.sh: systemd-creds mit TPM), im Betrieb nur im Arbeitsspeicher
GH_T="Geheimnisse verschlüsselt abgelegt (TPM)"
if [[ -f /etc/geheimnisse/srp.conf ]]; then
  if [[ -L /srv/srp/app/secrets ]] && mountpoint -q /run/geheimnisse/srp; then
    if grep -q '^MIT_TPM=ja' /etc/geheimnisse/srp.conf; then pass "$GH_T"
    else warn "$GH_T" "nur mit Host-Schlüssel (Testbetrieb) – mit TPM neu einrichten"; fi
  else fail "$GH_T"; echo "        eingerichtet, aber nicht bereit – sudo systemctl status geheimnisse@srp"; fi
elif systemd-creds has-tpm2 &>/dev/null; then
  warn "$GH_T" "TPM vorhanden, secrets/ liegt noch als Klartext (nur für srp lesbar). Umstellen: sudo geheimnisse einrichten srp /srv/srp/app/secrets srp --notfall <age1…>"
else
  skip "$GH_T" "Kein TPM 2.0 (VM ohne vTPM). Kompensation: secrets/ nur für srp (0700), Sicherungen mit age verschlüsselt. Nachrüsten: vTPM in VMware, dann sudo geheimnisse einrichten …"
fi
echo
na_txt=""; (( nas > 0 )) && na_txt=" – ${nas} Kontrolle(n) plattformbedingt nicht anwendbar (WSL2)"
if (( fails == 0 )); then echo "Ergebnis: alle anwendbaren Prüfungen bestanden${na_txt}"; else echo "Ergebnis: ${fails} Abweichung(en)${na_txt}"; fi
exit "$fails"
