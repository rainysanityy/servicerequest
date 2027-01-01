# Server-Härtung AlmaLinux 10 / Fedora (BSI IT-Grundschutz / NIST SP 800-53)

Der Ordnername `fedora-hardening/` bleibt aus Kompatibilitätsgründen; Zielsystem ist **AlmaLinux 10** (RHEL-10-Familie, EPEL nur für `age`). Fedora 41+ wird übergangsweise weiter unterstützt, bis der Server umgezogen ist.

Zwei gleichwertige Wege – **Ansible** (empfohlen für mehrere Server, wiederholbar, `--check`-fähig) oder **Bash** (Einzelserver). Beide verwenden dieselben Konfigurationsdateien aus `files/`.

## Voraussetzungen

* AlmaLinux 10 (Fedora Server 41+ übergangsweise), Minimalinstallation, Partitionierung mit **LUKS2-Verschlüsselung** für `/srv` (Daten, Backups) und separaten Mountpoints `/var/log`, `/var/log/audit`, `/home` (empfohlen, BSI SYS.1.3).
* Mindestens **ein personalisiertes Admin-Konto mit hinterlegtem SSH-Public-Key** (`~/.ssh/authorized_keys`). Ohne Key wird die SSH-Härtung automatisch übersprungen (Aussperrschutz).
* Konsolenzugang (iLO/iDRAC/VM-Konsole) für den Notfall.

## Variante A – Ansible

```bash
cd fedora-hardening/ansible
ansible-galaxy collection install -r requirements.yml
cp inventory.example.ini inventory.ini        # Hosts eintragen
vi group_vars/all.yml                         # srp_admin_cidr, srp_admin_users, NTP
ansible-playbook -i inventory.ini site.yml --check --diff   # Trockenlauf
ansible-playbook -i inventory.ini site.yml
```

## Variante B – Bash

```bash
sudo ADMIN_USERS="max.admin" \
     NTP_SERVERS="<ntp1> <ntp2>" \
     ./scripts/harden.sh
sudo ./scripts/verify.sh            # Compliance-Nachweis (Exit-Code = Abweichungen)
sudo systemctl reboot               # Audit-Regeln (immutable), tmp.mount, Kernelparameter
```

## Umgesetzte Maßnahmen

| Bereich | Maßnahme | BSI-Baustein | NIST 800-53 |
|---|---|---|---|
| SELinux | `enforcing`/`targeted`, restriktive Container-Booleans, `deny_ptrace` | SYS.1.3 | AC-3, AC-6 |
| SSH | nur Public Key, kein Root, `AllowGroups sshusers`, TR-02102-4-Algorithmen, Banner, Forwarding aus | SYS.1.3, OPS.1.2.5 | AC-17, IA-2, SC-8 |
| Firewall | firewalld/nftables, Zone `srp` Target DROP, SSH mit Rate-Limit (10/min) aus allen Netzen oder nur aus `ADMIN_CIDR`, 443→8443 | NET.3.2, SYS.1.1 | SC-7, CM-7 |
| Kernel | sysctl (ASLR, kptr/dmesg restrict, BPF, Redirects, rp_filter, SYN-Cookies), Core-Dumps aus, Modul-Blacklist | SYS.1.3 | SC-5, SI-16 |
| Dateisysteme | `/tmp`, `/dev/shm` mit `nosuid,nodev,noexec` | SYS.1.3 | CM-6 |
| Konten | pwquality, faillock (5 Versuche), UMASK 027, YESCRYPT, sudo-I/O-Logging, Root gesperrt | ORP.4 | AC-2, AC-7, IA-5 |
| Protokollierung | auditd (Identitäten, Privilegien, Module, Zeit, Container, Portal-Secrets, immutable), journald persistent + FSS-Siegel | OPS.1.1.5 | AU-2, AU-9, AU-12 |
| Updates | dnf(5)-automatic: Sicherheitsupdates automatisch, Neustart bei Bedarf | OPS.1.1.3 | SI-2 |
| Integrität | AIDE-Datenbank, Prüfung täglich und nach jedem Paketupdate; Abgleich übernimmt nur per `rpm -V` bestätigte Änderungen signierter Pakete (`aide-abgleich`, Protokoll `/var/log/aide-abgleich/`) | SYS.1.1, SYS.1.3, DER.1 | SI-7 |
| Zeit | chrony mit internen Quellen | OPS.1.1.5 | AU-8 |
| Kryptografie | systemweite Crypto-Policy `BSI` (falls verfügbar) sonst `DEFAULT:NO-SHA1`, ab AlmaLinux/RHEL 10 `DEFAULT` (dort schon ohne SHA-1-Signaturen) | CON.1 | SC-13 |
| Container | **rootless Podman** (AlmaLinux-Pakete, kein Daemon) unter Dienstkonto `srp` (nologin), jeder Container als systemd-Benutzerdienst (Quadlet, `srp-ctl`), kein rootful Podman-Socket, SELinux-Trennung der Container (`container_t`), pasta-Netz, Proxy-Ports per systemd-Socket (echte Client-IP), Protokolle ins Journal | SYS.1.6 | CM-7, AC-6 |
| Backup | systemd-Timer 02:15, age-verschlüsselt, Rotation | CON.3 | CP-9, SC-28 |

## Wichtige Hinweise

* **Audit-Regeln sind immutable** (`-e 2`): Änderungen werden erst nach Neustart wirksam.
* **FSS-Schlüssel** des Journals liegt nach der Härtung in `/root/journal-fss-verification-key.txt` → offline sichern, dann Datei löschen.
* **Cockpit** ist deaktiviert. Falls benötigt: nur aus dem Admin-Netz freigeben (Rich Rule) und MFA nutzen.
* **Rootless Podman & Ports < 1024**: nicht über `ip_unprivileged_port_start` absenken, sondern firewalld-Forward-Ports nutzen (bereits konfiguriert).
* Ausnahmen/Abweichungen sind im Infosicherheitskonzept zu dokumentieren (Risikoakzeptanz).

## Proxy und Zeitserver

Ohne direkten Internetzugang: `PROXY_URL=http://<proxy>:<port>` (optional `NO_PROXY_EXTRA=.example.local,10.0.0.0/8`). Die Härtung setzt den Proxy für dnf (`/etc/dnf/dnf.conf`), Shells (`/etc/profile.d/90-proxy.sh`), git (`/etc/gitconfig`) und Podman des Dienstkontos (`~/.config/environment.d/90-proxy.conf`, Image-Download); Builds erhalten ihn als Build-Argument. Laufende Container bekommen keinen Proxy. Interne Zeitquellen: Standard sind die im Skript hinterlegten internen Zeitserver (`DEFAULT_NTP_SERVERS` in `harden.sh`); andere mit `NTP_SERVERS="ntp1 ntp2"`, `NTP_SERVERS=oeffentlich` behält den Pool der Distribution. Nur die Zeitserver setzen: `sudo ./scripts/harden.sh --nur-zeitserver`.

**SSL-Inspection:** Bricht der Proxy HTTPS auf und stellt dabei Zertifikate mit RSA 2048 aus, lehnt die BSI-Kryptorichtlinie (RSA ≥ 3072) sie ab („EE certificate key too weak“). Bevorzugt: Container- und Paket-Quellen (registry-1.docker.io, auth.docker.io, production.cloudflare.docker.com, quay.io, gcr.io, registry.npmjs.org, dl-cdn.alpinelinux.org) von der Inspection ausnehmen. Alternativ `CRYPTO_MIN_RSA=2048` – senkt nur die RSA-/DH-Mindestlänge (Unterrichtlinie `BSI:SRPRSA`) und ist als Abweichung zu dokumentieren.

## Betrieb unter WSL2 (Test-/Schulungsumgebung)

`harden.sh` und `verify.sh` erkennen Fedora unter WSL2 automatisch. Alles, was der WSL-Kernel bereitstellt, wird wie auf
einem echten Server umgesetzt (SSH, firewalld-Zone `srp`, sysctl, `/tmp`/`/dev/shm`, journald mit Seal, dnf-automatic,
AIDE, chrony, Konten/sudo, rootless Podman unter `srp`).

| Kontrolle | WSL2 |
|---|---|
| SELinux enforcing, Booleans | **N/A** – WSL-Kernel ohne SELinux; `/etc/selinux/config` steht trotzdem auf `enforcing` |
| auditd, Audit-Regeln, immutable | **N/A** – WSL-Kernel ohne Audit-Subsystem; Regeln liegen in `/etc/audit/rules.d/` |
| USB-Storage | geprüft wird die modprobe-Sperre (WSL hat keinen direkten USB-Zugriff) |
| SSH ohne `authorized_keys` | Härtung wird trotzdem angewendet (kein Aussperr-Risiko, `wsl` öffnet immer eine Konsole) |
| Ports 80/443 | `net.ipv4.ip_unprivileged_port_start=80`, weil die localhost-Weiterleitung von Windows die firewalld-Portumleitung umgeht |
| `ADMIN_CIDR` | Standard `172.16.0.0/12` (WSL-NAT) |

Ablauf: `sudo ADMIN_USERS="$USER" fedora-hardening/scripts/harden.sh` → in PowerShell `wsl --shutdown` → WSL neu öffnen →
`sudo fedora-hardening/scripts/verify.sh` → `./scripts/wsl-demo-install.sh` (installiert dann rootless als `srp`).

Hinweise: Alle WSL-Distributionen teilen sich einen Kernel – sysctl-Werte wie `net.ipv4.ip_forward=0` wirken auch in
anderen Distributionen (z. B. Docker Desktop). Ressourcenlimits für rootless Container brauchen cgroup v2; falls `harden.sh`
davor warnt, in `%UserProfile%\.wslconfig` unter `[wsl2]` die Zeile `kernelCommandLine = cgroup_no_v1=all` ergänzen.

## Cockpit (optional)

`COCKPIT=yes` gibt die Cockpit-Weboberfläche auf Port 9090 frei (nur TLS, Anmeldung per PAM mit lokalem Konto, `root` gesperrt, faillock). Standard ist aus: `cockpit.socket` wird deaktiviert, der Port bleibt zu. `COCKPIT_CIDR=10.10.0.0/24` beschränkt den Zugriff optional auf ein Netz. `verify.sh` liest die Einstellung aus `hardening.env`.

## Zentraler Log-Server

Das Portal schickt Journal, auditd und Container-Protokolle per TLS (gegenseitige Zertifikatsprüfung) an den zentralen Log-Server (eigenes Repo `logserver`, Anleitung dort im README). `scripts/werkbank-log-client.sh` ist eine identische Kopie aus `admin-werkbank` (`frontend/public/agent/`).

```bash
cd fedora-hardening/scripts
sudo ./werkbank-log-client.sh --csr portal01          # Antrag ausgeben
#   auf dem Log-Server: sudo logserver-ctl client-signieren portal01 <IP>, Block hier einfügen
sudo LOG_SERVER=<log-server> ./harden.sh --nur-logserver      # merkt sich LOG_SERVER, ändert sonst nichts
sudo ./werkbank-log-client.sh --test
```

`verify.sh` prüft die Weiterleitung („Weiterleitung an zentralen Log-Server“).

## AIDE nach Updates (`aide-abgleich`)

Nach Paketupdates meldet AIDE die neuen Programmdateien als verändert. `/usr/local/sbin/aide-abgleich`
(eingerichtet von `harden.sh` bzw. `scripts/install-aide-abgleich.sh`) läuft täglich und nach jeder
Paketinstallation (`aide-nach-update.path` beobachtet die rpm-Datenbank, wartet bis dnf/rpm fertig sind) und
übernimmt den neuen Stand nur, wenn **jede** gemeldete Änderung erklärbar ist:

| Änderung | wird übernommen, wenn … |
|---|---|
| Datei geändert/neu | sie zu einem seit dem letzten Stand installierten, **signierten** Paket gehört und `rpm -V` Inhalt, Größe, Rechte und Eigentümer bestätigt (Dateien ohne festen Paketinhalt, z. B. `%config` mit `%verify(not md5)` oder `%ghost`, zählen nicht) |
| von Paketskripten erzeugt | ld.so.cache, depmod, hwdb, Caches, alternatives, `.rpmnew`; initramfs/Bootloader, CA-Liste, SELinux- und Krypto-Richtlinie nur, wenn das zuständige Paket gerade aktualisiert wurde |
| Verzeichnis | es zu einem installierten Paket gehört und nicht für alle beschreibbar ist |
| entfernt | die Datei zu keinem installierten Paket mehr gehört |
| eigene Skripte | die Installation sie eingespielt und dabei die SHA-256 festgehalten hat (`aide-abgleich --eigene`) |

`/etc/passwd`, `shadow`, `group`, `gshadow` und `sudoers` werden nie automatisch übernommen. Bleibt auch nur
eine Änderung unerklärt, wird **nichts** übernommen: Die Härtung zeigt eine Warnung mit Beispielen und dem
Protokollpfad. Nach eigener Kontrolle: `sudo aide-abgleich --uebernehmen` (zeigt die Liste, fragt nach,
protokolliert wer). Status: `sudo aide-abgleich --status`. Protokolle (180 Tage, nur root) unter
`/var/log/aide-abgleich/`, Zusammenfassung im Journal (`journalctl -t aide-abgleich`) und damit auch auf dem
Log-Server.
