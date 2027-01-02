---
title: "Betriebskonzept"
subtitle: "IT-Service-Request-Portal – Architektur, Inbetriebnahme, Betrieb, Wartung und Eskalation"
version: "1.24"
date: "Januar 2027"
classification: "Intern"
audience: "IT-Betrieb, IAM-Team, Service Owner, Entwicklung"
---

# Einleitung

Dieses Betriebskonzept beschreibt Aufbau und laufenden Betrieb des IT-Service-Request-Portals (*Portal*) auf einem gehärteten **AlmaLinux 10** mit **rootless Podman** (Container als systemd-Dienste, Quadlet). Es legt Verantwortlichkeiten, Routinetätigkeiten, Datensicherung, Monitoring, Updates und Eskalation fest. Die Installation führt Schritt für Schritt die *Installationsanleitung*; das Kapitel *Inbetriebnahme* hier dient zum Nachschlagen.

## Betriebsparameter

| Parameter | Zielwert |
|---|---|
| Servicezeit (Support) | Mo–Fr 08:00–17:00 (im Portal unter *Admin → SLA & Servicezeiten* je Wochentag einstellbar, samt Feier- und Schließtagen) |
| Betriebszeit (System) | 24/7, Wartungsfenster Di 18:00–20:00 |
| Verfügbarkeit (Ziel) | 99,5 % in der Servicezeit |
| RPO (max. Datenverlust) | 24 h (tägliches Backup), optional 1 h mit WAL-Archivierung |
| RTO (max. Wiederanlaufzeit) | 4 h |
| Unterstützte Nutzerzahl | bis ca. 20.000 Beschäftigte, 200 gleichzeitige Sitzungen (Referenzsystem) |

## Verantwortlichkeiten (RACI)

| Aufgabe | IT-Betrieb | IAM-Team | Service Owner | Entwicklung | ISB |
|---|:-:|:-:|:-:|:-:|:-:|
| Server-Härtung & OS-Patches | **R/A** | – | I | – | C |
| Container-Updates & Deployment | **R** | I | A | C | I |
| Keycloak-Konfiguration, Rollenvergabe | C | **R/A** | C | – | I |
| Katalog, Workflow, SLA (Admin-Bereich) | – | – | **R/A** | – | I |
| Backup & Restore-Tests | **R/A** | – | I | – | I |
| Monitoring & Störungsbehebung | **R/A** | C | I | C | I |
| Schwachstellenbehebung Anwendung | C | – | A | **R** | C |
| Sicherheitsvorfälle | R | R | I | C | **A** |

R = verantwortlich (Durchführung), A = rechenschaftspflichtig, C = konsultiert, I = informiert

# Systemarchitektur

![Komponenten und Netze](img/architektur.svg)

Die Anmeldung läuft über den **zentralen Keycloak** (empfohlen, `KEYCLOAK_ORIGIN` gesetzt) oder über einen **eigenen Keycloak** im Portal. Mit zentralem Keycloak entfallen auf dem Portal-Server `keycloak`, `keycloak-db` und das Netz `iam-data`. Was sich im Betrieb unterscheidet, fasst der Abschnitt *Zentraler Keycloak* zusammen.

## Komponenten

| Dienst | Image / Technologie | Port (intern) | Benutzer | Persistenz |
|---|---|---|---|---|
| `proxy` | nginx-unprivileged 1.31 (eigenes Image) | 8443 / 8080 (publiziert, per systemd-Socket), 9443 (nur intern) | 101 | – (Zertifikate read-only gemountet) |
| `frontend` | React-SPA, nginx-unprivileged | 8080 | 101 | – |
| `backend` | Node.js 22, Fastify 5, distroless | 3000 | 65532 | – |
| `migrate` | wie Backend, einmaliger Job | – | 65532 | – |
| `db` | PostgreSQL 17 (alpine) | 5432 | 70 | Volume `portal_db_data` |
| `keycloak` (nur eigener Keycloak) | Keycloak 26 (optimiertes Image) | 8080, Mgmt 9000 | 1000 | – (Daten in keycloak-db) |
| `keycloak-db` (nur eigener Keycloak) | PostgreSQL 17 (alpine) | 5432 | 70 | Volume `keycloak_db_data` |
| `grafana` | Grafana OSS 13 (`GRAFANA_VERSION` in `.env`) | 3000 | 472 | Volume `grafana_data` (nur Benutzer/Einstellungen; Datenquelle und Dashboards kommen aus `grafana/`) |

## Netze und Ports

| Netz | Typ | Teilnehmer |
|---|---|---|
| `edge` | bridge (mit Außenverbindung) | proxy |
| `app` | internal | proxy, frontend, backend, grafana, eigener keycloak |
| `data` | internal | backend, migrate, db, grafana (nur Rolle `portal_grafana`) |
| `iam-data` | internal, nur mit eigenem Keycloak | keycloak, keycloak-db |
| `keycloak-egress` | bridge, nur mit zentralem Keycloak | backend, grafana (ausgehend, keine veröffentlichten Ports) |
| `werkbank-egress` | bridge, nur bei Werkbank-Kopplung | backend (ausgehend, keine veröffentlichten Ports) |

Extern erreichbar sind ausschließlich **443/tcp** und **80/tcp** (firewalld leitet auf 8443/8080 des Proxys weiter) sowie **22/tcp** (SSH nur mit Schlüssel, max. 10 neue Verbindungen pro Minute; mit `ADMIN_CIDR` nur aus dem Admin-Netz).

## URL-Struktur

| Pfad | Ziel | Besonderheiten |
|---|---|---|
| `/` | Frontend (SPA) | strikte CSP, nur GET/HEAD |
| `/api/` | Backend | Bearer-Token, Rate Limit 20 r/s je IP, Body ≤ 64 KiB (Dateien zu Fahraufträgen unter `/api/fleet/files` ≤ 12 MB) |
| `/api/integration/werkbank/tls` | Backend | Zertifikats-Empfang von der Admin-Werkbank, nur POST, ≤ 160 KB; ohne Einstellung 404 |
| `/auth/realms/itportal/…` | Keycloak | Anmeldung, zweiter Faktor und Registrierung (`login-actions`) 10 r/min je IP, 20 am Stück; Token-Erneuerung und übrige Seiten 50 r/s |
| `/auth/admin/`, `/auth/realms/master/` | Keycloak-Administration | aus `ADMIN_ALLOW_CIDR` (`all` = alle Netze), TOTP-Pflicht |
| `/auth/*` (sonstige, z. B. metrics) | gesperrt | 404 |
| `/auth/*` mit zentralem Keycloak | Umleitung (302) zu `KEYCLOAK_ORIGIN` | ersetzt die drei Zeilen darüber; Anmeldelimit und Zugriff auf die Admin-Konsole regelt dann der Keycloak-Cluster |
| `/grafana/` | Grafana | Anmeldung über Keycloak (Client `grafana`, Zwei-Faktor wie im Portal); Admins = Editor, UHD = Viewer, alle anderen abgewiesen; eigene CSP von Grafana |

## Verzeichnisse auf dem Server

| Pfad | Inhalt | Rechte |
|---|---|---|
| `/srv/srp/app` | Projekt (Compose, Konfiguration, Skripte) | `srp:srp` 0750 |
| `/srv/srp/app/secrets/` | Container-Secrets (DB-Passwörter, `grafana_db_password`, `grafana_oidc_secret`, `grafana_admin_password`, `grafana_secret_key`) | Verzeichnis 0700, Dateien 0444 |
| `/srv/srp/app/.env` | Umgebungskonfiguration | 0600 |
| `/srv/srp/app/proxy/certs/` | TLS-Zertifikat und Schlüssel | Verzeichnis 0700 |
| `/home/srp/.local/share/containers` | Rootless-Podman-Daten (Images, Volumes) | `srp` |
| `/srv/backup/srp/` | verschlüsselte Backups | 0700 |

::: info
`/srv` (inkl. der Podman-Daten unter `/home/srp`, ggf. per Bind-Mount nach `/srv` verlegt) liegt auf einem **LUKS2-verschlüsselten** Volume. Die Entsperrung erfolgt beim Boot über TPM2/Clevis-Tang (netzgebunden) oder manuell durch den Betrieb.
:::

## Kapazität und Performance

### Speicher- und CPU-Limits der Container

| Ressource | Limit (Compose) | Hinweis |
|---|---|---|
| Keycloak | 2 CPU / 1,5 GB | Heap 70 % des Limits |
| Backend | 1 CPU / 512 MB | Pool 15 DB-Verbindungen |
| Portal-DB | 1 CPU / 1 GB | `pg_stat_statements` aktiv |
| Keycloak-DB | 1 CPU / 512 MB | |
| Proxy | 1 CPU / 256 MB | |
| Frontend | 0,5 CPU / 128 MB | statische Dateien |
| Grafana | 1 CPU / 512 MB | Abfragen max. 30 s |
| **Summe mit eigenem Keycloak** | 7,5 CPU / rund 4,4 GB | Obergrenzen, die nie alle gleichzeitig erreicht werden |
| **Summe mit zentralem Keycloak** | 4,5 CPU / rund 2,4 GB | ohne Keycloak und Keycloak-DB |

### Serverausstattung

| Ressource | Empfehlung | Herleitung |
|---|---|---|
| CPU | 4 vCPU | *Schätzung:* Lastspitzen entstehen bei Keycloak (Anmeldungen, Start) und beim Bauen der Images. Keycloak nennt als Richtwert 1 vCPU je 15 Passwort-Anmeldungen pro Sekunde |
| RAM | 8 GB | Speicherlimits 4,4 GB (aus `docker-compose.yml`; mit zentralem Keycloak 2,4 GB), dazu Betriebssystem, Härtungsdienste, Dateicache und das Bauen der Images bei Updates (*Schätzung* 2–3 GB) |
| Systemplatte | 40 GB | Journal bis 4 GB (`SystemMaxUse`), auditd-Protokolle bis 3 GB, bis 1 GB Puffer für den Log-Server, AlmaLinux und Pakete (*Schätzung*) |
| Datenplatte (`/srv`, `/home`) | 100 GB | Container-Images und Bau-Zwischenstände 15–20 GB (*Schätzung*), Datenbanken, lokale Sicherungen von 30 Tagen |

* **Tickets brauchen kaum Platz:** *Gemessen* mit den Demo-Daten (2.441 Tickets, 8.184 Audit-Einträge): 7 MB Datenbank und gut 1 MB Sicherung, also rund 3 KB je Ticket.
* **Dateien der Fahrzeugbuchung bestimmen den Bedarf.** Bilder und PDF liegen in der Datenbank und damit in jeder täglichen Sicherung. Bilder verkleinert der Browser auf 1600 Pixel, PDF sind bis 8 MB erlaubt. Faustregel: Dateimenge × 31 für die Sicherungen. 1 GB Dateien belegt so gut 30 GB, die 100 GB reichen bis etwa 2 GB Dateien. Darüber die Platte vergrößern oder `BACKUP_RETENTION_DAYS` senken und die Sicherungen auf dem zentralen Backup-System länger aufbewahren.
* **Ohne Fahrzeugbuchung** genügen 60 GB für Daten.
* **Im Betrieb prüfen:** nach dem Pilotbetrieb `sudo srp-ctl podman stats --no-stream`, `df -h /srv` und `du -sh /srv/backup/srp` mit diesen Werten vergleichen. Auf dem Produktivserver ist noch nichts gemessen.

Die Größen aller Server des Verbunds stehen im Betriebskonzept der Admin-Werkbank, Abschnitt *Kapazität und Performance*.

### Skalierung

Backend und Frontend sind zustandslos und lassen sich horizontal skalieren (unter Podman/Quadlet als zusätzliche Units; der Proxy verteilt per Container-DNS). Für Hochverfügbarkeit über mehrere Hosts werden PostgreSQL-Replikation und der zentrale Keycloak-Cluster empfohlen. Den Cluster liefert das eigene Repository `keycloak` (zwei Knoten und ein Zeuge); eine Replikation der Portal-Datenbank gehört nicht zum Lieferumfang.

# Inbetriebnahme

Die *Installationsanleitung* führt in neun Schritten durch die Installation. Dieses Kapitel hält fest, was dabei auf dem Server geschieht, und nennt die Einzelschritte hinter dem geführten Skript.

| Abschnitt der Installationsanleitung | Befehl | Einzelheiten hier |
|---|---|---|
| Projekt holen und Server härten, Härtung prüfen | `harden.sh`, Neustart, `verify.sh` | *Server härten* |
| Portal für das Dienstkonto bereitstellen | `sudo -u srp git clone … /srv/srp/app` | *Projekt und Dienstkonto* |
| Geführte Einrichtung | `sudo srp-ctl ./scripts/prod-setup.sh` | *Konfiguration und Secrets*, *TLS-Zertifikat*, *Bauen und starten*, *Keycloak einrichten* |
| Abschlussprüfung | `sudo srp-ctl ./scripts/prod-preflight.sh` | *Abnahme* |

## Voraussetzungen

* AlmaLinux 10 (Minimal; Fedora ≥ 41 übergangsweise), 4 vCPU, 8 GB RAM, 40 GB Systemplatte und 100 GB SSD für Daten (`/srv` und `/home`) – Herleitung unter *Kapazität und Performance*; CPU mindestens x86-64-v3 (vSphere-EVC „Haswell“ oder neuer),
* DNS-Eintrag `PORTAL_HOSTNAME`, TLS-Zertifikat der PKI der Organisation (Server-Auth, SAN = Hostname),
* interne NTP-Server, personalisierte Admin-Konten mit SSH-Schlüssel (optional ein Admin-Netz als CIDR),
* Zugriff auf Container-Registries (Docker Hub, quay.io, gcr.io) bzw. interne Registry-Spiegel,
* `age`-Schlüsselpaar für Backups (privater Schlüssel offline im Tresor); entfällt bei Sicherung über die Virtualisierung.

## Server härten

```bash
cd ~/servicerequest
sudo ADMIN_USERS="max.admin erika.ops" fedora-hardening/scripts/harden.sh
# erst das Projekt für srp bereitstellen (nächster Abschnitt), dann:
sudo systemctl reboot
sudo ~/servicerequest/fedora-hardening/scripts/verify.sh     # alle anwendbaren Prüfungen bestanden
```

Ohne `ADMIN_CIDR` ist SSH aus allen Netzen erreichbar (nur Schlüssel-Login, Rate-Limit, faillock). Mit `ADMIN_CIDR=10.10.0.0/24` nur aus diesem Netz. Ohne `NTP_SERVERS` gelten die im Skript hinterlegten Zeitserver; andere mit `NTP_SERVERS="<ntp1> <ntp2>"`, ein Proxy mit `PROXY_URL`.

Alternativ: `ansible-playbook -i inventory.ini site.yml` (siehe `fedora-hardening/README.md`). Das Skript richtet u. a. das Dienstkonto `srp`, rootless Podman (Netz pasta, Proxy-Ports per systemd-Socket zur Erhaltung der Client-IP), firewalld-Zone `srp`, auditd, journald, dnf-automatic, AIDE und den Backup-Timer ein. Zusätzlich delegiert es die cgroup-v2-Controller (cpu, cpuset, io, memory, pids) an Benutzerdienste, damit die Ressourcenlimits der Container auch rootless greifen.

**Test-/Schulungsumgebung unter WSL2:** `harden.sh` und `verify.sh` erkennen WSL2 und setzen alles Machbare wie auf einem echten Server um. SELinux und auditd sind im WSL-Kernel nicht vorhanden und werden als *N/A* ausgewiesen; für den Produktivbetrieb ist WSL2 nicht vorgesehen (Details: `fedora-hardening/README.md`).

## Projekt und Dienstkonto

```bash
sudo install -m 0755 ~/github-zugang.sh /usr/local/bin/github-zugang.sh
cd / && sudo -u srp /usr/local/bin/github-zugang.sh klonen rainysanityy/servicerequest /srv/srp/app
sudo -u srp install -d -m 0700 /srv/srp/app/secrets
sudo srp-ctl          # Shell als Dienstkonto srp in /srv/srp/app (exit zum Beenden)
```

Das Repository ist privat, `srp` bekommt einen eigenen nur lesenden Deploy-Key (`fedora-hardening/GITHUB-ZUGANG.md`). Vor dem Neustart nach der Härtung klonen: auditd überwacht nur Ordner, die es beim Start schon gibt.

Ohne Zugang zu GitHub: ein entpacktes Release-Paket nach `/srv/srp/app` kopieren (`sudo rsync -a <paket>/ /srv/srp/app/`, danach `sudo chown -R srp:srp /srv/srp/app`).

`srp-ctl` (von `harden.sh` nach `/usr/local/sbin` installiert) setzt die Umgebung des Dienstkontos (systemd-Benutzersitzung, Proxy) und führt Befehle in `/srv/srp/app` aus, z. B. `sudo srp-ctl ./scripts/prod-setup.sh`.

## Konfiguration und Secrets

Konfiguration, Zertifikat, Start, Keycloak-Einrichtung und Funktionstest erledigt das geführte Skript `sudo srp-ctl ./scripts/prod-setup.sh` (wiederholbar). Es fragt Hostname, E-Mail-Domains, Erreichbarkeit der Admin-Konsole, Backup-Schlüssel, Zertifikat und das erste Admin-Konto ab, entfernt Demo-Inhalte, prüft die Konfiguration (`prod-preflight.sh`), startet die Dienste, richtet die Zwei-Faktor-Pflicht ein und führt den Smoke-Test aus. Unbeaufsichtigt: Werte als Umgebungsvariablen und `NONINTERACTIVE=1`. Ohne age-Schlüssel stellt es auf die Sicherung über die Virtualisierung um (`BACKUP_MODE=vm`).

Die folgenden Abschnitte beschreiben die Einzelschritte von Hand, als `srp` in `/srv/srp/app`:

```bash
./scripts/init-secrets.sh
vi .env
```

| Variable | Bedeutung | Beispiel |
|---|---|---|
| `PORTAL_HOSTNAME` | Öffentlicher FQDN | `portal.example.local` |
| `KEYCLOAK_ORIGIN` | Adresse des zentralen Keycloak ohne `/auth`; leer = eigener Keycloak im Portal. Setzt `prod-setup.sh`, zusammen mit `docker-compose.keycloak-zentral.yml` in `COMPOSE_FILE` | `https://login.example.local` |
| `ADMIN_ALLOW_CIDR` | Netz für Keycloak-Admin-Konsole (nur mit eigenem Keycloak); `all` = alle Netze | `all` oder `10.10.0.0/24` |
| `ADMIN_ALLOW_CIDR_EXTRA` | zweites Netz für die Admin-Konsole | `127.0.0.1/32` (nur lokal) |
| `KEYCLOAK_ADMIN_USER` | Name des temporären Bootstrap-Admins (Passwort: `secrets/keycloak_admin_password`) | `kc-bootstrap` |
| `ALLOWED_EMAIL_DOMAINS` | Domains für selbst registrierte Konten (kommagetrennt) | `dienststelle.example,geschaeftsbereich.example` |
| `RATE_LIMIT_MAX` | API-Requests/Minute je IP | `300` |
| `RETENTION_TICKET_DAYS` | Anonymisierung abgeschlossener Tickets | `1095` |
| `RETENTION_AUDIT_DAYS` | Löschung Audit-Log | `365` |
| `RETENTION_IP_DAYS` | Entfernung IP-Adressen | `90` |
| `BACKUP_MODE` | `age` = eigene verschlüsselte Backups, `vm` = Sicherung über die Virtualisierung (dann kein eigenes Backup) | `age` |
| `BACKUP_DIR` | Backup-Ziel | `/srv/backup/srp` |
| `BACKUP_AGE_RECIPIENT` | age-Public-Key | `age1…` |
| `BACKUP_RETENTION_DAYS` | Aufbewahrung Backups | `30` |
| `DB_SSLMODE` | TLS zur DB (internes Netz: `disable`) | `disable` |
| `SLA_WARN_PERCENT` | Warnung in der Glocke, sobald so viel Prozent der Reaktions- oder Lösungszeit verbraucht sind (0 = aus) | `80` |
| `AUTO_CLOSE_DAYS` | Gelöste Tickets automatisch schließen nach n Tagen (0 = aus) | `7` |
| `APPROVAL_REMIND_HOURS` / `APPROVAL_ESCALATE_HOURS` | Erinnerung an Freigabeperson / Hinweis an den Support bei offener Freigabe (0 = aus) | `48` / `120` |
| `ACCOUNT_LOCK_AFTER_DAYS` / `ACCOUNT_DELETE_AFTER_DAYS` | Konten ohne jede Anmeldung sperren / löschen (0 = aus, Admins ausgenommen) | `90` / `180` |
| `PERSONNEL_NO_PATTERN` | Format der Personalnummer (Anmeldename); `off` = altes Format | 8 Ziffern, beginnt mit 1, 6 oder 9 |
| `GRAFANA_IMAGE` / `GRAFANA_VERSION` | Bezugsquelle und Version von Grafana | `docker.io/grafana/grafana` / `13.4.0` |
| `USE_PREBUILT` | Fertige Bündel aus dem Branch `prebuilt` statt npm-Build (Netze ohne npm) | `0` (setzt `prod-setup.sh` bei Bedarf automatisch) |
| `KEYCLOAK_IMAGE` / `BACKEND_RUNTIME` | Bezugsquellen bei gesperrten Registries | `quay.io/keycloak/keycloak` / `distroless` |
| `NPM_REGISTRY` / `APK_HTTP` | npm-Paketquelle bzw. Alpine-Pakete über HTTP, wenn der Proxy es verlangt (erkennt `prod-setup.sh`) | `https://registry.npmjs.org/` / `0` |
| `SECURITY_REPORT_DIR` | Bericht der Server-Prüfung für *Admin → Sicherheit* | `/var/lib/srp-security` |
| `WERKBANK_*`, `COMPOSE_FILE` | Kopplung mit der Admin-Werkbank (setzt `scripts/werkbank-kopplung.sh`) | leer = aus |

## TLS-Zertifikat

Zertifikat (inkl. Zwischenzertifikate) als `proxy/certs/tls.crt`, privaten Schlüssel als `proxy/certs/tls.key` ablegen (ECDSA P-384 oder RSA ≥ 3072 bit). Rechte: Dateien 0444, Verzeichnis 0700. Der Proxy bindet die beiden Dateien einzeln ein, daher bleibt das Verzeichnis auch im Rootless-Betrieb geschlossen. Für Testumgebungen: `./scripts/gen-selfsigned-cert.sh`.

## Bauen und starten

```bash
scripts/quadlet-ctl build --pull   # Images mit Podman bauen
scripts/quadlet-ctl up             # systemd-Units (Quadlet) aus docker-compose.yml erzeugen und starten
scripts/quadlet-ctl status         # alle Dienste "healthy", migrate "exited (0)"
./scripts/smoke-test.sh            # Funktions- und Sicherheitsprüfung
```

Beim ersten Start legt PostgreSQL die Rollen `portal_migrator` und `portal_app` an, der Dienst `migrate` spielt das Schema und die Stammdaten ein, und der eigene Keycloak importiert den Realm `itportal`. Mit zentralem Keycloak gibt es keinen Import; der Realm besteht dort schon.

## Zentraler Keycloak

Voraussetzungen am Cluster: Der Realm besteht (`sudo keycloak-ctl realm-anlegen`), und die IP des Portal-Servers steht **dauerhaft** in `KC_ADMIN_CIDR`. Rollen, Gruppen, Clients, Zwei-Faktor-Pflicht, Registrierungsformular und Grafana-Zugang legt `prod-setup.sh` im Realm an; es fragt dafür nach einem Admin-Konto im Realm `master`. Die folgende Tabelle ersetzt dann die Angaben zum eigenen Keycloak in den übrigen Kapiteln.

| Thema | Mit zentralem Keycloak |
|---|---|
| Einstellungen | `KEYCLOAK_ORIGIN`, Zusatzdatei `docker-compose.keycloak-zentral.yml` in `COMPOSE_FILE`, CA in `secrets/keycloak-zentral/ca.pem`; alles setzt `prod-setup.sh` |
| Persönliche Admin-Konten | `sudo keycloak-ctl admin-anlegen NAME` auf einem Keycloak-Knoten, danach `kc-bootstrap` löschen und auf beiden Knoten `sudo keycloak-ctl erststart-entfernen` |
| Admin-Konsole | `https://<Keycloak>/auth/admin/`, nur aus `KC_ADMIN_CIDR` |
| Zustand prüfen | `sudo keycloak-ctl status` |
| Realm-Export | `sudo keycloak-ctl realm-export itportal` |
| Sicherung | `keycloak-ctl sicherung`, täglich um 02:30 Uhr auf dem Cluster. Die Sicherung des Portals enthält keine Konten |
| Wiederherstellung | `sudo keycloak-ctl db-import <Sicherung>` auf dem Cluster (ersetzt alle Konten, auch die von Werkbank und Bastion) |
| Updates | auf dem Cluster, Knoten für Knoten (README im Repository `keycloak`); `KEYCLOAK_VERSION` im Portal wirkt nicht |
| Erscheinungsbild der Anmeldeseite | Theme im Repository `keycloak` unter `themes/itportal`; Änderungen im Portal wirken dort nicht von selbst |
| Passwort im Notfall zurücksetzen | Admin-Konsole des Keycloak; `reset-password.sh` arbeitet nur mit eigenem Keycloak |

::: warning
**Gemeinsame Konten beachten:** Alle angebundenen Systeme nutzen denselben Realm.

* `factory-reset.sh` löscht alle Konten des Realms, auch die von Werkbank und Bastion.
* Für die Sperre inaktiver Konten zählt jede Anmeldung am Keycloak, auch an Werkbank und Bastion. Ausgenommen sind Admins von Portal (`/Portal-Admins`) und Werkbank (`/Werkbank-Admins`). Der tägliche Lauf fragt dafür die Anmeldeereignisse ab; der Dienst-Client `portal-admin-api` braucht das Recht `view-events`. Speichert der Realm keine Ereignisse oder schlägt die Abfrage fehl, sperrt und löscht der Lauf nichts und schreibt eine Warnung ins Protokoll.
* Der Link **Datenschutzerklärung** auf der Anmeldeseite führt zum Portal, wenn in `/root/keycloak-install.conf` beider Knoten `PORTAL_ORIGIN=https://<Portal>` steht.
:::

## Keycloak einrichten

Dieser Abschnitt gilt für den **eigenen Keycloak** im Portal. Die Schritte 2, 5 bis 7 und 8 gelten sinngemäß auch am zentralen Keycloak, `prod-setup.sh` erledigt dort 2 und 5.

1. Admin-Konsole öffnen (`https://<PORTAL_HOSTNAME>/auth/admin/`, ggf. aus dem Admin-Netz) und mit dem Bootstrap-Konto anmelden; beim ersten Login TOTP einrichten.
2. **Zwei-Faktor-Pflicht:** `./scripts/keycloak-setup.sh [benutzer e-mail vorname nachname]` legt den Browser-Flow `browser-mfa` an und aktiviert ihn: Konten mit der Realm-Rolle `first-level` (Gruppen `/IT-UHD` und `/IT-Portal-Admins`) müssen TOTP verwenden und werden beim ersten Login zur Einrichtung gezwungen; für alle anderen bleibt TOTP freiwillig. Außerdem setzt das Skript die Registrierung auf **Personalnummer als Anmeldename** (Beschriftung, Hinweis und Formatprüfung: 8 Ziffern, beginnt mit 1, 6 oder 9; anderes Format über `PERSONNEL_NO_PATTERN`, `off` = altes Format). Bestehende Konten mit altem Benutzernamen bleiben nutzbar und verwaltbar; neue Konten – auch über die Admin-Konsole oder als erster Portal-Admin – brauchen eine Personalnummer – bei bestehenden Installationen nach einem Update erneut ausführen. Optional wird das erste Portal-Admin-Konto mit temporärem Passwort angelegt. Das Skript ist idempotent und wird in der CI gegen Keycloak getestet.
3. Im **Master-Realm** personalisierte Admin-Konten anlegen, Rolle `admin` zuweisen, **OTP** als Required Action setzen.
4. **Bootstrap-Konto löschen** und das Passwort leeren: `./scripts/init-secrets.sh --bootstrap-aus`. Für spätere Läufe von `keycloak-setup.sh` dann `KC_ADMIN_USER`/`KC_ADMIN_PASSWORD` eines personalisierten Master-Admins übergeben.
5. Realm `itportal` prüfen: Clients `portal-frontend` (öffentlich, PKCE S256, Redirect-URI `https://<host>/*`), `portal-api` (Audience), `portal-admin-api` (Service-Account) und `grafana` (vertraulich, Redirect `https://<host>/grafana/login/generic_oauth`, Anmelde-Flow `grafana-zugang`), Client-Scope `portal-api-audience`, Gruppen und Realm-Rollen. Client `grafana` und Flow legt `keycloak-setup.sh` an.
6. **Benutzeranbindung:** *User Federation → LDAP/Active Directory* (Modus *READ_ONLY*, LDAPS, Bind-Konto mit Leserechten) einrichten; Gruppen über *group-ldap-mapper* auf `/Mitarbeitende`, `/IT-UHD`, `/IT-Portal-Admins` abbilden **oder** Gruppenmitgliedschaften direkt in Keycloak pflegen.
7. **Kein Mailserver:** Die Selbstregistrierung arbeitet ohne E-Mail-Bestätigung; „Passwort vergessen“ ist deaktiviert. Passwörter setzen UHD und Administration im Portal unter *Konten* zurück (temporäres Passwort).
8. Ersten Portal-Admin festlegen (falls nicht per `keycloak-setup.sh` angelegt): dem eigenen Konto in Keycloak die Gruppe `/IT-Portal-Admins` zuweisen. Alle weiteren Rollen werden danach im Portal unter *Admin → Benutzer & Rollen* vergeben.
9. Demo-Benutzer (nur Test) aus `keycloak/import/` entfernen (erledigt `prod-setup.sh`).
10. **Login-Theme:** Das Image enthält das Theme `itportal` (Standard-Design, Dark/Light nach Systemeinstellung, Schrift lokal eingebunden). Der Realm-Import setzt es automatisch; bei bestehenden Realms unter *Realm settings → Themes → Login theme* `itportal` wählen. Anpassungen (Farben, Texte) erfolgen in `keycloak/themes/itportal/login/` (CSS-Variablen in `resources/css/itportal.css`, Texte in `messages/`), danach Image neu bauen.

**Bestehende Installation (Realm bereits importiert):** Der Import überschreibt keinen vorhandenen Realm. Für Selbstregistrierung und Rollenverwaltung in der Admin-Konsole einmalig: *Realm settings → Login*: „User registration“ aktivieren, „Verify email“ und „Forgot password“ deaktivieren; *Realm settings → User registration → Default groups*: `/Mitarbeitende`; *Clients → Create*: `portal-admin-api` (Client authentication an, nur *Service accounts roles*), Secret = Inhalt von `secrets/keycloak_admin_api_secret`; *Service account roles*: `realm-management` → `query-users`, `view-users`, `query-groups`, `manage-users`.

::: warning
Der Realm-Import erfolgt nur, wenn der Realm noch nicht existiert. Spätere Änderungen werden **in der Admin-Konsole** vorgenommen und über den Export (`kc.sh export --realm itportal`) versioniert.
:::

## Abnahme

| Prüfung | Erwartung |
|---|---|
| `verify.sh` | keine Abweichungen |
| `prod-preflight.sh` | keine Fehler, Warnungen bewertet |
| Login als UHD-Konto ohne TOTP | Keycloak erzwingt die TOTP-Einrichtung (Hinweis auf KeePass/Aegis) |
| *Admin → Benutzer & Rollen* | keine Warnung „Konten ohne Zwei-Faktor“ (sonst „2FA anfordern“) |
| `smoke-test.sh` | alle Prüfungen ✓ |
| Login als Testnutzer je Rolle | korrekte Navigation, `/api/me` liefert Rollen |
| Zugriff `/support` als `user` | „Kein Zugriff“, Audit-Eintrag `authz.denied` bei API-Aufruf |
| Ticket anlegen → bearbeiten → lösen → (erneut öffnen / automatisch schließen) | Verlauf, Audit-Einträge, SLA-Felder plausibel |
| *Admin → Audit-Log* → **Integrität prüfen** | „Hash-Kette intakt“ |
| `/grafana/` als UHD bzw. Admin | Dashboard *Servicerequest – Auswertung* öffnet sich; als Mitarbeitende/r Abweisung schon bei der Anmeldung |
| Freigabe mit nicht freigeschalteter Abteilungsleitung | Ticket zeigt gelben Hinweis; nach Freischaltung unter *Konten* kann die Person entscheiden |
| *Admin → Go-live* | automatische Prüfungen grün bzw. bewertet |
| *Admin → Sicherheit* | keine offenen Abweichungen; Karte *Heap-Härtung* zeigt alle Dienste als aktiv |
| SSL-Test (z. B. testssl.sh) | nur TLS 1.2/1.3, keine schwachen Suiten |
| Backup + Restore in Testumgebung | erfolgreich, Daten vollständig |

# Laufender Betrieb

## Wichtige Befehle

Alle Befehle über `sudo srp-ctl …` (Dienstkonto `srp`, Verzeichnis `/srv/srp/app`). Jeder Container ist ein systemd-Benutzerdienst `srp-<dienst>.service` (Quadlet); `docker-compose.yml` bleibt die Beschreibung, `scripts/quadlet-ctl` erzeugt daraus die Units und startet nur Geändertes neu. Alte Befehle `sudo srp-ctl docker compose ps|logs|up|restart|exec …` werden übersetzt.

| Zweck | Befehl |
|---|---|
| Status | `sudo srp-ctl status` |
| Logs (live) | `sudo srp-ctl logs -f -n 200 backend proxy` |
| Units der Container | `sudo srp-ctl systemctl --user list-units 'srp-*'` |
| Neustart eines Dienstes | `sudo srp-ctl restart backend` |
| Gesamtstopp / -start | `sudo srp-ctl quadlet-ctl down` / `sudo srp-ctl quadlet-ctl up` |
| Ressourcen | `sudo srp-ctl podman stats --no-stream` |
| DB-Konsole (lesend) | `sudo srp-ctl quadlet-ctl exec db psql -U postgres -d portal` |
| Keycloak-Realm-Export (eigener Keycloak) | `sudo srp-ctl quadlet-ctl exec keycloak /opt/keycloak/bin/kc.sh export --dir /tmp/export --realm itportal` |

::: warning
`podman volume rm` bzw. `docker compose down -v` löscht die Datenbank-Volumes. Dieser Befehl darf in Produktion **nicht** verwendet werden.
:::

## Routinetätigkeiten

### Automatische Läufe

| Intervall | Lauf |
|---|---|
| alle 5 Minuten | Hintergrundjob im Backend: fällige Wiedervorlagen, Warnung vor ablaufenden Fristen, Freigabe-Erinnerungen, Wartungsfenster (Sperre und Freigabe), automatischer Abschluss gelöster Tickets |
| stündlich | Sicherheitsbericht des Servers (`srp-security-report.timer`, nur lesend); Grundlage für *Admin → Sicherheit* |
| täglich | Backup 02:15, Löschlauf (samt inaktiver Konten, Feedback, Benachrichtigungen und Buchungen), dnf-automatic, AIDE 04:30 |

### Aufgaben des Betriebs

| Intervall | Tätigkeit | Verantwortlich |
|---|---|---|
| täglich | Monitoring-Dashboard und Alarme prüfen, fehlgeschlagene Timer (`systemctl --failed`) | Betrieb |
| wöchentlich | Image- und Abhängigkeitsscan, Auswertung `npm audit`, AIDE-Berichte | Betrieb / Entwicklung |
| wöchentlich | Neu registrierte Konten sichten, Feedback unter *Admin → Pilot & Feedback* auswerten | Administration |
| monatlich | `verify.sh`, *Admin → Sicherheit*, Prüfung der Audit-Integrität, Speicherplatz, Zertifikatslaufzeit | Betrieb / Administration |
| vierteljährlich | Wiederherstellungstest, Rezertifizierung der Rollen samt freigeschalteter Abteilungsleitungen, Verwalterrollen und Grafana-Benutzer, Keycloak-Review (Clients, Admins) | Betrieb / IAM |
| jährlich | Notfallübung, Penetrationstest, Überprüfung der Konzepte | ISB / Service Owner |

## Monitoring und Logging

**Gesundheitsprüfungen:** Alle Container besitzen Healthchecks; systemd startet fehlerhafte Container automatisch neu (`Restart=always`, Quadlet).

| Endpunkt / Quelle | Zweck | Erreichbarkeit |
|---|---|---|
| `https://<host>/healthz` | Proxy lebt | extern |
| `https://<host>/api/health/live` | Backend-Prozess | extern (ohne Details) |
| `https://<host>/api/health/ready` | Backend + DB | extern (ohne Details) |
| Eigener Keycloak `:9000/auth/health/ready`, `/auth/metrics` | IdP-Zustand, Prometheus-Metriken | nur intern (Netz `app`) |
| Zentraler Keycloak `https://<Keycloak>/auth/realms/itportal/.well-known/openid-configuration` | Anmeldedienst antwortet | Netz des Keycloak |
| `sudo srp-ctl status` Health-Status | Containerzustand | Server |

**Empfohlene Alarme** (z. B. via Prometheus/Alertmanager, Zabbix oder Checkmk):

| Alarm | Schwelle | Priorität |
|---|---|---|
| `/api/health/ready` ≠ 200 | 3 × in Folge (1 min) | P1 |
| Container *unhealthy* oder Restart-Schleife | > 3 Neustarts / 15 min | P1 |
| TLS-Zertifikat läuft ab | < 21 Tage | P2 |
| Datenträger `/srv` | > 80 % | P2 |
| Backup-Timer fehlgeschlagen | 1 × | P2 |
| HTTP 5xx-Rate | > 2 % über 5 min | P2 |
| HTTP 429-Spitzen / Login-Fehler | ungewöhnlicher Anstieg | P2 (Sicherheit) |
| AIDE-Abweichung, auditd `srp-secrets` | jede | P1 (Sicherheit) |

**Logging:** Container loggen ins Journal des Kontos `srp` (Podman `log_driver = journald`, Rotation durch journald; `sudo srp-ctl logs <dienst>`). Proxy- und Backend-Logs sind JSON-strukturiert und enthalten die **Request-ID**, die auch im Audit-Log gespeichert wird (End-to-End-Korrelation). 

## Zentrale Protokollierung

rsyslog leitet Journal (samt Container-Protokollen) und auditd per TLS mit gegenseitiger Zertifikatsprüfung an den Log-Server weiter (Port 6514). Fällt er aus, puffert der Server bis zu 1 GB und sendet nach. Einrichten:

1. `sudo fedora-hardening/scripts/werkbank-log-client.sh --csr <name>` – Antrag auf dem Log-Server signieren und das Ergebnis einspielen (Ablauf in `fedora-hardening/README.md`),
2. `sudo LOG_SERVER=<log-server> fedora-hardening/scripts/harden.sh --nur-logserver`,
3. `sudo fedora-hardening/scripts/werkbank-log-client.sh --test`; `verify.sh` prüft die Weiterleitung danach mit.

# Betrieb der einzelnen Bereiche

Die Abschnitte folgen dem Aufbau des Portals: erst die Bereiche der Oberfläche, dann Server und Kopplung.

## Kennzahlen: Grafana

* **Adresse:** `https://<PORTAL_HOSTNAME>/grafana/`, in der Portal-Statistik über **In Grafana öffnen**.
* **Anmeldung:** nur über Keycloak mit dem Portal-Konto. Grafanas eigenes Anmeldeformular ist abgeschaltet. Zugang nur für UHD und Administration, doppelt abgesichert: (1) Der Client `grafana` nutzt den eigenen Anmelde-Flow `grafana-zugang` – Konten ohne Realm-Rolle `first-level` weist Keycloak ab, auch bei bestehender Portal-Sitzung; (2) Grafana ordnet Rollen aus dem Claim `portal_roles` zu (`admin` → *Editor*, `first-level` → *Viewer*) und lehnt alle anderen ab (`role_attribute_strict`). Client und Flow legt `scripts/keycloak-setup.sh` an bzw. gleicht sie ab (Secret `secrets/grafana_oidc_secret`). Die CI prüft beides mit echten Anmeldungen.
* **Daten:** Datenquelle *Portal (anonymisiert)* mit der Rolle `portal_grafana` – `SELECT` nur auf die Sichten `stats_tickets`, `stats_backlog_daily`, `stats_feedback` (Migration 015), keine Rechte an Tabellen, Transaktionen nur lesend, Abfragen max. 30 s. Die Rolle legt `scripts/grafana-db-role.sh` an (läuft in `prod-setup.sh` und `update.sh`).
* **Dashboards:** `grafana/dashboards/*.json`, als Ordner *Servicerequest* eingespielt, *Servicerequest – Auswertung* ist die Startseite (in der Oberfläche nicht überschreibbar; eigene Varianten mit *Speichern unter*). `grafana/check-queries.py` prüft in der CI alle Abfragen mit der Grafana-Rolle.
* **Notfallzugang:** lokales Konto `grafana-admin`, Passwort in `secrets/grafana_admin_password` – nur über die Grafana-API im Container nutzbar, da das Login-Formular abgeschaltet ist.
* **Internet:** nicht nötig (keine Update-, Plugin- oder News-Abfragen, keine vorinstallierten Plugins). Image-Bezug wie PostgreSQL von Docker Hub (`GRAFANA_IMAGE`, `GRAFANA_VERSION`).
* **Fehlerbilder:** `/grafana/` liefert 502 → `sudo srp-ctl status`, `sudo srp-ctl logs grafana`. Anmeldung endet mit „Login failed / role“ → Konto hat weder `admin` noch `first-level`. Panels zeigen „permission denied“ → `./scripts/grafana-db-role.sh` erneut ausführen.

## Zugang: Pilotbetrieb, Zugangssperre und Wartung

* **Pilotbetrieb:** Unter *Admin → Pilot & Feedback* die Personalnummern der Pilotgruppe eintragen, dann unter *Admin → Zugang & Wartung → Zugang für Mitarbeitende* sperren mit **Pilotgruppe trotz Sperre zulassen**. Nur Pilotgruppe, UHD und Administration kommen ins Portal; alle anderen sehen den Hinweistext. Rückmeldungen kommen über den Knopf *Feedback* und erscheinen ebenfalls unter *Pilot & Feedback*.
* **Wartung planen:** *Admin → Zugang & Wartung → + Wartungsfenster* kündigt die Wartung per Banner an und sperrt (wenn gewählt) zu Beginn den Zugang für Mitarbeitende – auch die Pilotgruppe – und gibt ihn zum Ende frei; danach gilt wieder der vorherige Pilotmodus. Für Server-Wartung (Updates, Neustart) zusätzlich das Wartungsfenster im Change eintragen.

## Buchungen: Fahrzeuge, Räume, Termine

* **Ein- und ausschalten:** *Admin → Bereiche je Rolle* schaltet Fahrzeug-, Raum- und Terminbuchung je Rolle ein oder aus. Ein ausgeschalteter Bereich antwortet auch an der Schnittstelle mit 404; der Löschlauf arbeitet trotzdem weiter.
* **Verwalter:** Die Rollen *Fahrzeugverwalter*, *Raumverwalter* und *Terminverwalter* vergibt die Administration unter *Admin → Benutzer & Rollen*. Welche Räume ein Raumverwalter betreut, steht unter *Raumbuchung → Räume verwalten*.
* **Obergrenze:** Unter *Admin → Bereiche je Rolle* steht für Fahrzeuge und Räume *Offene Buchungen je Person* (Vorgabe 3, 0 = unbegrenzt). Für Termine gilt die Höchstzahl unter *Terminbuchung → Einstellungen* (Vorgabe 2).
* **Dateien:** Bilder und PDF der Fahrzeugverwaltung liegen in der Portal-Datenbank und damit in jeder Sicherung (siehe *Kapazität und Performance*).
* **Termine:** Buchbar sind die Servicezeiten des Portals. Bei eingeschalteter Kopplung berücksichtigt das Portal die Fehlzeiten aus der Admin-Werkbank (siehe *Kopplung mit der Admin-Werkbank*).

## Sicherheit: Heap-Härtung, Anwendungskontrolle, Honeypot und Geheimnisse

**Heap-Härtung (GrapheneOS hardened_malloc):** `harden.sh` richtet sie mit ein; auf einem bereits gehärteten Server nur diesen Schritt: `sudo /srv/srp/app/fedora-hardening/scripts/harden.sh --nur-hardened-malloc` (baut die Bibliothek aus `fedora-hardening/files/hardened_malloc`, Compiler nur für den Bau; startet `sshd`, `chronyd`, `rsyslog` einmal neu, offene SSH-Sitzungen bleiben). Die Container bringen sie im Image mit – nach dem Update (`scripts/update.sh`, baut neu) aktiv. Ist der Alpine-Spiegel beim Bau nicht erreichbar, entsteht das Image ohne die Bibliothek; `verify.sh` meldet das unter *hardened_malloc: Container*, und das Portal zeigt es unter *Admin → Sicherheit* in der Karte *Heap-Härtung (GrapheneOS hardened_malloc)*. Dort prüft das Backend den eigenen Prozess live; fehlt die Bibliothek, steht die Abweichung auch in der Go-live-Checkliste. Bricht ein Dienst mit einer `hardened_malloc`-Meldung ab, ist das ein erkannter Speicherfehler: als Sicherheitsvorfall behandeln, nicht einfach abschalten.

Secrets liegen als Dateien in `secrets/` (0444 in einem 0700-Ordner des Kontos `srp`), auch die Keycloak-Passwörter: `keycloak_db_password` und `keycloak_admin_password` (leer = kein Bootstrap-Konto; beide nur mit eigenem Keycloak) sowie `keycloak_admin_api_secret`. `.env` enthält keine Passwörter. Mit vTPM optional verschlüsselt auf der Platte (`sudo geheimnisse status`; bei Ausfall des TPM: `sudo geheimnisse notfall srp /var/lib/geheimnisse/srp/notfall.tar.age <age-Schlüssel>`).

**Anwendungskontrolle (fapolicyd):** im Beobachtungsmodus wöchentlich `sudo anwendungskontrolle bericht`, bei leerem Bericht über 7 Tage `sudo anwendungskontrolle erzwingen`. Startet danach ein eigenes Werkzeug nicht: Bericht ansehen, bewusst vertrauen (`sudo anwendungskontrolle vertrauen /pfad`), nicht abschalten. Notfall: `sudo anwendungskontrolle beobachten`.

**Honeypot-Datei:** unter `/root`, nicht öffnen und nicht löschen. Ein Lesezugriff erscheint in der Admin-Werkbank als Alarm (*Sicherheit → Honeypot*) und ist wie ein Sicherheitsvorfall zu behandeln (Infosicherheitskonzept, Playbooks).

## Kopplung mit der Admin-Werkbank

Das Portal kann an die Admin-Werkbank gekoppelt werden. **Ohne Einrichtung ist die Kopplung aus**: Ohne `WERKBANK_URL` zeigt das Portal nichts davon an und baut keine Verbindung auf.

| Funktion | Ablauf |
|---|---|
| Lagerhinweis | In der Support-Übersicht und im Ticket sieht der UHD, welche Artikel im Lager der Werkbank leer oder unter Mindestbestand sind. |
| Fehlzeiten für die Terminbuchung | Das Portal fragt höchstens alle zwei Minuten `GET /api/integration/absences` ab: nur Tage, an denen jemand nicht vor Ort ist, ohne Art oder Grund. Dafür muss die Werkbank diese Schnittstelle kennen, **deshalb zuerst die Werkbank aktualisieren, dann das Portal**. Mit älterer Werkbank ist kein Termin buchbar, bis sie aktualisiert ist oder *Fehlzeiten berücksichtigen* ausgeschaltet wird. |
| Ausbuchen aus dem Ticket | Im Ticket *Aus dem Lager ausgeben*: mehrere Artikel auf einmal, je Gerät (Seriennummer) bzw. Menge, und Person wählen. Das Portal bucht jede Position einzeln mit Ticketnummer in der Werkbank aus (dort keine Änderung nötig) und schreibt eine gemeinsame interne Notiz. Abgelehnte Positionen halten die übrigen nicht auf; wiederholte Anfragen werden nicht doppelt gebucht. Geht das Gerät an die antragstellende Person, übergibt das Portal deren Keycloak-ID (sub) und Anmeldenamen, damit die Werkbank es der Person zuordnet. |
| Lager im Ticket | Karte *Lager*: Ausgaben und Rückgaben zu diesem Ticket und die Geräte/Transponder, die die antragstellende Person gerade hat (Abruf `GET /api/integration/stock/issued` mit Ticketnummer und sub, nur lesend). |
| TLS-Zertifikat (empfohlen) | Die **Werkbank rollt das Zertifikat selbst aus**: Liegt in ihrem Vault ein neues Zertifikat für den Portal-Hostnamen, schickt sie es an `POST /api/integration/werkbank/tls`. Das Portal prüft es wie beim manuellen Upload (Schlüssel, Hostname, Laufzeit, Schlüsselstärke, EKU) und legt es ab; der Proxy übernimmt es nach `nginx -t`. Die Werkbank prüft danach per TLS-Handshake und rollt bei Fehlern zurück. Bei Fehlern bleibt das alte Zertifikat aktiv. Alter Weg (Abholung alle 15 Minuten über `WERKBANK_CERT_TARGET`) funktioniert weiter. |

**Sicherheit:** Für Lager ruft nur das Portal die Werkbank auf (Pull). Einzige Gegenrichtung ist der Zertifikats-Push: Er wird nur angenommen mit einem Keycloak-Token des Clients `WERKBANK_PUSH_CLIENT_ID` (`werkbank-admin-api`, gleicher Realm, Signatur, Issuer und `azp` geprüft) und nur von `WERKBANK_PUSH_ALLOW_CIDR` (IP der Werkbank); ohne Einstellung antwortet der Pfad mit 404. Das Portal braucht dafür kein ausgehendes Netz. Anmeldung per Client-Credentials (`servicerequest-werkbank`); das Dienstkonto darf in der Werkbank nur `/api/integration/*`, die Kopplung lässt nur dieses Dienstkonto zu, und die Werkbank lässt diesen Pfad nur von der IP des Portal-Servers zu (`INTEGRATION_ALLOW_CIDR`). Nur das Backend bekommt dafür ein ausgehendes Netz (`docker-compose.werkbank.yml`, eingebunden über `COMPOSE_FILE`); Datenbank und Keycloak bleiben in internen Netzen. Keine Verbindung der Datenbanken. Alle Buchungen und Abrufe stehen in beiden Protokollen.

**Einschalten:**

1. **Werkbank** (als root): `sudo /srv/werkbank/app/install/portal-kopplung.sh` – fragt die IP des Portal-Servers, legt in Keycloak das Dienstkonto an (fragt einmal das Passwort des Master-Admins), schaltet die Schnittstelle ein und zeigt das Client-Secret.
2. **Portal** (als `srp` in `/srv/srp/app`): `./scripts/werkbank-kopplung.sh` – fragt Werkbank-Adresse, Client-Secret (verdeckt) und CA-Datei (Vorschlag: Vertrauensspeicher des Servers), prüft die Verbindung, legt `secrets/werkbank/` an, ergänzt `.env` und startet das Backend neu. Am Ende steht „Backend erreicht die Werkbank: n Lagerartikel gelesen“.
3. TLS: Die Frage im Portal-Skript „TLS-Zertifikat des Portals von der Werkbank ausrollen lassen?“ mit *J* beantworten (setzt `WERKBANK_PUSH_CLIENT_ID` und `WERKBANK_PUSH_ALLOW_CIDR`). Nur den Empfang einschalten: `./scripts/werkbank-kopplung.sh --zertifikat`, abschalten: `--zertifikat-aus`. Danach genügt es, das neue Portal-Zertifikat in der Werkbank in den Vault zu laden.

| Befehl (Portal) | Wirkung |
|---|---|
| `./scripts/werkbank-kopplung.sh --test` | Backend neu starten und Verbindung prüfen |
| `./scripts/werkbank-kopplung.sh --aus` | Kopplung abschalten (Hinweise und Ausbuchen verschwinden) |
| `sudo srp-ctl logs backend \| grep werkbank` | Fehlerursache (TLS, DNS, Token) |

# Datensicherung und Wiederherstellung

## Backup

| Merkmal | Ausprägung |
|---|---|
| Umfang | Portal-DB, beim eigenen Keycloak auch dessen Datenbank (pg_dump, Custom-Format), hochgeladenes TLS-Zertifikat (falls vorhanden), Konfiguration (ohne Klartext-Secrets) |
| Zeitpunkt | täglich 02:15 (`srp-backup.timer`, `Persistent=true`) |
| Verschlüsselung | `age` mit Public Key; privater Schlüssel offline (Tresor, Vier-Augen) |
| Integrität | `SHA256SUMS` je Sicherung |
| Aufbewahrung | lokal 30 Tage, Kopie auf zentrales Backup-System (Pull, eigene Aufbewahrung nach Backup-Richtlinie) |
| Protokoll | journald (`srp-backup`), Erfolg/Fehler im Monitoring |

Zusätzlich gesichert werden müssen außerhalb dieses Skripts: `.env`, `secrets/`, `proxy/certs/` (verschlüsselt im Passwort-/Secret-Tresor) und das Git-Repository.

## Sicherung über die Virtualisierung (`BACKUP_MODE=vm`)

Wird die VM ohnehin als Ganzes gesichert, lässt sich das eigene Backup abschalten: `BACKUP_MODE=vm` in `.env` (setzt `prod-setup.sh`, wenn kein age-Schlüssel angegeben wird). Dann gilt:

* `srp-backup.service` schreibt keine eigenen Sicherungen; Aufbewahrung und Verschlüsselung regelt das Sicherungssystem der Virtualisierung.
* `prod-preflight.sh` wertet das als eingerichtete Sicherung, `update.sh` erinnert vor dem Update an einen Snapshot der VM.
* Wiederhergestellt wird die ganze VM. Die Wiederherstellung ist einmal zu testen und danach vierteljährlich.
* Die Datenplatte braucht keinen Platz für lokale Sicherungen.

## Restore

```bash
# 1. Backup-Verzeichnis und privaten age-Schlüssel bereitstellen
./scripts/restore.sh /srv/backup/srp/20261127T021500Z ~/age-identity.txt
# 2. Prüfen
./scripts/smoke-test.sh
```

Das Skript prüft die Prüfsummen, fordert eine explizite Bestätigung an, stoppt Proxy, Backend und eigenen Keycloak, spielt die Portal-Datenbank und gegebenenfalls die Keycloak-Datenbank ein, führt Migrationen aus und startet den Stack. Anschließend: Login-Test je Rolle, Audit-Integritätsprüfung, Stichprobe aktueller Tickets.

## Wiederanlauf nach Totalausfall

1. Neuen Server mit AlmaLinux 10 bereitstellen, `harden.sh` ausführen (ca. 30 min).
2. Projekt aus Git bereitstellen, `.env`, `secrets/`, Zertifikate aus dem Tresor einspielen.
3. `sudo srp-ctl quadlet-ctl build && sudo srp-ctl quadlet-ctl up db` – leere Datenbank initialisieren (beim eigenen Keycloak `up db keycloak-db`). Mit zentralem Keycloak muss dieser vorher laufen.
4. `restore.sh` mit letzter Sicherung.
5. Smoke-Test, Abnahme durch Service Owner, Information der Nutzenden.

Wiederherstellungstests finden **vierteljährlich** in einer Testumgebung statt und werden protokolliert (Dauer, Ergebnis, Abweichungen).

# Wartung und Updates

## Update-Arten

| Art | Quelle | Vorgehen | Fenster |
|---|---|---|---|
| OS-Sicherheitsupdates | dnf-automatic | automatisch, Neustart bei Bedarf (10 min Vorwarnung) | täglich, nachts |
| OS-Nebenversionen (AlmaLinux 10.x) | AlmaLinux | Staging → Produktion, `dnf upgrade` (Nebenversionen kommen über die normalen Updates); AlmaLinux 10 wird bis 2035 gepflegt | geplant, 2× jährlich |
| Basis-Images (nginx, PostgreSQL-Minor, distroless, Node) | Registries | `sudo srp-ctl ./scripts/update.sh` (baut neu, startet Geändertes neu) | monatlich / bei CVE |
| Anwendungs-Release | Git | Tag auschecken, Build, Migration automatisch, Smoke-Test | Wartungsfenster |
| Keycloak-Minor (eigener Keycloak) | quay.io | `KEYCLOAK_VERSION` anheben, Build, Neustart | Wartungsfenster |
| Keycloak-Major / PostgreSQL-Major | Hersteller | Upgrade-Guide beachten, vorher Backup + Test in Staging (PostgreSQL-Major: Dump/Restore) | geplant |

## Standard-Deployment

```bash
sudo srp-ctl ./scripts/update.sh v1.2.0           # Git-Klon: Tag auschecken
sudo srp-ctl ./scripts/update.sh /pfad/entpackt   # oder: entpacktes Release-Paket übernehmen
```

`update.sh` führt nacheinander aus: Konfigurationsprüfung (`prod-preflight.sh --static`), verschlüsseltes Backup, Übernahme der neuen Version (`.env`, `secrets/`, `proxy/certs/`, Support-Kontakt und hochgeladenes Zertifikat bleiben erhalten), Neubau der Images, Neustart der geänderten Dienste (Migrationen laufen vor dem Backend), Warten auf Bereitschaft, Smoke-Test und Go-live-Prüfung. Bei `BACKUP_MODE=vm` entfällt das eigene Backup; dann vorher einen Snapshot der VM anlegen. Der gesamte Ablauf wird in der CI bei jeder Änderung gegen eine frische Installation getestet.

**Rollback:** `sudo srp-ctl ./scripts/update.sh <vorheriges Tag>`. Enthält das neue Release Datenbankmigrationen, ist ein Rollback nur per Restore der vorherigen Sicherung möglich – daher Migrationen grundsätzlich abwärtskompatibel gestalten (expand/contract).

## Change-Management

* Jede Produktionsänderung erfordert ein **Change-Ticket** (Beschreibung, Risiko, Rollback, Test).
* Standard-Changes (Basis-Image-Updates, Zertifikatstausch) sind vorab genehmigt; normale Changes benötigen Freigabe durch Service Owner; sicherheitsrelevante Changes zusätzlich durch ISB.
* Notfall-Changes (kritische CVE) dürfen sofort umgesetzt und nachträglich dokumentiert werden.

## Zertifikate und Secrets

| Objekt | Laufzeit / Rotation | Vorgehen |
|---|---|---|
| TLS-Zertifikat | gemäß PKI (≤ 1 Jahr) | **bevorzugt:** *Admin → Zertifikat* → `.p12` hochladen (Prüfung, Austausch ohne Unterbrechung, Audit). Alternativ neue Dateien in `proxy/certs/` und `sudo srp-ctl restart proxy` – ein hochgeladenes Zertifikat hat Vorrang. Ablauf überwachen (Ampel in der Oberfläche, `prod-preflight.sh`). |
| Keycloak-Signaturschlüssel | jährlich | *Realm settings → Keys → Add provider (rsa-generated)*, alten Schlüssel nach Ablauf der Token-Laufzeit deaktivieren |
| DB-Passwörter | jährlich / bei Personalwechsel | siehe Informationssicherheitskonzept, Abschnitt *Secret-Rotation* |
| Grafana-Secrets | jährlich / bei Verdacht | siehe Informationssicherheitskonzept, Abschnitt *Secret-Rotation* |
| Secret `portal-admin-api` | jährlich / bei Verdacht | Keycloak: *Clients → portal-admin-api → Credentials → Regenerate*, Wert in `secrets/keycloak_admin_api_secret` schreiben (`chmod u+w` vorher, danach 0444), `sudo srp-ctl restart backend` |
| SSH-Schlüssel der Admins | bei Ausscheiden sofort | `authorized_keys` bereinigen, Gruppe `sshusers` |

# Störungs- und Eskalationsmanagement

## Support-Ebenen

| Ebene | Zuständigkeit | Erreichbarkeit |
|---|---|---|
| 1st Level | Service Desk: Annahme von Störungsmeldungen zum Portal, Erstanalyse (Erreichbarkeit, Login) | Servicezeit |
| 2nd Level | IT-Betrieb (Server/Container), IAM-Team (Keycloak) | Servicezeit, Rufbereitschaft für P1 |
| 3rd Level | Entwicklung (Anwendungsfehler), Hersteller-/Community-Support | nach Vereinbarung |

## Prioritäten und Reaktionszeiten

| Priorität | Definition | Reaktion | Wiederherstellung | Eskalation an |
|---|---|---|---|---|
| P1 | Portal nicht erreichbar / Login für alle unmöglich / Sicherheitsvorfall | 15 min | 4 h | Leitung IT-Betrieb, ISB (bei Sicherheitsbezug), Service Owner |
| P2 | Teilfunktion gestört (z. B. Support-Queue), Performance stark eingeschränkt | 1 h | 1 Arbeitstag | Teamleitung Betrieb |
| P3 | Einzelne Fehler mit Workaround | 1 Arbeitstag | nächstes Release | Service Owner |

Kann die Wiederherstellungszeit nicht eingehalten werden, eskaliert die/der Bearbeitende zur nächsthöheren Ebene. Bei P1 informiert der Service Desk die Nutzenden über das Intranet und nimmt Anfragen telefonisch entgegen.

## Runbooks (typische Störungen)

| Symptom | Mögliche Ursache | Maßnahmen |
|---|---|---|
| Startseite lädt, Login-Schleife | Uhrzeit abweichend, falsche `PORTAL_HOSTNAME`/Redirect-URI | `chronyc tracking`; `.env` und Client-Redirect-URIs prüfen |
| „Anmeldung nicht möglich“ / 401 bei allen API-Calls | JWKS nicht erreichbar, Issuer stimmt nicht | `sudo srp-ctl logs backend` (token verification failed), `OIDC_ISSUER` = `https://<host>/auth/realms/itportal`, beim zentralen Keycloak `KEYCLOAK_ORIGIN` statt `https://<host>`; dort außerdem Erreichbarkeit und CA prüfen (`prod-preflight.sh`) |
| *Benutzer & Rollen* oder *Konten* melden 502, die Anmeldung geht (zentraler Keycloak) | IP des Portals fehlt in `KC_ADMIN_CIDR`, oder dem Dienst-Client fehlt der Client-Scope `kc-admin-api` | `KC_ADMIN_CIDR` am Keycloak ergänzen und dort `sudo ./keycloak-install.sh --update`; `sudo srp-ctl ./scripts/keycloak-setup.sh` ergänzt den Scope |
| Konto ist wegen Inaktivität gesperrt | seit 90 Tagen keine Anmeldung an Portal, Werkbank oder Bastion (*Zentraler Keycloak*) | unter *Admin → Benutzer & Rollen* entsperren |
| Link *Datenschutzerklärung* der Anmeldeseite zeigt nur einen Hinweis | `PORTAL_ORIGIN` fehlt auf dem Keycloak-Knoten | in `/root/keycloak-install.conf` eintragen, `sudo ./keycloak-install.sh --update` |
| 502/504 vom Proxy | Upstream nicht healthy | `sudo srp-ctl status`, Logs des Dienstes, ggf. `restart`; neue Container-Adressen nach einem Neustart löst der Proxy selbst neu auf |
| Backend startet nicht | Migration fehlgeschlagen, DB-Passwort falsch | `sudo srp-ctl logs migrate`; Secrets prüfen |
| Keycloak startet langsam/nicht | Speicher, DB nicht erreichbar | Logs, Limits, `keycloak-db` Health; zentral: `sudo keycloak-ctl status` |
| Rate-Limit-Fehler (429) bei vielen Nutzern hinter NAT | Schwellen zu niedrig | `limit_req`-Werte bzw. `RATE_LIMIT_MAX` anpassen |
| 429 nur beim Anmelden oder Registrieren, z. B. morgens am Terminalserver | viele Personen mit derselben Adresse, Anmeldelimit 10/min erreicht | kurz warten; dauerhaft Zone `login` in `proxy/nginx.conf` anheben und den Proxy neu bauen (`sudo srp-ctl quadlet-ctl build proxy && sudo srp-ctl quadlet-ctl up proxy`) |
| Client-IP im Log ist intern | Proxy nicht per systemd-Socket gestartet | `sudo srp-ctl systemctl --user status srp-proxy.socket` (muss aktiv sein), dann `sudo srp-ctl restart proxy` |
| SELinux-Verweigerung bei Bind-Mount | fehlendes Label | Mount-Option `:Z` prüfen; `ausearch -m avc -ts recent` |
| Mitarbeitende sehen „Portal vorübergehend gesperrt“ | Zugangssperre oder Wartungsfenster aktiv | *Admin → Zugang & Wartung*: Sperre bzw. Wartung prüfen, ggf. **Zugang freigeben** / **Vorzeitig beenden** |
| Admin arbeitet nach dem Update als UHD | Konto durfte vorher nur die eigene Dienststelle verwalten (Migration 029) | Ein anderer Admin vergibt die Rolle *Admin* unter *Admin → Benutzer & Rollen* neu. Gibt es keinen: in der DB-Konsole `DELETE FROM portal.admins_on_hold WHERE sub = (SELECT sub FROM portal.user_profiles WHERE username = '<Personalnummer>');` und als Change dokumentieren |
| Vorgesetzte/r kann nicht genehmigen | nicht als Abteilungsleitung freigeschaltet | *Konten → Abteilungsleitungen → Anträge* prüfen und freischalten |
| Speicherplatz knapp | Images, Logs, Backups | `sudo srp-ctl podman image prune`, Backup-Rotation, journald-Limits |
| *Admin → Sicherheit* meldet *hardened_malloc* als fehlend | Image ohne die Bibliothek gebaut (Alpine-Paketquelle beim Bau nicht erreichbar) oder Härtung des Hosts nicht gelaufen | `sudo srp-ctl ./scripts/update.sh` baut neu; für den Host `sudo fedora-hardening/scripts/harden.sh --nur-hardened-malloc` |
| „Sie haben schon … offene Buchungen“ | Obergrenze je Person erreicht | Person storniert eine Buchung, oder die Administration hebt den Wert unter *Admin → Bereiche je Rolle* an |

# Anhang

## A. Auskunft nach Art. 15 DSGVO (Export einer Person)

Die Auskunft erstellt die Administration im Portal: *Admin → Benutzer & Rollen*, Download-Symbol in der Zeile der Person (Ablauf im Support- und Admin-Handbuch). Die Datei gibt es als lesbare Übersicht (HTML) und maschinenlesbar (JSON). Sie funktioniert auch, wenn die Benutzerverwaltung nicht angebunden ist; dann fehlen nur die Kontodaten aus Keycloak.

Interne Notizen sind vor Herausgabe durch die/den DSB auf Rechte Dritter zu prüfen (Art. 15 Abs. 4 DSGVO) und werden nur auf ausdrückliche Auswahl aufgenommen.

## B. Prüfliste vor Produktivsetzung

Die ausführliche, abzuzeichnende Fassung liegt im Repository unter `docs/GO-LIVE.md`.

- [ ] Härtung angewendet, `verify.sh` ohne Abweichungen, Neustart erfolgt
- [ ] LUKS-Verschlüsselung `/srv` aktiv, FSS-Schlüssel offline gesichert
- [ ] PKI-Zertifikat eingespielt, testssl-Prüfung bestanden
- [ ] *Admin → Sicherheit* ohne offene Abweichungen, *Admin → Go-live* abgearbeitet
- [ ] Bootstrap-Admin gelöscht, personalisierte Keycloak-Admins mit MFA
- [ ] Mit zentralem Keycloak: IP des Portals in `KC_ADMIN_CIDR`, Sicherung des Clusters getestet, Umgang mit Konten ohne Portal-Nutzung festgelegt
- [ ] Demo-Benutzer entfernt, LDAP/AD-Anbindung getestet
- [ ] `package-lock.json` versioniert, Image-Scan ohne kritische Befunde
- [ ] Backup und Wiederherstellung getestet, Kopie auf zentrales Backup-System eingerichtet (bei `BACKUP_MODE=vm`: Wiederherstellung der VM getestet)
- [ ] Monitoring und SIEM-Anbindung aktiv, Alarme getestet
- [ ] Informationssicherheits- und Datenschutzkonzept freigegeben, Personalvertretung beteiligt
- [ ] Datenschutzerklärung im Portal durch die freigegebene Fassung ersetzt, Nutzende informiert (Benutzerhandbuch)

# Änderungshistorie

| Version | Datum | Änderung | Freigabe |
|---|---|---|---|
| 1.0 | November 2026 | Erstfassung | Service Owner (ausstehend) |
| 1.1 | November 2026 | Geführte Produktiv-Einrichtung (`prod-setup.sh`, `prod-preflight.sh`, `update.sh`), Zwei-Faktor-Pflicht per Skript, Zertifikatstausch über die Admin-Oberfläche, WSL2-Hinweise | Service Owner (ausstehend) |
| 1.2 | Dezember 2026 | Personalnummer als Anmeldename und 2FA-Texte (Keycloak-Theme; bei bestehenden Installationen Image neu bauen und `keycloak-setup.sh` erneut ausführen), 2FA-Warnung und -Anforderung in der Kontoverwaltung | Service Owner (ausstehend) |
| 1.3 | Dezember 2026 | Grafana in Abnahme, Kapazität und Secrets; Hintergrundjobs; Pilotbetrieb, Zugangssperre und Wartung; weitere `.env`-Variablen (`AUTO_CLOSE_DAYS`, Freigabe-Erinnerung, Inaktivität, Prebuilt); Runbooks | Service Owner (ausstehend) |
| 1.4 | Dezember 2026 | DSGVO-Auskunft als Datei im Portal statt SQL-Export (Anhang A); Test-Tickets (`load-test-tickets.sh`) und Prüfung im Preflight; GitHub-Update-Prüfung entfallen | Service Owner (ausstehend) |
| 1.5 | Dezember 2026 | Heap-Härtung (hardened_malloc): Einrichtung mit `harden.sh --nur-hardened-malloc`, Kontrolle nach Updates, Abbruch eines Dienstes als Sicherheitsvorfall | Service Owner (ausstehend) |
| 1.6 | Dezember 2026 | Betrieb auf AlmaLinux 10 mit rootless Podman (Quadlet, srp-ctl, Journal), Umzug per umzug-export/-import | Service Owner (ausstehend) |
| 1.7 | Dezember 2026 | Keycloak-Passwörter als Secret-Dateien statt `.env`, Anwendungskontrolle, Honeypot-Datei, Geheimnisse mit TPM | Service Owner (ausstehend) |
| 1.8 | Dezember 2026 | Zentraler Log-Server, Netz und Pfad der Werkbank-Kopplung, weitere `.env`-Variablen (`BACKUP_MODE`, `WERKBANK_*` u. a.), hochgeladenes Zertifikat im Backup; Reste von Docker (slirp4netns, Logdateien, Compose-Befehle) ersetzt | Service Owner (ausstehend) |
| 1.9 | Dezember 2026 | Admin-Zugriff nach Dienststellen: Fehlerbild und Wiederherstellung | Service Owner (ausstehend) |
| 1.10 | Dezember 2026 | Grafana: Zugang nur mit Sicht auf alle Dienststellen, vom Portal geprüft; Sitzungen 8 Stunden; Sichten je Dienststelle (Migration 025) | Service Owner (ausstehend) |
| 1.11 | Dezember 2026 | Dienststellen und Lager je Dienststelle bei der Kopplung mit der Admin-Werkbank (Werkbank zuerst aktualisieren), neue Pfade unter *Admin → Dienststellen* | Service Owner (ausstehend) |
| 1.12 | Dezember 2026 | Einsicht je Person: Fehlerbild, Wiederherstellung und Übermittlung an die Admin-Werkbank | Service Owner (ausstehend) |
| 1.13 | Dezember 2026 | Zuordnung zu Dienststellen unter *Benutzer & Rollen*; nur der *Hauptstandort* sieht andere Dienststellen | Service Owner (ausstehend) |
| 1.14 | Dezember 2026 | Dienststelle bei der Registrierung (nach dem Update `keycloak-setup.sh` ausführen) | Service Owner (ausstehend) |
| 1.15 | Dezember 2026 | Dienststellen zurückgestellt (1.9 bis 1.14, Migration 029), Fehlerbild *Admin arbeitet nach dem Update als UHD* | Service Owner (ausstehend) |
| 1.16 | Dezember 2026 | Fahraufträge und Raumbuchung (Migration 030): Bilder und PDF liegen in der Portal-Datenbank und damit in der täglichen Sicherung, deren Größe entsprechend wächst | Service Owner (ausstehend) |
| 1.17 | Dezember 2026 | Terminbuchung beim UHD (Migration 032), Abruf der Fehlzeiten aus der Admin-Werkbank | Service Owner (ausstehend) |
| 1.18 | Dezember 2026 | Anmeldelimit je Adresse (Pfadtabelle, Fehlerbild 429), Dienstkonto der Werkbank-Kopplung | Service Owner (ausstehend) |
| 1.19 | Dezember 2026 | Serverausstattung neu hergeleitet: getrennte System- und Datenplatte, 100 GB für Daten wegen der Dateien der Fahrzeugbuchung in den Sicherungen | Service Owner (ausstehend) |
| 1.20 | Dezember 2026 | Überarbeitung: *Inbetriebnahme* als Nachschlagekapitel zur Installationsanleitung (gleicher Weg der Bereitstellung), Routinen nach automatischen Läufen und Aufgaben getrennt, eigenes Kapitel *Betrieb der einzelnen Bereiche* (Grafana, Zugang, Buchungen, Härtung, Kopplung), Sicherung über die Virtualisierung, Anzeige der Heap-Härtung im Portal, Obergrenze offener Buchungen; Kapazität unter Systemarchitektur | Service Owner (ausstehend) |
| 1.21 | Januar 2027 | Warnung vor Fristablauf im Hintergrundjob (`SLA_WARN_PERCENT`, Migration 038) | Service Owner (ausstehend) |
| 1.22 | Januar 2027 | Zentraler Keycloak: eigener Abschnitt, Komponenten, Netze, Pfade, Speicherlimits, Sicherung und Wiederanlauf, Fehlerbilder; Hinweis zur Sperre inaktiver Konten im gemeinsamen Realm | Service Owner (ausstehend) |
| 1.23 | Januar 2027 | Sperre inaktiver Konten wertet jede Anmeldung am Keycloak aus (Migration 039); Link zur Datenschutzerklärung über `PORTAL_ORIGIN` | Service Owner (ausstehend) |
| 1.24 | Januar 2027 | Repository per Deploy-Key, Bereitstellung für `srp` vor dem ersten Neustart; auditd mit Obergrenze von 3 GB | Service Owner (ausstehend) |
