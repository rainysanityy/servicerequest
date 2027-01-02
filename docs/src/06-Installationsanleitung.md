---
title: "Installationsanleitung"
subtitle: "IT-Service-Request-Portal auf AlmaLinux 10 – Schritt für Schritt"
version: "1.11"
date: "Januar 2027"
classification: "Intern"
audience: "IT-Betrieb, Server-Administration"
---

# Überblick

Diese Anleitung beschreibt die Installation des Portals auf einem frischen **AlmaLinux 10** (Minimalinstallation; Fedora Server ab 41 übergangsweise). Alle Befehle werden auf dem Server ausgeführt. Platzhalter in spitzen Klammern (`<…>`) ersetzen Sie durch Ihre Werte.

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

Was danach ansteht (Zertifikat einspielen, weitere Schutzmaßnahmen, Aufgaben im Betrieb), steht unter *Nach der Installation*. Der Umzug von einem älteren Server ist im Anhang beschrieben.

::: info
Es werden **keine Demo-Benutzer und keine Demo-Daten** installiert. Die Zwei-Faktor-Authentisierung (TOTP) ist für UHD, Portal-Admins und Keycloak-Admins Pflicht. Grafana für die Kennzahlen (`/grafana/`) wird automatisch mit eingerichtet: Secrets, Datenbankrolle `portal_grafana`, Keycloak-Client `grafana` und das Dashboard *Servicerequest – Auswertung*.
:::

# Schritt 0 – Voraussetzungen

| Was | Beispiel |
|---|---|
| Server (VM) mit AlmaLinux 10: 4 vCPU, 8 GB RAM, 40 GB Systemplatte, 100 GB SSD für Daten (`/srv` und `/home`; ohne Fahrzeugbuchung genügen 60 GB); CPU mindestens x86-64-v3 (vSphere-EVC „Haswell“ oder neuer) | Herleitung im Betriebskonzept, *Kapazität und Performance* |
| DNS-Eintrag (A-Record) auf die IP des Servers | `portal.example.local` |
| *optional:* TLS-Zertifikat für diesen Namen – kann auch **später** über die Oberfläche eingespielt werden | `portal.p12` |
| Dienstliche E-Mail-Domain(s) für die Selbstregistrierung | `dienststelle.example` |
| Internetzugang des Servers (Pakete, Container-Images, GitHub) – direkt oder über einen HTTP-Proxy | `http://proxy.example.local:8080` |
| Interne Zeitserver (NTP) | `ntp1.example.local` |
| *empfohlen:* zentraler Keycloak, **vor** dem Portal aufgebaut, mit angelegtem Realm; die IP des Portals steht dort in `KC_ADMIN_CIDR` (*Mit zentralem Keycloak* in Schritt 6) | `https://login.example.local` |

::: info
**Ohne Zertifikat installieren:** Die Einrichtung erzeugt dann ein **vorläufiges, selbstsigniertes** Zertifikat. Das Portal ist voll nutzbar, Browser zeigen bis zum Austausch aber eine Zertifikatswarnung. Das richtige SSL-Zertifikat laden Sie später als `.p12` unter *Admin → Zertifikat* hoch – ohne Neustart (siehe *SSL-Zertifikat einspielen*).
:::

# Schritt 1 – Admin-Konto mit SSH-Schlüssel

Falls noch nicht geschehen, hinterlegen Sie Ihren SSH-Schlüssel auf dem Server – auf **Ihrem PC**:

```bash
ssh-copy-id <konto>@<server>
```

Unter Windows gibt es `ssh-copy-id` nicht. In der PowerShell leistet dieser Befehl dasselbe (Schlüssel vorher mit `ssh-keygen -t ed25519` erzeugen):

```powershell
Get-Content $env:USERPROFILE\.ssh\id_ed25519.pub | ssh <konto>@<server> "umask 077; mkdir -p .ssh; cat >> .ssh/authorized_keys"
```

Prüfen Sie, dass `ssh <konto>@<server>` **ohne Passwortabfrage** funktioniert.

::: warning
Nach der Härtung ist die Anmeldung per SSH **nur noch mit Schlüssel** möglich. Ohne hinterlegten Schlüssel wendet das Skript die SSH-Härtung zum Schutz vor Aussperren nicht an.
:::

# Schritt 2 – Projekt holen und Server härten

Das Repository ist privat. Der Server holt es mit einem nur lesenden **Deploy-Key**, das erledigt `github-zugang.sh` (auch über den Proxy aus `/etc/dnf/dnf.conf`). Das Skript zuerst am eigenen PC laden: bei GitHub anmelden, `fedora-hardening/scripts/github-zugang.sh` öffnen und **Download raw file** wählen. Dann auf den Server kopieren:

```bash
# am eigenen PC, im Ordner mit der Datei:
scp github-zugang.sh <konto>@<server>:
```

```bash
# auf dem Server:
sudo dnf -y install git nmap-ncat
chmod +x ~/github-zugang.sh
~/github-zugang.sh klonen rainysanityy/servicerequest ~/servicerequest
cd ~/servicerequest
sudo ADMIN_USERS="<konto>" fedora-hardening/scripts/harden.sh
```

Das Skript zeigt einen öffentlichen Schlüssel und wartet. Im Repository unter *Settings → Deploy keys → Add deploy key* eintragen, **Allow write access** nicht ankreuzen, dann Enter drücken. Mehr dazu in `fedora-hardening/GITHUB-ZUGANG.md`.

**Mit Proxy und/oder internen Zeitservern** ergänzen Sie die Variablen:

```bash
sudo ADMIN_USERS="<konto>" PROXY_URL="http://<proxy>:<port>" fedora-hardening/scripts/harden.sh
```

Zeitserver: Ohne Angabe gelten die im Skript hinterlegten internen Zeitserver; andere setzen Sie mit `NTP_SERVERS="<ntp1> <ntp2>"` davor.

Ohne Proxy funktioniert schon `dnf` nicht. Dann vorher `proxy=http://<proxy>:<port>` in `/etc/dnf/dnf.conf` eintragen, `github-zugang.sh` übernimmt ihn von dort. Die Verbindung zu `ssh.github.com:443` muss der Proxy ohne TLS-Inspektion durchlassen. `harden.sh` trägt den Proxy anschließend dauerhaft für dnf, git, Shells und Podman (Image-Download und Build) ein; die laufenden Container erhalten keinen Proxy.

**Cockpit (optional):** Mit `COCKPIT=yes` gibt `harden.sh` die Cockpit-Weboberfläche auf `https://<server>:9090` frei (nur TLS, Anmeldung mit dem lokalen Konto und Passwort, `root` gesperrt, faillock). Ohne Angabe bleibt Cockpit aus und Port 9090 zu. Optional nur aus einem Netz: `COCKPIT_CIDR=10.10.0.0/24`. Die Einstellung steht in `/etc/srp/hardening.env`; `verify.sh` prüft dann TLS und die Root-Sperre statt „Cockpit nicht erreichbar“.

**Zentraler Log-Server (optional):** Mit `LOG_SERVER=<log-server>` leitet `harden.sh` Journal, auditd und Container-Protokolle per TLS weiter; vorher ist ein Zertifikat des Log-Servers nötig. Nachträglich nur diesen Teil: `sudo LOG_SERVER=<log-server> fedora-hardening/scripts/harden.sh --nur-logserver` (Ablauf in `fedora-hardening/README.md`).

Das Skript aktualisiert das System, aktiviert SELinux, Firewall, Protokollierung, automatische Sicherheitsupdates und Dateiintegritätsprüfung, härtet SSH, richtet das Dienstkonto `srp` mit rootless Podman ein (Container als systemd-Dienste, Quadlet) und installiert `srp-ctl`. Dazu kommen die Heap-Härtung der Systemdienste, die Anwendungskontrolle im Beobachtungsmodus und die Honeypot-Datei (siehe *Anwendungskontrolle, Honeypot und Geheimnisse*). Am Ende erscheint eine Prüfübersicht.

Jetzt das Portal für das Dienstkonto bereitstellen, es bekommt einen eigenen Deploy-Key:

```bash
sudo install -m 0755 ~/github-zugang.sh /usr/local/bin/github-zugang.sh
cd / && sudo -u srp /usr/local/bin/github-zugang.sh klonen rainysanityy/servicerequest /srv/srp/app
sudo -u srp install -d -m 0700 /srv/srp/app/secrets
```

Das gehört vor den Neustart: auditd überwacht nur Ordner, die es beim Start schon gibt.

::: warning
**Vor dem Neustart:** Öffnen Sie ein **zweites** Terminal und prüfen Sie, ob `ssh <konto>@<server>` weiterhin funktioniert. Erst dann neu starten.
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

Wird die VM über die Virtualisierung gesichert, entfällt dieser Schritt: In Schritt 6 bleibt die Frage nach dem age-Schlüssel dann leer, und das Portal legt keine eigenen Sicherungen an (`BACKUP_MODE=vm`).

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

# Schritt 5 – Dem Zertifikat des Keycloak vertrauen

Nur mit zentralem Keycloak: Hat er sein Zertifikat von der Bw-PKI, genügt deren mitgelieferte Kette.

```bash
sudo install -m 0644 ~/servicerequest/scripts/ca/bw-pki-pca3.pem /etc/pki/ca-trust/source/anchors/
sudo update-ca-trust
```

# Schritt 6 – Geführte Einrichtung

```bash
sudo srp-ctl ./scripts/prod-setup.sh
```

Das Skript fragt nacheinander:

| Frage | Eingabe |
|---|---|
| Hostname des Portals | `portal.example.local` |
| E-Mail-Domains | `dienststelle.example` (mehrere kommagetrennt) |
| Zentraler Keycloak | `https://login.example.local` (ohne `/auth`); `-` = eigener Keycloak im Portal |
| CA-Datei (nur mit zentralem Keycloak) | **Enter**, wenn der Server dem Zertifikat des Keycloak schon vertraut; sonst Pfad zur PEM-Datei der CA |
| Admin-Konto des Keycloak (nur mit zentralem Keycloak) | Konto im Realm `master`, am Anfang `kc-bootstrap`; wird nicht gespeichert |
| Keycloak-Admin-Konsole erreichbar aus (nur mit eigenem Keycloak) | **Enter** (= `all`, alle Netze) |
| age-Public-Key | `age1…` aus Schritt 4; leer = Sicherung über die Virtualisierung |
| Telefonnummer / Servicezeiten | Werte des Service Desks oder Enter |
| Zertifikat (PEM) jetzt einspielen? | **Enter** (= Nein, vorläufiges Zertifikat) |
| Erster Portal-Admin | Personalnummer (8 Ziffern, beginnt mit 1, 6 oder 9), E-Mail, Vor- und Nachname |

Anschließend prüft das Skript die Konfiguration, baut und startet alle Dienste (beim ersten Mal 5–10 Minuten), richtet die Zwei-Faktor-Pflicht und den Grafana-Zugang ein und führt einen Funktionstest durch. Sperrt ein Proxy die npm-Paketquelle, holt das Skript die fertig gebauten Bündel aus dem Branch `prebuilt` auf GitHub (`USE_PREBUILT=1`).

::: warning
Am Ende wird das **temporäre Passwort des ersten Portal-Admins einmalig** angezeigt. Notieren Sie es.
:::

## Mit zentralem Keycloak

Empfohlen, wenn auch Werkbank oder vCenter-Bastion dazukommen: Die Anmeldung läuft über den zentralen Keycloak-Cluster (eigenes Repository `keycloak`), der **vor** dem Portal aufgebaut wird. Das Portal startet dann keinen eigenen Keycloak.

Vorher am Keycloak-Cluster:

1. Der Realm besteht: `sudo keycloak-ctl realm-anlegen` auf einem Keycloak-Knoten.
2. Die IP des Portal-Servers steht dort in `KC_ADMIN_CIDR`. Das Portal braucht sie dauerhaft, weil *Admin → Benutzer & Rollen* und *Konten* die Admin-Schnittstelle des Keycloak nutzen.
3. Der Portal-Server erreicht `https://login.example.local` auf Port 443.

`prod-setup.sh` prüft Erreichbarkeit und Zertifikat, trägt `KEYCLOAK_ORIGIN` und die Zusatzdatei `docker-compose.keycloak-zentral.yml` in `.env` ein und legt im Realm an, was das Portal braucht: Clients, Rechte des Dienst-Clients, Zwei-Faktor-Pflicht, Registrierungsformular, Grafana-Zugang und den ersten Portal-Admin. Das Skript lässt sich beliebig oft ausführen.

| Mit eigenem Keycloak | Mit zentralem Keycloak |
|---|---|
| Anmeldeseite unter `https://portal.example.local/auth/` | Anmeldeseite unter `https://login.example.local/auth/`; `/auth/` am Portal leitet dorthin |
| Admin-Konsole am Portal, Einstellung `ADMIN_ALLOW_CIDR` | Admin-Konsole am Keycloak, Einstellung `KC_ADMIN_CIDR` dort |
| Sicherung enthält die Keycloak-Datenbank | Konten sichert der Keycloak-Cluster (`keycloak-ctl sicherung`); die Sicherung des Portals enthält sie nicht |
| `reset-password.sh` für den Notfall | Kennwörter in der Admin-Konsole des Keycloak |
| `factory-reset.sh` löscht die Konten des Portals | `factory-reset.sh` löscht **alle** Konten des gemeinsamen Realms, auch die von Werkbank und Bastion |

::: warning
Ein Wechsel von eigenem auf zentralen Keycloak bei laufendem Betrieb nimmt die Konten nicht mit. Dafür gibt es den Migrationsplan im Repository `keycloak`.
:::

# Schritt 7 – Erste Anmeldungen

## Portal

1. `https://portal.example.local` öffnen (bei vorläufigem Zertifikat die Browserwarnung einmalig bestätigen).
2. Mit dem ersten Admin und dem temporären Passwort anmelden.
3. Neues Passwort vergeben und die Authenticator-App einrichten (KeePass/KeePassXC am Dienstrechner oder Aegis am Diensthandy).
4. *Admin → Go-live* öffnen: Die Checkliste zeigt, was vor dem Start noch fehlt (Servicezeiten, Selbsthilfe-Artikel, zweiter Admin, Zertifikat …). *Admin → Sicherheit* zeigt den Zustand von Portal und Server, darunter die Heap-Härtung.
5. *Statistik → In Grafana öffnen*: Grafana meldet Sie ohne weitere Eingabe an und zeigt das Dashboard *Servicerequest – Auswertung*.

## Keycloak-Admin-Konsole

Mit zentralem Keycloak entfällt dieser Abschnitt hier: Persönliche Admin-Konten legt `sudo keycloak-ctl admin-anlegen <name>` auf einem Keycloak-Knoten an, danach wird dort `kc-bootstrap` gelöscht.

Mit eigenem Keycloak: Passwort des Bootstrap-Kontos anzeigen:

```bash
sudo cat /srv/srp/app/secrets/keycloak_admin_password
```

1. `https://portal.example.local/auth/admin/` öffnen, als `kc-bootstrap` anmelden und die Authenticator-App einrichten.
2. Im Realm **master** unter *Users → Add user* ein persönliches Admin-Konto anlegen, unter *Credentials* ein Passwort setzen, unter *Role mapping* die Rolle **admin** zuweisen.
3. Mit dem neuen Konto anmelden (Authenticator-App erneut einrichten).
4. Das Konto **kc-bootstrap löschen**.
5. Bootstrap-Passwort leeren (wirkt beim nächsten Keycloak-Start):

```bash
sudo srp-ctl ./scripts/init-secrets.sh --bootstrap-aus
```

Weitere Rollen (UHD, Admin) vergeben Sie danach im Portal unter *Admin → Benutzer & Rollen*.

# Schritt 8 – Backup testen

Bei Sicherung über die Virtualisierung testen Sie stattdessen einmal die Wiederherstellung der VM.

```bash
sudo systemctl start srp-backup.service
sudo ls -l /srv/backup/srp/*/
```

Erwartet: `portal.dump.age`, `config.tar.gz.age` und `SHA256SUMS`, mit eigenem Keycloak auch `keycloak.dump.age`; nach dem Hochladen eines Zertifikats zusätzlich `tls.tar.age`. Das Backup läuft ab jetzt täglich um 02:15 Uhr.

::: info
Kopieren Sie `/srv/backup/srp` regelmäßig auf Ihr zentrales Backup-System. Testen Sie einmal eine Wiederherstellung in einer Testumgebung (`scripts/restore.sh`, siehe Betriebskonzept).
:::

# Schritt 9 – Abschlussprüfung

```bash
sudo srp-ctl ./scripts/prod-preflight.sh
```

Erwartet: **„Keine Fehler“**. Die Warnung „Admin-Konsole aus allen Netzen erreichbar“ ist bei dieser Einrichtung gewollt; „selbstsigniert (vorläufig)“ verschwindet, sobald das SSL-Zertifikat eingespielt ist.

Arbeiten Sie abschließend die Checkliste `docs/GO-LIVE.md` im Repository ab und dokumentieren Sie die Freigabe.

# Nach der Installation

## SSL-Zertifikat einspielen

Sobald das Zertifikat vorliegt (PKI oder öffentliche Zertifizierungsstelle), als PKCS#12-Datei (`.p12`/`.pfx`) mit Zwischenzertifikaten:

1. Im Portal als Admin anmelden → *Admin → Zertifikat*.
2. Datei wählen, Passwort der Datei und Change-Nummer eingeben → **Prüfen**.
3. Bei bestandener Prüfung **Zertifikat aktivieren**. Der Proxy übernimmt es nach ca. 15 Sekunden – ohne Neustart, ohne Unterbrechung.

Die Prüfung stellt sicher, dass das Zertifikat zum Portal-Hostnamen passt, gültig ist und zum Schlüssel gehört. Ist es fehlerhaft, bleibt das bisherige aktiv. Liegt das Zertifikat als PEM vor, erzeugen Sie die `.p12`-Datei so:

```bash
openssl pkcs12 -export -in portal.crt -inkey portal.key -certfile kette.pem -out portal.p12
```

## Anwendungskontrolle, Honeypot und Geheimnisse

Die Härtung in Schritt 2 richtet drei weitere Schutzmaßnahmen mit ein:

* **Anwendungskontrolle (fapolicyd)** im Beobachtungsmodus: Sie sperrt nichts und protokolliert nur. Nach einer Woche `sudo anwendungskontrolle bericht`; ist er leer: `sudo anwendungskontrolle erzwingen`.
* **Honeypot-Datei** unter `/root`: Jeder Lesezugriff ist ein Alarm in der Admin-Werkbank (Patch-Agent ab 1.4). Datei nicht öffnen. Die Audit-Regel greift nach dem nächsten Neustart.
* den Befehl `geheimnisse`: Hat die VM ein **vTPM**, legt `sudo geheimnisse einrichten srp /srv/srp/app/secrets srp --notfall <BACKUP_AGE_RECIPIENT>` die Secret-Dateien verschlüsselt ab (im Betrieb nur im Arbeitsspeicher). Ohne vTPM bleibt `secrets/` unverändert (nur für `srp` lesbar).

`sudo fedora-hardening/scripts/verify.sh` zeigt alle drei im Abschnitt *Anwendungskontrolle, Honeypot, Geheimnisse*. Passwörter und Secrets liegen als Dateien in `secrets/`, nicht in `.env`.

**Ältere Server nachrüsten:** Server, die vor diesen Maßnahmen gehärtet wurden, holen sie mit einem Befehl nach. Er führt nur diesen Teil der Härtung aus und ändert sonst nichts:

```bash
cd ~/servicerequest && git pull
sudo fedora-hardening/scripts/harden.sh --nur-sicherheit
```

Stehen auf einem solchen Server noch Keycloak-Passwörter in `.env`, stellt `update.sh` sie beim nächsten Update auf Dateien in `secrets/` um.

## Aufgaben im Betrieb

| Aufgabe | Vorgehen |
|---|---|
| Update | `sudo srp-ctl ./scripts/update.sh origin/main` (automatisches Backup, Build, Neustart der geänderten Dienste, Funktionstest); bei Sicherung über die Virtualisierung vorher einen Snapshot der VM anlegen |
| Pilotbetrieb | *Admin → Pilot & Feedback* (Personalnummern), dann *Admin → Zugang & Wartung → Zugang für Mitarbeitende* sperren mit „Pilotgruppe trotz Sperre zulassen“ |
| Test-Tickets | als `srp`: `./scripts/load-test-tickets.sh --list`, dann `--user <Personalnummer>` (16 Tickets in allen Status); entfernen mit `--remove` – vor dem Go-live prüft `prod-preflight.sh`, dass keine mehr da sind |
| DSGVO-Auskunft | Portal → *Admin → Benutzer & Rollen* → Download-Symbol in der Zeile der Person |
| Zertifikat erneuern | Portal → *Admin → Zertifikat* → `.p12` hochladen, prüfen, aktivieren |
| Status | `sudo srp-ctl status` |
| Protokolle | `sudo srp-ctl logs -f backend proxy` |
| Härtungsnachweis | `sudo ~/servicerequest/fedora-hardening/scripts/verify.sh`; im Portal unter *Admin → Sicherheit* (stündlicher Server-Bericht) |

# Fehlerbehebung

| Problem | Ursache / Lösung |
|---|---|
| `Podman nicht nutzbar` in Schritt 6 | Skript nicht über `sudo srp-ctl` gestartet oder Härtung nicht gelaufen – `sudo srp-ctl ./scripts/prod-setup.sh` |
| `Zertifikat gilt nicht für …` | Hostname und Zertifikatsname stimmen nicht überein – richtiges Zertifikat bzw. Hostnamen verwenden |
| `Schlüssel passt nicht zum Zertifikat` | falsche Schlüsseldatei; bei `.p12` beide Dateien aus derselben Datei erzeugen |
| `Zertifikat ist selbstsigniert` | Für den Produktivbetrieb ist ein Zertifikat der PKI der Organisation oder einer öffentlichen CA erforderlich |
| `verify.sh`: *chrony synchronisiert* FAIL | keine Zeitquelle erreichbar (UDP 123 muss offen sein); nur die Zeitserver neu setzen: `sudo NTP_SERVERS="<ntp1> <ntp2>" fedora-hardening/scripts/harden.sh --nur-zeitserver` (ohne `NTP_SERVERS` gelten die im Skript hinterlegten); Kontrolle: `chronyc -n sources` zeigt `^*` |
| `verify.sh`: alle SSH-Prüfungen FAIL, obwohl `sudo sshd -T` die gehärteten Werte zeigt | veraltetes Prüfskript – Projekt aktualisieren (`git pull`), dann `sudo fedora-hardening/scripts/install-security-report.sh` |
| `verify.sh`: *Rootless Podman (srp) einsatzbereit* FAIL | Pakete nicht installiert (kein Zugang zu den AlmaLinux-Spiegeln) – `harden.sh` mit `PROXY_URL=…` erneut ausführen; Details in `/var/log/srp-hardening.log` |
| `verify.sh`: SSH-Prüfungen FAIL | kein SSH-Schlüssel hinterlegt, Härtung wurde übersprungen – Schritt 1, dann `harden.sh` erneut |
| `verify.sh`: *Audit-Regeln immutable* FAIL | Neustart nach der Härtung fehlt |
| `Keycloak nicht erreichbar` nach 5 Minuten (eigener Keycloak) | `sudo srp-ctl logs keycloak` prüfen; häufig fehlender Internetzugang beim Bauen |
| `prod-setup.sh` erreicht den zentralen Keycloak nicht oder meldet einen Zertifikatsfehler | DNS und Port 443 prüfen; CA-Datei des Keycloak angeben; am Cluster `sudo keycloak-ctl status` |
| *Admin → Benutzer & Rollen* meldet einen Fehler, die Anmeldung geht (zentraler Keycloak) | IP des Portals fehlt in `KC_ADMIN_CIDR` am Keycloak |
| `/grafana/` meldet 502 oder „Login failed“ | `sudo srp-ctl logs grafana`; Konto braucht die Rolle UHD oder Admin; bei „permission denied“ in Panels `./scripts/grafana-db-role.sh` |
| Portal im Browser nicht erreichbar | DNS-Eintrag prüfen; `sudo firewall-cmd --zone=srp --list-all` muss `https` enthalten |

Bricht ein Schritt mit einem Fehler ab, sichern Sie die letzten Ausgabezeilen für den Support.

# Anhang: Umzug vom bisherigen Server (Fedora/Docker → AlmaLinux 10/Podman)

Das Portal zieht auf eine **neue VM** um; eine Umstellung im laufenden Betrieb gibt es nicht. Der Hostname bleibt, am Ende wird nur DNS bzw. die IP umgestellt. Dauer der Unterbrechung: Export bis Start auf dem neuen Server, etwa 20–30 Minuten.

1. **Neue VM** mit AlmaLinux 10 (Minimalinstallation) und die Schritte 1 bis 3 dieser Anleitung (Admin-Konto, `harden.sh`, Neustart, `verify.sh`). Schritt 5 (Klonen nach `/srv/srp/app`) ebenfalls, **Schritt 6 (prod-setup.sh) nicht**.
2. **Alter Server:** als `srp` im Portal-Ordner den aktuellen Stand holen (`git pull`), dann `sudo /srv/srp/app/scripts/umzug-export.sh`. Das Skript hält das Portal an und schreibt `/root/srp-umzug-<datum>.tar` (Portal-Datenbank, mit eigenem Keycloak auch dessen Datenbank, `.env`, Secrets, Zertifikate, Support-Kontakt, hochgeladenes Zertifikat).
3. Datei per `scp` auf den neuen Server kopieren und dort `sudo /srv/srp/app/scripts/umzug-import.sh /tmp/srp-umzug-<datum>.tar` ausführen. Es baut die Images, spielt alles ein und startet das Portal.
4. Prüfen: `sudo srp-ctl ./scripts/smoke-test.sh` und `sudo srp-ctl ./scripts/prod-preflight.sh`.
5. DNS bzw. IP umstellen, Anmeldung testen (bestehende Konten, Passwörter und Zwei-Faktor bleiben erhalten), Exportdatei auf beiden Servern mit `shred -u` löschen. Die alte VM abschalten, aber erst nach der Abnahme löschen.

Abbruch: auf dem alten Server als `srp` im Portal-Ordner `docker compose up -d`, dann läuft dort alles wie vorher.
