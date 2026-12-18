---
title: "Installationsanleitung"
subtitle: "IT-Service-Request-Portal auf einem Fedora Server – Schritt für Schritt"
version: "1.4"
date: "Dezember 2026"
classification: "Intern"
audience: "IT-Betrieb, Server-Administration"
---

# Überblick

Diese Anleitung beschreibt die Installation des Portals auf einem frischen **Fedora Server (ab Version 41)**. Alle Befehle werden auf dem Server ausgeführt. Platzhalter in spitzen Klammern (`<…>`) ersetzen Sie durch Ihre Werte.

| Schritt | Inhalt | Dauer (ca.) |
|---|---|---|
| 0 | Voraussetzungen bereitlegen | – |
| 1 | Admin-Konto mit SSH-Schlüssel | 5 min |
| 2 | Projekt holen und Server härten | 10 min |
| 3 | Härtung prüfen | 2 min |
| 4 | Backup-Schlüssel erzeugen | 2 min |
| 5 | Portal für das Dienstkonto bereitstellen | 2 min |
| 6 | Geführte Einrichtung | 10–15 min |
| 7 | Erste Anmeldungen | 10 min |
| 8 | Backup testen | 2 min |
| 9 | Abschlussprüfung | 5 min |

::: info
Es werden **keine Demo-Benutzer und keine Demo-Daten** installiert. Die Zwei-Faktor-Authentisierung (TOTP) ist für UHD, Portal-Admins und Keycloak-Admins Pflicht. Grafana für die Kennzahlen (`/grafana/`) wird automatisch mit eingerichtet: Secrets, Datenbankrolle `portal_grafana`, Keycloak-Client `grafana` und das Dashboard *Servicerequest – Auswertung*.
:::

# Schritt 0 – Voraussetzungen

| Was | Beispiel |
|---|---|
| DNS-Eintrag (A-Record) auf die IP des Servers | `servicedesk.firma.de` |
| *optional:* TLS-Zertifikat für diesen Namen – kann auch **später** über die Oberfläche eingespielt werden | `portal.p12` |
| Firmen-E-Mail-Domain(s) für die Selbstregistrierung | `firma.de` |
| Internetzugang des Servers (Pakete, Docker-Images, GitHub) – direkt oder über einen HTTP-Proxy | `http://191.4.3.9:8080` |
| Interne Zeitserver (NTP), falls öffentliche NTP-Server gesperrt sind | `ntp1.firma.local` |

::: info
**Ohne Zertifikat installieren:** Die Einrichtung erzeugt dann ein **vorläufiges, selbstsigniertes** Zertifikat. Das Portal ist voll nutzbar, Browser zeigen bis zum Austausch aber eine Zertifikatswarnung. Das richtige SSL-Zertifikat laden Sie später als `.p12` unter *Administration → Zertifikat* hoch – ohne Neustart (siehe Kapitel „Später: SSL-Zertifikat einspielen“).
:::

# Schritt 1 – Admin-Konto mit SSH-Schlüssel

Falls noch nicht geschehen, hinterlegen Sie Ihren SSH-Schlüssel auf dem Server – auf **Ihrem PC**:

```bash
ssh-copy-id <deinkonto>@<server>
```

Prüfen Sie, dass `ssh <deinkonto>@<server>` **ohne Passwortabfrage** funktioniert.

::: warning
Nach der Härtung ist die Anmeldung per SSH **nur noch mit Schlüssel** möglich. Ohne hinterlegten Schlüssel wendet das Skript die SSH-Härtung zum Schutz vor Aussperren nicht an.
:::

# Schritt 2 – Projekt holen und Server härten

```bash
sudo dnf -y install git nmap-ncat
./github-zugang.sh klonen rainysanityy/servicerequest ~/servicerequest
cd ~/servicerequest
sudo ADMIN_USERS="<deinkonto>" fedora-hardening/scripts/harden.sh
```

Das Repository ist privat. Der Server bekommt einen **Deploy-Key** (SSH-Schlüssel, in GitHub nur für `servicerequest` und nur lesend). `github-zugang.sh` (eine Datei aus `fedora-hardening/scripts/`, per `scp` vom Admin-PC kopieren) erzeugt ihn, zeigt ihn an – in GitHub unter *servicerequest → Settings → Deploy keys → Add deploy key* eintragen, „Allow write access“ **nicht** ankreuzen – und klont nach erfolgreichem Test über `ssh.github.com:443` (über den Proxy aus `/etc/dnf/dnf.conf`; ist noch keiner eingetragen: `--proxy http://<proxy>:<port>` vor `klonen`). Einzelheiten: `fedora-hardening/GITHUB-ZUGANG.md`.

**Mit Proxy und/oder internen Zeitservern** ergänzen Sie die Variablen:

```bash
sudo ADMIN_USERS="<deinkonto>" PROXY_URL="http://<proxy>:<port>" fedora-hardening/scripts/harden.sh
```

Zeitserver: Standard sind die internen Zeitserver `11.192.113.138` und `158.32.128.47`; andere mit `NTP_SERVERS="<ntp1> <ntp2>"` davor.

Ohne Proxy funktioniert schon `dnf` bzw. `git clone` nicht. Dann vorher für die aktuelle Shell setzen: `export https_proxy=http://<proxy>:<port>` und für dnf `sudo dnf --setopt=proxy=http://<proxy>:<port> -y install git`. `harden.sh` trägt den Proxy anschließend dauerhaft für dnf, git, Shells und Docker (Image-Download und Build) ein; die laufenden Container erhalten keinen Proxy.

**Cockpit (optional):** Mit `COCKPIT=yes` gibt `harden.sh` die Cockpit-Weboberfläche auf `https://<server>:9090` frei (nur TLS, Anmeldung mit dem lokalen Konto und Kennwort, `root` gesperrt, faillock). Ohne Angabe bleibt Cockpit aus und Port 9090 zu. Optional nur aus einem Netz: `COCKPIT_CIDR=10.10.0.0/24`. Die Einstellung steht in `/etc/srp/hardening.env`; `verify.sh` prüft dann TLS und die Root-Sperre statt „Cockpit nicht erreichbar“.

Das Skript aktualisiert das System, aktiviert SELinux, Firewall, Protokollierung, automatische Sicherheitsupdates und Dateiintegritätsprüfung, härtet SSH und richtet das Dienstkonto `srp` mit Docker ohne Root-Rechte ein. Am Ende erscheint eine Prüfübersicht.

::: warning
**Vor dem Neustart:** Öffnen Sie ein **zweites** Terminal und prüfen Sie, ob `ssh <deinkonto>@<server>` weiterhin funktioniert. Erst dann neu starten.
:::

```bash
sudo systemctl reboot
```

::: info
SSH ist danach aus allen Netzen erreichbar – nur mit Schlüssel, ohne Root-Login, mit Sperre nach Fehlversuchen und höchstens 10 neuen Verbindungen pro Minute. Soll SSH nur aus einem Admin-Netz möglich sein, ergänzen Sie `ADMIN_CIDR=10.10.0.0/24` im Härtungsbefehl.
:::

# Schritt 3 – Härtung prüfen

Nach dem Neustart wieder anmelden:

```bash
sudo ~/servicerequest/fedora-hardening/scripts/verify.sh
```

Erwartet: am Ende **„alle anwendbaren Prüfungen bestanden“**.

Die Härtung hat einen Schlüssel zur Prüfung des manipulationssicheren Systemprotokolls erzeugt. Sichern Sie ihn **offline** (z. B. im Passwort-Tresor) und löschen Sie ihn danach vom Server:

```bash
sudo cat /root/journal-fss-verification-key.txt
sudo rm /root/journal-fss-verification-key.txt
```

# Schritt 4 – Backup-Schlüssel erzeugen

```bash
age-keygen -o ~/backup.key
cat ~/backup.key
```

* Die Zeile `# public key: age1…` benötigen Sie in Schritt 6.
* Die **gesamte Datei** sichern Sie **offline** (Tresor) – ohne sie lässt sich kein Backup wiederherstellen.

Danach vom Server löschen:

```bash
rm ~/backup.key
```

# Schritt 5 – Portal für das Dienstkonto bereitstellen

```bash
sudo install -m 0755 ~/servicerequest/fedora-hardening/scripts/github-zugang.sh /usr/local/bin/
sudo -u srp github-zugang.sh klonen rainysanityy/servicerequest /srv/srp/app
```

Das Dienstkonto `srp` bekommt einen **eigenen** Deploy-Key (zweiter Eintrag im selben Repo, Titel z. B. `portal (srp)`); `git pull`, `scripts/update.sh` und `scripts/fetch-prebuilt.sh` nutzen ihn danach automatisch.

# Schritt 6 – Geführte Einrichtung

```bash
sudo -u srp -s
export XDG_RUNTIME_DIR=/run/user/$(id -u) DOCKER_HOST=unix:///run/user/$(id -u)/docker.sock
cd /srv/srp/app
./scripts/prod-setup.sh
```

Das Skript fragt nacheinander:

| Frage | Eingabe |
|---|---|
| Hostname des Portals | `servicedesk.firma.de` |
| E-Mail-Domains | `firma.de` (mehrere kommagetrennt) |
| Keycloak-Admin-Konsole erreichbar aus | **Enter** (= `all`, alle Netze) |
| age-Public-Key | `age1…` aus Schritt 4 |
| Telefonnummer / Servicezeiten | Werte des Service-Desks oder Enter |
| Zertifikat (PEM) jetzt einspielen? | **Enter** (= Nein, vorläufiges Zertifikat) |
| Erster Portal-Admin | Personalnummer (8 Ziffern, beginnt mit 1, 6 oder 9), E-Mail, Vor- und Nachname |

Anschließend prüft das Skript die Konfiguration, baut und startet alle Dienste (beim ersten Mal 5–10 Minuten), richtet die Zwei-Faktor-Pflicht und den Grafana-Zugang ein und führt einen Funktionstest durch. Sperrt ein Proxy die npm-Paketquelle, holt das Skript die fertig gebauten Bündel aus dem Branch `prebuilt` auf GitHub (`USE_PREBUILT=1`).

::: warning
Am Ende wird das **temporäre Passwort des ersten Portal-Admins einmalig** angezeigt. Notieren Sie es.
:::

Shell des Dienstkontos verlassen:

```bash
exit
```

# Schritt 7 – Erste Anmeldungen

## Portal

1. `https://servicedesk.firma.de` öffnen (bei vorläufigem Zertifikat die Browserwarnung einmalig bestätigen).
2. Mit dem ersten Admin und dem temporären Passwort anmelden.
3. Neues Passwort vergeben und die Authenticator-App einrichten (KeePass/KeePassXC am Dienstrechner oder Aegis am Diensthandy).
4. *Administration → Go-live* öffnen: Die Checkliste zeigt, was vor dem Start noch fehlt (Servicezeiten, Selbsthilfe-Artikel, zweiter Admin, Zertifikat …).
5. *Statistik → In Grafana öffnen*: Grafana meldet Sie ohne weitere Eingabe an und zeigt das Dashboard *Servicerequest – Auswertung*.

## Keycloak-Admin-Konsole

Passwort des Bootstrap-Kontos anzeigen:

```bash
sudo grep KEYCLOAK_ADMIN_PASSWORD /srv/srp/app/.env
```

1. `https://servicedesk.firma.de/auth/admin/` öffnen, als `kc-bootstrap` anmelden und die Authenticator-App einrichten.
2. Im Realm **master** unter *Users → Add user* ein persönliches Admin-Konto anlegen, unter *Credentials* ein Passwort setzen, unter *Role mapping* die Rolle **admin** zuweisen.
3. Mit dem neuen Konto anmelden (Authenticator-App erneut einrichten).
4. Das Konto **kc-bootstrap löschen**.
5. Passwortzeile aus der Konfiguration entfernen:

```bash
sudo -u srp sed -i '/^KEYCLOAK_ADMIN_PASSWORD=/d' /srv/srp/app/.env
```

Weitere Rollen (UHD, Admin) vergeben Sie danach im Portal unter *Administration → Benutzer & Rollen*.

# Schritt 8 – Backup testen

```bash
sudo systemctl start srp-backup.service
sudo ls -l /srv/backup/srp/*/
```

Erwartet: `portal.dump.age`, `keycloak.dump.age`, `config.tar.gz.age` und `SHA256SUMS`. Das Backup läuft ab jetzt täglich um 02:15 Uhr.

::: info
Kopieren Sie `/srv/backup/srp` regelmäßig auf Ihr zentrales Backup-System. Testen Sie einmal eine Wiederherstellung in einer Testumgebung (`scripts/restore.sh`, siehe Betriebskonzept).
:::

# Schritt 9 – Abschlussprüfung

```bash
sudo -u srp -s
export XDG_RUNTIME_DIR=/run/user/$(id -u) DOCKER_HOST=unix:///run/user/$(id -u)/docker.sock
cd /srv/srp/app && ./scripts/prod-preflight.sh
exit
```

Erwartet: **„Keine Fehler“**. Die Warnung „Admin-Konsole aus allen Netzen erreichbar“ ist bei dieser Einrichtung gewollt; „selbstsigniert (vorläufig)“ verschwindet, sobald das SSL-Zertifikat eingespielt ist.

Arbeiten Sie abschließend die Checkliste `docs/GO-LIVE.md` im Repository ab und dokumentieren Sie die Freigabe.

# Später: SSL-Zertifikat einspielen

Sobald das Zertifikat vorliegt (PKI oder öffentliche Zertifizierungsstelle), als PKCS#12-Datei (`.p12`/`.pfx`) mit Zwischenzertifikaten:

1. Im Portal als Admin anmelden → *Administration → Zertifikat*.
2. Datei wählen, Passwort der Datei und Change-Nummer eingeben → **Prüfen**.
3. Bei bestandener Prüfung **Zertifikat aktivieren**. Der Proxy übernimmt es nach ca. 15 Sekunden – ohne Neustart, ohne Unterbrechung.

Die Prüfung stellt sicher, dass das Zertifikat zum Portal-Hostnamen passt, gültig ist und zum Schlüssel gehört. Ist es fehlerhaft, bleibt das bisherige aktiv. Liegt das Zertifikat als PEM vor, erzeugen Sie die `.p12`-Datei so:

```bash
openssl pkcs12 -export -in portal.crt -inkey portal.key -certfile kette.pem -out portal.p12
```

# Betrieb

| Aufgabe | Vorgehen |
|---|---|
| Update | als `srp` (Shell wie in Schritt 6): `cd /srv/srp/app && git pull && ./scripts/prod-setup.sh`; alternativ `./scripts/update.sh origin/main` mit automatischem Backup und Funktionstest. |
| Pilotbetrieb | *Administration → Pilot & Feedback* (Personalnummern), dann *Zugang & Wartung → Zugang für Mitarbeitende* sperren mit „Pilotgruppe trotz Sperre zulassen“ |
| Test-Tickets | als `srp`: `./scripts/load-test-tickets.sh --list`, dann `--user <Personalnummer>` (16 Tickets in allen Status); entfernen mit `--remove` – vor dem Go-live prüft `prod-preflight.sh`, dass keine mehr da sind |
| DSGVO-Auskunft | Portal → *Administration → Benutzer & Rollen* → Download-Symbol in der Zeile der Person |
| Zertifikat erneuern | Portal → *Administration → Zertifikat* → `.p12` hochladen, prüfen, aktivieren |
| Status | als `srp`: `docker compose ps` |
| Protokolle | als `srp`: `docker compose logs -f backend proxy` |
| Härtungsnachweis | `sudo ~/servicerequest/fedora-hardening/scripts/verify.sh` |

# Fehlerbehebung

| Problem | Ursache / Lösung |
|---|---|
| `Docker nicht erreichbar` in Schritt 6 | `export XDG_RUNTIME_DIR=… DOCKER_HOST=…` nicht ausgeführt – Zeile aus Schritt 6 wiederholen |
| `Zertifikat gilt nicht für …` | Hostname und Zertifikatsname stimmen nicht überein – richtiges Zertifikat bzw. Hostnamen verwenden |
| `Schlüssel passt nicht zum Zertifikat` | falsche Schlüsseldatei; bei `.p12` beide Dateien aus derselben Datei erzeugen |
| `Zertifikat ist selbstsigniert` | Für den Produktivbetrieb ist ein Zertifikat der Unternehmens-PKI bzw. einer öffentlichen CA erforderlich |
| `verify.sh`: *chrony synchronisiert* FAIL | keine Zeitquelle erreichbar – Standard sind die internen Zeitserver `11.192.113.138` und `158.32.128.47` (UDP 123 muss erreichbar sein); nur Zeitserver neu setzen: `sudo fedora-hardening/scripts/harden.sh --nur-zeitserver` (andere: `NTP_SERVERS="…"` davor); Kontrolle: `chronyc -n sources` zeigt `^*` |
| `verify.sh`: alle SSH-Prüfungen FAIL, obwohl `sudo sshd -T` die gehärteten Werte zeigt | Prüfskript vor Dezember 2026 (las `sshd -T` nur in Kleinschreibung) – aktualisieren, `sudo fedora-hardening/scripts/install-security-report.sh` |
| `verify.sh`: *Rootless Docker (srp) aktiv* FAIL | meist kein Internetzugang zu download.docker.com – `harden.sh` mit `PROXY_URL=…` erneut ausführen; Details in `/var/log/srp-hardening.log` |
| `verify.sh`: SSH-Prüfungen FAIL | kein SSH-Schlüssel hinterlegt, Härtung wurde übersprungen – Schritt 1, dann `harden.sh` erneut |
| `verify.sh`: *Audit-Regeln immutable* FAIL | Neustart nach der Härtung fehlt |
| `Keycloak nicht erreichbar` nach 5 Minuten | als `srp`: `docker compose logs keycloak` prüfen; häufig fehlender Internetzugang beim Bauen |
| `/grafana/` meldet 502 oder „Login failed“ | als `srp`: `docker compose logs grafana`; Konto braucht die Rolle UHD oder Admin; bei „permission denied“ in Panels `./scripts/grafana-db-role.sh` |
| Portal im Browser nicht erreichbar | DNS-Eintrag prüfen; `sudo firewall-cmd --zone=srp --list-all` muss `https` enthalten |

Bricht ein Schritt mit Fehler ab, sichern Sie die letzten Ausgabezeilen für den Support.
