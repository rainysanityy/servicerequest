# Changelog

Alle nennenswerten Änderungen an diesem Projekt. Format angelehnt an [Keep a Changelog](https://keepachangelog.com/de/1.1.0/), Versionierung nach [SemVer](https://semver.org/lang/de/).

## [Unveröffentlicht]

### Hinzugefügt
- **GitHub-Zugang per Deploy-Key:** `fedora-hardening/scripts/github-zugang.sh` richtet auf einem Server einen nur lesenden SSH-Deploy-Key für genau ein Repository ein (`~/.ssh/config`-Alias `github-<repo>`, `ssh.github.com:443` über den Proxy per `ncat`, GitHub-Host-Schlüssel fest hinterlegt), testet und stellt erst dann `origin` um (`einrichten`, `klonen`, `pruefen`). Anleitung in `fedora-hardening/GITHUB-ZUGANG.md`; identische Kopie in `admin-werkbank`, `logserver`, `keycloak`.
- **Zentraler Log-Server:** `harden.sh --nur-logserver` (mit `LOG_SERVER=<host>`, gemerkt in `/etc/srp/hardening.env`) richtet die TLS-Weiterleitung von Journal, auditd und Container-Protokollen an den gehärteten Log-Server ein (Repo `logserver`); auch bei jedem vollen Lauf. `fedora-hardening/scripts/werkbank-log-client.sh` ist eine Kopie aus `admin-werkbank`. `verify.sh` prüft die Weiterleitung.
- **Interne Zeitserver als Standard:** `harden.sh` (und Ansible) tragen ohne Angabe die internen Zeitserver `11.192.113.138` und `158.32.128.47` ein. Beispielwerte in `NTP_SERVERS` (z. B. `dc01.deine.domäne`) brechen nicht mehr ab, sondern werden übergangen; `NTP_SERVERS=oeffentlich` behält den Fedora-Pool. Neu: `sudo fedora-hardening/scripts/harden.sh --nur-zeitserver` setzt nur die Zeitserver, ohne die übrige Härtung erneut auszuführen.

### Geändert
- **TLS-Zertifikat von der Admin-Werkbank ausrollen lassen (Push):** Neuer Empfang `POST /api/integration/werkbank/tls` – die Werkbank schickt ein neues Portal-Zertifikat aus ihrem Tresor selbst, statt dass das Portal es alle 15 Minuten abholt. Nur mit Keycloak-Token des Clients `WERKBANK_PUSH_CLIENT_ID` (`werkbank-admin-api`) und nur von `WERKBANK_PUSH_ALLOW_CIDR`; gleiche Prüfungen wie beim Upload, ohne Einstellung 404. `scripts/werkbank-kopplung.sh` schaltet es ein (Standard *J*, oder nur `--zertifikat`), eigener Proxy-Pfad mit 160 KB. Die Abholung über `WERKBANK_CERT_TARGET` funktioniert weiter.

### Behoben
- **502 nach Server-Neustart oder Linux-Update:** Der Proxy hat die internen Adressen von Frontend, Backend und Keycloak nur beim eigenen Start aufgelöst. Startete ein Container danach neu (z. B. Backend vor der Datenbank bereit), bekam er eine neue IP und der Proxy lieferte dauerhaft 502. Die Upstreams lösen jetzt laufend über das Docker-DNS neu auf (`resolve`, alle 10 s).

### Entfernt
- **Stil „Omarchy“** im Portal und auf der Anmeldeseite (Paletten `omarchy-palettes.json`, `omarchy.css`, JetBrains-Mono-Schrift, Stil-Auswahl im Benutzermenü). Es gibt nur noch den Stil Standard; ein im Browser gespeichertes „Omarchy“ wird ignoriert, Hell/Dunkel bleibt erhalten. Die Palette der Anmeldeseite steht jetzt in `css/prism.css` (erzeugt von `scripts/gen-login-palette-css.py`, vorher `gen-login-omarchy-css.py`).
- **Neuigkeiten im Portal** zum Start des Pilotbetriebs geleert (`frontend/src/changelog.ts`); die Historie bleibt in dieser Datei.

### Hinzugefügt
- **Cockpit freigeben (optional):** `harden.sh` mit `COCKPIT=yes` (optional `COCKPIT_CIDR`) öffnet Port 9090 in der Zone `srp`, lässt `cockpit.socket` an, erzwingt TLS und sperrt `root`; `verify.sh` prüft das statt „Cockpit nicht erreichbar“. Standard bleibt aus.
- **Kopplung mit der Admin-Werkbank (standardmäßig aus):** Lagerhinweis für den UHD (leere Artikel), Ausbuchen von Geräten und Zubehör direkt aus dem Ticket, optional automatische Übernahme des TLS-Zertifikats aus dem Tresor der Werkbank (gleiche Prüfungen wie beim Upload). Einrichten mit `scripts/werkbank-kopplung.sh` (prüft die Verbindung, legt `secrets/werkbank/` an, bindet `docker-compose.werkbank.yml` ein: ausgehendes Netz nur für das Backend). Das Backend prüft die Verbindung nach dem Start und schreibt die Ursache von Fehlern ins Log.
- **Admin → Dokumente:** alle Handbücher und Konzepte (Benutzer-, Support-/Admin-Handbuch, Infosicherheits-, Datenschutz-, Betriebskonzept, Installationsanleitung) als PDF zum Lesen und Herunterladen, mit Version und Stand – immer in der Fassung des installierten Code-Stands (beim Image-Bau aus `docs/` übernommen, Build-Kontext `docs`)

### Behoben
- **Cockpit → Aktualisierungen hinter Proxy:** PackageKit nutzt den Proxy aus `dnf.conf` nicht („Usable URL not found“). `harden.sh` legt mit `PROXY_URL` jetzt ein Drop-in `packagekit.service.d/90-proxy.conf` an.
- **dnf5-automatic:** Lag noch `/etc/dnf/dnf5-plugins/automatic.conf` (alter Ablageort) vor, warnte dnf5 bei jedem Lauf „deprecated“ und las diese Datei statt `/etc/dnf/automatic.conf`. `harden.sh` legt sie jetzt als `.veraltet` beiseite.
- **`install-security-report.sh`** empfahl danach `prod-setup.sh` (komplette, interaktive Einrichtung). Jetzt setzt es `SECURITY_REPORT_DIR` selbst in `/srv/srp/app/.env` (falls vorhanden) und nennt nur den Neustart des Backends.
- **`prod-setup.sh` aus einem frischen Klon:** fragte die komplette Einrichtung neu ab und hätte am Ende das laufende Portal (Compose-Projekt `srp`) mit neuen Secrets ersetzt. Jetzt bricht es ab, wenn im aktuellen Verzeichnis keine `.env` liegt, aber in `/srv/srp/app` (`PROD_DIR`) bereits ein Portal eingerichtet ist oder läuft, und nennt den richtigen Befehl.
- **Härtung (Fedora 45 / neueres OpenSSH):** `verify.sh` las die Ausgabe von `sshd -T` nur in Kleinschreibung; neuere OpenSSH-Versionen schreiben `PermitRootLogin` usw. – alle SSH-Prüfungen waren fälschlich rot (inkl. `X11Forwarding`). Strg+Alt+Entf wird jetzt wirksam gesperrt (`ctrl-alt-del.target` ist unter Fedora ein Alias, `systemctl mask` schlug still fehl). `harden.sh` schaltet LLMNR/mDNS in systemd-resolved ab (Port 5355), protokolliert den Fehlertext von `sshd -t` und lehnt Beispielwerte in `NTP_SERVERS` (z. B. `ntp1.example.local`) ab.
- **Ersten Admin löschen:** Der Schutz „letzter Administrator“ zählte nur Mitglieder der Gruppe *IT-Portal-Admins*. Wurde ein zweiter Admin direkt über die Realm-Rolle `admin` in Keycloak berechtigt, galt der erste weiterhin als letzter Admin und ließ sich nicht löschen, sperren oder herabstufen. Jetzt zählen Gruppe und direkte Rolle (`KeycloakAdmin.effectiveAdminIds`)
- **Lösch-Dialog:** Fehlermeldungen stehen direkt über dem Knopf *Endgültig löschen* (vorher oben im Fenster, auf kleinen Bildschirmen außer Sicht); ein Hinweis erklärt, warum der Knopf noch gesperrt ist (Begründung zu kurz, Benutzername statt Name/E-Mail eingeben)
- **Konten löschen als Admin:** Unter *Konten* (dort, wo Admins Konten im Alltag verwalten) fehlte die Löschaktion – es gab sie nur versteckt unter *Administration → Benutzer & Rollen*. Admins sehen jetzt auch unter *Konten* den Knopf **Löschen** (gleicher Dialog mit Begründung und Namenseingabe, gemeinsame Komponente `DeleteAccountDialog`)
- **Rechte des Dienst-Clients `portal-admin-api`:** `scripts/keycloak-setup.mjs` (läuft mit `prod-setup.sh`) zieht jetzt auch `query-users`, `view-users`, `query-groups` und `manage-users` nach – der Realm-Import greift nur bei neuen Installationen. Fehlt ein Recht, meldet das Portal das klar („Der Benutzerverwaltung fehlen Rechte in Keycloak …“) statt „Benutzerverwaltung antwortet mit Fehler 403“
- **PDF-Deckblätter:** lange Titel (z. B. „Informationssicherheitskonzept“) liefen über den Rand – jetzt Trennung an den Wortfugen; „Gültig für Portal-Release“ kommt automatisch aus `backend/package.json` (stand noch auf 1.0.0)
- **Informationssicherheitskonzept:** Abschnitt Path Traversal an Zertifikats-Upload und Admin → Dokumente angepasst

## [1.2.0] – 2026-12-13

### Hinzugefügt
- **Frontend-Tests** mit Vitest und React Testing Library (`frontend/test/`, `npm test`): Service-Katalog (Anzeige, Suche, Kategorie), Antragsformular (Vorbelegung, Pflichtfelder, Freigabe-E-Mail, Senden, Serverfehler am Feld) und Freigaben (Angaben, Genehmigen, Ablehnen mit Begründung, Fehler, ohne Freischaltung); laufen in der CI vor dem Build
- Kleines Easteregg (bewusst nicht im Benutzerhandbuch): Konami-Code im Portal sowie „42“ und „Kaffee“ im Hilfe-Assistenten – rein im Browser, nichts wird gespeichert; respektiert „Bewegung reduzieren“
- **DSGVO-Auskunft (Art. 15):** Admins exportieren unter *Benutzer & Rollen* alle Daten zu einer Person als Datei – lesbare Übersicht (HTML, druckbar als PDF) oder JSON; Vorgang Pflicht, Audit `admin.user.data_export`, Handelnde Dritte nur als Rolle, interne Notizen nur auf Auswahl; ersetzt den SQL-Export im Betriebskonzept
- **Test-Tickets:** `scripts/load-test-tickets.sh` (SQL in `scripts/test-tickets.sql`) legt für ein echtes Konto 16 Tickets in allen Status an – mit Nachrichten, internen Notizen, offener Freigabe, überschrittener Frist; `--list`, `--support`, `--approver`, `--remove`; markiert über `form_data._test`, ohne Benachrichtigungen; CI prüft Anlegen und Entfernen
- **Datenschutzerklärung** (Migration 021, Tabelle `privacy_notices`, Spalten `user_profiles.privacy_version`/`privacy_accepted_at`): beim ersten Login und nach jeder neuen Version Pflichtdialog „Gelesen und akzeptiert“ (Bestätigung der Kenntnisnahme, Audit `user.privacy_accept`); Seite `/datenschutz` und Link in der Fußzeile der Startseite; öffentlich als Text unter `/api/public/privacy.txt` (einzige Ausnahme von der Token-Pflicht), verlinkt auf der Anmeldeseite (`js/look.js`); Pflege unter *Administration → Übersicht → Datenschutzerklärung* mit „neue Version veröffentlichen“ und Anzahl der Bestätigungen (`PUT /api/admin/privacy`, Audit `admin.privacy.update`/`.version`); Vorlage aus dem Muster-Datenschutzhinweis des Datenschutzkonzepts
- Stil **„Nothing“** im Benutzermenü (neben Standard und Omarchy): Schwarz-Weiß mit rotem Akzent, Punktmatrix-Schrift Doto für große Überschriften/Zahlen, Space Mono in Versalien für Beschriftungen, Inter für Text, Punktraster, Pillen-Knöpfe; hell/dunkel nach Farbmodus; auch auf der Anmeldeseite. Schriften lokal ausgeliefert (OFL, auf Latein reduziert); `frontend/src/theme/nothing.css`, `nothing-palette.json`
- **Pilotgruppe:** Zugangssperre mit Option „Pilotgruppe trotz Sperre zulassen“; Personalnummern unter *Administration → Pilot & Feedback* (Tabelle `pilot_users`, Migration 019); Wartungsfenster sperren vorübergehend auch die Pilotgruppe und stellen den Pilotmodus danach wieder her
- **Feedback zum Portal:** Knopf *Feedback* (Seitenleiste/Kontomenü), Stimmung + Text + Seite, optional ohne Namen; Auswertung und Erledigt-Markierung unter *Pilot & Feedback*, Admins per Glocke informiert; erledigtes Feedback nach 365 Tagen gelöscht (`portal_feedback`)
- **Ticket im Auftrag:** UHD/Administration legen Tickets für andere Personen an (Personensuche `/api/support/people`, `onBehalfOf`), Vorbelegung mit deren Profildaten, Benachrichtigung „hat für Sie angelegt“, Vermerk im Ticket (`tickets.created_by_sub`), erste Reaktion gilt als erfolgt
- **Freigabestatus im Ticket:** Hinweis zeigt, ob die Freigabeperson als Abteilungsleitung freigeschaltet ist; gelb mit Link zu den Freischaltungen, wenn nicht
- **Mehr Benachrichtigungen** (Migration 018; Meldungen auch ohne Ticket, mit Ziel-Link): Antrag auf Freischaltung als Abteilungsleitung → UHD/Administration; Freischaltung, Ablehnung, Entzug → Person; als Vertretung eingetragen bzw. Vertretung beendet → Vertretung; neues Ticket mit hoher/kritischer Priorität → UHD; Freigabe entschieden → bearbeitende Person; Ticket wieder geöffnet → bearbeitende Person; zusammengeführt bzw. automatisch abgeschlossen → anfragende Person. Texte ohne „bitte bestätigen“
- Neuigkeiten: Anzeigezeitraum unter *Administration → Übersicht → Neuigkeiten* (Standard 60 Tage, 0 = alle; `PUT /api/admin/changelog`, Wert in `GET /api/announcement`)
- **Abteilungsleitung erst nach Freischaltung:** Freigaben (auch in Vertretung) entscheiden und Vertretungen eintragen nur noch Konten, die UHD oder Administration freigeschaltet haben (Migration 016, `approver_verifications`). Antrag unter *Freigaben*, Prüfung unter *Konten → Abteilungsleitung – Freischaltungen* (Zähler am Menüpunkt), niemand entscheidet über sich selbst, Entzug beendet Vertretungen; Antragsformular schlägt freigeschaltete Abteilungsleitungen vor; API `/api/approvers*`, `/api/support/approvers*`
- Gelöste Tickets werden nach `AUTO_CLOSE_DAYS` (Standard 7) automatisch geschlossen
- Omarchy-Stil mit **hellen Varianten** (Tokyo Night Day, Catppuccin Latte, Gruvbox Light, Nord Light, Everforest Light, Rosé Pine Dawn): Hell/Dunkel/System gilt jetzt für beide Stile, auch auf der Anmeldeseite; Paletten zentral in `frontend/src/theme/omarchy-palettes.json`, Login-Stylesheet daraus erzeugt (`scripts/gen-login-omarchy-css.py`, CI prüft den Stand)
- Anmeldeseite (Keycloak-Theme) übernimmt den im Portal gewählten Stil: bei „Omarchy“ dieselbe Palette, eckige Karte mit Akzentrahmen, JetBrains Mono, Leiste oben (`js/look.js` liest `srp.theme.v1` aus dem localStorage derselben Adresse, `css/omarchy.css`)
- Grafana-Dashboard **Servicerequest – Auswertung** (ersetzt die Übersicht, Startseite in Grafana): Überblick, Eingang/Bestand, offene Tickets nach Status/Alter/Priorität, SLA und Bearbeitungszeiten (Median, 90 %), Kategorien- und Antragstabellen, Wochentag × Uhrzeit, Freigaben, Qualität/Zufriedenheit, anonymisierte Ticketliste; Filter Kategorie, Antrag, Priorität
- Grafana-Zugang auch in Keycloak gesperrt: eigener Anmelde-Flow `grafana-zugang` für den Client `grafana` weist Konten ohne `first-level` ab (zusätzlich zur Rollenprüfung in Grafana); CI-Test mit echten Anmeldungen (Mitarbeitende abgewiesen, UHD durchgelassen)
- **Grafana** unter `/grafana/` (Container `grafana`, Grafana OSS 13): Anmeldung über Keycloak (Client `grafana`, Rollen-Claim `portal_roles`: `admin` → Editor, `first-level` → Viewer, sonst abgewiesen), Datenquelle mit eigener DB-Rolle `portal_grafana` nur auf die anonymisierten Sichten `stats_tickets`, `stats_backlog_daily`, `stats_feedback` (Migration 015, nur lesend), mitgeliefertes Dashboard *Servicerequest – Übersicht*; `scripts/grafana-db-role.sh`, neue Secrets `grafana_*` (`init-secrets.sh`, auch in `update.sh`), Proxy-Route mit Docker-DNS, Link „In Grafana öffnen“ in der Statistik; CI prüft Anmeldeweiterleitung, Rechte der Rolle und alle Dashboard-Abfragen
- **Stil „Omarchy“** im Benutzermenü (pro Browser): dunkler Tiling-/Terminal-Look mit eckigen Kacheln, Akzentrahmen und JetBrains Mono (lokal ausgeliefert, OFL); sechs Paletten (Tokyo Night, Catppuccin, Gruvbox, Nord, Everforest, Rosé Pine) auf die bestehenden Farbtokens abgebildet; `frontend/src/theme/omarchy.css`, `data-look` am `<html>`
- **Go-live-Checkliste** (Administration → Go-live, `/api/admin/golive`): automatische Prüfungen (Werkszustand, Admins mit Personalnummer, 2FA, angepasste Inhalte, Servicezeiten, Zertifikat, DNS-Name, Sicherheits-Audit) und organisatorische Punkte zum Abhaken; Hinweis in der Übersicht bis zum Abschluss
- Statistik: **XML-Export (anonymisiert)** für UHD/Admin (`/api/stats/export.xml`) – Kennzahlen und strukturierte Ticketmerkmale ohne Personen und Texte, Audit `stats.export`
- **Zufriedenheit nach Abschluss** (1–5 Sterne, Kommentar optional, einmal je Ticket; Statistik ab 3 Bewertungen, Kommentare nur Admin; Kommentar wird bei Anonymisierung gelöscht)
- **Freigaben:** Erinnerung an Freigabeperson/Vertretung nach `APPROVAL_REMIND_HOURS` (48), Hinweis an zugewiesene Person bzw. UHD nach `APPROVAL_ESCALATE_HOURS` (120); **Vertretung bei Abwesenheit** mit Zeitraum, Entscheidung „in Vertretung für …“
- **Wiedervorlage** im Ticket (Schnellwahl, eigener Zeitpunkt, Grund); in der Queue ausgeblendet mit Filter „Zurückgestellt“, Benachrichtigung bei Fälligkeit, Antwort der Person holt das Ticket zurück
- **Sammelaktionen** in der Queue (zuweisen, Priorität, zurückstellen, mit Standardlösung lösen) und **Antwortvorlagen** mit Platzhaltern ({Name}, {Ticketnummer}, {Titel}, {Antrag}, {Status}, {Zieltermin}, {Bearbeiter}); Standardlösungen füllen dieselben Platzhalter
- **Wartung planen:** Ankündigung als Banner, automatische Zugangssperre zu Beginn und Freigabe zum Ende
- Hintergrundjob alle 5 Minuten (`backend/src/scheduler.ts`); Migration `014_qol_feedback_delegation_snooze.sql`
- Administration: **Kategorien und Katalogeinträge endgültig löschen** (Rückfrage mit Namenseingabe; gesperrt, solange Tickets darauf verweisen; `general` geschützt; Migration `013_catalog_delete.sql`)
- Startseite: dezente Fußzeile mit **Version, Code-Stand und Laufzeit** (`/api/system/info`; `prod-setup.sh`/`update.sh` übergeben `PORTAL_COMMIT`/`PORTAL_COMMIT_DATE`)
- **Hilfe-Assistent ohne KI** (Schaltfläche „Hilfe-Assistent“ mit Roboter-Symbol, ausdrücklich kein Support-Chat): sucht Selbsthilfe-Artikel und Katalogeinträge (Umlaute, Wortendungen, Synonyme, Tippfehler – `backend/src/search.ts`), öffnet den passenden Antrag vorausgefüllt (`/anfrage/:id?text=`), Ticketstatus per Nummer, Hinweis auf Störung/Servicezeiten; Eingaben werden nicht gespeichert (`/api/assistant`)
- Standardlösungen als **Selbsthilfe-Artikel** freigeben, **Suchbegriffe** für Lösungen und Katalogeinträge, neun allgemeine Artikel ausgeliefert (Migration `012_assistant_duplicates.sql`)
- **Ähnliche Tickets:** Hinweis beim Antrag auf eigene offene Anfragen (`/api/tickets/similar`); im Support Karte *Mögliche Duplikate* und **Zusammenführen** (Duplikat wird geschlossen, Nachricht an die Person, interne Notiz im Ziel, `merged_into`, Audit `ticket.merge`)
- **Zugang für Mitarbeitende sperren/freigeben** (Administration → Übersicht): Konten ohne UHD-/Admin-Rolle erhalten sofort HTTP 423 mit Hinweistext und eine Sperrseite; UHD/Admin sehen einen Hinweis; Inaktivitäts-Lauf pausiert, Frist beginnt nach Freigabe neu; Audit (`/api/admin/access-lock`, Einstellung `access.lock` in `portal_settings`)
- **Prognosen** aus den eigenen Tickets (`backend/src/forecast.ts`, keine externen Dienste, nur Aggregate): Statistik für UHD/Admin mit Ist + 14-Tage-Prognose (Wochentagsmuster, gedämpfter Trend, 80-%-Spanne, Feiertage), Rückblick-Genauigkeit, Erwartung je Kategorie, Spitzenzeiten-Heatmap und Liste gefährdeter Fristen (`/api/forecast`); in der Support-Queue „Frist gefährdet (x %)“ aus vergleichbaren erledigten Tickets (`/api/support/sla-risk`); im Antrag Erfahrungswert zur Dauer und im Ticket „Voraussichtlich erledigt“ (`/api/catalog/items/:id/duration`, ab 8 Vergleichstickets)
- **SLA-Ampel mit Restzeit** in der Support-Queue und im Ticket: „Reaktion/Lösung noch 1 h 20 min“ bzw. „überfällig seit …“, grün/gelb (ab 50 %)/rot (ab 80 %), minütlich aktualisiert
- **Hinweisbanner** für alle (Administration → Übersicht): Information/Warnung/Störung, optionales Ablaufdatum, ausblendbar außer bei Störung (`/api/announcement`, Einstellung in `portal_settings`)
- **Feiertage & Schließtage** in *SLA & Servicezeiten*: bundesweite Feiertage (schaltbar, Ostern-basiert berechnet) und eigene Schließtage; SLA-Fristen pausieren, Startseite zeigt „heute geschlossen“ und anstehende Schließtage (Migration `011_service_closures.sql`)
- Katalog: Eintrag **duplizieren** und **Vorschau wie Mitarbeitende** (komplettes Antragsformular ohne Absenden, auch für ungespeicherte Änderungen)
- **Update-Hinweis** in *Administration → Übersicht*: Der Server-Timer vergleicht stündlich mit GitHub (`git fetch` als Eigentümer des Portal-Ordners, nur lesend) und listet ausstehende Änderungen samt Befehlen zum Einspielen (`/api/admin/update-status`)
- Servicezeiten: **mehrere Zeitfenster je Tag** (z. B. Mittagspause), gilt für Startseite, „jetzt erreichbar“ und SLA-Fristen (Migration `010_service_hour_ranges.sql`, bestehende Zeiten werden übernommen)
- `scripts/factory-reset.sh`: **Werkszustand** vor dem Go-live – Tickets, Profile, Audit-Log, Benachrichtigungen und alle Portal-Konten (Keycloak) löschen, Konfiguration und Katalog behalten, danach erstes Admin-Konto mit Personalnummer anlegen
- Konten-Übersichten (Administration und *Konten*): **Filter nach Rolle und Status**
- Knopf **„Neuigkeiten“** unten in der Seitenleiste (mobil im Kontomenü) statt auf der Startseite
- **Servicezeiten je Wochentag** in *Administration → SLA & Servicezeiten* (geöffnet/geschlossen, von/bis, Hinweis); Anzeige auf der Startseite mit „jetzt erreichbar/derzeit geschlossen“, Grundlage der SLA-Fristen „Nur Geschäftszeiten“ statt fest Mo–Fr 08–17 Uhr (Migration `009_service_hours.sql`)
- Startseite: kleiner Knopf **„Neuigkeiten“** mit kurzen, rollenbezogenen Änderungen; roter Punkt bei Neuem seit dem letzten Öffnen (`frontend/src/changelog.ts`)
- **Sicherheits-Audit** unter *Administration → Sicherheit*: Live-Prüfungen von TLS/Headern, Keycloak, Konten, Datenbank (Audit-Hash-Kette inkl. Inhalt) und Konfiguration sowie stündlicher **Server-Bericht** (SELinux, Firewall, SSH, Kernel, Updates, AIDE, Platten, Uhrzeit, Container) über einen root-eigenen Timer (`install-security-report.sh`, nur lesend eingebunden); Drucken/PDF als Nachweis. Dienst-Client erhält dafür die Leserechte `view-realm`/`view-events`
- Benutzerverwaltung: je Konto **Sperrdatum, Sperrgrund und wer gesperrt hat**, geplantes **Lösch-** bzw. **Sperrdatum** bei Inaktivität
- Benutzerverwaltung: Spalte **Letzte Anmeldung** (letzte Aktivität im Portal bzw. „noch nie“) und Schaltfläche **2FA erzwingen** für UHD-/Admin-Konten ohne zweiten Faktor, Status „2FA aktiv / angefordert / ohne 2FA“
- **Inaktive Konten:** täglicher Lauf sperrt Konten ohne Anmeldung im Portal nach 90 Tagen und löscht sie nach 180 Tagen (`ACCOUNT_LOCK_AFTER_DAYS`, `ACCOUNT_DELETE_AFTER_DAYS`, 0 = aus). Admins ausgenommen, gelöscht werden nur vom Lauf gesperrte Konten, Entsperren startet die Frist neu, Schonfrist ab Einführung, höchstens 200 Konten je Lauf; Status „inaktiv gesperrt“ in der Benutzerverwaltung, Audit-Einträge (Migration `008_account_lifecycle.sql`)
- Formular-Editor: Felder per Klick **entfernen** (inkl. Verweise in `when`, `requiredIfAny`, `requireOneOf`) und **Rückgängig**
- **Feldbausteine im Formular-Editor:** häufige Felder (Personalnummer, E-Mail, Name, Abteilung, Telefon, Kostenstelle, Datum, Begründung, Häkchen, Auswahlliste, Bestätigung, Hardware + Begründung) per Klick einfügen
- **Personalnummer-Format** 8 Ziffern, beginnt mit 1, 6 oder 9: Registrierung/neue Konten in Keycloak (`keycloak-setup.sh`, `PERSONNEL_NO_PATTERN`), Formularfelder `personnelNo` (Migration `007_personnel_no.sql`, inkl. Vorbelegung bei Antragsteller-Feldern), Personenlisten in Gruppenanträgen
- **Formular-Editor mit Live-Vorschau:** Das Formular wird beim Bearbeiten des JSON sofort angezeigt und lässt sich ausprobieren („Prüfen“ zeigt Pflichtfeld-Meldungen)
- `when` mit mehreren Bedingungen: `{"anyOf": [...]}` (ODER) und `{"allOf": [...]}` (UND)
- `prefill: "personnelNo"` – Personalnummer aus dem Anmeldenamen vorbelegen (nur wenn dieser wie eine Personalnummer aussieht)
- **„2FA anfordern“** in der Kontoverwaltung für UHD-/Admin-Konten ohne zweiten Faktor (Person wird abgemeldet, Einrichtung beim nächsten Login); Warnung zusätzlich auf der Startseite für Admins
- **Kontoverwaltung:** Warnung (rot), wenn UHD- oder Admin-Konten keine Zwei-Faktor-Authentisierung eingerichtet haben – mit Liste der Konten und Status („Einrichtung angefordert“/„nicht angefordert“); in der Tabelle Hinweis „2FA fehlt“ bzw. „2FA aktiv“
- **Benachrichtigungen löschen:** einzeln (×) oder „Alle löschen“ in der Glocke (`POST /api/notifications/delete`, nur eigene Meldungen)
- Formular-Attribut `requiredIfAny` [Feldnamen]: Feld wird Pflicht, sobald eines der genannten Felder ausgefüllt/angehakt ist (z. B. Begründung bei Hardware)
- **Zwei-Faktor nach Rollenwechsel:** Wird ein Konto zu UHD oder Admin hochgestuft und hat noch keinen zweiten Faktor, wird die Einrichtung beim nächsten Login erzwungen und die Person sofort abgemeldet; ebenso nach „Zwei-Faktor zurücksetzen“ bei UHD/Admin
- **Benachrichtigungen im Portal** (Migration `006_notifications_groups.sql`): Glocke mit Zähler in der Kopfzeile, Liste der letzten Meldungen, „Alle gelesen“, Zähler im Browser-Tab, optional Desktop-Hinweise des Browsers; Punkt „neue Aktivität“ an Tickets in *Meine Tickets* und der Support-Queue. Anlässe: Rückfrage, Nachricht, Übernahme/Zuweisung, Statuswechsel, Lösung, Freigabe angefragt/erteilt/abgelehnt, Zurückziehen, interne Notiz (nur Bearbeiter/in), Gruppenantrag für mich gestellt/umgesetzt. Erzeugt per Datenbank-Trigger aus der Ticket-Zeitleiste, eine Meldung je Person und Aktion; Löschung nach 30 (gelesen) bzw. 180 Tagen und bei Anonymisierung
- **Gruppenanträge:** ein Ticket für mehrere Personen (bis 200, Name + Personalnummer und/oder dienstliche E-Mail, Liste aus Excel/Outlook einfügen) oder eine ganze Abteilung (Anzahl, „auch künftige Mitglieder“, Hinweis). Katalog-Schalter *Gruppenantrag möglich* (ausgeliefert für Berechtigungen & VPN und Software); Vorgesetzte sehen die Liste bei der Freigabe; der Support hakt je Person ab („12 von 25“), Begünstigte mit Konto werden informiert und sehen unter *Meine Tickets → Für mich beantragt* Status und eigenen Eintrag; Anonymisierung entfernt die Personenangaben
- Bestellformulare v3 (Migration `004_catalog_v3.sql`): Onboarding, Berechtigungen Mail & Fileservice (Lesen/Schreiben), Umzug (Bürowechsel), LAN-Port, Neuinstallation Notebook, Hardware (Zubehör oder neues Notebook mit Dienstposten und Standort), Zertifikate (neu/sperren/verloren), Telefonie (neue Nummer oder Wunschnummer); jedes Formular mit Personalnummer, E-Mail Antragsteller/in und Abteilung
- Neue Kategorie *Arbeitsplatz & Netzwerk*; *Benutzerkonten* heißt jetzt *Onboarding*
- Formular-Attribute `prefill` (`email`/`name`, Vorbelegung aus dem eigenen Konto), `section` (Abschnittsüberschriften, kompakte Häkchen-Raster) und `requireOneOfHint`
- Tests prüfen alle Formulare der Migration gegen das Meta-Schema und typische Eingaben

### Geändert
- **Hilfe-Assistent** öffnet über den runden Knopf unten rechts, das Suchfeld bzw. Strg+K und mobil über Lupe oder Benutzermenü; der Knopf unten rechts ist jetzt ein kleiner runder Knopf nur mit Symbol (vorher breite Pille, die u. a. die Service-Desk-Nummer auf der Startseite verdeckte), mobil entfällt er zugunsten von Lupe und Menü; mobil mehr Platz unter dem Knopf „Neue Anfrage“
- **Benutzer & Rollen:** Benutzername unter dem Namen, Aktionen als Symbolleiste – vorher rutschten sie bei üblicher Fensterbreite aus dem sichtbaren Bereich
- **Audit-Log:** Ergebnis auf Deutsch (erfolgreich, verweigert, fehlgeschlagen)
- **Katalog:** übersichtlicher – Kategorien als Abschnitte mit Beschreibung, jeder Antrag als große Kachel (Name, zweizeilige Beschreibung, Markierungen „Häufig gebraucht“ und „Freigabe nötig“ in Klartext statt Symbol-Legende)
- **Statistik:** Liniengrafiken als weiche Kurven (monoton, ohne Überschwinger) mit dezenter Fläche darunter statt eckiger Linienzüge
- **„Nicht gelöst – erneut öffnen“** erscheint nur noch, wenn der UHD das Ticket gelöst hat – bei einer Rückfrage antwortet die Person über die Nachrichten (bisher stand der Knopf auch dort)
- **Glocke:** jede Meldung mit Symbol und Farbe je Ereignis (gelöst grün, abgelehnt rot, abgeschlossen Schloss, Rückfrage gelb, Nachricht, Zuweisung …); Statusmeldungen an die anfragende Person (gelöst, abgelehnt, abgeschlossen) in der CI geprüft
- **Anmeldeseite im Standard-Design:** am Desktop zweispaltig – links Portalname, kurzer Satz und drei Punkte mit Tabler-Symbolen (`js/look.js` fügt den Bereich ein), rechts das Formular; Symbole in den Feldern Personalnummer, Passwort und E-Mail; am Handy unverändert einspaltig
- **Statistik im Standard-Design:** Abschnitte mit Symbol und einem Satz zur Einordnung (Service-Überblick, Support-Betrieb, Prognosen, Administration), jede Diagrammkarte und jede Kennzahl mit passendem Tabler-Symbol, Kennzahl-Symbole in Ampelfarbe bei Zielwerten (SLA, Zufriedenheit), Datenschutzhinweis als dezente Zeile statt Banner, kompakter Seitenkopf
- **Support-Arbeitsbereich vereinfacht:** Kennzahlen und Schnellfilter zusammengelegt – fünf Kacheln (*Neu*, *Nicht zugewiesen*, *Mir zugewiesen*, *SLA überschritten*, *Kritisch*) filtern per Klick; Werkzeugleiste mit Ansicht, Suche, *Zurückgestellt*, *Mehrere auswählen* und *Filter zurücksetzen*; Priorität, Kategorie, Bearbeiter/in und Sortierung eingeklappt unter *Weitere Filter und Sortierung*; „Gelöst (7 Tage)“ als Satz unter der Überschrift
- **Startseite kompakter:** kleiner Kopf mit Begrüßung und den Knöpfen in einer Zeile; zweispaltig – links *Meine offenen Tickets* (dichtere Zeilen, Zähler, „Alle Tickets“), rechts *Anfrage stellen* (Kategorien als kurze Liste in zwei Spalten, *Häufig gebraucht*) und der Service-Desk-Kontakt
- **Katalog kompakter:** Kategorien nebeneinander als Karten mit einzeiligen Antragszeilen (Name, Kurzbeschreibung, Schild-Symbol bei Freigabe, „häufig“), Suche mit Legende in einer Zeile, Kategorie-Filter als waagerecht scrollbare Leiste – der ganze Katalog passt auf etwa einen Bildschirm
- **Stil „Material 3“ entfernt**; der bisherige Stil „Prism“ heißt im Benutzermenü jetzt **„Standard“** (intern weiter `prism`). Gespeicherte Einstellungen „material“ werden zu Standard, auch auf der Anmeldeseite. Dynamische Farbschemata (`@material/material-color-utilities`) werden nicht mehr verwendet; Farben werden vor dem ersten Zeichnen gesetzt (kein Aufblitzen)
- **Icons:** durchgehend Tabler Icons (Outline, MIT, lokal eingebettet in `frontend/src/components/tabler-icons.ts`) statt Material-Symbolen; Navigation mit Ticket-, Häkchen- und Zahnrad-Symbol
- **Nachrichten im Ticket** (`components/Conversation.tsx`): Chat mit Tagestrennern („Heute“, „Gestern“), Kürzel, Name und Uhrzeit, eigene Nachrichten rechts als „Sie“, Folgenachrichten zusammengefasst, Statusereignisse als schmale Zeile mit Symbol, Filter *Nur Nachrichten*, ältere Einträge eingeklappt (ab 12), mitwachsendes Eingabefeld mit `Strg`+`Enter`; Support wählt *Antwort an Vorname* oder *Interne Notiz* (gelber Rahmen, „Notiz speichern“), Vorlagen in der Eingabeleiste
- **Ticketseite:** Fortschritt in vier Schritten mit Beschriftung („Wartet auf Sie“/„Wartet auf Freigabe“); *Angaben zur Anfrage* einklappbar – für Anfragende unter den Nachrichten, für den Support oben; Übersicht für Anfragende ohne Reaktionsfrist, mit „Zieltermin“
- **Startseite:** Karten „Rückfrage zu …“ mit **Antworten** und „… warten auf Ihre Freigabe“ mit **Entscheiden** statt Hinweisbannern; **Häufig gebraucht** (beliebte Anträge) unter den Hauptknöpfen; offene Tickets vor den Kategorien; Mehrzahl korrekt („1 Ticket wartet“)
- **Administration aufgeräumt:** Bereiche links in drei Gruppen (*Betrieb*, *Service*, *Konten & Sicherheit*; auf schmalen Bildschirmen Auswahlliste), je Bereich ein Satz zur Orientierung; Übersicht nur noch Kennzahlen, System und Aufbewahrung (Migrationen als Anzahl + letzte); neue Bereiche *Zugang & Wartung* und *Mitteilungen* (Banner, Neuigkeiten, Datenschutzerklärung); lange Erklärtexte eingeklappt unter „Mehr dazu“
- **Statistik:** Farbreihen passend zum Standard-Design (Indigo zuerst, auf Farbfehlsichtigkeit und Helligkeit geprüft, eigene Reihe für dunkel), Mengen als Indigo-Abstufung, gerundete Balken
- Handy: Portalname in der Kopfzeile ausgeblendet (nur Logo), „Neue Anfrage“ als runder Knopf, Umschalter im Nachrichtenbereich auf voller Breite
- **Neuer Standardstil „Prism“ (heute „Standard“)** (Portal und Anmeldeseite): ruhige Graustufen mit Indigo-Akzent, Inter, Haarlinien statt Schatten, große Radien; breite Seitenleiste mit Beschriftung und „Neue Anfrage“; Ticketlisten als ein Block mit Trennlinien und **Fortschrittsleiste** in vier Schritten (gelb, wenn das Ticket wartet); wartende Aufgaben (Rückfragen, Freigaben) als Karte mit Akzentrahmen; Eingaben mit Fokusring; hell und dunkel (Kontraste nach WCAG AA). `frontend/src/theme/prism.css`, `prism-palette.json`, `keycloak/.../css/prism.css`; Login-Farben aus `scripts/gen-login-omarchy-css.py`. Gespeicherte Einstellungen tragen jetzt `v: 2`: ältere Einträge mit „material“ (bisheriger Standard) wechseln einmalig auf Prism, Material 3 bleibt im Benutzermenü wählbar
- **Suchfeld in der Kopfleiste** (alle Stile): „Suchen oder Problem beschreiben“ öffnet den Hilfe-Assistenten mit Cursor im Eingabefeld, auch per `Strg`+`K` / `⌘`+`K`
- **Dokumentation 1.3 (Dezember 2026):** README, Benutzerhandbuch (Stile, Neuigkeiten, automatischer Abschluss, Abteilungsleitung, Sperrseite), Support- & Admin-Handbuch (Rollen-Matrix, Tickettitel, Audit-Aktionen, Checklisten), Informationssicherheitskonzept (Grafana, Freischaltung von Abteilungsleitungen, Ticket im Auftrag, Zugangssperre), Datenschutzkonzept (Zufriedenheit, Feedback, Pilotgruppe, Fristen), Betriebskonzept (Grafana, Hintergrundjobs, Pilotbetrieb, `.env`), Installationsanleitung, Go-Live-Checkliste; Architekturbild mit Grafana, Ticket-Lebenszyklus mit automatischem Abschluss; `AUTO_CLOSE_DAYS` in `.env.example`; PDFs neu gebaut
- Stil „Nothing“ auch für Statistiken: monochrome Reihen mit rotem Akzent, Säulen und Balken als Punktmatrix, Wochentag × Uhrzeit als Punkt-Display, Kennzahlen im Haarlinien-Raster, Beschriftungen in Mono-Versalien
- Stil „Standard“ heißt im Benutzermenü jetzt **„Material 3“**
- Stil „Nothing“: Großteil des Textes in Space Mono (Abschnittstitel als Mono-Versalien), lange Fließtexte weiter in Inter; Hilfe-Assistent als Terminal-Fenster (Haarlinie, Punktraster, Punktmatrix-Titel, `$`-Eingaben, Status als Kontur-Pillen)
- **Konten → Abteilungsleitungen** ganz oben: Ansichten *Aktuell* (Liste aller freigeschalteten Abteilungsleitungen mit Suche und **Rolle entziehen**, Begründung optional), *Anträge* und *Abgelehnt/entzogen* (Einträge **löschen**, Migration 020, `POST /api/support/approvers/:sub/delete`); Zähler je Ansicht
- Dialoge: ✕ oben rechts, Titel- und Knopfzeile bleiben beim Scrollen sichtbar; „Neuigkeiten“ schließt auch per Klick neben das Fenster
- Dialoge ohne eigenes Eingabefeld beginnen oben (bisher sprang z. B. „Neuigkeiten“ wegen des Fokus auf „Schließen“ ans Ende)
- Administration darf sich selbst als Abteilungsleitung freischalten (Migration 017); für den UHD bleibt die Vier-Augen-Regel
- Anfragende bestätigen die Lösung nicht mehr („Lösung bestätigen“ entfällt, Übergang *Gelöst → Geschlossen* nur noch für den Support); „Nicht gelöst – erneut öffnen“ bleibt bis zum automatischen Abschluss
- **Erste Reaktion** zählt jetzt auch bei Statuswechsel und Übernahme durch den Support (bisher nur bei Nachricht oder Lösung) – genauere Reaktionszeiten in SLA-Ampel, Statistik, Prognosen und Export
- Antwortvorlagen: Eine andere Vorlage ersetzt die unverändert eingefügte statt sie anzuhängen; „Vorlage entfernen“
- Antragsformulare ohne Feld **Kurzbeschreibung**: Der Server bildet den Tickettitel aus Antragsname und erster Angabe (Weitere Hinweise bzw. erstes Text-/Auswahlfeld ohne Profil-Vorbelegung); `title` in `POST /api/tickets` ist optional
- Katalogverwaltung: Vorschau mit Augen-, Duplizieren mit Kopier-Symbol
- Hilfe-Assistent: Ticketstatus ausführlich – was gerade passiert und was zu tun ist, Bearbeiter/in, letzte Nachricht des Service Desks, voraussichtliche Erledigung, Zieltermin; bei Statusfragen keine Antragsvorschläge mehr
- „2FA erzwingen“ nur noch für UHD- und Admin-Konten (auch serverseitig)
- Hilfe-Assistent heißt „Hilfe-Assistent“ (Roboter-Symbol) und weist darauf hin, dass er kein Chat mit dem Service Desk ist
- Administration → Übersicht ohne Link „Übergreifende Ticketverwaltung“; Statistik ohne Besetzungsvorschlag; Knopf „Neuigkeiten“ in der Seitenleiste kleiner
- Schaltfläche „Zugang“ heißt jetzt **„Passwort & 2FA“** (Benutzerverwaltung und Menü *Konten*)
- Abhängigkeiten: nginx-unprivileged 1.31 (Proxy, Frontend), jose 6.2.19, @material/material-color-utilities 0.4.0
- Startseite ohne Bereich *Schnellzugriff*; „Meine offenen Tickets“ nutzt die volle Breite, der Hinweis zur Störungs-Hotline steht darunter
- **Dokumentation 1.2 (Dezember 2026):** Benutzerhandbuch (Personalnummer, 2FA mit KeePass/Aegis, Benachrichtigungen löschen), Support- & Admin-Handbuch (2FA-Warnung, „2FA anfordern“, `when` anyOf/allOf, `requiredIfAny`, `prefill: personnelNo`, Live-Vorschau), Infosicherheits-, Datenschutz- und Betriebskonzept, Installationsanleitung, README; PDFs neu gebaut
- Registrierung und Anmeldung: Anmeldename ist die **Personalnummer** (Beschriftung, Hinweis); für bestehende Installationen `./scripts/keycloak-setup.sh` erneut ausführen
- Zwei-Faktor-Einrichtung nennt KeePass (Dienstrechner) und Aegis (Diensthandy) statt Microsoft/Google Authenticator
- **Freigabe durch Vorgesetzte im Portal:** Antragsformulare mit Freigabe fragen die E-Mail der/des Vorgesetzten ab; das Ticket wartet auf Freigabe, die Person genehmigt/lehnt im Menü *Freigaben* ab (Zähler, Hinweis auf der Startseite). Ohne Konto bleibt die Freigabe durch den Support möglich und wird als solche vermerkt (Migration 005)
- Registrierung: E-Mail-Domain wird schon im Formular geprüft (inkl. Unterdomains), dauerhafte Hinweise unter Benutzername und E-Mail; Anmeldeseite nennt das Format des Benutzernamens
- Portal: bei abgelehnter E-Mail-Domain Ausweg über „E-Mail-Adresse ändern“ und „Abmelden“ statt Endlosschleife
- `scripts/reset-tickets.sh`: Testtickets vor dem Go-live löschen, Nummerierung neu ab SR-001000, optional Audit-Log leeren (`--audit`)
- Administration → Benutzer: **Konto löschen** mit Pflicht-Begründung und Eingabe des Benutzernamens; Tickets und Audit bleiben erhalten, Schutz für eigenes Konto und letzten Admin
- **Zugang zurücksetzen** (Menü *Konten* für UHD und Administration, außerdem Administration → Benutzer): temporäres Passwort erzeugen (einmalig angezeigt) und Zwei-Faktor-App zurücksetzen, Pflicht-Begründung im Audit-Log; das UHD nur für Konten mit Rolle Mitarbeitende; `scripts/reset-password.sh` für die Kommandozeile
- Startseite: Dekor im Kopfbereich als CSS-Verläufe statt rotierender SVG-Formen (Artefakte/Flackern in VDI/RDP)
- CI-Bündel: lokale `config.json` (Support-Kontakt) wird übernommen
- TOTP auf SHA-1 (6 Stellen, 30 s): Google/Microsoft Authenticator ignorieren SHA-256 aus dem QR-Code, Codes wurden abgelehnt; `keycloak-setup` stellt bestehende Installationen um
- Vorläufiger Betrieb über die IP-Adresse (ohne DNS-Eintrag): `PORTAL_HOSTNAME` darf eine IPv4 sein, Zertifikat mit IP-SAN; `keycloak-setup` gleicht die Adressen des Portal-Clients an, späterer Wechsel auf den DNS-Namen per `prod-setup.sh` ohne Neuaufbau
- Rootless + umask 027: `scripts/fix-mount-perms.sh` macht den Repo-Inhalt (ohne Geheimnisse) vor Build und Start für die Container-Benutzer lesbar (postgres/nginx: „Permission denied“)
- Netze ohne npm-Zugang: CI baut und testet Backend/Frontend und legt die Bündel im Branch `prebuilt` ab; `scripts/fetch-prebuilt.sh` holt sie über github.com, `prod-setup.sh`/`update.sh` nutzen sie automatisch (`USE_PREBUILT=1`)
- Build: npm-Paketquelle wählbar (`NPM_REGISTRY`), automatischer Rückfall auf HTTP, wenn der Proxy npmjs per HTTPS sperrt (Integrität über package-lock-Hashes); `APK_HTTP` für Alpine-Spiegel
- Rootless Docker: `selinux-enabled` aus – Container-Prozesse (container_t) durften die Image-Schichten unter /home/srp nicht ausführen („exec … permission denied“). Host bleibt SELinux enforcing
- Build: CA-Bündel des Hosts (Fedora 45: /etc/pki/ca-trust/extracted/pem/tls-ca-bundle.pem) für Proxys mit TLS-Inspektion
- Bezugsquellen umschaltbar: `KEYCLOAK_IMAGE` (quay.io oder Docker Hub) und `BACKEND_RUNTIME` (distroless von gcr.io oder node:22-alpine ohne npm); `prod-setup.sh` erkennt gesperrte Registries automatisch
- Härtung: Docker-Paketquelle wird direkt geladen (dnf5-kompatibel, Rückfall auf die neueste von Docker unterstützte Fedora-Version); chrony bindet `/etc/chrony.d` sicher ein, bei `NTP_SERVERS` werden öffentliche Pools deaktiviert
- Installation ohne Zertifikat möglich: `prod-setup.sh` erzeugt ein vorläufiges selbstsigniertes Zertifikat, das später per `.p12`-Upload ersetzt wird; `prod-preflight.sh` warnt nur noch und prüft zusätzlich das tatsächlich ausgelieferte Zertifikat
- Härtung mit HTTP-Proxy (`PROXY_URL`): dnf, git, Shells, Docker-Daemon und Builds; lokale Prüfungen (`curl`) umgehen den Proxy; Fehler der Rootless-Einrichtung landen im Härtungsprotokoll
- Kein Admin-Netz mehr erforderlich: `harden.sh` ohne `ADMIN_CIDR` erlaubt SSH aus allen Netzen (nur Schlüssel, Rate-Limit 10/min), `ADMIN_ALLOW_CIDR=all` (neuer Standard) öffnet die Keycloak-Admin-Konsole; dafür TOTP-Pflicht für Keycloak-Admins im Realm `master` (`keycloak-setup.sh`). Ein Admin-Netz kann weiterhin gesetzt werden.
- Abgelöste Katalogeinträge aus v2 (Hardware-Bundle, APC, Monitor, Mobiltelefon, Tablet, Maus, Tastatur, Webcam, Netzlaufwerk-/Mail-Postfach-Zugriff, Neues Benutzerkonto, Telefon bestellen, SSL/TLS- und S/MIME-Zertifikat) sind deaktiviert bzw. gelöscht, wenn keine Tickets darauf verweisen

### Entfernt
- **Abhängigkeit `@material/material-color-utilities`** (Frontend): seit dem Wegfall von „Material 3“ ungenutzt
- **Stil „Nothing“** (Portal und Anmeldeseite) samt Palette, Punktmatrix-Diagrammen und Schriften Doto/Space Mono; gespeicherte Wahl „nothing“ wird zu Standard
- **Portal-Updates** (Prüfung gegen GitHub in *Administration → Übersicht*): Karte, `GET /api/admin/update-status` und der stündliche `git fetch` im Server-Sicherheitsbericht (`security-report.sh`) entfallen

### Behoben
- **Dialoge** erhalten eine eigene Überschriften-ID – auf der Seite *Freigaben* las ein Screenreader den Dialog „Anfrage genehmigen/ablehnen“ bisher als „Vertretung bei Abwesenheit“ vor (doppelte ID, von den neuen Tests gefunden)
- Server-Prüfung: Sicherheitsupdates über `dnf check-upgrade --security` (vorher wurden Kopfzeilen mitgezählt, „5 offen“ obwohl keine Updates), Paketnamen im Hinweis; SSH-Prüfungen werten bei fehlgeschlagenem `sshd -T` die Konfigurationsdateien aus (vorher fälschlich „nicht erfüllt“ im Timer)
- Lange Hinweise im Sicherheits-Audit werden umbrochen statt abgeschnitten
- Druckansicht (Sicherheits-Audit): ohne Schaltfläche „Neue Anfrage“ und Navigation, kein abgeschnittener Text mehr an Seitenumbrüchen (Firefox), Statusfarben bleiben erhalten
- Sicherheits-Audit: Prüfungen heißen neutral („Sicherheitsupdates“, „Letzte AIDE-Integritätsprüfung“ …) und nennen das Ergebnis im Text („5 offen – installieren mit …“), statt einen Soll-Zustand als Titel zu zeigen, der dem Ergebnis widersprach
- `prod-preflight.sh`: Dienste im Zustand „starting“ werden bis zu 90 s abgewartet statt als Fehler gemeldet (sporadischer Abbruch direkt nach Proxy-Reload)
- **Anmeldung nur mit der Personalnummer** (nicht mehr mit der E-Mail-Adresse); Konten lassen sich ausschließlich mit Personalnummer als Anmeldename anlegen. `keycloak-setup.sh` stellt bestehende Installationen um (`PERSONNEL_NO_PATTERN=off` schaltet beides zurück)
- Anmeldeseite nur noch auf **Deutsch**, die Sprachauswahl ist komplett entfernt (Realm unterstützt nur `de`, englische Texte aus dem Theme entfernt, Auswahl per CSS dauerhaft ausgeblendet; `keycloak-setup.sh` stellt bestehende Installationen um)
- Nach Updates antwortete das Portal mit **502**, wenn nur Frontend/Backend neu erstellt wurden: der weiterlaufende Proxy hielt die alten Container-Adressen. `prod-setup.sh`/`update.sh` laden den Proxy jetzt nach dem Start neu
- Schalter „Desktop-Hinweise“ in der Glocke wurde durch die Häkchen-Regel auf 20 × 20 px gestaucht und sah kaputt aus
- Fehlerantworten der API im einheitlichen Format (`error`, `message`, `issues`): Der Error-Handler wurde erst nach den Routen registriert und griff deshalb nicht – Eingabefehler kamen als HTTP 500 statt 400 mit Feldhinweisen an, Fehlercodes (z. B. `approver_self`, `email_domain`) erreichten das Frontend nicht

## [1.1.0] – 2026-11-28

### Hinzugefügt
- Administration → *Zertifikat*: TLS-Serverzertifikat als PKCS#12 (`.p12`/`.pfx`) hochladen; Prüfung (Passwort/MAC, Schlüsselpaar, Hostname, Laufzeit, Schlüsselstärke, EKU, Kette), Aktivierung nach Bestätigung, Austausch ohne Unterbrechung (Proxy prüft mit `nginx -t`, Rückfall auf bisheriges Zertifikat), Wiederherstellung des Server-Zertifikats, Ablauf-Ampel, Audit `admin.tls.*`; eigener PKCS#12-Parser ohne Fremdbibliothek (AES/PBES2, 3DES, MAC SHA-1/2), Unit-Tests mit OpenSSL-Testdateien
- `scripts/update.sh`: Update mit Prüfung, Backup, Build, Neustart, Smoke-Test; Backup/Restore sichern auch das hochgeladene Zertifikat
- CI-Job *E2E*: vollständige Produktivinstallation mit Test-PKI, Go-Live-Prüfung, Sperre der Admin-Konsole, Zertifikatstausch inkl. Fehlerfall, Backup/Restore, Update
- Produktiv-Einrichtung: `scripts/prod-setup.sh` (geführt oder unbeaufsichtigt), `scripts/prod-preflight.sh` (Go-Live-Prüfung), `docs/GO-LIVE.md`
- Zwei-Faktor-Pflicht (TOTP) für UHD und Admins über Browser-Flow `browser-mfa` (`scripts/keycloak-setup.sh`), erstes Portal-Admin-Konto per Skript; CI testet den Login-Ablauf
- Härtung unter WSL2: `harden.sh`/`verify.sh` erkennen WSL, setzen alles Machbare um und weisen SELinux/auditd als N/A aus; WSL-Demo läuft nach der Härtung rootless unter `srp`
- cgroup-Delegation für Rootless-Container (Ressourcenlimits), auch im Ansible-Playbook
- `package-lock.json` für Backend und Frontend (Workflow „Lockfiles“), Builds mit `npm ci`
- Demo-Daten (ca. 12 Monate) für Tickets und Statistiken: `scripts/load-demo-data.sh`
- Statistik-Seite mit Grafiken, rollenabhängig: Mitarbeitende (allgemeine Kennzahlen, eigene Anfragen), UHD (+ Support-Betrieb), Admin (+ Katalog, Benutzer, Sicherheit); Tooltips, Tabellenansicht, validierte Farbpaletten für Dark/Light
- Keycloak-Login-Theme `itportal` im Material 3 Expressive Design (Login, Registrierung, Passwort-Reset, OTP; Dark/Light nach Systemeinstellung)
- Roboto lokal eingebunden (Portal und Login), keine externen Schriftquellen
- Selbstregistrierung über Keycloak ohne Mailserver (keine E-Mail-Bestätigung, kein Passwort-Reset per Mail; Standardgruppe `/Mitarbeitende`, Domain-Prüfung `ALLOWED_EMAIL_DOMAINS` im Backend)
- Admin-Bereich *Benutzer & Rollen*: Rollen Mitarbeitende/UHD/Admin vergeben, Konten sperren/entsperren (Service-Account `portal-admin-api`), Schutzregeln, Audit
- CI-Integrationstest gegen echten Keycloak
- Katalog v2 (Migration `003_catalog_v2.sql`):
  - Hardware: APC, Monitor, Mobiltelefon, Tablet, Maus, Tastatur, Webcam – einzeln oder als Hardware-Bundle mit Stückzahlen
  - Software als Freitext
  - Telefonie: Softphone oder Hardphone (Tisch-, Video-, DECT-, Konferenztelefon)
  - Berechtigungen & VPN: Netzlaufwerk-Zugriff, Mail-Postfach-Zugriff, eigener VPN-Eintrag
  - Neue Kategorien: Benutzerkonten (neues Konto wie Referenzperson), Server & VMs (Spezifikation), Zertifikate (SSL/TLS, S/MIME)
- Formular-Engine: bedingte Felder (`when`), Mindestens-eine-Position (`requireOneOf`), Pflicht-Bestätigung bei Checkboxen
- Neue Standardlösungen für Telefonie, VPN, Benutzerkonten, VMs und Zertifikate
- Screenshots überwiegend im Darkmode; Katalog im Screenshot-Workflow wird aus den Migrationen gelesen
- UI-Screenshots in der README, automatisch erzeugt über den Workflow „Screenshots“ (Playwright, simulierte Daten)

### Behoben
- Sicherheitsupdates: zod 4 (GHSA-mrhx-c7xc-m3w5), vitest 4, react-router 7
- Proxy bindet TLS-Zertifikat und Schlüssel als Einzeldateien ein (Rootless: Verzeichnis 0700 blieb für nginx unlesbar)
- Realm-Import: eigene Client-Scopes verhinderten die Keycloak-Standard-Scopes (`profile`, `email`, `roles`) – Tokens hätten keine Rollen enthalten; Audience-Mapper jetzt direkt am Client
- Filter in „Meine Tickets“ ging nach dem Keycloak-Login verloren (URL-Parameter `state` kollidierte mit OIDC; jetzt `filter`)
- Layout: Kategoriekacheln, Navigationsbeschriftung, Filterchips, Toolbar-Felder, mobile Detailansicht
- Backend-Typfehler, Compose-PID-Limit, Trivy-Einbindung in der CI

## [1.0.0] – 2026-11-27

### Hinzugefügt
- Self-Service-Portal mit Katalog (Hardware, Software, Berechtigungen, Allgemein) und geführten, admin-definierbaren Formularen
- Rollen `user`, `first-level`, `admin` über Keycloak (OIDC, PKCE S256, MFA für privilegierte Rollen)
- Support-Arbeitsbereich: Queue, Kennzahlen, Zuweisung, Priorisierung, Workflow, interne Notizen, Standardlösungen
- Admin-Bereich: Katalog/Formulare, Kategorien, Status & Workflow-Matrix, SLA, Standardlösungen, Rollenübersicht, Audit-Log mit Integritätsprüfung, Systemsicht
- Material 3 Expressive UI mit Dark/Light/System-Modus und dynamischen Farbpaletten
- Append-only Audit-Log mit SHA-256-Hash-Kette, automatische Anonymisierung/Löschfristen
- Docker-Compose-Stack (rootless, non-root, read-only, interne Netze), gehärteter nginx-Proxy
- Fedora-Server-Härtung (Ansible + Bash) nach BSI IT-Grundschutz / NIST SP 800-53 inkl. Prüfskript
- Dokumentation als PDF: Benutzerhandbuch, Support-&-Admin-Handbuch, Informationssicherheits-, Datenschutz- und Betriebskonzept
- CI-Workflow (Typecheck, Tests, Migrationen gegen PostgreSQL, Image-Builds, Trivy) und Dependabot
