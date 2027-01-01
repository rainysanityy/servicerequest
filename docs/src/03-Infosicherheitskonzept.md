---
title: "Informationssicherheitskonzept"
subtitle: "IT-Service-Request-Portal – Schutzbedarf, Risiken, Maßnahmen (BSI IT-Grundschutz / NIST)"
version: "1.22"
date: "Januar 2027"
classification: "Vertraulich – nur für den internen Gebrauch"
audience: "ISB, IT-Leitung, Betrieb, Entwicklung, Revision"
---

# Einleitung

## Zweck

Dieses Informationssicherheitskonzept (ISK) beschreibt die Sicherheitsarchitektur des IT-Service-Request-Portals (nachfolgend *Portal*), stellt den Schutzbedarf fest, analysiert Gefährdungen und Risiken und dokumentiert die umgesetzten technischen und organisatorischen Maßnahmen (TOM). Es dient als Grundlage für Freigabe, Betrieb und Revision.

Methodisch orientiert sich das Konzept an der **BSI-Standard-200-2-Vorgehensweise (Standard-Absicherung)** mit ergänzender Risikoanalyse nach **BSI-Standard 200-3**. Die Maßnahmen werden zusätzlich den Kontrollen aus **NIST SP 800-53 Rev. 5** und den Funktionen des **NIST Cybersecurity Framework (CSF) 2.0** zugeordnet. Architekturleitbild sind die **Zero-Trust-Prinzipien** nach NIST SP 800-207.

## Geltungsbereich

| Im Geltungsbereich | Nicht im Geltungsbereich |
|---|---|
| Portal-Anwendung (Frontend, Backend-API), Datenbank, Reverse Proxy | Endgeräte der Nutzenden (eigenes Client-Konzept) |
| Keycloak-Instanz für den Realm `itportal` inkl. Datenbank, sofern das Portal einen eigenen Keycloak betreibt | Zentraler Keycloak-Cluster (eigener Server-Verbund, eigenes Repository `keycloak`), sofern das Portal darüber anmeldet; zentrales Verzeichnis der Organisation (AD/LDAP), falls angebunden |
| AlmaLinux-10-Server (Host), Container-Laufzeit (rootless Podman, Quadlet) | Netzinfrastruktur außerhalb des Servers (Router, Core-Firewall) |
| Backups, Protokollierung, Betriebsprozesse des Portals | Nachgelagerte Fachsysteme (Inventar, Lizenz, IAM-Provisionierung) |

## Verantwortlichkeiten

| Rolle | Verantwortung |
|---|---|
| Informationssicherheitsbeauftragte/r (ISB) | Freigabe und Fortschreibung dieses Konzepts, Risikoakzeptanz, Sicherheitsvorfälle |
| Anwendungsverantwortliche/r (Service Owner) | Fachliche Verantwortung, Rollenkonzept, Rezertifizierung |
| IT-Betrieb | Server, Container, Backup, Patchmanagement, Monitoring |
| Entwicklung | Sichere Entwicklung, Abhängigkeits- und Schwachstellenmanagement |
| IAM-Team | Keycloak, Gruppen-/Rollenvergabe, MFA |
| Datenschutzbeauftragte/r (DSB) | Datenschutzkonzept, Beratung, Kontrolle |

# Strukturanalyse

## Systemarchitektur

![Architektur und Netzsegmentierung](img/architektur.svg)

Für die Anmeldung gibt es zwei Betriebsarten. Empfohlen und für neue Umgebungen vorgesehen ist der **zentrale Keycloak**: ein eigener Server-Verbund, den Portal, Admin-Werkbank und vCenter-Bastion gemeinsam nutzen (Einstellung `KEYCLOAK_ORIGIN`). Ohne diese Einstellung bringt das Portal einen **eigenen Keycloak** samt Datenbank mit.

Mit eigenem Keycloak besteht das Portal aus acht Containern (darunter der einmalige Migrationsjob `migrate` und Grafana für Kennzahlen), die rootless unter dem Dienstkonto `srp` auf einem gehärteten AlmaLinux-10-Server laufen; mit zentralem Keycloak sind es sechs, weil `keycloak` und `keycloak-db` entfallen. Nur der Reverse Proxy ist von außen erreichbar; alle übrigen Dienste befinden sich in internen Podman-Netzen ohne Außenverbindung (`internal: true`). Davon gibt es zwei Ausnahmen, beide nur ausgehend und ohne veröffentlichte Ports:

* **Zentraler Keycloak:** Backend und Grafana erhalten das Netz `keycloak-egress`, um Schlüssel, Tokens und (nur das Backend) die Admin-Schnittstelle abzurufen.
* **Kopplung mit der Admin-Werkbank** (Standard: aus): Das Backend erhält das Netz `werkbank-egress`.

## Zielobjekte

| ID | Zielobjekt | Beschreibung |
|---|---|---|
| A1 | Geschäftsprozess *IT-Anfragemanagement* | Beantragung, Freigabe, Bearbeitung von IT-Leistungen |
| A2 | Informationen | Ticketinhalte, Formularangaben (inkl. Kostenstellen, Berechtigungsanträge), Nachrichten, Buchungen (Fahraufträge, Räume, Termine), Benutzerprofile, Audit-Log |
| S1 | Frontend (SPA) | React-Anwendung, ausgeliefert durch nginx (UID 101) |
| S2 | Backend-API | Node.js/Fastify, distroless, UID 65532 |
| S3 | Portal-Datenbank | PostgreSQL 17, getrennte Rollen `portal_migrator` / `portal_app` |
| S4 | Identity Provider | Keycloak 26 (OIDC): zentraler Keycloak-Cluster auf eigenen Servern oder eigener Keycloak im Portal mit eigener PostgreSQL-Instanz |
| S5 | Reverse Proxy | nginx-unprivileged, TLS-Terminierung, Security-Header |
| S6 | Grafana | Grafana OSS 13 (UID 472) unter `/grafana/`, Anmeldung über Keycloak (Client `grafana`), liest nur anonymisierte Sichten mit eigener DB-Rolle `portal_grafana` |
| H1 | Server | AlmaLinux 10, SELinux enforcing, firewalld, auditd |
| N1 | Netzsegmente | `edge`, `app`, `data` (Podman); `iam-data` nur mit eigenem, `keycloak-egress` nur mit zentralem Keycloak; `werkbank-egress` bei eingeschalteter Kopplung; dazu das Server-LAN |
| B1 | Datensicherung | age-verschlüsselte Dumps, Offline-Schlüssel |

## Kommunikationsbeziehungen

| Von | Nach | Protokoll | Schutz |
|---|---|---|---|
| Browser | Proxy | HTTPS 443 | TLS 1.2/1.3 (BSI TR-02102-2), HSTS |
| Browser | Zentraler Keycloak | HTTPS 443 | OIDC Authorization Code mit PKCE. Der Proxy leitet `/auth/` des Portals dorthin um; die CSP der Oberfläche erlaubt nur diese eine fremde Adresse |
| Proxy | Frontend / Backend / eigener Keycloak | HTTP (internes Netz `app`) | Netzsegmentierung, kein Außenzugriff |
| Backend | Eigener Keycloak (JWKS, Admin-Schnittstelle) | HTTP intern | feste URL, Dienst-Client `portal-admin-api` nur für den Realm `itportal` |
| Backend | Zentraler Keycloak (JWKS, Admin-Schnittstelle) | HTTPS 443 (Netz `keycloak-egress`) | feste URL aus `.env`, Prüfung gegen die hinterlegte CA (`secrets/keycloak-zentral/ca.pem`), Dienst-Client `portal-admin-api`; der Keycloak lässt die Admin-Schnittstelle nur aus `KC_ADMIN_CIDR` zu |
| Backend / Migrator | Portal-DB | PostgreSQL (Netz `data`) | SCRAM-SHA-256, Least-Privilege-Rollen |
| Eigener Keycloak | Keycloak-DB | PostgreSQL (Netz `iam-data`) | SCRAM-SHA-256, separates Netz |
| Proxy | Grafana | HTTP (Netz `app`), Pfad `/grafana/` | Netzsegmentierung; Grafana ohne eigene Anmeldemaske |
| Grafana | Keycloak | OIDC (Token intern, beim zentralen Keycloak HTTPS mit CA-Prüfung) | Authorization Code + PKCE, Client-Secret, eigener Anmelde-Flow `grafana-zugang` |
| Grafana | Portal-DB | PostgreSQL (Netz `data`) | Rolle `portal_grafana`, nur `SELECT` auf drei anonymisierte Sichten |
| Backend | Admin-Werkbank (nur bei eingeschalteter Kopplung) | HTTPS, `/api/integration/*` | feste Basis-URL aus `.env`, Prüfung gegen die interne CA, Client-Credentials (`servicerequest-werkbank`), Client-Secret als Datei; die Werkbank lässt nur das Dienstkonto des Portals und nur die IP des Portal-Servers zu |
| Admin-Werkbank | Backend über den Proxy (nur bei eingeschaltetem Empfang) | HTTPS, `POST /api/integration/werkbank/tls` | Keycloak-Token des Clients `werkbank-admin-api` (Signatur, Issuer, `azp`), optional nur von `WERKBANK_PUSH_ALLOW_CIDR`, höchstens 160 KB, 10 Anfragen/min; ohne Einstellung 404 |
| Server | Zentraler Log-Server (sofern eingerichtet) | Syslog über TLS, Port 6514 | gegenseitige Zertifikatsprüfung, eigene Log-CA, Puffer bis 1 GB bei Ausfall |
| Admin-Arbeitsplatz | Server | SSH 22 | Public Key, TR-02102-4, Rate-Limit; optional nur Admin-Netz (`ADMIN_CIDR`) |

# Schutzbedarfsfeststellung

Schutzbedarfskategorien nach BSI 200-2: **normal**, **hoch**, **sehr hoch**.

| Zielobjekt | Vertraulichkeit | Integrität | Verfügbarkeit | Begründung |
|---|---|---|---|---|
| A1 Anfrageprozess | normal | hoch | normal | Fehlerhafte Freigaben/Berechtigungen führen zu Rechteausweitung; Ausfall von 1 Arbeitstag tolerierbar (Telefon-Fallback) |
| A2 Ticketinhalte | hoch | hoch | normal | Personenbezogene Daten, Kostenstellen, Hinweise auf Systeme/Berechtigungen; Manipulation von Berechtigungsanträgen kritisch |
| A2 Audit-Log | hoch | **sehr hoch** | normal | Beweiswert, Revisionssicherheit, Nachweis von Freigaben |
| S4 Keycloak | hoch | **sehr hoch** | hoch | Kompromittierung erlaubt Identitätsübernahme für alle Rollen |
| S2/S3 Backend & DB | hoch | hoch | normal | Vererbung von A2 (Maximumprinzip) |
| S5 Proxy | normal | hoch | normal | Vertrauensanker TLS, Header-Policies |
| S6 Grafana | normal | normal | normal | Nur aggregierte bzw. anonymisierte Merkmale ohne Namen und Texte; Ausfall beeinträchtigt nur die Auswertung |
| H1 Server | hoch | hoch | normal | Kumulationseffekt aller Dienste |
| B1 Backups | hoch | hoch | normal | Enthalten vollständige Datenbestände |

**Ergebnis:** Für Integrität von Keycloak und Audit-Log besteht **sehr hoher** Schutzbedarf; daher wird ergänzend eine Risikoanalyse durchgeführt (*Gefährdungs- und Risikoanalyse*). Für die übrigen Objekte genügt die Standard-Absicherung, die durch die *Technischen Maßnahmen* übererfüllt wird.

# Modellierung nach IT-Grundschutz

| Baustein | Zielobjekte | Umsetzung (Kurz) |
|---|---|---|
| ISMS.1 Sicherheitsmanagement | Gesamt | Dieses ISK, Rollen, jährliche Überprüfung |
| ORP.4 Identitäts- und Berechtigungsmanagement | S4, A1 | Keycloak-Gruppen → Rollen, MFA, Rezertifizierung, befristete Berechtigungen |
| CON.1 Kryptokonzept | Gesamt | TLS gem. TR-02102-2, SSH gem. TR-02102-4, Crypto-Policy, age für Backups |
| CON.2 Datenschutz | A2 | Datenschutzkonzept, Lösch-/Anonymisierungsroutinen |
| CON.3 Datensicherungskonzept | B1 | Tägliche verschlüsselte Backups, Restore-Tests |
| CON.8 Software-Entwicklung | S1, S2 | Typisierte Sprache, Validierung, Tests, Abhängigkeitsprüfung |
| OPS.1.1.3 Patch- und Änderungsmanagement | H1, S* | dnf-automatic, Image-Rebuilds, Change-Prozess |
| OPS.1.1.5 Protokollierung | Gesamt | auditd, journald (FSS), Audit-Log mit Hash-Kette, strukturierte JSON-Logs |
| APP.3.1 Webanwendungen und Webservices | S1, S2 | AuthN/AuthZ serverseitig, Input-Validierung, Security-Header |
| APP.3.2 Webserver | S5 | nginx gehärtet, TLS, Rate Limits |
| APP.4.3 Relationale Datenbanken | S3 | Rollen-Trennung, SCRAM, keine Superuser-Nutzung durch App |
| SYS.1.1 Allgemeiner Server / SYS.1.3 Server unter Linux | H1 | Härtungsskripte, SELinux, Minimalinstallation |
| SYS.1.6 Containerisierung | S1–S6 | rootless, non-root, read-only, cap_drop, Netztrennung, Secrets |
| NET.3.2 Firewall | H1, N1 | firewalld Default DROP, Port-Forwarding, SSH-Rate-Limit bzw. Admin-Netz |
| DER.1 Detektion von sicherheitsrelevanten Ereignissen | Gesamt | Log-Weiterleitung an SIEM, Alarmierung |
| DER.2.1 Behandlung von Sicherheitsvorfällen | Gesamt | Playbooks (*Notfall- und Incident-Handling*) |
| DER.4 Notfallmanagement | Gesamt | Wiederanlauf, Restore, Eskalation (siehe Betriebskonzept) |

# Gefährdungs- und Risikoanalyse

Bewertung nach BSI 200-3: Eintrittshäufigkeit (selten / mittel / häufig / sehr häufig) × Schadenshöhe (vernachlässigbar / begrenzt / beträchtlich / existenzbedrohend). Angegeben ist das **Restrisiko nach Maßnahmen**.

| Nr. | Gefährdung (elementar) | Szenario | Maßnahmen (Auswahl) | Restrisiko |
|---|---|---|---|---|
| R1 | G 0.36 Identitätsdiebstahl | Phishing von Zugangsdaten eines Support-/Admin-Kontos | MFA (TOTP) Pflicht für Support/Admin, Brute-Force-Schutz, kurze Token-Laufzeit, Anmeldeereignisse | gering |
| R2 | G 0.32 Missbrauch von Berechtigungen | Support genehmigt eigene oder unberechtigte Berechtigungsanträge; jemand gibt sich als Vorgesetzte/r aus und genehmigt Anträge | Freigabe im Portal nur durch **freigeschaltete Abteilungsleitungen** (Prüfung durch UHD/Administration, niemand entscheidet über die eigene Freischaltung außer der Administration, Entzug jederzeit), keine Freigabe eigener Anträge, Hinweis bei frisch angemeldeten Freigabekonten, Befristung, Audit-Log, Rezertifizierung | gering bis mittel (organisatorisch) |
| R3 | G 0.23 Unbefugtes Eindringen | Ausnutzung von Broken Access Control (IDOR) | Rollenprüfung je Endpunkt, Eigentümerprüfung, 404 statt 403, Tests | gering |
| R4 | G 0.28 Software-Schwachstellen | SQL-Injection, XSS, Deserialisierung | Parametrisierte Queries, Zod-Validierung (strict), React-Escaping, CSP ohne `unsafe-inline` | gering |
| R5 | G 0.20 Informationen/Produkte aus unzuverlässiger Quelle | Kompromittierte npm-Abhängigkeit / Container-Image | Lockfiles + `npm ci --ignore-scripts`, `npm audit`, offizielle Basis-Images, distroless, Image-Scan | mittel |
| R6 | G 0.40 Verhinderung von Diensten | Request-Flut, Login-Brute-Force | nginx `limit_req`/`limit_conn` (eigenes, strenges Limit für Anmeldung, zweiten Faktor und Registrierung), API-Rate-Limit, Keycloak Brute-Force-Schutz, Ressourcenlimits; Obergrenze offener Fahrzeug- und Raumbuchungen je Person | gering |
| R7 | G 0.22 / G 0.46 Manipulation / Integritätsverlust | Nachträgliche Änderung von Audit-Einträgen | Append-only (Trigger + fehlende Rechte), Hash-Kette, Integritätsprüfung, Log-Export an SIEM | gering |
| R8 | G 0.15 Abhören | Mitschnitt im Netz | TLS 1.2/1.3, HSTS, interne Netze ohne Außenzugang | gering |
| R9 | G 0.19 Offenlegung schützenswerter Informationen | Tokens/Passwörter in Logs | Log-Redaction (Authorization/Cookie), keine Query-Strings im Proxy-Log, Hinweis „keine Passwörter“ im UI | gering |
| R10 | G 0.30 Unberechtigte Administration | Zugriff auf Keycloak-Admin-Konsole bzw. SSH aus dem gesamten Netz (wenn kein Admin-Netz festgelegt ist) | TOTP-Pflicht für Keycloak-Admins (Realm `master`), personalisierte Admins, Brute-Force-Schutz, SSH nur mit Schlüssel + Rate-Limit + faillock; optional Beschränkung auf `ADMIN_ALLOW_CIDR` / `ADMIN_CIDR`. Zentraler Keycloak: Konsole, Admin-Schnittstelle und Realm `master` nur aus `KC_ADMIN_CIDR` | gering |
| R11 | G 0.45 Datenverlust | Defekt/Fehlbedienung/Ransomware | Tägliche, verschlüsselte Backups, Offline-Schlüssel, Restore-Tests, Rotation | gering |
| R12 | G 0.21 Manipulation von Software | Container-Escape, Rechteausweitung auf dem Host | rootless Podman, non-root, `no-new-privileges`, `cap_drop: ALL`, read-only; Host per SELinux enforcing, SELinux-Trennung je Container | gering |
| R13 | G 0.18 Fehlplanung / fehlende Anpassung | Unsichere Konfigurationsänderung (z. B. Workflow, Formular-Regex) | Meta-Schema-Validierung, ReDoS-Schutz, Audit, Vier-Augen-Prinzip für Admin-Änderungen | gering |
| R14 | G 0.37 Abstreiten von Handlungen | Bearbeiter/in bestreitet Statusänderung | Personenbezogenes Audit-Log mit Request-ID und Zeitstempel, Hash-Kette | gering |
| R15 | G 0.29 Verstoß gegen Gesetze | Zu lange Speicherung personenbezogener Daten | Automatische Anonymisierung/Löschung (siehe Datenschutzkonzept) | gering |
| R16 | G 0.32 Missbrauch von Berechtigungen | Onboarding bzw. Berechtigungsantrag vergibt zu weitreichende Rechte (Schreiben statt Lesen, zu viele Postfächer/Laufwerke) | Rechte je Postfach/Laufwerk einzeln mit Stufe *Lesen*/*Schreiben* (keine Kopie von Referenzrechten), Freigabe durch Vorgesetzte und Ressourcenverantwortliche, Prüfhinweise im Support-Handbuch, Rezertifizierung | gering |
| R17 | G 0.19 Offenlegung schützenswerter Informationen | Private Schlüssel werden für Zertifikatsanträge per Ticket übermittelt | Schlüsselerzeugung auf dem Zielsystem, nur CSR, deutliche Warnhinweise im Formular, Support löscht Schlüssel aus Tickets und meldet Vorfall | gering |
| R18 | G 0.23 Unbefugtes Eindringen | VPN-Zugang für Externe oder administrative Zugänge zu weitreichend | Eigener Katalogeintrag mit Zugangsart, Pflicht-Befristung, Freigabe, nur verwaltete Geräte, MFA | gering |
| R19 | G 0.18 Fehlplanung | VMs in falschem Netzsegment (z. B. DMZ) oder ohne Backup/Monitoring | Pflichtangaben Netzsegment, Verantwortliche/r, Laufzeit; Prüfung durch Betrieb vor Bereitstellung | gering |
| R20 | G 0.36 Identitätsdiebstahl / G 0.30 Unberechtigte Nutzung | Missbrauch der Selbstregistrierung: ohne Mailserver keine E-Mail-Bestätigung – Registrierung mit fremder dienstlicher Adresse oder Massenkonten möglich | Domain-Prüfung im Backend, nur Rolle `user` (kein Zugriff auf fremde Tickets), Rate Limits auf Registrierungsendpunkt, wöchentliche Sichtung neuer Konten, Sperren im Admin-Bereich, Audit; empfohlen mittelfristig: Anbindung an AD/LDAP statt Selbstregistrierung oder Mailserver für Bestätigung | mittel (akzeptiert durch ISB) |
| R21 | G 0.32 Missbrauch von Berechtigungen | Kompromittierung des Service-Accounts `portal-admin-api` (manage-users) | Secret nur im Backend (beim zentralen Keycloak TLS mit CA-Prüfung, Zugriff nur aus `KC_ADMIN_CIDR`), Client-Credentials ohne Browser-Flows, Token 120 s, nur Realm `itportal` (kein Master), Backend nutzt nur Gruppen der drei Portal-Rollen/Sperren, Audit jeder Änderung, Secret-Rotation | gering |
| R22 | G 0.31 Fehlerhafte Administration | Aussperren durch Entzug der letzten Admin-Rechte | Serverseitige Schutzregeln (keine Selbst-Herabstufung, letzter Admin geschützt), Notfall-Admin in Keycloak | gering |
| R23 | G 0.19 Offenlegung schützenswerter Informationen | Privater TLS-Schlüssel über die Upload-Funktion abgegriffen oder fehlerhaftes Zertifikat legt das Portal lahm | Nur Rolle `admin` (MFA-Pflicht), Upload-Endpunkt mit eigenem Rate Limit und Größenlimit, Parser ohne Fremdbibliothek mit Grenzen für Größe/Tiefe/Iterationen, Ablage im Volume `tls` (nur Backend schreibt, nur Proxy liest; Verzeichnis 0750), Passwort wird nicht gespeichert, Prüfung vor Aktivierung, Proxy übernimmt nur nach erfolgreichem `nginx -t`, Rückfall auf Server-Zertifikat, Audit, verschlüsselte Sicherung im Backup | gering |
| R24 | G 0.19 Offenlegung schützenswerter Informationen | Unbefugte sehen Kennzahlen in Grafana oder Grafana liest mehr Daten als nötig | Anmelde-Flow `grafana-zugang` weist Konten ohne Rolle `first-level` schon in Keycloak ab, zusätzlich strikte Rollenzuordnung in Grafana (sonst kein Zugang); eigene Anmeldemaske, anonymer Zugang, Snapshots und öffentliche Dashboards aus; DB-Rolle `portal_grafana` nur lesend auf `stats_tickets`, `stats_backlog_daily`, `stats_feedback` (keine Namen, Titel, Texte); CI prüft Rechte und Anmeldung | gering |
| R25 | G 0.32 Missbrauch von Berechtigungen | Support legt Tickets **im Auftrag** fremder Personen an, um Leistungen für sich zu erschleichen | Nur Rollen `first-level`/`admin`, Freigabepflicht bleibt bestehen, Vermerk „angelegt von …“ im Ticket, Benachrichtigung der betroffenen Person, Audit `ticket.create` mit `onBehalfOf` | gering |
| R26 | G 0.40 Verhinderung von Diensten / G 0.18 Fehlplanung | Fehlbedienung der **Zugangssperre** bzw. des Pilotmodus sperrt Mitarbeitende aus | Rückfrage vor dem Sperren, UHD/Admin arbeiten weiter, sichtbarer Hinweis auf jeder Seite, Freigabe mit einem Klick, Audit `admin.access_lock.*`/`admin.pilot.*` | gering |
| R27 | G 0.20 Informationen aus unzuverlässiger Quelle / G 0.36 Identitätsdiebstahl | Über die Seite **Links** verteilt ein (kompromittiertes) UHD- oder Admin-Konto einen Link auf eine gefälschte Anmeldeseite an alle Mitarbeitenden | Bearbeiten nur für Administration und – abschaltbar unter *Admin → Bereiche je Rolle* – UHD (beide mit MFA-Pflicht); nur `https://`-Adressen ohne Zugangsdaten, kein `javascript:`/`data:`; Links öffnen in neuem Tab mit `noopener noreferrer`; jede Änderung mit Titel und Adresse im Audit-Log (`link.*`); das Portal lädt von den Zielen nichts nach | gering |
| R28 | G 0.19 Offenlegung schützenswerter Informationen | Der Zertifikats-Empfang von der Werkbank (`/api/integration/werkbank/tls`, ohne Portal-Anmeldung erreichbar, Standard: aus) verrät Unangemeldeten Einzelheiten der Konfiguration | Abgelehnte Anfragen erhalten nur eine allgemeine Meldung; erlaubtes Netz, erwarteter Client und Aussteller stehen ausschließlich im Protokoll und im Audit-Log (`admin.tls.push`, *denied*); Rate Limit 10/min | gering |
| R29 | G 0.32 Missbrauch von Berechtigungen / G 0.19 Offenlegung schützenswerter Informationen | Über die Kopplung mit der Admin-Werkbank werden unberechtigt Geräte ausgebucht oder mehr Daten als nötig übertragen | Kopplung standardmäßig aus; Ausbuchen nur für UHD und Administration in offenen Tickets, 30 Anfragen/min, Wiederholungen werden nicht doppelt gebucht; übertragen werden nur Ticketnummer, Person, Artikel bzw. Gerät, Notiz und Anmeldename der ausgebenden Person, keine Ticketinhalte; interne Notiz im Ticket und Audit `ticket.stock_issue`; keine Verbindung der Datenbanken | gering |
| R30 | – | *entfällt* (betraf die zurückgestellte Trennung nach Dienststellen) | – | – |
| R31 | G 0.39 Schadprogramme / G 0.19 Offenlegung schützenswerter Informationen | Über Dateien zu Fahraufträgen gelangt Schadinhalt ins Portal oder Unbefugte sehen Fahrten, Schäden und Raumbuchungen anderer | Nur PDF, JPG, PNG und WebP, am Inhalt erkannt, höchstens 8 MB, 40 Uploads/min; Ablage in der Datenbank statt im Dateisystem, Auslieferung mit festem Typ und `nosniff` nur nach Anmeldung; hochladen kann nur die Fahrzeugverwaltung bzw. die Administration; Mitarbeitende sehen nur eigene Vorgänge, bei anderen nur *frei/belegt*; Verwaltung von Fahrzeugen nur mit der Rolle *Fahrzeugverwalter*, von Räumen nur mit Zuweisung zum einzelnen Raum, sonst die Administration, serverseitig geprüft; beides vergibt nur die Administration, es steht im Portal statt in Keycloak und gibt keinen Zugang zu Tickets, Konten oder Einstellungen; Audit `fleet.*`/`rooms.*`; beide Bereiche einzeln abschaltbar, dann antwortet die API allen mit 404. Eine Virenprüfung findet nicht im Portal statt, sondern durch den Schutz der Endgeräte | gering |
| R32 | G 0.19 Offenlegung schützenswerter Informationen | Aus der Terminbuchung lässt sich ablesen, wer beim UHD wann fehlt oder warum eine Zeit nicht buchbar ist | Mitarbeitende erhalten je Zeit nur *frei* oder *nicht frei*; Antworten und Fehlermeldungen sind für alle Gründe gleich (automatischer Test); die Werkbank liefert nur Tage ohne Art oder Grund, das Portal hält sie nur im Arbeitsspeicher; der UHD sieht die Zahl der Anwesenden, keine Namen. Rest: Ein ganz grauer Tag kann als Abwesenheit gedeutet werden | gering |

**Risikobehandlung:** Die mittleren Restrisiken R2, R5 und R20 werden durch die *Organisatorischen Maßnahmen* weiter gesenkt und vom ISB im Rahmen der Freigabe akzeptiert.

# Technische Maßnahmen

## Identität, Authentisierung und Zugriff (Zero Trust)

| Maßnahme | Umsetzung | NIST 800-53 |
|---|---|---|
| Zentraler IdP | Keycloak-Realm `itportal`; keine lokalen Konten in der Anwendung | IA-2, AC-2 |
| Moderner Flow | OIDC Authorization Code Flow mit **PKCE (S256)**, öffentlicher Client ohne Secret, kein Implicit/Password Grant | IA-2, SC-23 |
| Token-Härtung | Access Token 5 min, SSO-Idle 30 min, max. 10 h, Refresh-Token-Rotation (`revokeRefreshToken`), Tokens nur im Browser-Speicher | AC-12, SC-23 |
| Token-Prüfung | Signatur via JWKS, `iss`, `aud=portal-api`, `azp=portal-frontend`, `exp/iat`, Algorithmus-Allowlist, 30 s Toleranz | IA-2, SC-13 |
| MFA | TOTP verpflichtend für Support/Admin (Browser-Flow `browser-mfa` + Required Action `CONFIGURE_TOTP`), optional für alle. Bei Hochstufung zu UHD/Admin ohne OTP wird die Einrichtung erzwungen und alle Sitzungen beendet; Administratoren sehen Konten ohne zweiten Faktor als Warnung und können die Einrichtung anfordern (Audit `admin.user.require_otp`). Zugelassene Apps: KeePass/KeePassXC (Dienstrechner), Aegis (Diensthandy) | IA-2(1), IA-2(2) |
| Passwortrichtlinie | ≥ 12 Zeichen, Komplexität, Historie 5, nicht Benutzername/E-Mail; Speicherung mit dem Keycloak-Hashverfahren (Argon2 bzw. PBKDF2) und erhöhten Iterationen | IA-5 |
| Brute-Force-Schutz | 5 Fehlversuche → progressive Sperre bis 15 min; zusätzlich nginx-Limit je Adresse für Anmeldung, zweiten Faktor und Registrierung (`login-actions`): 10 Anfragen/min, bis zu 20 am Stück, danach 429. Token-Erneuerung und Seitenaufrufe laufen unter dem allgemeinen Limit | AC-7 |
| RBAC | Realm-Rollen `user`, `first-level`, `admin` über Gruppen; Allowlist im Backend; Prüfung **an jedem Endpunkt** | AC-3, AC-6 |
| Objektberechtigung | Nutzer sehen nur eigene Tickets; fremde IDs liefern 404 | AC-3 |
| Workflow-Durchsetzung | Statusübergänge aus DB-Tabelle je Rolle, serverseitig geprüft, verweigerte Versuche auditiert | AC-3, AU-2 |
| Admin-Pfade | `/auth/admin` und Master-Realm: TOTP-Pflicht für Admins, optional nur aus Admin-Netz | AC-17, IA-2(1), SC-7 |
| TLS-Zertifikatstausch | PKCS#12-Upload in der Admin-Oberfläche: Prüfung (Schlüsselpaar, Hostname, Laufzeit, Schlüsselstärke nach TR-02102, EKU), Aktivierung nur nach Bestätigung, Austausch ohne Unterbrechung mit Rückfallebene, Audit | SC-12, SC-17, CM-3 |
| Selbstregistrierung | Keycloak-Registrierung ohne Mailserver (keine E-Mail-Bestätigung, kein Passwort-Reset per Mail), Standardgruppe `/Mitarbeitende`, Zugriff nur mit Adresse aus `ALLOWED_EMAIL_DOMAINS` (Backend), keine Vergabe privilegierter Rollen, Sichtung neuer Konten | AC-2, IA-8 |
| Statistik | `GET /api/stats` liefert je Rolle nur den zulässigen Umfang (user: allgemein + eigene Tickets; first-level: + Support-Betrieb; admin: + Katalog/Benutzer/Sicherheit); Rate Limit 60/min | AC-3, AC-6 |
| Bereiche je Rolle | Buchungen, Links, Statistik, Hilfe-Assistent und Feedback je Rolle abschaltbar (`portal_settings`); das Backend prüft jede Anfrage und antwortet sonst mit 404, fehlende oder unlesbare Einstellungen gelten als aus; ändern kann es nur die Administration, Audit `admin.module.*` | AC-3, AC-6, CM-7 |
| Abteilungsleitung | Freigaben (auch in Vertretung) und Vertretungsregeln nur für Konten mit Eintrag in `approver_verifications` im Zustand *freigeschaltet*; Antrag durch die Person, Prüfung durch UHD/Administration, Ablehnung mit Begründung, Entzug beendet Vertretungen; Benachrichtigungen an Person und Prüfende; Audit `approver.*` | AC-2, AC-3, AC-5 |
| Grafana | OIDC über eigenen Client `grafana` (PKCE + Secret), Rollen-Claim `portal_roles`: `admin` → Editor, `first-level` → Viewer, sonst Abweisung (strict) – zusätzlich Abweisung im Keycloak-Flow `grafana-zugang`; Grafana-eigene Anmeldung, Registrierung, anonymer Zugang, Snapshots und öffentliche Dashboards deaktiviert | AC-3, AC-6, IA-2 |
| Zurücksetzen von Zugangsdaten | Passwort und zweiten Faktor setzen UHD und Administration zurück, niemand für das eigene Konto. Der UHD darf nur Konten ohne erweiterte Rechte zurücksetzen (Mitarbeitende, auch Fahrzeug-, Raum- und Terminverwalter). Konten der Administration, des UHD, Konten mit Rechten in der Admin-Werkbank (gemeinsamer Realm) und Konten mit direkt zugewiesener Rolle setzt nur die Administration zurück; lässt sich die Zugehörigkeit nicht lesen, weist das Backend den UHD ab. Audit `user.password_reset`, `user.otp_reset`, abgewiesene Versuche `authz.denied` | AC-2, AC-5, AC-6, IA-5 |
| Buchungen | Verwaltung von Fahrzeugen nur mit der Rolle *Fahrzeugverwalter*, von Räumen nur mit Zuweisung zum Raum, von Terminen durch UHD und *Terminverwalter*, sonst die Administration. Mitarbeitende sehen fremde Buchungen nur als *belegt*. Offene Buchungen je Person sind begrenzt: Fahrzeuge und Räume je 3 (einstellbar, 0 = unbegrenzt), Termine 2 (einstellbar von 1 bis 20). Meldungen über Buchungen anderer sehen nur Personen, die den Bereich gerade verwalten | AC-3, AC-6, SC-5 |
| Zugangssperre / Pilot | Sperre für Rolle `user` mit HTTP 423 an jedem Endpunkt, optional Ausnahme für eine Pilotgruppe (Personalnummern in `pilot_users`); Wartungsfenster sperren automatisch | AC-3, CP-2 |
| Rollenverwaltung | Admin-Oberfläche über Service-Account `portal-admin-api` (Client Credentials, Realm-beschränkt); Beenden aller Sitzungen bei Rechteentzug, Sperre und Löschung (ein bereits ausgestelltes Zugriffstoken bleibt bis zum Ablauf gültig, höchstens 5 Minuten – das Backend prüft Tokens ohne Rückfrage bei Keycloak); beim Löschen eines Kontos entfallen zugleich Freischaltung als Abteilungsleitung, Vertretungen und Pilot-Eintrag, die Rollen im Portal-Profil werden geleert; Schutz vor Selbst-/Letzt-Admin-Herabstufung; Begründungspflicht im Audit | AC-2, AC-2(4), AC-6 |

## Anwendungssicherheit (OWASP Top 10)

| Risiko | Maßnahme |
|---|---|
| A01 Broken Access Control | `requireRole` je Route, Verwalterrollen je Bereich serverseitig geprüft, Anfragepfade nur in der Schreibweise der Route (sonst 404), IDOR-Schutz, Workflow-Matrix, 404 statt 403 bei fremden Objekten |
| A02 Cryptographic Failures | TLS-only, HSTS, keine Secrets im Code, Container-Secrets, verschlüsselte Backups |
| A03 Injection | Ausschließlich parametrisierte SQL-Statements; Sortierung über Allowlist; LIKE-Escaping; strikte Zod-Schemas |
| A04 Insecure Design | Least Privilege (DB-Rollen, Container), Defense in Depth, optimistische Sperren gegen Race Conditions |
| A05 Security Misconfiguration | Security-Header, gehärtete Images, Fail-Secure-Konfigurationsprüfung beim Start |
| A06 Vulnerable Components | Lockfiles, `npm audit`, regelmäßige Image-Rebuilds, Basis-Images aus offiziellen Quellen |
| A07 Identification & Auth Failures | Keycloak, MFA, Brute-Force-Schutz, kurze Tokens |
| A08 Software & Data Integrity | Migrationen mit SHA-256-Prüfsummen, `npm ci --ignore-scripts`, Audit-Hash-Kette |
| A09 Logging & Monitoring Failures | Strukturierte Logs, Audit-Log, auditd, SIEM-Weiterleitung |
| A10 SSRF | Keine benutzergesteuerten ausgehenden Requests; JWKS-URL und Werkbank-Adresse fest konfiguriert; interne Netze ohne Internet (Ausnahme: ausgehendes Netz des Backends bei eingeschalteter Werkbank-Kopplung) |

**Weitere Detailmaßnahmen:**

* **Input-Validierung:** Jeder Body, Query- und Pfadparameter wird mit `zod` *strict* validiert (unbekannte Felder → 400). Freitexte werden von Steuer- und Bidi-Zeichen bereinigt; Längen sind begrenzt (Body-Limit 64 KiB; für das Zertifikat 128 KiB beim Upload und 160 KiB beim Empfang von der Werkbank; für Dateien der Fahrzeugverwaltung 12 MB).
* **Dynamische Formulare:** Admin-definierte Formulare werden gegen ein Meta-Schema geprüft; reguläre Ausdrücke mit verschachtelten Quantoren (ReDoS) werden abgelehnt. Nutzereingaben werden serverseitig gegen das Formular validiert (Typ, Pflicht, Länge, Muster, Optionen, Pflichtbestätigungen). Bedingte Felder (`when`) werden serverseitig ausgewertet: Werte inaktiver Felder werden verworfen, Pflichtangaben nur bei erfüllter Bedingung gefordert; Bundles erzwingen mindestens eine Position (`requireOneOf`).
* **XSS:** React escaped alle Ausgaben; kein `dangerouslySetInnerHTML`. CSP: `default-src 'self'; script-src 'self'; style-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'`. Theme-Farben werden per CSSOM gesetzt (CSP-konform).
* **CSRF:** Die API authentisiert ausschließlich über den `Authorization: Bearer`-Header (keine Cookies) – klassisches CSRF ist damit nicht möglich. Zusätzlich prüft das Backend den `Origin`-Header bei schreibenden Methoden.
* **Path Traversal:** Die API liest Dateien nur aus festen Listen – die Dokumentation unter *Admin → Dokumente* über eine feste Kennung (kein Pfad aus der Anfrage), das TLS-Zertifikat aus einem eigenen Volume; statische Dateien liefert nginx aus einem festen Verzeichnis, versteckte Dateien sind gesperrt. Dateien nimmt das Portal an zwei Stellen an: Bilder und PDF der Fahrzeugverwaltung (R31) und das TLS-Zertifikat (.p12) für Admins, mit Prüfung vor der Übernahme; auf demselben Prüfweg nimmt das Portal ein Zertifikat der Admin-Werkbank an, wenn der Empfang eingeschaltet ist; Anhänge an Tickets gibt es bewusst nicht.
* **Fehlerbehandlung:** Einheitliche Fehlerantworten ohne Stacktraces; interne Fehler nur mit Request-ID.
* **Rate Limiting:** nginx je IP (20 req/s API, 50 req/s Seiten und Token-Erneuerung, 10 req/min Anmeldung, zweiter Faktor und Registrierung) und Fastify (300 req/min global, 20 Ticket-Erstellungen/min).

## Transport- und Speicherverschlüsselung

| Bereich | Verfahren |
|---|---|
| Browser ↔ Proxy | TLS 1.2/1.3, nur AEAD-Suiten (AES-GCM), ECDHE mit secp384r1/prime256v1, Session-Tickets aus, HSTS 1 Jahr |
| Administration | SSH gemäß TR-02102-4: ECDH/DH-Gruppen ≥ 3072 bit, AES-GCM/CTR, HMAC-SHA2-ETM, RSA ≥ 3072 bit |
| Systemweit | Crypto-Policy `BSI` (sofern verfügbar) sonst `DEFAULT:NO-SHA1`, ab AlmaLinux 10 `DEFAULT` (dort schon ohne SHA-1-Signaturen) |
| Datenbank-Authentisierung | SCRAM-SHA-256 |
| Zweiter Faktor (TOTP) | RFC 6238, HMAC-SHA-1, 6 Stellen, 30 s – gängige Authenticator-Apps unterstützen nur SHA-1; HMAC-SHA-1 ist (anders als SHA-1-Signaturen) nicht gebrochen |
| Daten at rest | LUKS2-Volume für `/srv` (Container-Volumes, Backups) |
| Backups | `age` (X25519/ChaCha20-Poly1305), privater Schlüssel offline im Tresor |
| Secrets | Container-Secrets (Dateien, 0444 in 0700-Verzeichnis), `.env` 0600, nicht im Repository |
| Journal | Forward Secure Sealing (FSS) |

## Plattform- und Containerhärtung

* **Heap-Härtung mit GrapheneOS hardened_malloc (NIST SI-16):** `sshd`, `chronyd` und `rsyslog` auf dem Host sowie alle Container (Backend, Oberfläche, Proxy, PostgreSQL, beim eigenen Keycloak auch dieser mit seiner Datenbank) laufen mit dem gehärteten Speicher-Allokator von GrapheneOS: Use-after-free, Double-free und Heap-Überläufe brechen den Prozess ab statt ausnutzbar zu sein. Host: je Dienst per systemd-Drop-in (`harden.sh --nur-hardened-malloc`), bewusst nicht global über `/etc/ld.so.preload` (dnf, Anmeldung, auditd, journald und Netz bleiben unberührt). Container: Bibliothek im Image, `LD_PRELOAD`. Quelle fest im Repository (`fedora-hardening/files/hardened_malloc`, Tag und Commit in `HERKUNFT.md`). `verify.sh` weist jeden Dienst und die Container aus (Abschnitt *Speicherhärtung*). Das Portal zeigt den Stand unter *Admin → Sicherheit* in der Karte *Heap-Härtung (GrapheneOS hardened_malloc)*: Das Backend prüft live, ob die Bibliothek im eigenen Prozess geladen ist, die Host-Dienste und die übrigen Container stammen aus dem stündlichen Server-Bericht. Fehlt die Bibliothek, erscheint eine Abweichung, auch in der Go-live-Checkliste. Die Admin-Werkbank zeigt den Stand je Server (*Sicherheit → Server-Härtung*, Spalte *Heap-Härtung*). Abschalten nur begründet: `HARDENED_MALLOC=no`.
* **AlmaLinux 10:** Minimalinstallation, SELinux *enforcing*, firewalld Default DROP, sysctl-Härtung, Modul-Blacklist, `/tmp` und `/dev/shm` mit `noexec,nosuid,nodev`, Coredumps aus, AIDE, chrony, automatische Sicherheitsupdates, Root-Login gesperrt – automatisiert durch `fedora-hardening/` (Ansible/Bash) inkl. Prüfskript `verify.sh`.
* **Container:** Podman **rootless** (kein Daemon, jeder Container ein systemd-Dienst des Kontos `srp`, SELinux-Trennung je Container), alle Prozesse non-root, `read_only` Root-FS mit tmpfs, `cap_drop: ALL`, `no-new-privileges`, PID-/CPU-/Speicherlimits, Healthchecks, Multi-Stage-Builds, distroless Runtime für das Backend (keine Shell).
* **Netze:** Nur `edge` nimmt Verbindungen von außen an; `app`, `data`, `iam-data` sind `internal`. `keycloak-egress` und `werkbank-egress` erlauben nur ausgehende Verbindungen und veröffentlichen keine Ports. Datenbanken sind nicht vom Proxy erreichbar.
* **Datenbank:** App-Rolle ohne DDL, Audit-Log ohne UPDATE/DELETE; `statement_timeout` 15 s; Löschfunktion als `SECURITY DEFINER` mit Mindestfristen.
* **Anwendungskontrolle, Honeypot, Geheimnisse:** fapolicyd lässt auf dem Host nur Programme aus signierten Paketen und einer Vertrauensliste zu (SYS.1.3.A10, NIST CM-7(5); Einführung im Beobachtungsmodus, Container auf overlay nicht erfasst). Eine Honeypot-Datei mit erfundenem Zugang unter `/root` meldet jeden Lesezugriff über auditd und den Werkbank-Agenten als Alarm (DER.1, NIST SI-4(24)). Alle Passwörter und Secrets liegen als Dateien in `secrets/`, nicht in `.env` (auch Keycloak-DB, Bootstrap-Konto, `portal-admin-api`); mit vTPM zusätzlich mit systemd-creds verschlüsselt auf der Platte und im Betrieb nur im Arbeitsspeicher (CON.1, NIST SC-28), Notfallkopie mit age.

## Protokollierung und Überwachung

| Quelle | Inhalt | Ziel / Aufbewahrung |
|---|---|---|
| Portal-Audit-Log (DB) | Wer/Wann/Was/Ergebnis/Request-ID/IP für alle fachlichen und administrativen Änderungen sowie Zugriffsverweigerungen | DB, 365 Tage; IP 90 Tage; Hash-Kette |
| Backend-Log (JSON) | Requests (ohne Query/Token), Fehler, Audit-Kurzform | journald → SIEM |
| Proxy-Log (JSON) | Zugriffe mit Request-ID, Status, Laufzeit | journald → SIEM |
| Keycloak-Events | Login/Logout/Fehler, Admin-Events mit Details | Datenbank des Keycloak (beim zentralen Keycloak auf dessen Servern): Anmeldeereignisse 90 Tage; Admin-Events derzeit ohne automatische Löschung (Frist offen, siehe Datenschutzkonzept); Export SIEM |
| auditd | Identitäten, sudo, SSH-Konfig, SELinux, Module, Zeit, Container, Portal-Secrets | `/var/log/audit`, SIEM |
| journald | Systemprotokolle und Container-Protokolle, persistent, versiegelt | 180 Tage |
| Weiterleitung | Journal, auditd und Container-Protokolle per TLS an den zentralen Log-Server (`harden.sh --nur-logserver`, Prüfung in `verify.sh`) | Aufbewahrung nach dem Konzept des Log-Servers |

**Alarmierungsregeln (Empfehlung für SIEM):** gehäufte `authz.denied`, `LOGIN_ERROR`-Spitzen, Admin-Event in Keycloak außerhalb der Geschäftszeit, fehlgeschlagene Audit-Integritätsprüfung, AIDE-Abweichung, auditd-Schlüssel `srp-secrets`, `privileged-exec`, Container *unhealthy*.

# Organisatorische Maßnahmen

* **Rollen- und Rechtevergabe** nur über Antrag (Ticket) mit Freigabe der Führungskraft; Admin-Rolle zusätzlich durch ISB.
* **Vierteljährliche Rezertifizierung** der Rollen `first-level` und `admin` (Rollenübersicht im Admin-Bereich).
* **Vier-Augen-Prinzip** für Änderungen an Workflow, SLA und Katalog mit Berechtigungsbezug (Change-Ticket + Freigabe).
* **Change-Management:** Updates von Images und Abhängigkeiten über Staging, Smoke-Test, Freigabe (siehe Betriebskonzept).
* **Schwachstellenmanagement:** wöchentliche Auswertung `npm audit` und Image-Scan (z. B. Trivy/Grype), Patch-SLA: kritisch 72 h, hoch 7 Tage.
* **Sichere Entwicklung:** Code-Review, Tests (Token-Validierung, Formularvalidierung, Workflow), kein Merge ohne grüne Pipeline, Secrets-Scanning.
* **Sensibilisierung:** Support-Mitarbeitende werden zu Social Engineering (z. B. vorgetäuschte Berechtigungsanträge) geschult.
* **Dienstleister:** Bei externer Unterstützung Verpflichtung auf Vertraulichkeit und ggf. AV-Vertrag.

# Notfall- und Incident-Handling

## Meldewege und Klassifikation

| Klasse | Beispiele | Reaktion |
|---|---|---|
| **P1 kritisch** | Kompromittierung Keycloak/Admin-Konto, Datenabfluss, manipuliertes Audit-Log, Ransomware | Sofort ISB/CERT + IT-Leitung, Krisenstab nach Bedarf, DSB bei Personenbezug |
| **P2 hoch** | Kompromittiertes Nutzerkonto, ausgenutzte Schwachstelle ohne Datenabfluss | ISB innerhalb 4 h |
| **P3 mittel** | Verdächtige Muster, fehlgeschlagene Angriffe | Analyse im nächsten Arbeitstag |

Bei Verletzung des Schutzes personenbezogener Daten: Information der/des DSB **unverzüglich**, Bewertung der Meldepflicht an die Aufsichtsbehörde (BfDI) binnen **72 Stunden** (Art. 33 DSGVO).

## Phasen (angelehnt an NIST SP 800-61)

1. **Vorbereitung:** Playbooks, Kontakte, Zugriff auf Logs/SIEM, Offline-Backups, Notfall-Admin-Konto (versiegelt).
2. **Erkennung & Analyse:** SIEM-Alarm/Meldung → Triage, Beweissicherung (Logs exportieren, Snapshots, `sudo srp-ctl logs`, Audit-Export, `ausearch`).
3. **Eindämmung:** betroffene Konten sperren, Sitzungen beenden, Proxy-Wartungsmodus oder Netztrennung, Rotation kompromittierter Secrets.
4. **Beseitigung:** Ursache beheben (Patch, Konfiguration), Images neu bauen, ggf. Server neu aufsetzen (Infrastructure as Code).
5. **Wiederherstellung:** Restore aus geprüftem Backup, Integritätsprüfung (Audit-Kette, AIDE), Smoke-Test, Freigabe durch ISB.
6. **Nachbereitung:** Lessons Learned, Anpassung dieses Konzepts, Maßnahmenverfolgung.

## Playbooks (Kurzform)

| Szenario | Sofortmaßnahmen |
|---|---|
| Admin-/Support-Konto kompromittiert | Konto in Keycloak deaktivieren → *Sessions: Sign out* → OTP zurücksetzen → Audit-Log nach `actor` filtern, Änderungen bewerten/rückgängig machen |
| Token-Signaturschlüssel kompromittiert | Keycloak: neuen Schlüssel erzeugen, alten deaktivieren (*Realm settings → Keys*), alle Sitzungen beenden |
| Audit-Integrität verletzt | System einfrieren (keine Änderungen), DB-Dump + Logs sichern, mit SIEM-Kopie abgleichen, P1 |
| Schwachstelle in Abhängigkeit (kritisch) | Bewertung Ausnutzbarkeit, Patch/Workaround (z. B. Proxy-Regel), Rebuild + Deploy, Nachweis im Change |
| DoS / Lastspitze | Rate Limits verschärfen, Upstream-Filter, Quell-IPs sperren (firewalld rich rule) |
| Ransomware / Server-Kompromittierung | Netztrennung, forensisches Image, Neuaufbau via Härtungsskript, Restore aus Offline-Backup, Rotation aller Secrets |
| Keycloak nicht verfügbar | Service Desk telefonisch, Wiederanlauf nach Betriebskonzept. Zentraler Keycloak: betrifft auch Admin-Werkbank und vCenter-Bastion; auf einem Keycloak-Knoten `sudo keycloak-ctl status` |

## Secret-Rotation

| Secret | Vorgehen |
|---|---|
| DB-Passwörter | neues Secret in `secrets/`, `ALTER ROLE … PASSWORD` als Superuser, `sudo srp-ctl quadlet-ctl up` |
| Keycloak-DB-Passwort (nur eigener Keycloak) | `secrets/keycloak_db_password` (vorher `chmod u+w`) + `ALTER ROLE keycloak PASSWORD …` in keycloak-db, Neustart Keycloak |
| Grafana-Secrets (`grafana_*`) | Datei in `secrets/` löschen, `./scripts/init-secrets.sh` erzeugt neu; DB-Passwort per `./scripts/grafana-db-role.sh` setzen, OIDC-Secret per `./scripts/keycloak-setup.sh` abgleichen, `sudo srp-ctl quadlet-ctl up grafana` |
| TLS-Schlüssel | neues Zertifikat aus der PKI, Austausch unter *Admin → Zertifikat* (ohne Unterbrechung) oder in `proxy/certs` mit Neustart des Proxys, altes Zertifikat sperren |
| Backup-Schlüssel (age) | neues Schlüsselpaar, `BACKUP_AGE_RECIPIENT` anpassen; alter privater Schlüssel bleibt für Bestandsbackups im Tresor |

# Zuordnung zu NIST CSF 2.0

| Funktion | Kategorie (Auswahl) | Umsetzung im Portal |
|---|---|---|
| **GOVERN (GV)** | GV.RR Rollen & Verantwortung, GV.PO Richtlinien, GV.SC Lieferkette | Rollen unter *Verantwortlichkeiten*, dieses ISK, Lockfiles/Basis-Images/Abhängigkeitsprüfung |
| **IDENTIFY (ID)** | ID.AM Assets, ID.RA Risikobewertung | Strukturanalyse, Gefährdungs- und Risikoanalyse |
| **PROTECT (PR)** | PR.AA Identität/Authentisierung/Zugriff, PR.DS Datensicherheit, PR.PS Plattformsicherheit, PR.IR Infrastrukturresilienz | Keycloak/MFA/RBAC, TLS/LUKS/age, Härtung/Container, Netzsegmente/Limits/Healthchecks |
| **DETECT (DE)** | DE.CM kontinuierliche Überwachung, DE.AE Analyse | Logs/SIEM, auditd, AIDE, Audit-Integritätsprüfung |
| **RESPOND (RS)** | RS.MA Incident-Management, RS.AN Analyse, RS.MI Eindämmung | Notfall- und Incident-Handling, Playbooks |
| **RECOVER (RC)** | RC.RP Wiederherstellung | Backup/Restore, Wiederanlauf (Betriebskonzept) |

# Zuordnung zu NIST SP 800-53 Rev. 5 (Auszug)

| Kontrolle | Umsetzung |
|---|---|
| AC-2 Account Management | Keycloak-Gruppen, Rezertifizierung, Deaktivierung |
| AC-3 Access Enforcement | Serverseitige Rollen- und Objektprüfung, Workflow-Matrix |
| AC-6 Least Privilege | DB-Rollen, non-root Container, Rollenhierarchie, befristete Berechtigungen |
| AC-7 Unsuccessful Logon Attempts | Keycloak Brute-Force-Schutz, faillock (Host) |
| AC-17 Remote Access | SSH nur mit Schlüssel und Rate-Limit, Admin-Konsole mit TOTP; optional IP-beschränkt |
| AU-2/AU-3/AU-12 Event Logging | Audit-Log mit vollständigem Datensatz, auditd, Keycloak-Events |
| AU-9 Protection of Audit Information | Append-only, Hash-Kette, journald FSS, `-e 2` (auditd immutable) |
| AU-11 Audit Record Retention | Fristen 90/180/365 Tage (konfigurierbar) |
| CM-6/CM-7 Configuration Settings / Least Functionality | Härtungsskripte, deaktivierte Dienste, minimale Images; Bereiche je Rolle abschaltbar; Anwendungskontrolle mit fapolicyd (CM-7(5)) |
| CP-9/CP-10 Backup & Recovery | verschlüsselte Backups, Restore-Skript, Tests |
| IA-2(1) MFA | TOTP für privilegierte Rollen |
| IA-5 Authenticator Management | Passwortrichtlinie, Hashing, Rotation |
| IR-4/IR-6 Incident Handling/Reporting | Notfall- und Incident-Handling |
| RA-5 Vulnerability Monitoring | `npm audit`, Image-Scans, dnf-automatic |
| SC-5 DoS Protection | Rate Limits, Ressourcenlimits |
| SC-7 Boundary Protection | firewalld, Proxy, interne Netze |
| SC-8 Transmission Confidentiality | TLS/SSH nach TR-02102 |
| SC-13 Cryptographic Protection | Crypto-Policy, zugelassene Algorithmen |
| SC-23 Session Authenticity | PKCE, kurze Tokens, Refresh-Rotation |
| SC-28 Protection of Information at Rest | LUKS2, age-Backups |
| SI-2 Flaw Remediation | Patchprozess, automatische Sicherheitsupdates |
| SI-4 System Monitoring | Log-Weiterleitung, auditd, Honeypot-Datei mit Alarm (SI-4(24)) |
| SI-7 Software & Information Integrity | AIDE, Migrationsprüfsummen, Audit-Hash-Kette |
| SI-10 Information Input Validation | Zod strict, Formular-Meta-Schema |
| SI-16 Memory Protection | hardened_malloc für Host-Dienste und Container, Anzeige unter *Admin → Sicherheit* |

# Restrisiken und Überprüfung

**Bekannte Restrisiken / Annahmen:**

* Die Sicherheit der Endgeräte und Browser der Nutzenden liegt außerhalb des Geltungsbereichs (XSS auf Endgeräten, Malware).
* Freigaben durch Vorgesetzte erfolgen im Portal nur durch freigeschaltete Abteilungsleitungen. Ob eine Person die Abteilung tatsächlich leitet, prüfen UHD bzw. Administration organisatorisch (Organigramm, Rückruf) – Restrisiko R2. Ohne freigeschaltetes Konto holt der Support die Freigabe außerhalb des Portals ein und dokumentiert sie.
* Die Container-Images basieren auf externen Registries; eine interne, signierte Registry wird empfohlen.
* Das Rate Limiting erfolgt je Quell-IP; bei NAT oder gemeinsamer Adresse (z. B. Terminalserver) kann das Anmeldelimit auch berechtigte Personen kurz bremsen. Der Wert steht in `proxy/nginx.conf` (Zone `login`).
* Der UHD darf Passwort und zweiten Faktor auch bei Personen mit den Rollen *Fahrzeugverwalter*, *Raumverwalter* und *Terminverwalter* zurücksetzen (bewusst akzeptiert, Entscheidung vom 26.12.2026). Jede Zurücksetzung steht im Audit-Log (`user.password_reset`, `user.otp_reset`). Konten der Administration, des UHD und Konten mit Rechten in der Admin-Werkbank setzt nur die Administration zurück.
* Die Obergrenze offener Fahrzeug- und Raumbuchungen je Person lässt sich unter *Admin → Bereiche je Rolle* aufheben (Wert 0). Dann begrenzt nur noch das Rate Limit die Zahl der Buchungen; übermäßige Buchungen sehen und stornieren die zuständigen Verwalter.
* **Zentraler Keycloak:** Portal, Admin-Werkbank und vCenter-Bastion teilen sich den Realm `itportal`. Fällt er aus, ist nirgends eine Anmeldung möglich; wird er kompromittiert, betrifft das alle angebundenen Systeme. Gegenmaßnahmen sind der Cluster aus zwei Knoten, die Beschränkung der Administration auf `KC_ADMIN_CIDR` und die Zwei-Faktor-Pflicht. Der Cluster ist auf echten Servern noch nicht erprobt.
* **Gemeinsame Konten:** Für die Sperre und Löschung inaktiver Konten zählt jede Anmeldung, auch an Admin-Werkbank und vCenter-Bastion. Admin-Konten von Portal und Werkbank sind ausgenommen. Grundlage sind die Anmeldeereignisse in Keycloak; fehlen sie, sperrt und löscht der Lauf nichts (Betriebskonzept, *Zentraler Keycloak*).
* Admin-Events in Keycloak werden derzeit nicht automatisch gelöscht; die Frist ist mit der/dem DSB festzulegen (siehe Datenschutzkonzept).

**Durchgeführte Prüfung:** Am 26.12.2026 wurde das Portal in zwei Durchgängen intern am Quellcode und in einer lokalen Testumgebung auf Sicherheit geprüft; die Korrekturen sind eingearbeitet. Eine externe Prüfung und eine Prüfung am Produktivserver stehen aus.

**Überprüfung:** Dieses Konzept wird jährlich sowie bei wesentlichen Änderungen (Architektur, neue Datenkategorien, Sicherheitsvorfälle) überprüft. Vor Produktivsetzung und danach jährlich wird ein **Penetrationstest** der Webanwendung empfohlen. Die Einhaltung der Serverhärtung wird monatlich mit `verify.sh` nachgewiesen.

# Änderungshistorie

| Version | Datum | Änderung | Freigabe |
|---|---|---|---|
| 1.0 | November 2026 | Erstfassung zur Produktivsetzung | ISB (ausstehend) |
| 1.2 | Dezember 2026 | 2FA-Erzwingung bei Rollenwechsel, 2FA-Status und -Anforderung in der Kontoverwaltung, dienstliche TOTP-Apps (KeePass/Aegis) | ISB (ausstehend) |
| 1.3 | Dezember 2026 | Grafana (S6, R24), Freischaltung von Abteilungsleitungen (R2), Ticket im Auftrag (R25), Zugangssperre/Pilotgruppe (R26) | ISB (ausstehend) |
| 1.4 | Dezember 2026 | DSGVO-Auskunft nur für die Administration mit Pflicht-Vorgangsnummer und Audit (`admin.user.data_export`); GitHub-Update-Prüfung des Servers entfallen; *Admin → Dokumente* (PDFs nur über feste Kennungen, nur Admin) | ISB (ausstehend) |
| 1.5 | Dezember 2026 | Heap-Härtung mit GrapheneOS hardened_malloc (Host-Dienste und Container) | ISB (ausstehend) |
| 1.6 | Dezember 2026 | Plattform AlmaLinux 10, rootless Podman (Quadlet), SELinux-Trennung der Container, echte Client-IP per systemd-Socket | ISB (ausstehend) |
| 1.7 | Dezember 2026 | Anwendungskontrolle (fapolicyd), Honeypot-Datei mit Alarm, Secrets nicht mehr in `.env`, Geheimnisse mit TPM | ISB (ausstehend) |
| 1.8 | Dezember 2026 | Seite *Links* (R27, nur `https://`), Zertifikats-Empfang ohne Konfigurationsangaben in Fehlermeldungen (R28), Rechteentzug: Restlaufzeit des Zugriffstokens benannt, Aufräumen beim Löschen von Konten | ISB (ausstehend) |
| 1.9 | Dezember 2026 | Kopplung mit der Admin-Werkbank (Kommunikationsbeziehungen, R29) und zentraler Log-Server ergänzt; Reste von Fedora/Docker bereinigt; Widerspruch zur SELinux-Trennung der Container (R12) beseitigt | ISB (ausstehend) |
| 1.10 | Dezember 2026 | Trennung von UHD und Administration nach Dienststellen mit eigener UHD-Rolle, Rolle `site-admin` und geregelter Einsicht (R30, RBAC, Objektberechtigung) | ISB (ausstehend) |
| 1.11 | Dezember 2026 | Statistik, Export und Prognose je Dienststelle; Grafana-Zugang nur mit Sicht auf alle Dienststellen, vom Portal geprüft, Sitzungen 8 Stunden (R24) | ISB (ausstehend) |
| 1.12 | Dezember 2026 | Einsicht in andere Dienststellen je Konto beschränkbar (R30, RBAC, Objektberechtigung) | ISB (ausstehend) |
| 1.13 | Dezember 2026 | Einsicht in andere Dienststellen nur noch für den *Hauptstandort*, Schalter je Dienststelle entfallen (R30, RBAC, Objektberechtigung) | ISB (ausstehend) |
| 1.14 | Dezember 2026 | Dienststelle bei der Selbstregistrierung, Namen der Dienststellen ohne Anmeldung abrufbar | ISB (ausstehend) |
| 1.15 | Dezember 2026 | Trennung nach Dienststellen zurückgestellt (1.10 bis 1.14), R30 entfällt; Admins, die nur ihre Dienststelle verwalten durften, arbeiten als UHD, bis ihre Rolle neu vergeben ist | ISB (ausstehend) |
| 1.16 | Dezember 2026 | Fahraufträge und Raumbuchung mit Datei-Upload (R31, Input-Validierung) | ISB (ausstehend) |
| 1.17 | Dezember 2026 | Terminbuchung beim UHD, Fehlzeiten aus der Admin-Werkbank (R32) | ISB (ausstehend) |
| 1.18 | Dezember 2026 | Bereiche je Rolle ein- und ausschaltbar, Verwalterrollen für Fahrzeuge, Räume und Termine | ISB (ausstehend) |
| 1.19 | Dezember 2026 | Interner Sicherheitstest eingearbeitet: Anmeldelimit, Schreibweise der API-Pfade, Restrisiken zu Kennwörtern von Verwaltern und Buchungsmenge; Schnittstelle Grafana–Backend entfallen | ISB (ausstehend) |
| 1.20 | Dezember 2026 | Überarbeitung: Zurücksetzen von Zugangsdaten nach Rechten des Kontos, Obergrenze offener Buchungen, Verwalter-Meldungen, Anzeige der Heap-Härtung im Portal; Aufbewahrung der Admin-Events in Keycloak berichtigt; Risikotabelle sortiert (R30 als entfallen geführt), Verweise auf Kapitel mit Namen, Änderungshistorie als eigenes Kapitel | ISB (ausstehend) |
| 1.21 | Januar 2027 | Zentraler Keycloak als empfohlene Betriebsart: Geltungsbereich, Architektur, Netze, Kommunikationsbeziehungen, R10, R21, Protokollierung, Playbook und Restrisiken | ISB (ausstehend) |
| 1.22 | Januar 2027 | Sperre und Löschung inaktiver Konten: Jede Anmeldung am gemeinsamen Keycloak zählt, Admin-Konten der Werkbank sind ausgenommen | ISB (ausstehend) |
