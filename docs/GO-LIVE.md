# Go-Live-Checkliste – IT-Service-Portal

Abarbeiten vor der Freigabe für den Produktivbetrieb. Jede Zeile mit Datum und Kürzel abhaken; die ausgefüllte Liste
gehört zur Freigabedokumentation (Betriebskonzept, Anhang B).

## 1. Plattform

| ✓ | Prüfpunkt | Nachweis |
|---|---|---|
| ☐ | Server mit `fedora-hardening/scripts/harden.sh` (oder Ansible) gehärtet, Neustart erfolgt | Protokoll `/var/log/srp-hardening.log` |
| ☐ | `sudo fedora-hardening/scripts/verify.sh` ohne FAIL (auf echtem Server kein N/A) | Ausgabe archivieren |
| ☐ | `/srv` auf verschlüsseltem Volume (LUKS) | `lsblk -f` |
| ☐ | journald-FSS-Verifikationsschlüssel offline gesichert, Datei `/root/journal-fss-verification-key.txt` gelöscht | Tresor-Eintrag |
| ☐ | Zeitquellen = interne NTP-Server (`NTP_SERVERS`), `chronyc tracking` synchron | Ausgabe |

## 2. Konfiguration

| ✓ | Prüfpunkt | Nachweis |
|---|---|---|
| ☐ | `./scripts/prod-setup.sh` vollständig durchgelaufen | Ausgabe |
| ☐ | `./scripts/prod-preflight.sh` ohne Fehler, Warnungen bewertet | Ausgabe archivieren |
| ☐ | Zertifikat der eigenen PKI, SAN = Hostname, Kette vollständig, Ablauf überwacht | *Admin → Zertifikat* (Ampel) bzw. `openssl x509 -in proxy/certs/tls.crt -noout -text` |
| ☐ | Zertifikatstausch einmal geübt (.p12 hochladen, aktivieren, wiederherstellen) | Audit `admin.tls.install` |
| ☐ | TLS-Test (z. B. `testssl.sh https://<host>`): nur TLS 1.2/1.3, keine schwachen Suiten | Bericht |
| ☐ | `package-lock.json` versioniert, Image-Scan (Trivy in der CI) ohne kritische Befunde | CI-Lauf |
| ☐ | Keine Demo-Benutzer, keine Demo-Daten (`prod-preflight.sh` prüft beides); Testtickets entfernt (`scripts/reset-tickets.sh` bzw. `scripts/factory-reset.sh`) | Ausgabe |
| ☐ | *Admin → Go-live* im Portal: automatische Prüfungen grün bzw. bewertet, organisatorische Punkte abgehakt | Screenshot |
| ☐ | *Admin → Sicherheit*: keine offenen Abweichungen, Karte *Heap-Härtung* zeigt alle Dienste als aktiv | Ausdruck (*Drucken / PDF*) |
| ☐ | Servicezeiten, Feier- und Schließtage, SLA-Fristen gepflegt (*Admin → SLA & Servicezeiten*) | – |
| ☐ | Selbsthilfe-Artikel und Antwortvorlagen an die eigene Umgebung angepasst (Telefonnummern, Programmnamen; *Admin → Lösungen & Vorlagen*) | – |
| ☐ | Datenschutzerklärung: mitgelieferten Platzhalter durch die Vorlage aus dem Datenschutzkonzept (Anhang *Vorlage der Datenschutzerklärung*) ersetzt, Kontaktangaben und Fristen eingetragen, mit DSB abgestimmt, als neue Version veröffentlicht (*Admin → Mitteilungen → Datenschutzerklärung*) | Version im Portal |
| ☐ | *Admin → Bereiche je Rolle*: nur gewünschte Bereiche eingeschaltet, nicht genutzte Buchungen für alle aus, Höchstzahl offener Buchungen je Person festgelegt | Screenshot |
| ☐ | Bei Kopplung mit der Admin-Werkbank: Werkbank vor dem Portal aktualisiert, Lagerhinweis und Terminbuchung getestet | Testprotokoll |
| ☐ | Grafana: Anmeldung als UHD und Admin funktioniert, Mitarbeitende werden abgewiesen, Dashboard zeigt Daten | Testprotokoll |

## 3. Identitäten und Rechte

| ✓ | Prüfpunkt | Nachweis |
|---|---|---|
| ☐ | Zwei-Faktor-Pflicht aktiv: Realm `itportal` → Authentication → Browser-Flow `browser-mfa` | Screenshot |
| ☐ | Test: UHD-Konto muss beim Login TOTP einrichten, normales Konto nicht | Testprotokoll |
| ☐ | Erstes Portal-Admin-Konto angemeldet, Passwort geändert, TOTP eingerichtet | – |
| ☐ | Personalisierte Admin-Konten im Realm `master` mit OTP angelegt (zentraler Keycloak: `keycloak-ctl admin-anlegen`) | – |
| ☐ | Bootstrap-Konto (`KEYCLOAK_ADMIN_USER`) gelöscht, Bootstrap-Passwort geleert (`./scripts/init-secrets.sh --bootstrap-aus`; zentraler Keycloak: `keycloak-ctl erststart-entfernen` auf beiden Knoten) | `prod-preflight.sh` ohne Warnung |
| ☐ | Mit zentralem Keycloak: IP des Portals dauerhaft in `KC_ADMIN_CIDR`, *Admin → Benutzer & Rollen* funktioniert; Umgang mit Konten festgelegt, die das Portal nicht nutzen (Sperre nach 90 Tagen, siehe Betriebskonzept, *Zentraler Keycloak*) | Testprotokoll |
| ☐ | Admin-Konsole (eigener Keycloak): entweder auf ein Admin-Netz beschränkt (Test von außerhalb → 403) **oder** `ADMIN_ALLOW_CIDR=all` mit TOTP-Pflicht für alle Keycloak-Admins (Realm `master`, Flow `browser-mfa`) – Entscheidung dokumentiert | Testprotokoll |
| ☐ | `ALLOWED_EMAIL_DOMAINS` = eigene Domains; Verfahren zur Sichtung neuer Konten festgelegt | Betriebshandbuch |
| ☐ | Optional: LDAP/AD-Anbindung statt Selbstregistrierung getestet | – |
| ☐ | Mindestens zwei Portal-Admins mit Personalnummer und 2FA | *Admin → Go-live* |
| ☐ | Fahrzeug-, Raum- und Terminverwalter festgelegt (*Admin → Benutzer & Rollen*, Räume unter *Raumbuchung → Räume verwalten*) | Audit `admin.user.module_role`, `rooms.room.managers` |
| ☐ | Abteilungsleitungen (Freigabepersonen) haben die Freischaltung beantragt und sind nach Prüfung freigeschaltet (*Konten → Abteilungsleitungen*) | Liste *Aktuell* |

## 4. Betrieb

| ✓ | Prüfpunkt | Nachweis |
|---|---|---|
| ☐ | Backup manuell ausgelöst (`sudo systemctl start srp-backup.service`), Dateien `*.age` vorhanden; bei Sicherung über die Virtualisierung (`BACKUP_MODE=vm`) stattdessen: Sicherung der VM eingerichtet | `ls -l /srv/backup/srp` bzw. Sicherungsauftrag |
| ☐ | Restore in Testumgebung erfolgreich (`scripts/restore.sh`, bei `BACKUP_MODE=vm` Wiederherstellung der VM), Daten vollständig | Testprotokoll |
| ☐ | Mit zentralem Keycloak: Sicherung des Clusters eingerichtet und Wiederherstellung getestet (`keycloak-ctl sicherung`, `db-import`) | Testprotokoll |
| ☐ | Kopie der Backups auf zentrales Backup-System eingerichtet | – |
| ☐ | Monitoring: Healthchecks, Zertifikatsablauf, Plattenplatz; Alarme getestet | – |
| ☐ | Logs (journald, auditd) an den zentralen Log-Server bzw. das SIEM angebunden (`LOG_SERVER`) | – |
| ☐ | Audit-Log im Portal: *Admin → Audit-Log → Integrität prüfen* = „Hash-Kette intakt“ | Screenshot |
| ☐ | Support-Telefonnummer und Servicezeiten im Portal korrekt | Startseite |

## 5. Organisation

| ✓ | Prüfpunkt | Nachweis |
|---|---|---|
| ☐ | Informationssicherheitskonzept freigegeben, Restrisiken (u. a. R20 Selbstregistrierung) vom ISB akzeptiert | Unterschrift |
| ☐ | Datenschutzkonzept freigegeben, die im Konzept markierten offenen Fristen (Verwaltungsereignisse in Keycloak, Sicherung über die Virtualisierung, Log-Server, Lagerausgaben der Werkbank) mit DSB festgelegt, Verarbeitungsverzeichnis ergänzt, Personalvertretung beteiligt | Unterschrift |
| ☐ | UHD, Verwalterinnen und Verwalter der Buchungen und Administration geschult (Support- & Admin-Handbuch) | Teilnehmerliste |
| ☐ | Pilotbetrieb: Pilotgruppe eingetragen, Zugang mit „Pilotgruppe trotz Sperre zulassen“ gesperrt, Feedback ausgewertet | *Pilot & Feedback* |
| ☐ | Zugang für alle Mitarbeitenden freigegeben (*Admin → Zugang & Wartung*) | Audit `admin.access_lock.disable` |
| ☐ | Mitarbeitende informiert (Benutzerhandbuch, Datenschutzerklärung) | Mitteilung |

**Freigabe:** _______________________ (Verfahrensverantwortliche/r) Datum: __________
