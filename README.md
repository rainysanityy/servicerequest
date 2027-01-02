# IT-Service-Request-Portal

[![CI](https://github.com/rainysanityy/servicerequest/actions/workflows/ci.yml/badge.svg)](https://github.com/rainysanityy/servicerequest/actions/workflows/ci.yml)
![Node.js 22](https://img.shields.io/badge/Node.js-22-339933?logo=nodedotjs&logoColor=white)
![React 18](https://img.shields.io/badge/React-18-61DAFB?logo=react&logoColor=black)
![Keycloak 26](https://img.shields.io/badge/Keycloak-26-4D4D4D?logo=keycloak)
![PostgreSQL 17](https://img.shields.io/badge/PostgreSQL-17-4169E1?logo=postgresql&logoColor=white)
![AlmaLinux 10](https://img.shields.io/badge/AlmaLinux-10-0F4266?logo=almalinux&logoColor=white) ![Podman](https://img.shields.io/badge/Podman-Quadlet-892CA0?logo=podman&logoColor=white)

Self-Service-Portal für IT-Anfragen in Behörden und Dienststellen – **Onboarding, Hardware, Neuinstallation, Umzug, LAN-Port, Software, Telefonie, Berechtigungen für Mail und Fileservice, VPN, virtuelle Maschinen, Zertifikate und allgemeine Anfragen** – mit Keycloak-Anmeldung (OIDC + PKCE), rollenbasierter Zugriffskontrolle, Freigaben durch geprüfte Abteilungsleitungen, Grafana-Dashboards mit anonymisierten Kennzahlen, einheitlichem Stil (**Standard**, hell und dunkel) und gehärtetem Betrieb mit **rootless Podman (Quadlet) auf AlmaLinux 10** nach BSI IT-Grundschutz und NIST SP 800-53.

> **Projektstatus:** Release 1.2.0 (siehe [CHANGELOG](CHANGELOG.md)), im **Pilotbetrieb**. Die [CI-Pipeline](.github/workflows/ci.yml) prüft bei jeder Änderung Backend und Frontend, Migrationen gegen PostgreSQL 17, Keycloak (Registrierung, 2FA, Grafana-Zugang), alle Grafana-Abfragen und eine vollständige Produktivinstallation mit Zertifikatstausch, Backup/Restore und Update.

---

## Inhalt

- [Screenshots](#screenshots)
- [Funktionen](#funktionen)
- [Architektur](#architektur)
- [Schnellstart](#schnellstart)
- [Rollen](#rollen)
- [Sicherheit](#sicherheit)
- [Dokumentation](#dokumentation)
- [Repository-Struktur](#repository-struktur)
- [Entwicklung](#entwicklung)
- [Betrieb](#betrieb)

## Screenshots

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/01-startseite-dunkel.png" alt="Startseite im Darkmode"><br><sub><b>Startseite</b> – Darkmode</sub></td>
    <td width="50%"><img src="docs/screenshots/02-startseite-hell.png" alt="Startseite im Light Mode"><br><sub><b>Startseite</b> – Light Mode</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/03-katalog.png" alt="Service-Katalog"><br><sub><b>Service-Katalog</b> – alle Anträge auf einen Blick, mit Suche</sub></td>
    <td width="50%"><img src="docs/screenshots/04-formular-onboarding.png" alt="Onboarding"><br><sub><b>Onboarding</b> – Hardware und Berechtigungen in einem Antrag</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/27-formular-berechtigungen.png" alt="Antrag Berechtigungen mit der Auswahl Für wen ist die Anfrage"><br><sub><b>Gruppenantrag</b> – für mich, mehrere Personen oder eine ganze Abteilung</sub></td>
    <td width="50%"><img src="docs/screenshots/06-formular-telefonie.png" alt="Telefonie"><br><sub><b>Telefonie</b> – Softphone/Hardphone, Wunschnummer erscheint bedingt</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/07-meine-tickets.png" alt="Meine Tickets"><br><sub><b>Meine Tickets</b> – Filter, Suche, Status</sub></td>
    <td width="50%"><img src="docs/screenshots/08-ticket-detail.png" alt="Ticketdetails"><br><sub><b>Ticketdetails</b> – Verlauf, Rückfragen, erneut öffnen</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/09-support-queue.png" alt="Support-Queue"><br><sub><b>Support-Arbeitsbereich</b> – Kennzahlen, Filter, SLA</sub></td>
    <td width="50%"><img src="docs/screenshots/10-support-bearbeitung.png" alt="Ticketbearbeitung"><br><sub><b>Bearbeitung</b> – Zuweisung, Priorität, Workflow, interne Notizen</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/28-ticket-nachrichten.png" alt="Nachrichten im Ticket"><br><sub><b>Nachrichten</b> – Chat mit Tagestrennern, Status dezent dazwischen</sub></td>
    <td width="50%"><img src="docs/screenshots/29-support-nachrichten.png" alt="Interne Notiz"><br><sub><b>Support</b> – Antwort oder interne Notiz, Vorlagen</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/30-admin-uebersicht.png" alt="Admin: Übersicht"><br><sub><b>Administration</b> – Bereiche gruppiert, Übersicht</sub></td>
    <td width="50%"><img src="docs/screenshots/11-admin-katalog.png" alt="Admin: Katalog"><br><sub><b>Administration</b> – Katalog & Formulare</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/31-benachrichtigungen.png" alt="Benachrichtigungen mit Symbolen"><br><sub><b>Benachrichtigungen</b> – Symbol und Farbe je Ereignis</sub></td>
    <td width="50%"><img src="docs/screenshots/12-admin-workflow.png" alt="Admin: Status und Workflow"><br><sub><b>Administration</b> – Status & Workflow</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/33-links.png" alt="Links"><br><sub><b>Links</b> – Kacheln nach Kategorien</sub></td>
    <td width="50%"><img src="docs/screenshots/32-admin-dokumente.png" alt="Admin: Dokumente"><br><sub><b>Administration</b> – Handbücher und Konzepte als PDF</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/34-fahrzeuge-belegung.png" alt="Fahrzeuge: Belegung"><br><sub><b>Fahrzeugbuchung</b> – Fahrten und Sperren je Fahrzeug</sub></td>
    <td width="50%"><img src="docs/screenshots/35-raeume.png" alt="Räume: Belegung"><br><sub><b>Raumbuchung</b> – Tagesplan, Klick bucht</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/37-fahrzeug-buchen.png" alt="Fahrzeug buchen"><br><sub><b>Fahrzeug buchen</b> – Zeitraum wählen, freie Fahrzeuge stehen oben</sub></td>
    <td width="50%"><img src="docs/screenshots/38-termin-buchen.png" alt="Termin beim UHD buchen"><br><sub><b>Termin beim UHD</b> – freie Zeiten anklicken</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/36-admin-bereiche.png" alt="Admin: Bereiche je Rolle"><br><sub><b>Administration</b> – Bereiche je Rolle ein- und ausschalten</sub></td>
    <td width="50%"><img src="docs/screenshots/05-formular-vm.png" alt="Formular Virtuelle Maschine"><br><sub><b>Virtuelle Maschine</b> – Ressourcen frei wählen</sub></td>
  </tr>
</table>

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/22-statistik-admin.png" alt="Statistik Überblick"><br><sub><b>Statistik</b> – Service-Überblick mit Diagrammen</sub></td>
    <td width="50%"><img src="docs/screenshots/23-statistik-support.png" alt="Statistik Support-Betrieb"><br><sub><b>Statistik</b> – Support-Betrieb (UHD & Admin)</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/24-statistik-administration.png" alt="Statistik Administration"><br><sub><b>Statistik</b> – Administration (nur Admin)</sub></td>
    <td width="50%"><img src="docs/screenshots/25-statistik-mitarbeitende.png" alt="Statistik Mitarbeitende"><br><sub><b>Statistik</b> – allgemeine Ansicht für Mitarbeitende</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/26-admin-zertifikat.png" alt="Admin: TLS-Zertifikat"><br><sub><b>Zertifikat</b> – .p12 hochladen, prüfen, ohne Unterbrechung aktivieren</sub></td>
    <td width="50%"><img src="docs/screenshots/13-admin-audit.png" alt="Admin: Audit-Log"><br><sub><b>Audit-Log</b> – Filter und Integritätsprüfung (Hash-Kette)</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/16-admin-benutzer-rollen.png" alt="Admin: Benutzer und Rollen"><br><sub><b>Benutzer & Rollen</b> – Konten je Rolle, darunter die Benutzerliste</sub></td>
    <td width="50%"><img src="docs/screenshots/17-registrierung-dunkel.png" alt="Selbstregistrierung in Keycloak"><br><sub><b>Selbstregistrierung</b> – eigenes Keycloak-Theme, ohne Mailserver</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/40-konten.png" alt="Konten"><br><sub><b>Konten</b> – Abteilungsleitungen freischalten, Zugang zurücksetzen</sub></td>
    <td width="50%"><img src="docs/screenshots/41-termine-kalender.png" alt="Kalender des UHD"><br><sub><b>Kalender des UHD</b> – Termine der Woche, gesperrte Zeiten</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/39-admin-sicherheit.png" alt="Admin: Sicherheit"><br><sub><b>Sicherheit</b> – Sicherheits-Audit und Heap-Härtung</sub></td>
    <td width="50%"><img src="docs/screenshots/43-admin-go-live.png" alt="Admin: Go-live"><br><sub><b>Go-live</b> – Checkliste mit automatischen Prüfungen</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/19-login-dunkel.png" alt="Keycloak-Login im Darkmode"><br><sub><b>Anmeldung</b> – Keycloak-Theme <code>itportal</code>, Darkmode</sub></td>
    <td width="50%"><img src="docs/screenshots/20-login-hell.png" alt="Keycloak-Login im Light Mode"><br><sub><b>Anmeldung</b> – Light Mode (folgt der Systemeinstellung)</sub></td>
  </tr>
</table>

<p align="center">
  <img src="docs/screenshots/14-mobil-startseite.png" alt="Mobile Startseite" width="260">&nbsp;&nbsp;
  <img src="docs/screenshots/15-mobil-ticket.png" alt="Mobile Ticketansicht" width="260">&nbsp;&nbsp;
  <img src="docs/screenshots/21-login-mobil.png" alt="Mobile Anmeldung" width="260"><br>
  <sub><b>Mobile Ansicht</b> mit Navigationsleiste unten</sub>
</p>

<sub>Alle Aufnahmen zeigen erfundene Beispieldaten. Sie zeigen denselben erfundenen Tag (Donnerstag, 14.01.2027) und bis auf die als dunkel benannten den hellen Modus. Die Bilder 01–33 und 44 entstehen über den Workflow <a href=".github/workflows/screenshots.yml">Screenshots</a> (Playwright, <code>frontend/screenshots/capture.mjs</code>): Der Katalog wird direkt aus den Datenbank-Migrationen gelesen, Keycloak und API werden simuliert; <code>ONLY=02,14</code> nimmt einzelne Bilder neu auf. Die Bilder 34–43 und 45 (Buchungen, Konten, Sicherheit, Zugang & Wartung, Go-live) stammen aus einem Testaufbau mit echtem Backend.</sub>

## Funktionen

**Für Mitarbeitende**
- Anmeldung und **Selbstregistrierung** über Keycloak im eigenen Theme (Stil Standard, hell/dunkel; am Desktop mit kurzer Erklärung des Portals), mit **Personalnummer als Anmeldename**, ohne Mailserver; Zugriff nur mit dienstlicher E-Mail-Domain (`ALLOWED_EMAIL_DOMAINS`), neue Konten werden im Admin-Bereich gesichtet
- Startseite mit Kategorien, Schnellzugriff und Hinweisen auf offene Rückfragen
- **Hilfe-Assistent** ohne KI: Selbsthilfe-Artikel, passender Antrag vorausgefüllt, Ticketstatus per Nummer – läuft komplett im Haus, Eingaben werden nicht gespeichert
- **Benachrichtigungen** (Glocke, mit Symbol und Farbe je Ereignis): Rückfragen, Status (gelöst, abgelehnt, abgeschlossen …), Freigaben, Freischaltung als Abteilungsleitung, Vertretung, automatischer Abschluss u. v. m.; einzeln oder alle **löschen**, optional Desktop-Hinweise des Browsers
- Service-Katalog mit Suche und geführten Formularen (Pflichtfelder, Formatprüfung, bedingte Felder; Personalnummer und E-Mail sind vorbelegt, wo ein Antrag sie braucht):

  | Themengruppe | Katalogeinträge |
  |---|---|
  | Arbeitsplatz | Neue Mitarbeitende (Onboarding): benötigte Hardware, Berechtigungen für Mail und Fileservice; Umzug mit Seriennummern, neuem Raum und LAN-Dose; LAN-Port beantragen |
  | Geräte & Telefonie | Hardware beantragen (Zubehör für das aktuelle Notebook oder neues Notebook mit Dienstposten, Standort), Neuinstallation Notebook; Softphone oder Hardphone, neue Rufnummer oder Wunschnummer |
  | Software & Zugänge | Software anfordern (Freitext); Mail-Postfach und/oder Laufwerk mit *Lesen*/*Schreiben*, VPN-Zugang |
  | Server & Zertifikate | Virtuelle Maschine mit OS, vCPU, RAM, Platten, Netzsegment, Backup, Monitoring; SSL/TLS- oder Mail-Zertifikat: neu, sperren, Verlust melden (mit Begründung) |
  | Sonstiges | Fragen und Störungen |

- **Ähnliche Anfragen** werden beim Antrag erkannt; **Erfahrungswert** zur Dauer und „voraussichtlich erledigt“ im Ticket
- **Gruppenanträge** für mehrere Personen (bis 200) oder eine ganze Abteilung
- „Meine Tickets“ mit Filter, Suche, Fortschrittsleiste, **Nachrichten als Chat**, Rückfragen beantworten, „Nicht gelöst – erneut öffnen“ (nur nach Lösung durch den UHD); gelöste Tickets schließen nach 7 Tagen automatisch; **Zufriedenheit** 1–5 Sterne
- **Statistik** mit allgemeinen Service-Kennzahlen (SLA, Lösungszeiten, Verlauf) und eigenen Anfragen
- **Links**: Seiten und Anwendungen für den Alltag als Kacheln nach Kategorien; Pflege im Portal durch die Administration und, wenn erlaubt, den UHD
- **Fahrzeugbuchung**: freie Dienstfahrzeuge finden und anfragen; die KFZ-Stelle gibt frei, gibt aus, nimmt zurück und führt Bestand, Schäden und Sperren (je Rolle abschaltbar, wie auch Links, Statistik, Hilfe-Assistent und Feedback)
- **Raumbuchung**: Tages- und Wochenplan, Buchung per Klick, auf Wunsch mit Bestätigung (ebenfalls abschaltbar)
- **Grenze für offene Buchungen**: je Person höchstens drei Fahrzeug- und drei Raumbuchungen gleichzeitig (einstellbar), damit niemand viele Fahrzeuge oder Räume auf einmal blockiert
- **Terminbuchung beim UHD**: Termin vor Ort nach Servicezeiten und Fehlzeiten aus der Admin-Werkbank, ohne Angabe von Gründen (ebenfalls abschaltbar)
- **Feedback** zum Portal (auch ohne Namen), **Neuigkeiten** zu Änderungen
- **Stil Standard:** Graustufen mit Indigo-Akzent, Tabler-Linien-Symbole, Seitenleiste mit Text, Suchfeld mit Strg+K, Fortschrittsleiste je Ticket, Nachrichten als Chat – hell, dunkel oder nach System, auch auf der Anmeldeseite; barrierearme Bedienung (Tastatur, ARIA, reduzierte Bewegung)

**Für Abteilungsleitungen**
- **Freigaben** im Portal mit einem Klick (Kommentar, Ablehnung mit Begründung), Erinnerung nach 2 Tagen
- Erst nach **Freischaltung** durch UHD/Administration – so kann sich niemand als Vorgesetzte/r ausgeben
- **Vertretung** bei Abwesenheit mit Zeitraum

**Für den UHD (First-Level-Support)**
- Support-Queue mit Kennzahlen, Schnellfiltern, Sortierung nach Priorität/SLA, **SLA-Ampel mit Restzeit** und „Frist gefährdet“
- Annehmen/Zuweisen, Priorisieren (SLA-Neuberechnung), Statuswechsel nach Workflow, interne Notizen, Standardlösungen, **Antwortvorlagen** mit Platzhaltern
- **Sammelaktionen**, **Wiedervorlage**, **Duplikate zusammenführen**, **Ticket im Auftrag** anlegen (z. B. nach Anruf)
- **Kopplung mit der Admin-Werkbank** (optional, Standard: aus): Lagerhinweis, Geräte und Zubehör direkt aus dem Ticket ausgeben, Karte *Lager* im Ticket
- *Konten*: **Abteilungsleitungen freischalten**, Rolle entziehen, Passwort und zweiten Faktor zurücksetzen (nur bei Konten ohne erweiterte Rechte)
- **Statistik Support-Betrieb** (jede Kennzahl mit kurzer Erklärung, Zielwerte für SLA und Zufriedenheit) mit **Prognosen** (Aufkommen, Spitzenzeiten, gefährdete Fristen), **XML-Export** (anonymisiert) und **Grafana-Dashboard** *Servicerequest – Auswertung*

**Für die Administration**
- Katalog und Formulare (JSON-Definition mit **Live-Vorschau**, bedingten Feldern `when` inkl. `anyOf`/`allOf`, bedingten Pflichtfeldern `requiredIfAny`, Mindestens-eins-Regel `requireOneOf`, Vorbelegung `prefill` (E-Mail, Name, Personalnummer), serverseitiger Validierung inkl. ReDoS-Schutz), Kategorien
- **Bereiche je Rolle**: Buchungen, Links, Statistik, Hilfe-Assistent und Feedback je Rolle ein- und ausschalten, Menüpunkte der Seitenleiste je Rolle ausblenden, Höchstzahl offener Buchungen je Person festlegen; Zusatzrollen **Fahrzeug-, Raum- und Terminverwalter**
- Status und Workflow-Matrix je Rolle, SLA-Zeiten, Standardlösungen
- **Benutzer & Rollen**: Konten suchen, Rollen **Mitarbeitende / UHD / Admin** vergeben, sperren/entsperren – mit Begründung im Audit-Log, sofortigem Sitzungsende bei Rechteentzug und Schutz vor Selbst- bzw. Letzt-Admin-Herabstufung
- **Statistik komplett** inkl. Top-Katalogeinträge, Abschlüsse, Benutzer-/Rollenentwicklung, verweigerte Zugriffe und Audit-Aktionen (nur aggregiert, keine Auswertung einzelner Bearbeitender)
- **TLS-Zertifikat austauschen**: `.p12`/`.pfx` hochladen, Prüfung (Passwort, Schlüsselpaar, Hostname, Laufzeit, Schlüsselstärke nach TR-02102, EKU, Kette), Aktivierung ohne Unterbrechung mit automatischem Rückfall, Ablauf-Ampel, Audit; optional rollt die Admin-Werkbank das Zertifikat selbst aus
- **Zwei-Faktor-Pflicht** (TOTP mit KeePass/KeePassXC oder Aegis) für UHD und Admins, erzwungen in Keycloak – auch nach Rollenwechsel; Konten ohne zweiten Faktor zeigt das Portal Admins als Warnung (Startseite, *Benutzer & Rollen*) mit **„2FA anfordern“**
- **Pilotbetrieb**: Zugangssperre für Mitarbeitende mit Ausnahme für eine Pilotgruppe, Feedback-Auswertung; **Wartung planen** mit Banner und automatischer Sperre; **Hinweisbanner**
- **Servicezeiten** je Wochentag mit mehreren Zeitfenstern, Feier- und Schließtage, SLA-Fristen
- **Go-live-Checkliste**, **Sicherheits-Audit** (Portal live und stündlicher Server-Bericht, mit Anzeige der Heap-Härtung je Dienst), Inaktive Konten (Sperre 90, Löschung 180 Tage)
- Audit-Log mit Filter und Integritätsprüfung (Hash-Kette), Systemsicht
- **DSGVO-Auskunft** (Art. 15): alle Daten zu einer Person als Datei – lesbar (HTML) oder JSON, mit Vorgangsnummer im Audit-Log
- **Test-Tickets** für Vorführung und Pilot: `scripts/load-test-tickets.sh` legt Tickets in allen Status an und entfernt sie wieder

## Architektur

<p align="center"><img src="docs/src/img/architektur.svg" alt="Architektur" width="760"></p>

| Dienst | Technologie | Aufgabe |
|---|---|---|
| `proxy` | nginx-unprivileged | TLS (BSI TR-02102-2), Security-Header/CSP, Rate Limiting, Admin-Konsole optional auf ein Admin-Netz beschränkbar |
| `frontend` | React 18, TypeScript, Vite | Single-Page-App im Stil Standard (hell/dunkel), keycloak-js (PKCE S256) |
| `backend` | Node.js 22, Fastify 5, Zod, distroless | REST-API, JWT-Prüfung via JWKS, RBAC je Endpunkt, Audit-Log |
| `migrate` | wie Backend (einmaliger Job) | Schema-Migrationen mit Prüfsummen als separate DB-Rolle |
| `db` | PostgreSQL 17 | Portal-Daten, getrennte Rollen `portal_migrator` / `portal_app` |
| `keycloak` + `keycloak-db` | Keycloak 26, PostgreSQL 17 | Identity Provider, Realm `itportal`. Entfällt mit zentralem Keycloak (`KEYCLOAK_ORIGIN`, Zusatzdatei `docker-compose.keycloak-zentral.yml`): dann meldet das Portal über den Keycloak-Cluster an, den auch Werkbank und vCenter-Bastion nutzen |
| `grafana` | Grafana OSS 13 | Dashboards unter `/grafana/`, Anmeldung über Keycloak nur für UHD/Admin, liest nur anonymisierte Sichten (Rolle `portal_grafana`) |

Alle Container laufen **non-root**, mit **read-only Root-Dateisystem**, `cap_drop: ALL`, `no-new-privileges`, Ressourcenlimits und Healthchecks. Nur der Proxy hängt an einem Netz mit Außenverbindung; alle anderen Netze sind `internal`.

## Schnellstart

### Ausprobieren (Windows + Fedora-WSL)

```bash
# an GitHub angemeldet (gh auth login) oder mit Deploy-Key, das Repository ist privat
gh repo clone rainysanityy/servicerequest && cd servicerequest
./scripts/wsl-demo-install.sh          # danach im Windows-Browser: https://localhost
```

Mit Demo-Benutzern (ohne 2FA) und ca. 12 Monaten fiktiver Tickets. Optional vorher härten wie einen echten Server –
`sudo ADMIN_USERS="$USER" fedora-hardening/scripts/harden.sh`, dann `wsl --shutdown` und Skript erneut starten; das Portal läuft
danach rootless unter dem Dienstkonto `srp`. SELinux und auditd fehlen im WSL-Kernel und erscheinen in `verify.sh` als *N/A*.

### Produktivbetrieb (AlmaLinux 10, rootless Podman)

> Voraussetzungen: Server mit 4 vCPU, 8 GB RAM, 40 GB System- und 100 GB Datenplatte, AlmaLinux 10 (Fedora Server ≥ 41 übergangsweise), Admin-Konto mit SSH-Schlüssel, DNS-Name, TLS-Zertifikat der eigenen PKI,
> `age`-Schlüsselpaar für Backups (entfällt, wenn die Virtualisierung die VM sichert). Vollständige Abnahme: [docs/GO-LIVE.md](docs/GO-LIVE.md).
> Der Server holt das Repository mit einem nur lesenden **Deploy-Key**: `github-zugang.sh` vorher vom eigenen PC auf den
> Server kopieren, Anleitung in [fedora-hardening/GITHUB-ZUGANG.md](fedora-hardening/GITHUB-ZUGANG.md).

```bash
sudo dnf -y install git nmap-ncat
chmod +x ~/github-zugang.sh && ~/github-zugang.sh klonen rainysanityy/servicerequest ~/servicerequest && cd ~/servicerequest

# 1. Server härten (einmalig, als root), Neustart, Nachweis
sudo ADMIN_USERS="max.admin" fedora-hardening/scripts/harden.sh   # optional ADMIN_CIDR=10.10.0.0/24: SSH nur aus diesem Netz

# 2. Projekt für das Dienstkonto bereitstellen (als Git-Klon, damit update.sh neue Stände holen kann), dann Neustart und
#    Nachweis. Vor dem Neustart, damit auditd die Ordner mit Zertifikaten und Geheimnissen gleich überwacht
sudo install -m 0755 ~/github-zugang.sh /usr/local/bin/github-zugang.sh
(cd / && sudo -u srp /usr/local/bin/github-zugang.sh klonen rainysanityy/servicerequest /srv/srp/app)
sudo -u srp install -d -m 0700 /srv/srp/app/secrets
sudo systemctl reboot
sudo ~/servicerequest/fedora-hardening/scripts/verify.sh

# 3. Geführte Einrichtung: .env, Zertifikat, Start, 2FA-Pflicht, erster Admin, Prüfungen
#    (srp-ctl = Befehle als Dienstkonto srp in /srv/srp/app; Container laufen als systemd-Dienste srp-<dienst>)
sudo srp-ctl ./scripts/prod-setup.sh
```

`prod-setup.sh` fragt Hostname, E-Mail-Domains, die Adresse des zentralen Keycloak (`-` = eigener Keycloak im Portal), Erreichbarkeit der Keycloak-Admin-Konsole (`all` oder ein Admin-Netz), Backup-Schlüssel, Zertifikat und das erste Admin-Konto ab
(alles auch per Umgebungsvariablen mit `NONINTERACTIVE=1`), entfernt Demo-Inhalte, prüft die Konfiguration mit
`prod-preflight.sh`, startet die Dienste, richtet die **Zwei-Faktor-Pflicht für UHD, Portal-Admins und Keycloak-Admins** ein und führt den Smoke-Test aus.

| Skript | Zweck |
|---|---|
| `scripts/prod-setup.sh` | geführte Produktiv-Einrichtung (wiederholbar) |
| `scripts/prod-preflight.sh` | Go-Live-Prüfung: Platzhalter, Zertifikat, Demo-Reste, SELinux, Rootless, Backup, Issuer |
| `scripts/keycloak-setup.sh` | Keycloak: 2FA-Pflicht für Rolle `first-level` (UHD + Admin), Personalnummer als Anmeldename, erstes Portal-Admin-Konto |
| `scripts/update.sh` | Update auf neue Version: Prüfung, Backup, Übernahme, Build, Neustart, Smoke-Test |
| `scripts/smoke-test.sh` | Funktions- und Sicherheitsprüfung nach Deployment/Update |

Der komplette Ablauf – `prod-setup.sh` mit Test-PKI, Go-Live-Prüfung, Sperre der Admin-Konsole, Zertifikatstausch
inkl. fehlerhaftem Zertifikat, Backup, Restore und `update.sh` – läuft in der CI bei jeder Änderung (Job *E2E*).

## Rollen

| Realm-Rolle | Keycloak-Gruppe | Berechtigungen |
|---|---|---|
| `user` | `/Mitarbeitende` | Katalog, Anfragen stellen, eigene Tickets einsehen/kommentieren, erneut öffnen, zurückziehen, bewerten |
| `first-level` | `/IT-UHD` | zusätzlich Support-Queue, Zuweisung, Priorität, Status, Rückfragen, interne Notizen, Standardlösungen, Ticket im Auftrag, Abteilungsleitungen freischalten, Passwort und zweiten Faktor zurücksetzen (nur Konten ohne erweiterte Rechte), Termine beim UHD, Grafana (lesen) |
| `admin` | `/IT-Portal-Admins` | zusätzlich Katalog/Formulare, Workflow, SLA, Standardlösungen, Benutzer & Rollen, Bereiche je Rolle, Pilot & Feedback, Zugangssperre, Audit-Log, Sicherheit, Zertifikat, Grafana (bearbeiten) |

**Fahrzeugverwalter, Raumverwalter und Terminverwalter** sind Zusatzrollen im Portal (Tabelle `module_managers`), unabhängig von der Realm-Rolle. Sie geben nur Rechte im jeweiligen Buchungsbereich, Raumverwalter nur für ihre zugewiesenen Räume. Die Administration vergibt sie unter *Admin → Benutzer & Rollen*.

**Abteilungsleitung** ist keine Keycloak-Rolle, sondern eine Freischaltung im Portal: Die Person beantragt sie unter *Freigaben*, UHD oder Administration prüfen und schalten frei (Tabelle `approver_verifications`). Erst dann kann sie Freigaben entscheiden und Vertretungen eintragen.

Neue Konten aus der Selbstregistrierung landen automatisch in `/Mitarbeitende`; UHD- und Admin-Rollen vergibt die Administration im Portal unter *Admin → Benutzer & Rollen* (über den Keycloak-Service-Account `portal-admin-api`). Rollen werden **serverseitig an jedem Endpunkt** geprüft; Objektzugriffe zusätzlich auf Eigentümerschaft (fremde Tickets → 404). Die Oberfläche blendet nur aus.

## Sicherheit

| Bereich | Maßnahmen |
|---|---|
| Identität | OIDC Authorization Code + PKCE, Tokens nur im Speicher, Access Token 5 min, Refresh-Token-Rotation, Brute-Force-Schutz, Zwei-Faktor-Pflicht für UHD und Administration |
| API | Prüfung von Signatur, `iss`, `aud`, `azp`, `exp`; Zod-Schemas (strict) für alle Eingaben; parametrisierte SQL; Origin-Prüfung; Rate Limiting (strenger bei Anmeldung und Registrierung); optimistische Sperren |
| Web | CSP ohne `unsafe-inline`, HSTS, X-Frame-Options, Permissions-Policy, keine externen Ressourcen |
| Daten | TLS 1.2/1.3, LUKS2 für `/srv`, age-verschlüsselte Backups, DB-Rollen nach Least Privilege |
| Nachvollziehbarkeit | Append-only Audit-Log (Trigger + Rechte) mit SHA-256-Hash-Kette, Request-ID End-to-End, auditd, journald mit FSS |
| Plattform | SELinux enforcing, firewalld Default DROP, SSH nach TR-02102-4, sysctl-Härtung, AIDE, automatische Sicherheitsupdates, rootless Podman, Heap-Härtung (GrapheneOS hardened_malloc), Anwendungskontrolle (fapolicyd), Köderdatei mit Alarm, zentraler Log-Server per TLS (optional) |
| Datenschutz | Anonymisierung abgeschlossener Tickets (3 Jahre), Löschung Audit-Log (1 Jahr) und IP-Adressen (90 Tage), Pseudonymisierung inaktiver Profile; Grafana und XML-Export nur mit anonymisierten Merkmalen; keine Auswertung je bearbeitender Person |
| Freigaben | nur durch freigeschaltete Abteilungsleitungen, keine Freigabe eigener Anträge, Vier-Augen-Regel beim UHD |

Schwachstellen bitte vertraulich melden – siehe [SECURITY.md](SECURITY.md).

## Dokumentation

| Dokument | Zielgruppe |
|---|---|
| [Benutzerhandbuch](docs/pdf/Benutzerhandbuch.pdf) | Mitarbeitende und Abteilungsleitungen: Login, Anfragen, Tickets, Freigaben, Links, Fahrzeug-, Raum- und Terminbuchung, Statistik |
| [Support- & Admin-Handbuch](docs/pdf/Support-und-Admin-Handbuch.pdf) | UHD, Verwalterinnen und Verwalter der Buchungen, Administration: Tickets, Konten, Buchungen verwalten, Statistik, Admin-Bereich |
| [Informationssicherheitskonzept](docs/pdf/Infosicherheitskonzept.pdf) | ISB, IT-Leitung, Revision (Schutzbedarf, Risiken, BSI/NIST-Mapping, Incident-Handling) |
| [Datenschutzkonzept](docs/pdf/Datenschutzkonzept.pdf) | DSB, Personalvertretung (Zwecke, Rechtsgrundlagen, Fristen, TOM, Betroffenenrechte, Vorlage der Datenschutzerklärung) |
| [Betriebskonzept](docs/pdf/Betriebskonzept.pdf) | IT-Betrieb (Inbetriebnahme, Monitoring, Backup/Restore, Updates, Eskalation) |
| [Installationsanleitung](docs/pdf/Installationsanleitung.pdf) | Schritt-für-Schritt-Installation auf AlmaLinux 10 |
| [Server-Härtung](fedora-hardening/README.md) | IT-Betrieb |
| [Go-Live-Checkliste](docs/GO-LIVE.md) | Verfahrensverantwortliche, IT-Betrieb |

Die PDFs werden aus den Markdown-Quellen in [`docs/src/`](docs/src/) erzeugt: `./docs/build-docs.sh` (benötigt pandoc, Python mit `playwright`, `pypdf`, `pdfplumber`, `pillow` und Chromium/Chrome; Bilder werden für das PDF verkleinert, die Originale bleiben unverändert).

## Repository-Struktur

```
.
├── backend/              Fastify-API (TypeScript), Tests (vitest)
│   └── migrations/       SQL-Schema & Stammdaten
├── frontend/             React-SPA, Stil in src/theme/ (prism.css = Standard), Tests in test/ (vitest)
├── db/init/              PostgreSQL-Rollen (Migrator / App)
├── keycloak/             Image, Realm-Import, Login-Theme (Standard), Demo-Benutzer
├── grafana/              Provisionierung (Datenquelle, Dashboards), Abfrageprüfung
├── proxy/                nginx-Konfiguration, Templates, Security-Header
├── scripts/              Secrets, Zertifikat, Backup/Restore, Smoke-Test
├── fedora-hardening/     Server-Härtung (AlmaLinux 10): Bash-Skripte, Ansible-Playbook, Konfigurationsdateien
├── hardened-malloc/      gehärteter Speicher-Allocator für die Container
├── security-report/      Ablage für den Bericht der Server-Prüfung (Entwicklung)
├── docs/                 Markdown-Quellen, Grafiken, PDFs, Screenshots, Build-Skript
├── .github/              CI- und Screenshot-Workflow, Dependabot
├── docker-compose.yml
└── .env.example
```

## Entwicklung

```bash
# Backend
cd backend && npm install
npm test                 # Unit-Tests (Token-Prüfung, Formularvalidierung, Workflow, Bereinigung)
npm run typecheck
npm run dev              # benötigt Umgebungsvariablen, siehe src/config.ts

# Frontend
cd frontend && npm install
npm run dev              # Vite-Dev-Server, Proxy auf https://localhost:8443 (laufender Stack)
npm test                 # Komponententests (Katalog, Antragsformular, Freigaben) – jsdom, API und Keycloak simuliert
npm run build
```

Die CI ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)) führt bei jedem Push aus: Typecheck, Tests und Build für Backend und Frontend, Migrationen gegen PostgreSQL 17 inkl. Rechteprüfung der App-Rolle, einen Integrationstest gegen einen echten Keycloak (Realm-Import, Registrierung mit PKCE, Admin-API des Backends, kein Zugriff auf den Master-Realm), Validierung der Compose-Datei und Skripte, Container-Builds und einen Trivy-Scan. Dependabot hält npm-Pakete, Basis-Images und Actions aktuell.

## Betrieb

| Aufgabe | Befehl |
|---|---|
| Status | `sudo srp-ctl status` |
| Logs | `sudo srp-ctl logs -f backend proxy` |
| Update | `sudo srp-ctl ./scripts/update.sh origin/main` (Backup, Build, Neustart, Smoke-Test; Migrationen laufen automatisch) |
| Grafana-Logs | `sudo srp-ctl logs -f grafana` |
| Zertifikat erneuern | *Admin → Zertifikat* → `.p12` hochladen |
| Backup | `sudo srp-ctl ./scripts/backup.sh` (täglich per `srp-backup.timer`) |
| Restore | `sudo srp-ctl ./scripts/restore.sh /srv/backup/srp/<zeitstempel> <age-identity-datei>` |
| Härtungsnachweis | `sudo fedora-hardening/scripts/verify.sh` |
| Go-Live-/Konfigurationsprüfung | `sudo srp-ctl ./scripts/prod-preflight.sh` |

Details im [Betriebskonzept](docs/pdf/Betriebskonzept.pdf). Änderungen: [CHANGELOG.md](CHANGELOG.md).

## Lizenz

Noch keine Lizenz festgelegt – ohne Lizenzdatei gelten alle Rechte als vorbehalten.
