#!/usr/bin/env bash
# =============================================================================
#  AlmaLinux 10 (Fedora übergangsweise) – Härtung nach BSI IT-Grundschutz (SYS.1.1, SYS.1.3, OPS.1.1.3,
#  OPS.1.1.5, NET.3.2, SYS.1.6) und NIST SP 800-53 (CM-6/7, AC-17, AU-2, SC-7/8/28, SI-2)
#
#  Idempotent – kann mehrfach ausgeführt werden. Als root ausführen:
#     sudo ADMIN_USERS="max.admin" ./harden.sh                         # SSH aus allen Netzen
#     sudo ADMIN_CIDR=10.10.0.0/24 ADMIN_USERS="max.admin" ./harden.sh # SSH nur aus dem Admin-Netz
#
#  Nur die Zeitserver setzen (ändert sonst nichts, keine weiteren Angaben nötig):
#     sudo ./harden.sh --nur-zeitserver
#
#  Nur die Weiterleitung an den zentralen Log-Server einrichten (Repo "logserver", ändert sonst nichts):
#     sudo LOG_SERVER=log.example.local ./harden.sh --nur-logserver
#     (vorher Zertifikat: sudo ./werkbank-log-client.sh --csr <name>, auf dem Log-Server signieren,
#      ausgegebenen Block einfügen – oder LOG_CLIENT_PAKET=/pfad/paket.tar.gz mitgeben)
#
#  Nur die Heap-Härtung (GrapheneOS hardened_malloc für sshd, chronyd, rsyslog) einrichten, ändert sonst nichts:
#     sudo ./harden.sh --nur-hardened-malloc        (abschalten: sudo HARDENED_MALLOC=no ./harden.sh --nur-hardened-malloc)
#
#  Nur Anwendungskontrolle (fapolicyd, Beobachtungsmodus) und Honeypot-Datei einrichten bzw. aktualisieren, ändert sonst nichts:
#     sudo ./harden.sh --nur-sicherheit       (scharf: sudo ANWENDUNGSKONTROLLE=erzwingen ./harden.sh --nur-sicherheit)
#
#  Optionen (Umgebungsvariablen):
#     ADMIN_CIDR       Netz, aus dem SSH erlaubt ist; leer/"all" = alle Netze (Schlüssel-Login, Rate-Limit)
#     ADMIN_USERS      Leerzeichen-getrennte Admin-Konten (müssen authorized_keys haben)
#     SRP_USER         Dienstkonto für rootless Podman (Default: srp)
#     APP_DIR          Installationsverzeichnis Portal (Default: /srv/srp/app)
#     INSTALL_PODMAN   yes|no – rootless Podman (Quadlet) für das Dienstkonto einrichten (Default: yes;
#                      INSTALL_DOCKER wird als alter Name weiter gelesen)
#     NTP_SERVERS      interne Zeitserver, Leerzeichen-getrennt; Pflicht beim ersten Lauf
#                      (danach leer = unverändert, "oeffentlich" = Pool der Distribution behalten)
#     SKIP_SSH         yes – SSH-Härtung überspringen (z. B. bei fehlenden Keys)
#     COCKPIT          yes – Cockpit-Weboberfläche auf Port 9090 freigeben (nur TLS; Default: no = aus)
#     COCKPIT_CIDR     optional: Cockpit nur aus diesem Netz (Default: all)
#     PROXY_URL        HTTP-Proxy für Internetzugang, z. B. http://proxy.example.local:8080
#                      (dnf, git, curl, Docker-Pulls und -Builds des Dienstkontos)
#     NO_PROXY_EXTRA   zusätzliche Ausnahmen, kommagetrennt (z. B. .firma.local,10.0.0.0/8)
#     CRYPTO_MIN_RSA   2048 = Ausnahme für Proxys mit SSL-Inspection und RSA-2048-Zertifikaten
#                      (Standard: BSI-Richtlinie, RSA >= 3072)
#     LOG_SERVER       zentraler Log-Server (host oder host:port, Standard-Port 6514, nur TLS mit Client-Zertifikat);
#                      wird in /etc/srp/hardening.env gemerkt. leer = bisherige Einstellung behalten
#     LOG_CLIENT_PAKET Zertifikatspaket vom Log-Server (logserver-ctl client-neu), optional
#     ANWENDUNGSKONTROLLE beobachten (Standard beim ersten Mal) | erzwingen | aus – fapolicyd (anwendungskontrolle.sh);
#                      ohne Angabe bleibt der zuletzt gewählte Modus
#     KOEDER           yes (Standard) | no – Honeypot-Datei mit Lockzugang svc-sicherung unter /root (koeder.sh),
#                      jeder Lesezugriff wird von auditd erfasst und vom Patch-Agenten der Werkbank als Alarm gemeldet
#
#  WSL2 (Fedora unter Windows) wird erkannt: alles, was der WSL-Kernel kann, wird
#  wie auf einem echten Server umgesetzt. Nicht möglich sind SELinux und auditd
#  (im WSL-Kernel nicht enthalten) – verify.sh weist diese als "N/A" aus.
#  Zusätzlich dürfen unprivilegierte Prozesse Port 80/443 binden, weil die
#  localhost-Weiterleitung von Windows die firewalld-Portumleitung umgeht.
# =============================================================================
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
FILES="${HERE}/../files"
IS_WSL=no
grep -qiE 'microsoft|wsl' /proc/sys/kernel/osrelease 2>/dev/null && IS_WSL=yes
# WSL: Windows-Host erreicht die VM über das NAT-Netz 172.16.0.0/12
[[ "$IS_WSL" == yes ]] && ADMIN_CIDR="${ADMIN_CIDR:-172.16.0.0/12}"
ADMIN_CIDR="${ADMIN_CIDR:-all}"
if [[ "$ADMIN_CIDR" != all && ! "$ADMIN_CIDR" =~ ^([0-9]{1,3}\.){3}[0-9]{1,3}/[0-9]{1,2}$ ]]; then
  echo "ADMIN_CIDR muss ein IPv4-Netz (z. B. 10.10.0.0/24) oder 'all' sein"; exit 1
fi
ADMIN_USERS="${ADMIN_USERS:-}"
SRP_USER="${SRP_USER:-srp}"
APP_DIR="${APP_DIR:-/srv/srp/app}"
INSTALL_PODMAN="${INSTALL_PODMAN:-${INSTALL_DOCKER:-yes}}"
SKIP_SSH="${SKIP_SSH:-no}"
COCKPIT="${COCKPIT:-no}"            # yes = Cockpit-Weboberfläche (Port 9090, nur TLS) freigeben
COCKPIT_CIDR="${COCKPIT_CIDR:-all}"  # optional: nur aus diesem Netz (Default: alle Netze)
[[ "$COCKPIT" =~ ^(yes|no|1|0|ja|nein)$ ]] || { echo "COCKPIT muss yes oder no sein"; exit 1; }
[[ "$COCKPIT" =~ ^(1|ja)$ ]] && COCKPIT=yes; [[ "$COCKPIT" =~ ^(0|nein)$ ]] && COCKPIT=no
if [[ "$COCKPIT_CIDR" != all && ! "$COCKPIT_CIDR" =~ ^([0-9]{1,3}\.){3}[0-9]{1,3}/[0-9]{1,2}$ ]]; then
  echo "COCKPIT_CIDR muss ein IPv4-Netz (z. B. 10.10.0.0/24) oder 'all' sein"; exit 1
fi
NUR_ZEIT=no NUR_LOG=no NUR_HM=no NUR_SEC=no
case "${1:-}" in
  --nur-zeitserver) NUR_ZEIT=yes ;;
  --nur-logserver) NUR_LOG=yes ;;
  --nur-hardened-malloc) NUR_HM=yes ;;
  --nur-sicherheit) NUR_SEC=yes ;;
  "") ;;
  *) echo "Unbekannte Option: $1 (--nur-zeitserver, --nur-logserver, --nur-hardened-malloc oder --nur-sicherheit)"; exit 2 ;;
esac
# Zentraler Log-Server: leer = gemerkten Wert aus /etc/srp/hardening.env nehmen (fehlt beim ersten Lauf)
LOG_SERVER="${LOG_SERVER:-$(awk -F= '$1=="LOG_SERVER"{v=$2} END{print v}' /etc/srp/hardening.env 2>/dev/null || true)}"
if [[ -n "$LOG_SERVER" && ( ! "$LOG_SERVER" =~ ^[A-Za-z0-9.-]+(:[0-9]{1,5})?$ || "$LOG_SERVER" =~ (deine|firma\.|example|beispiel) ) ]]; then
  echo "WARNUNG: LOG_SERVER '${LOG_SERVER}' ist kein gültiger Log-Server (host oder host:port) – wird ignoriert"; LOG_SERVER=""
fi
# Interne Zeitserver: Pflichtangabe, Beispielwerte zählen nicht
_ntp_ok=()
if [[ "${NTP_SERVERS:-}" =~ ^[[:space:]]*(oeffentlich|öffentlich|public|fedora)[[:space:]]*$ ]]; then
  NTP_SERVERS=""
else
  for s in ${NTP_SERVERS:-}; do
    if [[ "$s" =~ ^[A-Za-z0-9.-]+$ && ! "$s" =~ (deine|firma|example|beispiel) ]]; then _ntp_ok+=("$s")
    else echo "WARNUNG: NTP_SERVERS: '${s}' ist kein echter Zeitserver (Beispielwert?) – wird übergangen"; fi
  done
  NTP_SERVERS="${_ntp_ok[*]}"
  # Keine Zeitserver angegeben: bei einem erneuten Lauf die schon eingetragenen behalten
  [[ -n "$NTP_SERVERS" ]] || NTP_SERVERS="$(awk '$1=="server"{printf "%s%s", s, $2; s=" "}' /etc/chrony.d/90-srp-sources.conf 2>/dev/null || true)"
  # Datei da, aber ohne Server: beim letzten Lauf wurde "oeffentlich" gewählt
  [[ -n "$NTP_SERVERS" || -e /etc/chrony.d/90-srp-sources.conf ]] || { echo "NTP_SERVERS fehlt: interne Zeitserver angeben, z. B. NTP_SERVERS=\"<ntp1> <ntp2>\" (oeffentlich = Pool der Distribution)"; exit 1; }
fi
LOG="/var/log/srp-hardening.log"

[[ $EUID -eq 0 ]] || { echo "Bitte als root ausführen"; exit 1; }
# Unterstützt: AlmaLinux/Rocky/RHEL ab 10 (Standard) und Fedora Server (Übergang)
# shellcheck disable=SC1091
OS_ID="$(. /etc/os-release && echo "${ID:-}")"; OS_VER="$(. /etc/os-release && echo "${VERSION_ID:-0}")"
case "$OS_ID" in
  almalinux|rocky|rhel) OS_FAMILY=el
    [[ "${OS_VER%%.*}" -ge 10 ]] || { echo "Nur für AlmaLinux/RHEL ab Version 10 vorgesehen (gefunden: ${OS_VER})"; exit 1; } ;;
  fedora) OS_FAMILY=fedora ;;
  *) echo "Nur für AlmaLinux 10 (bzw. Rocky/RHEL 10) oder Fedora Server vorgesehen"; exit 1 ;;
esac
exec > >(tee -a "$LOG") 2>&1

step() { printf '\n\033[1;35m==> %s\033[0m\n' "$*"; }
ok()   { printf '   \033[32m✓\033[0m %s\n' "$*"; }
warn() { printf '   \033[33m!\033[0m %s\n' "$*"; }
install_file() { # src dest mode
  install -D -m "${3:-0644}" -o root -g root "$1" "$2"
  restorecon -F "$2" 2>/dev/null || true
  # Prüfsumme für den AIDE-Abgleich festhalten: selbst eingespielte Dateien gelten dann nicht als Abweichung
  [[ -x /usr/local/sbin/aide-abgleich ]] && /usr/local/sbin/aide-abgleich --eigene "$2" 2>/dev/null || true
}

zeitserver() {
step "11. Zeitsynchronisation (chrony)"
rpm -q chrony >/dev/null 2>&1 || dnf -y -q install chrony >/dev/null || warn "chrony konnte nicht installiert werden"
install_file "${FILES}/misc/chrony-sources.conf" /etc/chrony.d/90-srp-sources.conf
# Nicht jede chrony.conf bindet /etc/chrony.d ein – sicherstellen
grep -qE '^\s*(confdir|include)\s+/etc/chrony\.d' /etc/chrony.conf || printf '\n# IT-Service-Portal: zusätzliche Zeitquellen\nconfdir /etc/chrony.d\n' >> /etc/chrony.conf
if [[ -n "${NTP_SERVERS:-}" ]]; then
  : > /etc/chrony.d/90-srp-sources.conf
  for s in $NTP_SERVERS; do echo "server $s iburst" >> /etc/chrony.d/90-srp-sources.conf; done
  # Interne Zeitquellen vorgegeben: öffentliche Pools abschalten (in abgeschotteten Netzen ohnehin unerreichbar)
  sed -i -E 's/^(pool|server)\s/# \1 /' /etc/chrony.conf
  ok "Zeitserver: ${NTP_SERVERS}"
else
  # NTP_SERVERS=oeffentlich: eigene Quellen leeren, Pool der Distribution wieder aktivieren
  : > /etc/chrony.d/90-srp-sources.conf
  sed -i -E 's/^# (pool|server)\s/\1 /' /etc/chrony.conf
  ok "Zeitserver: öffentliche (Pool der Distribution)"
fi
if systemctl enable --now chronyd >/dev/null 2>&1 && systemctl restart chronyd; then ok "chrony aktiv: $(chronyc -n sources 2>/dev/null | grep -c '^\^') Zeitquelle(n)"; else warn "chrony konnte nicht gestartet werden"; fi
}
# Weiterleitung an den zentralen Log-Server (TLS, gegenseitige Zertifikatsprüfung) – gemeinsames Skript
# mit der Werkbank (identische Kopie von frontend/public/agent/werkbank-log-client.sh aus admin-werkbank)
logserver() {
  if [[ -n "$LOG_SERVER" ]]; then
    local lc=(--server "$LOG_SERVER"); [[ -n "${LOG_CLIENT_PAKET:-}" ]] && lc+=(--paket "$LOG_CLIENT_PAKET")
    if bash "${HERE}/werkbank-log-client.sh" "${lc[@]}"; then ok "Protokolle gehen an ${LOG_SERVER} (TLS, Puffer 1 GB)"
    else warn "Weiterleitung an ${LOG_SERVER} nicht eingerichtet (Zertifikatspaket fehlt?) – erst: sudo ${HERE}/werkbank-log-client.sh --csr \$(hostname -s | tr A-Z a-z)"; fi
    install -d -m 0755 /etc/srp
    if grep -qs '^LOG_SERVER=' /etc/srp/hardening.env; then sed -i "s|^LOG_SERVER=.*|LOG_SERVER=${LOG_SERVER}|" /etc/srp/hardening.env
    else echo "LOG_SERVER=${LOG_SERVER}" >> /etc/srp/hardening.env; fi
  elif grep -qs 'StreamDriverMode="1"' /etc/rsyslog.d/90-werkbank-remote.conf; then
    ok "Log-Weiterleitung (werkbank-log-client.sh) bleibt bestehen"
  else
    warn "Kein LOG_SERVER – Protokolle bleiben lokal (versiegelt)"
  fi
}
if [[ "$NUR_LOG" == yes ]]; then
  [[ $EUID -eq 0 ]] || { echo "Bitte als root ausführen"; exit 1; }
  logserver
  exit 0
fi
# Heap-Härtung: GrapheneOS hardened_malloc je Dienst (sshd, chronyd, rsyslog …), Container bringen es im Image mit.
# HARDENED_MALLOC=no schaltet ab (bleibt gespeichert: /etc/hardened-malloc/aus)
hmalloc() {
  step "14d. Speicherhärtung: hardened_malloc für Netz- und Systemdienste (SYS.1.3, SI-16)"
  HARDENED_MALLOC="${HARDENED_MALLOC:-$([[ -f /etc/hardened-malloc/aus ]] && echo no || echo yes)}"
  if [[ "$HARDENED_MALLOC" =~ ^(no|nein|0)$ ]]; then
    if [[ -f /usr/local/lib64/libhardened_malloc.so || ! -f /etc/hardened-malloc/aus ]]; then "${HERE}/hardened-malloc.sh" --entfernen; fi
    warn "hardened_malloc bewusst aus (HARDENED_MALLOC=no)"
  else
    "${HERE}/hardened-malloc.sh" || warn "hardened_malloc konnte nicht eingerichtet werden"
  fi
}
sicherheit() {
  step "14e. Anwendungskontrolle: nur vertraute Programme (fapolicyd) (SYS.1.3.A10, OPS.1.1.4)"
  local m p
  m="${ANWENDUNGSKONTROLLE:-$(tr -cd 'a-z' < /etc/anwendungskontrolle/modus 2>/dev/null || true)}"; m="${m:-beobachten}"
  case "$m" in yes|ja|an) m=beobachten ;; no|nein) m=aus ;; esac
  if [[ "$IS_WSL" == yes ]]; then warn "WSL2: Anwendungskontrolle (fapolicyd) übersprungen"
  elif [[ ! "$m" =~ ^(beobachten|erzwingen|aus)$ ]]; then warn "ANWENDUNGSKONTROLLE='${m}' unbekannt (beobachten|erzwingen|aus) – übersprungen"
  else
    install -d -m 0755 /etc/anwendungskontrolle; touch /etc/anwendungskontrolle/pfade
    for p in "$(cd "${HERE}/../.." && pwd)" "$APP_DIR"; do
      if ! grep -qxF "$p" /etc/anwendungskontrolle/pfade; then printf '%s\n' "$p" >> /etc/anwendungskontrolle/pfade; fi
    done
    if [[ "$m" == aus ]]; then "${HERE}/anwendungskontrolle.sh" aus || true
    else "${HERE}/anwendungskontrolle.sh" einrichten "$m" || warn "Anwendungskontrolle konnte nicht eingerichtet werden"; fi
  fi
  step "14f. Honeypot-Datei: Lockzugang mit Alarm bei jedem Lesezugriff (OPS.1.1.5, DER.1)"
  KOEDER="${KOEDER:-$([[ -f /etc/werkbank-koeder/aus ]] && echo no || echo yes)}"
  "${HERE}/koeder.sh" "$([[ "$KOEDER" =~ ^(no|nein|0)$ ]] && echo --entfernen || echo --einrichten)" || warn "Honeypot-Datei konnte nicht eingerichtet werden"
  # Werkzeug für die verschlüsselte Ablage der Geheimnisse (Einrichtung: Installationsanleitung, Abschnitt Geheimnisse)
  install -m 0755 -o root -g root "${HERE}/geheimnisse.sh" /usr/local/sbin/geheimnisse; restorecon -F /usr/local/sbin/geheimnisse 2>/dev/null || true
}
if [[ "$NUR_SEC" == yes ]]; then
  [[ $EUID -eq 0 ]] || { echo "Bitte als root ausführen"; exit 1; }
  sicherheit
  [[ -x /usr/local/libexec/srp/security-report.sh ]] && /usr/local/libexec/srp/security-report.sh >/dev/null 2>&1 || true
  exit 0
fi
if [[ "$NUR_HM" == yes ]]; then
  [[ $EUID -eq 0 ]] || { echo "Bitte als root ausführen"; exit 1; }
  hmalloc
  [[ -x /usr/local/libexec/srp/security-report.sh ]] && /usr/local/libexec/srp/security-report.sh >/dev/null 2>&1 || true
  exit 0
fi
if [[ "$NUR_ZEIT" == yes ]]; then
  zeitserver
  sleep 10
  chronyc -n sources 2>/dev/null || true
  exit 0
fi

# -----------------------------------------------------------------------------
# Proxy (optional) – zuerst, damit dnf/Docker/git den Internetzugang finden
PROXY_URL="${PROXY_URL:-}"
NO_PROXY_LIST="localhost,127.0.0.1,::1,.local,proxy,frontend,backend,keycloak,db,keycloak-db${NO_PROXY_EXTRA:+,${NO_PROXY_EXTRA}}"
if [[ -n "$PROXY_URL" ]]; then
  [[ "$PROXY_URL" =~ ^https?://[A-Za-z0-9._@:%-]+:[0-9]{2,5}/?$ ]] || { echo "PROXY_URL muss so aussehen: http://proxy.example.local:8080"; exit 1; }
  export http_proxy="$PROXY_URL" https_proxy="$PROXY_URL" HTTP_PROXY="$PROXY_URL" HTTPS_PROXY="$PROXY_URL" \
         no_proxy="$NO_PROXY_LIST" NO_PROXY="$NO_PROXY_LIST"
  # dnf (dnf4 und dnf5 lesen [main] in /etc/dnf/dnf.conf)
  if grep -q '^proxy=' /etc/dnf/dnf.conf; then sed -i "s#^proxy=.*#proxy=${PROXY_URL}#" /etc/dnf/dnf.conf
  else sed -i "/^\[main\]/a proxy=${PROXY_URL}" /etc/dnf/dnf.conf; fi
  # Shells (Admins) und git (auch für das Dienstkonto)
  cat > /etc/profile.d/90-proxy.sh <<PEOF
export http_proxy="${PROXY_URL}" https_proxy="${PROXY_URL}" HTTP_PROXY="${PROXY_URL}" HTTPS_PROXY="${PROXY_URL}"
export no_proxy="${NO_PROXY_LIST}" NO_PROXY="${NO_PROXY_LIST}"
PEOF
  chmod 0644 /etc/profile.d/90-proxy.sh
  git config --system http.proxy "$PROXY_URL" 2>/dev/null || true
  # PackageKit (Cockpit → Aktualisierungen) liest den Proxy aus dnf.conf nicht – eigene Umgebung per Drop-in
  install -d -m 0755 /etc/systemd/system/packagekit.service.d
  printf '[Service]\nEnvironment="http_proxy=%s" "https_proxy=%s" "HTTP_PROXY=%s" "HTTPS_PROXY=%s" "no_proxy=%s" "NO_PROXY=%s"\n' \
    "$PROXY_URL" "$PROXY_URL" "$PROXY_URL" "$PROXY_URL" "$NO_PROXY_LIST" "$NO_PROXY_LIST" > /etc/systemd/system/packagekit.service.d/90-proxy.conf
  chmod 0644 /etc/systemd/system/packagekit.service.d/90-proxy.conf
  systemctl daemon-reload; systemctl try-restart packagekit.service 2>/dev/null || true
  chmod 0644 /etc/gitconfig 2>/dev/null || true   # umask 027 würde sie für Dienstkonten unlesbar machen
fi

echo "Start Härtung: $(date -Is) auf $(hostname -f 2>/dev/null || cat /etc/hostname)$([[ $IS_WSL == yes ]] && echo ' (WSL2)')"

# -----------------------------------------------------------------------------
step "1. System aktualisieren & Pakete minimieren (OPS.1.1.3, CM-7)"
# AlmaLinux: "age" (Backup-Verschlüsselung) gibt es nur in EPEL – EPEL einbinden (signiert, Schlüssel im Paket)
if [[ "$OS_FAMILY" == el ]]; then
  rpm -q epel-release &>/dev/null || dnf -y install epel-release
  # einige EPEL-Pakete brauchen Bibliotheken aus CRB (CodeReady Builder)
  dnf -y install dnf-plugins-core >/dev/null 2>&1 || true
  dnf config-manager --set-enabled crb 2>/dev/null || dnf config-manager setopt crb.enabled=1 2>/dev/null || true
  ok "EPEL und CRB aktiv (${OS_ID} ${OS_VER})"
fi
dnf -y upgrade --refresh
BASE_PKGS="policycoreutils-python-utils audit aide chrony firewalld openssh-server age openssl tar jq libpwquality shadow-utils iproute rsync sudo"
# Container-Laufzeit: rootless Podman mit pasta (Netz), Quadlet (systemd) und PyYAML für den Unit-Erzeuger
CONTAINER_PKGS="podman passt container-selinux python3-pyyaml"
[[ "$INSTALL_PODMAN" == yes ]] && BASE_PKGS="${BASE_PKGS} ${CONTAINER_PKGS}"
# shellcheck disable=SC2086
dnf -y install $BASE_PKGS setools-console dnf5-plugin-automatic || dnf -y install $BASE_PKGS dnf-automatic
for p in telnet telnet-server rsh rsh-server ypbind ypserv tftp tftp-server talk xinetd vsftpd; do
  rpm -q "$p" &>/dev/null && dnf -y remove "$p" && ok "entfernt: $p"
done
ok "Pakete aktualisiert"

# -----------------------------------------------------------------------------
step "2. Nicht benötigte Dienste deaktivieren (SYS.1.3)"
for s in avahi-daemon.service avahi-daemon.socket cups.service cups.socket bluetooth.service \
         ModemManager.service rpcbind.service rpcbind.socket nfs-server.service \
         cockpit.socket kdump.service; do
  [[ "$s" == cockpit.socket && "$COCKPIT" == yes ]] && continue
  if systemctl list-unit-files "$s" &>/dev/null && systemctl is-enabled "$s" &>/dev/null; then
    systemctl disable --now "$s" && ok "deaktiviert: $s"
  fi
done
# Strg+Alt+Entf: ctrl-alt-del.target ist unter Fedora ein Alias auf reboot.target – "systemctl mask" lehnt
# Aliase ab. Darum direkt auf /dev/null verlinken; zusätzlich 7x schnell hintereinander (Burst) wirkungslos.
ln -sfn /dev/null /etc/systemd/system/ctrl-alt-del.target
install -d -m 0755 /etc/systemd/system.conf.d
printf '[Manager]\nCtrlAltDelBurstAction=none\n' > /etc/systemd/system.conf.d/90-bsi-ctrlaltdel.conf
systemctl daemon-reload
ok "Strg+Alt+Entf deaktiviert"
install_file "${FILES}/modprobe/90-bsi-blacklist.conf" /etc/modprobe.d/90-bsi-blacklist.conf
# Namensauflösung per Multicast (LLMNR Port 5355, mDNS 5353) abschalten – im Servernetz unnötig, Spoofing-Risiko
if systemctl is-enabled systemd-resolved &>/dev/null; then
  install -d -m 0755 /etc/systemd/resolved.conf.d
  printf '[Resolve]\nLLMNR=no\nMulticastDNS=no\n' > /etc/systemd/resolved.conf.d/90-bsi.conf
  chmod 0644 /etc/systemd/resolved.conf.d/90-bsi.conf
  systemctl try-restart systemd-resolved && ok "LLMNR/mDNS deaktiviert (systemd-resolved)"
fi

# -----------------------------------------------------------------------------
step "3. SELinux enforcing (SYS.1.3, AC-3)"
if [[ "$IS_WSL" == yes ]]; then
  sed -i 's/^SELINUX=.*/SELINUX=enforcing/' /etc/selinux/config
  warn "WSL2: Der WSL-Kernel enthält kein SELinux – Konfiguration gesetzt, Durchsetzung nicht möglich (verify: N/A)"
elif [[ "$(getenforce)" == "Disabled" ]]; then
  warn "SELinux ist deaktiviert – Relabel beim nächsten Boot wird vorbereitet"
  sed -i 's/^SELINUX=.*/SELINUX=enforcing/' /etc/selinux/config
  touch /.autorelabel
else
  sed -i 's/^SELINUX=.*/SELINUX=enforcing/' /etc/selinux/config
  sed -i 's/^SELINUXTYPE=.*/SELINUXTYPE=targeted/' /etc/selinux/config
  setenforce 1
fi
# Container-Booleans restriktiv (nur was das Portal braucht – nichts davon)
for b in container_manage_cgroup=off container_use_devices=off virt_use_nfs=off virt_use_samba=off \
         container_connect_any=off selinuxuser_execheap=off selinuxuser_execstack=off \
         ssh_sysadm_login=off deny_ptrace=on; do
  name="${b%%=*}"; val="${b#*=}"
  if getsebool "$name" &>/dev/null; then setsebool -P "$name" "$val"; ok "SELinux-Boolean $name=$val"; fi
done
ok "SELinux: $(getenforce 2>/dev/null || echo n/a)"

# -----------------------------------------------------------------------------
step "4. Kryptorichtlinie (TR-02102 / SC-13)"
# Ausnahme (dokumentiert): Proxys mit SSL-Inspection stellen oft RSA-2048-Zertifikate aus, die die
# BSI-Richtlinie (RSA >= 3072) ablehnt. CRYPTO_MIN_RSA=2048 senkt nur die RSA-Mindestlänge.
SUB=""
if [[ -n "${CRYPTO_MIN_RSA:-}" ]]; then
  [[ "$CRYPTO_MIN_RSA" =~ ^(2048|3072)$ ]] || { echo "CRYPTO_MIN_RSA muss 2048 oder 3072 sein"; exit 1; }
  install -d -m 0755 /etc/crypto-policies/policies/modules
  printf 'min_rsa_size = %s\nmin_dh_size = %s\n' "$CRYPTO_MIN_RSA" "$CRYPTO_MIN_RSA" > /etc/crypto-policies/policies/modules/SRPRSA.pmod
  chmod 0644 /etc/crypto-policies/policies/modules/SRPRSA.pmod
  SUB=":SRPRSA"
  warn "Abweichung von TR-02102: RSA/DH-Mindestlänge ${CRYPTO_MIN_RSA} bit (z. B. wegen SSL-Inspection des Proxys) – im Sicherheitskonzept dokumentieren"
fi
if [[ -f /usr/share/crypto-policies/policies/BSI.pol ]]; then
  update-crypto-policies --set "BSI${SUB}" && ok "Crypto-Policy BSI${SUB} aktiv"
else
  # Ab AlmaLinux/RHEL 10 gibt es die Unterrichtlinie NO-SHA1 nicht mehr: DEFAULT lässt dort schon keine SHA-1-Signaturen zu.
  POL="DEFAULT"
  for d in /usr/share/crypto-policies /etc/crypto-policies; do
    if [[ -f "$d/policies/modules/NO-SHA1.pmod" ]]; then POL="DEFAULT:NO-SHA1"; fi
  done
  if update-crypto-policies --set "${POL}${SUB}"; then ok "Crypto-Policy ${POL}${SUB} aktiv (BSI-Policy nicht verfügbar)"
  else warn "Crypto-Policy ${POL}${SUB} ließ sich nicht setzen – aktiv bleibt $(update-crypto-policies --show 2>/dev/null || echo unbekannt)"; fi
fi

# -----------------------------------------------------------------------------
step "5. Konten, Passwortqualität, Sperren, sudo (ORP.4, AC-2/AC-7)"
install_file "${FILES}/security/90-bsi-pwquality.conf" /etc/security/pwquality.conf.d/90-bsi.conf
install_file "${FILES}/security/faillock.conf" /etc/security/faillock.conf
authselect current &>/dev/null && authselect enable-feature with-faillock >/dev/null 2>&1 || true
sed -i 's/^UMASK.*/UMASK\t\t027/' /etc/login.defs
grep -q '^ENCRYPT_METHOD' /etc/login.defs && sed -i 's/^ENCRYPT_METHOD.*/ENCRYPT_METHOD YESCRYPT/' /etc/login.defs || echo 'ENCRYPT_METHOD YESCRYPT' >> /etc/login.defs
install_file "${FILES}/misc/umask.sh" /etc/profile.d/99-umask.sh
install_file "${FILES}/sudoers/90-bsi" /etc/sudoers.d/90-bsi 0440
visudo -cf /etc/sudoers.d/90-bsi >/dev/null && ok "sudo-Härtung geprüft"
mkdir -p /var/log/sudo-io && chmod 0700 /var/log/sudo-io
getent group sshusers >/dev/null || groupadd -r sshusers
for u in $ADMIN_USERS; do
  if id "$u" &>/dev/null; then usermod -aG sshusers,wheel "$u"; ok "Admin $u → sshusers, wheel"; else warn "Konto $u existiert nicht"; fi
done
passwd -l root >/dev/null 2>&1 && ok "Root-Passwort gesperrt (Konsole: sudo über personalisierte Konten)"

# -----------------------------------------------------------------------------
step "6. SSH-Härtung (TR-02102-4, AC-17)"
systemctl enable --now sshd >/dev/null 2>&1 || warn "sshd konnte nicht gestartet werden"
if [[ "$SKIP_SSH" == "yes" ]]; then
  warn "SSH-Härtung übersprungen (SKIP_SSH=yes)"
else
  has_key=no
  for u in $ADMIN_USERS; do
    h="$(getent passwd "$u" | cut -d: -f6)"
    [[ -s "${h}/.ssh/authorized_keys" ]] && has_key=yes
  done
  # WSL: kein Aussperr-Risiko (Konsole über "wsl" bleibt immer erreichbar)
  if [[ "$has_key" != "yes" && "$IS_WSL" == yes ]]; then
    warn "WSL2: kein authorized_keys gefunden – SSH-Härtung wird trotzdem angewendet (Login danach nur mit Schlüssel)"
    has_key=yes
  fi
  if [[ "$has_key" != "yes" ]]; then
    warn "Kein Admin mit authorized_keys gefunden – SSH-Härtung NICHT angewendet (Aussperr-Schutz)."
  else
    [[ -f /etc/ssh/ssh_host_ecdsa_key ]] || ssh-keygen -q -t ecdsa -b 384 -N '' -f /etc/ssh/ssh_host_ecdsa_key
    # Schwache RSA-Hostkeys ersetzen
    if [[ -f /etc/ssh/ssh_host_rsa_key ]] && (( $(ssh-keygen -lf /etc/ssh/ssh_host_rsa_key | awk '{print $1}') < 3072 )); then
      rm -f /etc/ssh/ssh_host_rsa_key*; ssh-keygen -q -t rsa -b 4096 -N '' -f /etc/ssh/ssh_host_rsa_key
    fi
    install_file "${FILES}/misc/issue.net" /etc/issue.net
    install_file "${FILES}/ssh/00-bsi-hardening.conf" /etc/ssh/sshd_config.d/00-bsi-hardening.conf 0600
    if sshd_err="$(sshd -t 2>&1)"; then systemctl reload sshd; ok "sshd neu geladen (Key-only, kein Root, starke Algorithmen)"
    else warn "sshd -t fehlgeschlagen – Konfiguration wird zurückgenommen: ${sshd_err}"; rm -f /etc/ssh/sshd_config.d/00-bsi-hardening.conf; fi
    # Wirkt die Härtung wirklich? (z. B. fehlt in manchen sshd_config das "Include sshd_config.d")
    if [[ -f /etc/ssh/sshd_config.d/00-bsi-hardening.conf ]] && ! sshd -T 2>/dev/null | grep -qix 'permitrootlogin no'; then
      if ! grep -qiE '^\s*Include\s+/etc/ssh/sshd_config\.d/' /etc/ssh/sshd_config; then
        sed -i '1i Include /etc/ssh/sshd_config.d/*.conf' /etc/ssh/sshd_config
        if sshd -t; then systemctl reload sshd; ok "sshd_config: Include für sshd_config.d ergänzt"
        else sed -i '1{/^Include \/etc\/ssh\/sshd_config.d/d}' /etc/ssh/sshd_config; warn "Include für sshd_config.d nicht möglich (sshd -t)"; fi
      else
        warn "sshd übernimmt die Härtung nicht – prüfen mit: sudo sshd -T | grep -i permitrootlogin"
      fi
    fi
  fi
fi

# -----------------------------------------------------------------------------
step "7. Firewall – firewalld/nftables, Default DROP (NET.3.2, SC-7)"
systemctl enable --now firewalld || { warn "firewalld startet nicht"; [[ "$IS_WSL" == yes ]] || exit 1; }
if [[ "$ADMIN_CIDR" == all ]]; then
  SSH_RULE='<rule><service name="ssh"/><log prefix="SSH " level="info"><limit value="10/m"/></log><accept><limit value="10/m"/></accept></rule>'
  warn "Kein Admin-Netz: SSH aus allen Netzen (nur Schlüssel, max. 10 neue Verbindungen/Minute, faillock)"
else
  SSH_RULE="<rule family=\"ipv4\"><source address=\"${ADMIN_CIDR}\"/><service name=\"ssh\"/><log prefix=\"SSH-ADMIN \" level=\"info\"><limit value=\"10/m\"/></log><accept/></rule>"
fi
awk -v r="$SSH_RULE" '{ sub(/@SSH_RULE@/, r); print }' "${FILES}/firewalld/srp.xml" > /etc/firewalld/zones/srp.xml
install -d -m 0755 /etc/srp
printf 'ADMIN_CIDR=%s\nCOCKPIT=%s\nCOCKPIT_CIDR=%s\n' "$ADMIN_CIDR" "$COCKPIT" "$COCKPIT_CIDR" > /etc/srp/hardening.env
restorecon -F /etc/firewalld/zones/srp.xml || true
firewall-cmd --reload >/dev/null
if command -v nmcli >/dev/null; then
  IFACES="$(nmcli -t -f DEVICE,TYPE device status | awk -F: '$2=="ethernet"{print $1}')"
else
  IFACES="$(ip -o link show | awk -F': ' '{print $2}' | sed 's/@.*//' | grep -E '^(eth|en)' || true)"
fi
for ifc in $IFACES; do
  firewall-cmd --permanent --zone=srp --change-interface="$ifc" >/dev/null && ok "Interface $ifc → Zone srp"
done
firewall-cmd --set-default-zone=srp >/dev/null
firewall-cmd --permanent --remove-service=cockpit --zone=srp >/dev/null 2>&1 || true
# Cockpit (optional, COCKPIT=yes): Weboberfläche zur Serververwaltung auf 9090 – nur TLS, Anmeldung über PAM
# (lokales Kennwort, faillock, root gesperrt über /etc/cockpit/disallowed-users). Die Zonendatei wird oben
# neu geschrieben – eine frühere Freigabe ist damit entfernt, wenn COCKPIT nicht mehr yes ist.
if [[ "$COCKPIT" == yes ]]; then
  rpm -q cockpit-ws &>/dev/null || dnf -y install cockpit-ws cockpit-system cockpit-bridge
  install -d -m 0755 /etc/cockpit
  touch /etc/cockpit/cockpit.conf
  sed -i -E '/^\s*AllowUnencrypted\s*=/d' /etc/cockpit/cockpit.conf   # kein unverschlüsseltes HTTP
  grep -qx root /etc/cockpit/disallowed-users 2>/dev/null || echo root >> /etc/cockpit/disallowed-users
  systemctl enable --now cockpit.socket >/dev/null
  if [[ "$COCKPIT_CIDR" == all ]]; then
    firewall-cmd --permanent --zone=srp --add-service=cockpit >/dev/null
  else
    firewall-cmd --permanent --zone=srp --add-rich-rule="rule family=\"ipv4\" source address=\"${COCKPIT_CIDR}\" service name=\"cockpit\" accept" >/dev/null
  fi
  ok "Cockpit freigegeben: https://$(hostname -f 2>/dev/null || hostname):9090 (aus: ${COCKPIT_CIDR})"
fi
firewall-cmd --set-log-denied=unicast >/dev/null
firewall-cmd --reload >/dev/null
ok "Aktive Zone: $(firewall-cmd --get-default-zone) – $(firewall-cmd --zone=srp --list-services)"

# -----------------------------------------------------------------------------
step "8. Kernel/sysctl-Härtung (SYS.1.3, SC-5)"
install_file "${FILES}/sysctl/90-bsi-hardening.conf" /etc/sysctl.d/90-bsi-hardening.conf
if [[ "$IS_WSL" == yes ]]; then
  # Windows leitet localhost:443 direkt auf 127.0.0.1:443 in der VM weiter (ohne PREROUTING/forward-port)
  printf '# WSL2: Portal (rootless) bindet 80/443 direkt\nnet.ipv4.ip_unprivileged_port_start = 80\n' > /etc/sysctl.d/91-wsl.conf
  warn "WSL2: Kernel wird von allen WSL-Distributionen geteilt – sysctl-Werte (z. B. ip_forward=0) wirken auch dort"
fi
sysctl --system >/dev/null 2>&1 && ok "sysctl angewendet" || warn "sysctl: einzelne Parameter nicht setzbar (sysctl --system prüfen)"
mkdir -p /etc/systemd/coredump.conf.d
printf '[Coredump]\nStorage=none\nProcessSizeMax=0\n' > /etc/systemd/coredump.conf.d/90-bsi.conf
printf '* hard core 0\n' > /etc/security/limits.d/90-nocore.conf

# -----------------------------------------------------------------------------
step "9. Dateisysteme: /tmp & /dev/shm (SYS.1.3)"
install_file "${FILES}/misc/tmp.mount.conf" /etc/systemd/system/tmp.mount.d/90-bsi.conf
if ! grep -qE '^\S+\s+/dev/shm\s' /etc/fstab; then
  echo 'tmpfs /dev/shm tmpfs defaults,nosuid,nodev,noexec 0 0' >> /etc/fstab
fi
systemctl daemon-reload
mount -o remount,nosuid,nodev,noexec /dev/shm || true
ok "Mount-Optionen gesetzt (Neustart von tmp.mount beim nächsten Boot)"

# -----------------------------------------------------------------------------
step "10. Protokollierung: auditd & journald (OPS.1.1.5, AU-2/AU-9/AU-11)"
install_file "${FILES}/audit/90-bsi.rules" /etc/audit/rules.d/90-bsi.rules 0640
# Protokolldateien begrenzen: höchstens 3 GB, auf kleinen Partitionen 60 % davon; danach ersetzt auditd die älteste.
# Länger aufbewahrt werden sie auf dem zentralen Log-Server. Wird der Platz trotzdem knapp, warnt auditd im Journal
# (unter 20 % frei) und räumt auf (unter 5 %). "single" wäre hier eine Falle: root ist gesperrt, im Wartungsmodus
# käme niemand mehr auf den Server. Erst wenn gar nichts mehr geht, hält er an.
audit_conf() { # Schlüssel Wert
  if grep -qE "^$1[[:space:]]*=" /etc/audit/auditd.conf; then sed -i -E "s|^$1[[:space:]]*=.*|$1 = $2|" /etc/audit/auditd.conf
  else echo "$1 = $2" >> /etc/audit/auditd.conf; fi
}
AUDIT_MB="$(df -Pm /var/log/audit 2>/dev/null | awk 'NR==2{print int($2*0.6)}')"; AUDIT_MB="${AUDIT_MB:-3000}"
(( AUDIT_MB > 3000 )) && AUDIT_MB=3000
(( AUDIT_MB < 500 )) && AUDIT_MB=500
audit_conf max_log_file 50
audit_conf num_logs $(( AUDIT_MB / 50 ))
audit_conf max_log_file_action rotate
audit_conf space_left '20%'
audit_conf space_left_action syslog
audit_conf admin_space_left '5%'
audit_conf admin_space_left_action rotate
audit_conf disk_full_action halt
audit_conf log_group root
if [[ "$IS_WSL" == yes ]]; then
  warn "WSL2: Der WSL-Kernel enthält kein Audit-Subsystem – Regeln installiert, auditd nicht aktivierbar (verify: N/A)"
else
  systemctl enable auditd >/dev/null
  pkill -HUP -x auditd 2>/dev/null || true   # auditd.conf neu einlesen (Neustart per systemctl ist gesperrt)
  augenrules --check >/dev/null 2>&1 || true
  augenrules --load >/dev/null 2>&1 || warn "Audit-Regeln sind bereits immutable (-e 2) – werden nach Neustart aktiv"
fi
install_file "${FILES}/journald/90-bsi.conf" /etc/systemd/journald.conf.d/90-bsi.conf
mkdir -p /var/log/journal && systemd-tmpfiles --create --prefix /var/log/journal
systemctl restart systemd-journald
if [[ ! -f /var/log/journal/$(cat /etc/machine-id)/fss ]]; then
  journalctl --setup-keys --force > /root/journal-fss-verification-key.txt 2>&1 || true
  chmod 0400 /root/journal-fss-verification-key.txt
  warn "FSS-Verifikationsschlüssel in /root/journal-fss-verification-key.txt – OFFLINE sichern und Datei löschen!"
fi
ok "auditd & journald konfiguriert"

# -----------------------------------------------------------------------------
zeitserver

# -----------------------------------------------------------------------------
step "12. Automatische Sicherheitsupdates (OPS.1.1.3, SI-2)"
install_file "${FILES}/dnf/automatic.conf" /etc/dnf/automatic.conf
# Alter Ablageort (dnf5 < 5.2.x): existiert die Datei, liest dnf5-automatic SIE statt /etc/dnf/automatic.conf und
# warnt "Configuration file location … is deprecated". Beiseitelegen, damit nur unsere Konfiguration gilt.
if [[ -f /etc/dnf/dnf5-plugins/automatic.conf ]]; then
  mv -f /etc/dnf/dnf5-plugins/automatic.conf /etc/dnf/dnf5-plugins/automatic.conf.veraltet
  ok "Veraltete /etc/dnf/dnf5-plugins/automatic.conf beiseitegelegt (gilt jetzt nur /etc/dnf/automatic.conf)"
fi
if systemctl list-unit-files dnf5-automatic.timer &>/dev/null; then
  systemctl enable --now dnf5-automatic.timer >/dev/null && ok "dnf5-automatic.timer aktiv"
else
  systemctl enable --now dnf-automatic.timer >/dev/null && ok "dnf-automatic.timer aktiv"
fi

# -----------------------------------------------------------------------------
step "13. Dateiintegrität – AIDE (SI-7)"
if [[ ! -f /var/lib/aide/aide.db.gz ]]; then
  aide --init >/dev/null 2>&1 && mv -f /var/lib/aide/aide.db.new.gz /var/lib/aide/aide.db.gz && ok "AIDE-Datenbank initialisiert"
fi
# Prüfung täglich und nach jedem Paketupdate; Änderungen aus signierten Paketupdates übernimmt aide-abgleich
# selbst (rpm -V), alles andere bleibt als Warnung in der Härtung stehen.
"${HERE}/install-aide-abgleich.sh" >/dev/null && ok "AIDE-Timer aktiv, Abgleich nach Paketupdates (aide-nach-update.path)" \
  || warn "AIDE-Abgleich konnte nicht eingerichtet werden"

# -----------------------------------------------------------------------------
step "14. Dienstkonto & rootless Podman (SYS.1.6)"
if ! id "$SRP_USER" &>/dev/null; then
  useradd --system --create-home --home-dir "/home/${SRP_USER}" --shell /sbin/nologin "$SRP_USER"
  ok "Dienstkonto $SRP_USER angelegt (keine Login-Shell)"
fi
grep -q "^${SRP_USER}:" /etc/subuid || usermod --add-subuids 200000-265535 "$SRP_USER"
grep -q "^${SRP_USER}:" /etc/subgid || usermod --add-subgids 200000-265535 "$SRP_USER"
SRP_UID="$(id -u "$SRP_USER")"
install -d -m 0750 -o "$SRP_USER" -g "$SRP_USER" /srv/srp "$APP_DIR"
install -d -m 0700 -o "$SRP_USER" -g "$SRP_USER" /srv/backup/srp

# Rootless-Container brauchen delegierte cgroup-Controller (cpu/io für Ressourcenlimits)
if ! cmp -s "${FILES}/systemd/user-delegate.conf" /etc/systemd/system/user@.service.d/delegate.conf; then
  install_file "${FILES}/systemd/user-delegate.conf" /etc/systemd/system/user@.service.d/delegate.conf
  systemctl daemon-reload
  systemctl try-restart "user@${SRP_UID}.service" 2>/dev/null || true
  ok "cgroup-Delegation (cpu, cpuset, io, memory, pids) für Benutzerdienste"
fi
if [[ ! -f /sys/fs/cgroup/cgroup.controllers ]]; then
  warn "cgroup v2 nicht aktiv – Ressourcenlimits der Container greifen rootless nicht."
  [[ "$IS_WSL" == yes ]] && warn "WSL2: in %UserProfile%\\.wslconfig unter [wsl2] 'kernelCommandLine = cgroup_no_v1=all' setzen, dann 'wsl --shutdown'"
fi

# Schutz für Bestandsserver: Läuft hier noch rootless Docker mit Daten, NICHT umstellen (würde die
# Anwendung anhalten). Der Umstieg auf Podman geschieht über eine neue VM und den Datenumzug.
if [[ "$INSTALL_PODMAN" == "yes" ]] && rpm -q docker-ce &>/dev/null && [[ "${PODMAN_TROTZ_DOCKER:-no}" != yes ]] \
   && [[ -d "$(getent passwd "$SRP_USER" | cut -d: -f6)/.local/share/docker/volumes" ]]; then
  warn "Bestehende Docker-Installation mit Daten gefunden: Container-Laufzeit bleibt unverändert (Umstieg auf Podman nur über neue VM + Umzug, siehe Installationsanleitung). Erzwingen: PODMAN_TROTZ_DOCKER=yes"
  INSTALL_PODMAN=no
fi
if [[ "$INSTALL_PODMAN" == "yes" ]]; then
  # Rootless Podman (Quadlet): die Container laufen als systemd-Benutzerdienste des Dienstkontos
  # (~/.config/containers/systemd/, erzeugt von scripts/quadlet.py). Kein Daemon, kein Socket mit root-Rechten.
  # shellcheck disable=SC2086
  rpm -q $CONTAINER_PKGS &>/dev/null || dnf -y install $CONTAINER_PKGS
  # Docker aus früheren Installationen (Fedora): nicht automatisch entfernen – dort liegen ggf. noch Daten
  if rpm -q docker-ce &>/dev/null || rpm -q moby-engine &>/dev/null; then
    systemctl disable --now docker.service docker.socket containerd.service >/dev/null 2>&1 || true
    warn "Docker ist noch installiert (Altbestand). Nach dem Datenumzug entfernen: dnf remove docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin docker-ce-rootless-extras"
  fi
  rm -f /etc/modules-load.d/srp-docker.conf
  loginctl enable-linger "$SRP_USER"
  sleep 2
  SRP_HOME="$(getent passwd "$SRP_USER" | cut -d: -f6)"
  # Konfigurationsordner gehören dem Dienstkonto (install -D würde sie als root anlegen)
  install -d -m 0750 -o "$SRP_USER" -g "$SRP_USER" "${SRP_HOME}/.config" "${SRP_HOME}/.config/containers" \
    "${SRP_HOME}/.config/containers/systemd" "${SRP_HOME}/.config/systemd" "${SRP_HOME}/.config/systemd/user" \
    "${SRP_HOME}/.config/environment.d"
  # containers.conf: journald-Protokolle, pasta, Adressbereiche außerhalb typischer Firmennetze (198.19.0.0/16),
  # laufende Container bekommen KEINEN Proxy (http_proxy=false)
  install -m 0644 -o "$SRP_USER" -g "$SRP_USER" "${FILES}/podman/containers.conf" "${SRP_HOME}/.config/containers/containers.conf"
  # Kurznamen von Images (FROM node:22-alpine) nur gegen Docker Hub auflösen – ohne TTY sonst Abbruch
  install -m 0644 -o "$SRP_USER" -g "$SRP_USER" "${FILES}/podman/registries.conf" "${SRP_HOME}/.config/containers/registries.conf"
  if [[ -n "$PROXY_URL" ]]; then
    # Proxy für Pulls/Builds (systemd-Benutzerdienste und srp-ctl); Container selbst erhalten ihn nicht
    printf 'HTTP_PROXY=%s\nHTTPS_PROXY=%s\nNO_PROXY=%s\nhttp_proxy=%s\nhttps_proxy=%s\nno_proxy=%s\n' \
      "$PROXY_URL" "$PROXY_URL" "$NO_PROXY_LIST" "$PROXY_URL" "$PROXY_URL" "$NO_PROXY_LIST" \
      | install -m 0644 -o "$SRP_USER" -g "$SRP_USER" /dev/stdin "${SRP_HOME}/.config/environment.d/90-proxy.conf"
    ok "Proxy ${PROXY_URL} für Podman (${SRP_USER}) gesetzt"
  else
    rm -f "${SRP_HOME}/.config/environment.d/90-proxy.conf"
  fi
  # Reste von rootless Docker (frühere Läufe) entfernen, Daten in ~/.local/share/docker bleiben
  rm -f "${SRP_HOME}/.config/systemd/user/docker.service" "${SRP_HOME}/.config/systemd/user/default.target.wants/docker.service"
  rm -rf "${SRP_HOME}/.config/systemd/user/docker.service.d"
  chown -R "$SRP_USER:$SRP_USER" "${SRP_HOME}/.config"
  restorecon -RF "$SRP_HOME" 2>/dev/null || true
  # Befehle als Dienstkonto mit vollständiger Benutzerumgebung (HOME, D-Bus der User-Session)
  as_srp() {
    runuser -u "$SRP_USER" -- env -i HOME="$SRP_HOME" USER="$SRP_USER" LOGNAME="$SRP_USER" \
      PATH=/usr/local/bin:/usr/bin:/usr/sbin:/bin:/sbin XDG_RUNTIME_DIR="/run/user/${SRP_UID}" \
      DBUS_SESSION_BUS_ADDRESS="unix:path=/run/user/${SRP_UID}/bus" "$@"
  }
  systemctl start "user@${SRP_UID}.service" 2>/dev/null || true
  for _ in $(seq 1 15); do [[ -S "/run/user/${SRP_UID}/bus" ]] && break; sleep 1; done
  as_srp systemctl --user stop docker >/dev/null 2>&1 || true
  as_srp systemctl --user daemon-reload
  # neue subuid/subgid-Bereiche übernehmen
  as_srp podman system migrate >/dev/null 2>&1 || true
  if ! as_srp podman info >/tmp/srp-podman.log 2>&1; then
    cat /tmp/srp-podman.log >>"$LOG"; tail -n 15 /tmp/srp-podman.log; rm -f /tmp/srp-podman.log
    warn "podman info als ${SRP_USER} fehlgeschlagen"; exit 1
  fi
  rm -f /tmp/srp-podman.log
  # srp-ctl: Befehle als Dienstkonto (keine Anmelde-Shell), z. B. sudo srp-ctl status
  if [[ -f "${HERE}/../../scripts/srp-ctl" ]]; then
    install -m 0755 "${HERE}/../../scripts/srp-ctl" /usr/local/sbin/srp-ctl
  fi
  ok "Rootless Podman $(as_srp podman version --format '{{.Client.Version}}' 2>/dev/null) für ${SRP_USER} bereit (Quadlet, Netz pasta, Protokolle journald)"
fi

# Backup-Timer
sed "s/@SRP_UID@/${SRP_UID}/g" "${FILES}/systemd/srp-backup.service" > /etc/systemd/system/srp-backup.service
install_file "${FILES}/systemd/srp-backup.timer" /etc/systemd/system/srp-backup.timer
systemctl daemon-reload && systemctl enable srp-backup.timer >/dev/null && ok "Backup-Timer aktiviert (02:15)"

# Zentrale Protokollierung (optional)
logserver

hmalloc

sicherheit

# -----------------------------------------------------------------------------
step "15. Abschluss"
# Stündliche Server-Prüfung für Administration -> Sicherheit (root-eigene Kopie der Prüfskripte)
"${HERE}/install-security-report.sh" || echo "WARN: Server-Prüfung konnte nicht eingerichtet werden"
"${HERE}/verify.sh" || true
echo
echo "Härtung abgeschlossen. Empfohlen: Neustart (Audit-Regeln immutable, tmp.mount, Kernelparameter)."
echo "Protokoll: $LOG"
