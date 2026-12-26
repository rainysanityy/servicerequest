---
title: "Datenschutzkonzept"
subtitle: "IT-Service-Request-Portal – Verarbeitung personenbezogener Daten nach DSGVO/BDSG"
version: "1.18"
date: "Dezember 2026"
classification: "Intern"
audience: "Datenschutzbeauftragte/r, Service Owner, IT-Leitung, Betriebsrat"
---

# Einleitung

## Zweck des Dokuments

Dieses Datenschutzkonzept beschreibt, welche personenbezogenen Daten das IT-Service-Request-Portal (*Portal*) zu welchen Zwecken und auf welcher Rechtsgrundlage verarbeitet, wie lange sie gespeichert werden und mit welchen technischen und organisatorischen Maßnahmen (TOM) sie geschützt sind. Es dient als Grundlage für den Eintrag im **Verzeichnis von Verarbeitungstätigkeiten** (Art. 30 DSGVO), die Information der Beschäftigten (Art. 13 DSGVO) und die Abstimmung mit dem Betriebsrat.

::: info
Dieses Konzept ist eine fachlich-technische Vorlage. Die abschließende rechtliche Bewertung (insbesondere der Rechtsgrundlagen und Fristen) erfolgt durch die/den Datenschutzbeauftragte/n und – soweit erforderlich – die Rechtsabteilung des Unternehmens.
:::

## Verantwortlichkeit

| Rolle | Angabe |
|---|---|
| Verantwortlicher (Art. 4 Nr. 7 DSGVO) | *[Unternehmen, Anschrift, Vertretung]* |
| Datenschutzbeauftragte/r | *[Name, Kontakt]* |
| Fachlich verantwortlich (Service Owner) | *[IT-Service-Management]* |
| Technisch verantwortlich | *[IT-Betrieb]* |

## Grundsätze (Art. 5 DSGVO)

| Grundsatz | Umsetzung im Portal |
|---|---|
| Rechtmäßigkeit, Transparenz | Rechtsgrundlagen (Kap. 3), Datenschutzhinweis (Anhang), Betriebsvereinbarung |
| Zweckbindung | Daten ausschließlich zur Bearbeitung von IT-Anfragen und zur IT-Sicherheit; **keine Leistungs- oder Verhaltenskontrolle** |
| Datenminimierung | Nur Token-Basisdaten, Formulare mit notwendigen Feldern, keine Datei-Uploads an Tickets, kein Tracking |
| Richtigkeit | Name/E-Mail werden bei jeder Anmeldung aus dem zentralen IdP aktualisiert |
| Speicherbegrenzung | Automatische Anonymisierung und Löschung (Kap. 6) |
| Integrität & Vertraulichkeit | TOM (Kap. 9), Informationssicherheitskonzept |
| Rechenschaftspflicht | Dieses Konzept, Audit-Log, Verzeichnis der Verarbeitungstätigkeiten |

# Beschreibung der Verarbeitung

## Zwecke

| Nr. | Zweck |
|---|---|
| Z1 | Entgegennahme, Bearbeitung und Dokumentation von IT-Anfragen (Onboarding, Hardware, Neuinstallation, Umzug, LAN-Port, Software, Telefonie, Berechtigungen Mail/Fileservice und VPN, virtuelle Maschinen, Zertifikate, Störungen) |
| Z2 | Kommunikation zwischen anfragender Person und IT-Support zum jeweiligen Ticket |
| Z3 | Nachvollziehbarkeit von Freigaben und Berechtigungsvergaben (Revisionssicherheit, IT-Compliance) |
| Z4 | Gewährleistung der Informationssicherheit (Authentisierung, Zugriffskontrolle, Protokollierung, Missbrauchserkennung) |
| Z5 | Steuerung des IT-Service (SLA-Fristen, aggregierte Kennzahlen **ohne** Personenbezug zu Bearbeitenden) |
| Z6 | Verwaltung von Dienstfahrzeugen (Buchung, Ausgabe, Rückgabe, Schäden) sowie Buchung von Besprechungsräumen und Terminen beim UHD, sofern der jeweilige Bereich eingeschaltet ist |

## Betroffene Personen

* Beschäftigte, die Anfragen stellen (inkl. Auszubildende, Leiharbeitnehmende mit Unternehmenskonto),
* Beschäftigte des IT-Supports (bei der Terminbuchung auch deren Abwesenheitstage) und der Portal-Administration,
* Fahrerinnen und Fahrer von Dienstfahrzeugen, Personen, die Räume oder Termine buchen oder für die gebucht wird, sowie Fahrzeug-, Raum- und Terminverwalter,
* in Formularen benannte Dritte: Vorgesetzte bzw. Freigabepersonen (E-Mail; bei Freigabe im Portal zusätzlich Entscheidung, Zeitpunkt, Kommentar – bei der Anonymisierung des Tickets entfernt), Personen, für die Berechtigungen oder Geräte beantragt werden (Personalnummer, Abteilung; bei Gruppenanträgen je Person Name, Personalnummer und/oder dienstliche E-Mail sowie Umsetzungsstand),
* künftige Beschäftigte, für die vor dem Eintritt ein Onboarding beantragt wird (Personalnummer, Abteilung, benötigte Hardware und Berechtigungen).

## Datenkategorien

| Kategorie | Datenfelder | Quelle | Zweck |
|---|---|---|---|
| Identitätsdaten | Keycloak-Subjekt-ID (`sub`), Benutzername (bei neuen Konten die Personalnummer), Anzeigename, E-Mail, Portal-Rollen, erster/letzter Zugriff | ID-Token/Access-Token (Keycloak) | Z1, Z2, Z4 |
| Ticketdaten | Ticketnummer, Kategorie, Katalogeintrag, Titel, Beschreibung, Status, Priorität, Zuweisung, Zeitstempel, SLA-Fristen, Wiedervorlage (Zeitpunkt, Grund), bei Anlage im Auftrag die anlegende Person (UHD/Admin) | Eingabe der Person / Support | Z1, Z5 |
| Zufriedenheit | 1–5 Sterne, optionaler Kommentar, Zeitpunkt; einmal je Ticket, freiwillig | Eingabe der anfragenden Person | Z5 |
| Antragsdaten (in jedem Formular) | **Personalnummer**, E-Mail der antragstellenden Person (vorbelegt aus dem Konto), Abteilung | Eingabe der Person | Z1, Z3 |
| Formulardaten | z. B. benötigte Hardware, Seriennummern, Liegenschaft/Gebäude/Raum/LAN-Dose, Dienstposten, Telefonnummer für Rückfragen, Wunschrufnummer, Postfach bzw. Laufwerk mit Recht (Lesen/Schreiben), Hostname, VM-Spezifikation, Zertifikatsdaten (Art, Anliegen, Servername), Begründung, Anmerkungen | Eingabe der Person | Z1, Z3 |
| Daten neuer Beschäftigter | Personalnummer, Abteilung, benötigte Hardware, Berechtigungen Mail/Fileservice, Anmerkungen (z. B. Eintrittsdatum) | Eingabe der Führungskraft/Assistenz | Z1, Z3 |
| Daten Dritter | E-Mail der Freigabeperson bzw. technisch verantwortlichen Person, Benutzerkennung der berechtigten Person bzw. Referenzperson | Eingabe der Person | Z1, Z3 |
| Kommunikationsdaten | Kommentare, interne Notizen, Verlaufsereignisse | Person / Support | Z2, Z3 |
| Audit-Daten | Akteur (ID, Name, Rollen), Aktion, Objekt, Ergebnis, Zeitpunkt, Request-ID, IP-Adresse; bei Sperre, Rollenwechsel und Löschung eines Kontos zusätzlich die eingegebene Begründung (Freitext), bei der Löschung außerdem die E-Mail-Adresse des gelöschten Kontos (Nachweis, wessen Konto gelöscht wurde) | System | Z3, Z4 |
| Links für Mitarbeitende | Titel, Adresse, Notiz, Kategorie – keine personenbezogenen Daten; wer einen Link geändert hat, steht nur im Audit-Log | UHD / Administration | Bedienkomfort |
| Technische Protokolle | IP-Adresse, Zeit, Pfad (ohne Parameter), Statuscode, User-Agent | Reverse Proxy, Backend | Z4 |
| Registrierungsdaten | Vorname, Nachname, geschäftliche E-Mail-Adresse, Personalnummer als Anmeldename, Zeitpunkt der Registrierung | betroffene Person (Selbstregistrierung in Keycloak) | Z1, Z4 |
| Authentisierungsdaten | Login-Ereignisse, Fehlversuche, IP-Adresse, Sitzungen; Passwort-Hash und TOTP-Geheimnis ausschließlich in Keycloak | Keycloak | Z4 |
| Freischaltung als Abteilungsleitung | Status, angegebene Abteilung, optionaler Hinweis, Zeitpunkte, entscheidende Person (UHD/Admin) und Begründung; gelöscht mit dem Konto | Antrag der Person / Entscheidung UHD oder Administration | Z3, Z4 |
| Feedback zum Portal | Stimmung, Freitext, aufgerufene Seite, Zeitpunkt, verfassende Person (entfällt bei „ohne Namen“), Erledigt-Vermerk; erledigt nach 365 Tagen gelöscht | Eingabe der Person | Z4, Verbesserung des Portals (Pilotbetrieb) |
| Pilotgruppe | Personalnummer, Notiz, wer/wann eingetragen | Administration | Z4 (Zugriffskontrolle) |
| Bestätigung der Datenschutzerklärung | bestätigte Version und Zeitpunkt je Konto; Audit-Eintrag | Klick der Person beim ersten Login | Z3 (Nachweis der Information nach Art. 13) |
| Vertretung bei Freigaben | E-Mail-Adressen der freigebenden Person und der Vertretung, Zeitraum | Eintrag der freigebenden Person | Z3 |
| Lagerausgabe (nur bei Kopplung mit der Admin-Werkbank) | Name der empfangenden Person, bei Ausgabe an die anfragende Person zusätzlich deren Keycloak-ID und Anmeldename; Ticketnummer, Artikel bzw. Seriennummer, Menge, Notiz, Anmeldename der ausgebenden Person | UHD / Administration | Z1, Z3 |
| Fahraufträge (abschaltbar) | Fahrer/in (Name, bei eigener Buchung Keycloak-ID), Abteilung, Ziel, Zweck, Zeitraum, Personenzahl, Kilometer- und Tankstand, Bemerkungen, auf Wunsch der KFZ-Stelle ein PDF dazu; bei Schäden meldende Person, Beschreibung und Fotos. Der Führerschein wird bei der Ausgabe nur vorgezeigt; das Portal speichert weder Kopie noch Nummer | Eingabe der Person / KFZ-Stelle | Z6 |
| Raumbuchungen (abschaltbar) | buchende Person (Name, Keycloak-ID; bei Eintrag durch Raumverwalter nur der Name), Raum, Zeitraum, Anlass, Personenzahl, Bemerkung | Eingabe der Person | Z6 |
| Termine beim UHD (abschaltbar) | buchende Person (Name, Keycloak-ID; bei Eintrag durch UHD oder Terminverwalter nur der Name), Zeitraum, Anliegen, Bemerkung, bei Absage Nachricht des UHD | Eingabe der Person / UHD | Z6 |
| Fehlzeiten des UHD (nur bei Kopplung mit der Admin-Werkbank) | Keycloak-ID oder Name und Tage, an denen die Person nicht vor Ort ist, ohne Art und Grund; nur im Arbeitsspeicher | Admin-Werkbank | Z6 |
| Rollen Fahrzeug-, Raum- und Terminverwalter, Zuweisung zu Räumen | Keycloak-ID, Name und Benutzername der Personen; gelöscht mit dem Konto | Administration | Z4 |
| Einteilung für Termine beim UHD | Keycloak-ID der UHD-Konten, die Termine übernehmen (ohne Auswahl alle) | Administration | Z6 |
| Präferenzen | Farbmodus, Blur-Effekt, gelesene Neuigkeiten, ausgeblendete Hinweise und Desktop-Hinweise an/aus (nur im Browser, `localStorage`) | Endgerät | Bedienkomfort |

**Besondere Kategorien (Art. 9 DSGVO)** werden nicht planmäßig verarbeitet. Freitextfelder enthalten den Hinweis, keine sensiblen Daten und keine Zugangsdaten einzutragen. Werden dennoch z. B. Gesundheitsangaben (etwa zur Begründung ergonomischer Hardware) eingetragen, bewertet der Support, ob die Angabe erforderlich ist, und veranlasst ggf. die Entfernung durch die Administration.

## Empfänger und Zugriff

| Empfänger | Umfang |
|---|---|
| Anfragende Person | eigene Tickets inkl. öffentlicher Kommentare (keine internen Notizen) |
| First-Level-Support (`first-level`) | alle Tickets, interne Notizen, E-Mail der anfragenden Person |
| Portal-Administration (`admin`) | zusätzlich Audit-Log (inkl. IP-Adressen bis zur Löschfrist), Rollenübersicht |
| IT-Betrieb (Server-Administration) | technischer Zugriff auf Datenbank/Backups im Rahmen von Wartung und Störungsbeseitigung, protokolliert (auditd, sudo-I/O-Log) |
| Grafana (Kennzahlen, UHD lesend, Administration bearbeitend) | nur anonymisierte Sichten: je Ticket Kategorie, Katalogeintrag, Priorität, Status, Zeitpunkte auf volle Stunden gerundet, Reaktions-/Lösungsdauer, SLA eingehalten, Freigabeergebnis, Gruppengröße, Wiedereröffnungen, Anzahl öffentlicher Nachrichten, Sternebewertung – keine Ticketnummern, IDs, Personen, E-Mail-Adressen, Titel, Texte oder Bewertungskommentare; technisch durch die DB-Rolle `portal_grafana` erzwungen. In Grafana selbst gespeichert: Benutzername, Name und E-Mail der angemeldeten Admins/UHD (Volume `grafana_data`) |
| Freigabepersonen (freigeschaltete Abteilungsleitungen und deren Vertretung) | im Menü *Freigaben* die Angaben der zur Freigabe anstehenden Anträge, bei Gruppenanträgen die Liste der Personen; ohne freigeschaltetes Konto holt der Support die Freigabe außerhalb des Portals ein |
| UHD und Administration (Freischaltungen) | Anträge auf Freischaltung als Abteilungsleitung mit Abteilung und Hinweis, Liste freigeschalteter Abteilungsleitungen |
| Personen mit der Rolle *Fahrzeugverwalter* bzw. *Raumverwalter* (nur zugewiesene Räume), dazu die Administration | alle Fahraufträge, Fahrzeuge, Schäden und Dateien bzw. die Buchungen der zugewiesenen Räume mit Person und Anlass |
| UHD, Personen mit der Rolle *Terminverwalter* und Administration (Terminbuchung) | alle Termine beim UHD mit Person und Anliegen; aus den Fehlzeiten nur die Zahl der Anwesenden je Tag |
| Admin-Werkbank (internes System, nur bei eingeschalteter Kopplung; Standard: aus) | Daten der Lagerausgabe (siehe Datenkategorien); beim Öffnen des Tickets fragt das Portal mit Ticketnummer und Keycloak-ID ab, was ausgegeben wurde und welche Geräte die anfragende Person hat. Keine Ticketinhalte, keine Verbindung der Datenbanken |
| Zentraler Log-Server (internes System, sofern eingerichtet) | Journal, auditd und Container-Protokolle einschließlich IP-Adressen, verschlüsselt per TLS |
| Portal-Administration (Feedback) | Rückmeldungen zum Portal; Name nur, wenn nicht „ohne meinen Namen“ gesendet; Bewertungskommentare zu Tickets |

Eine Übermittlung an Dritte außerhalb des Unternehmens oder in Drittländer findet **nicht** statt. Das Portal lädt keine externen Ressourcen (Schriften, Skripte, CDNs, Analyse-Dienste).

## Cookies und Endgerätezugriff

Das Portal setzt **keine Tracking- oder Analyse-Cookies**. Keycloak verwendet technisch notwendige Sitzungscookies für die Anmeldung; das Portal speichert die Darstellungspräferenz und Anzeigezustände (gelesene Neuigkeiten, ausgeblendete Hinweise, Desktop-Hinweise) im `localStorage` des Browsers. Beides ist für den vom Nutzer ausdrücklich gewünschten Dienst unbedingt erforderlich (§ 25 Abs. 2 Nr. 2 TDDDG); eine Einwilligung ist nicht erforderlich. Zugriffstokens werden nur im Arbeitsspeicher gehalten.

# Rechtsgrundlagen

| Verarbeitung | Rechtsgrundlage | Erläuterung |
|---|---|---|
| Bearbeitung von IT-Anfragen (Z1, Z2) | Art. 6 Abs. 1 lit. b DSGVO i. V. m. Art. 88 DSGVO / § 26 BDSG, ggf. Betriebsvereinbarung | Bereitstellung der Arbeitsmittel ist zur Durchführung des Beschäftigungsverhältnisses erforderlich |
| Daten Dritter in Formularen (Freigabeperson, berechtigte Person) | Art. 6 Abs. 1 lit. f DSGVO | Berechtigtes Interesse an ordnungsgemäßen Freigabe- und Berechtigungsprozessen |
| Nachweis von Freigaben/Berechtigungen (Z3) | Art. 6 Abs. 1 lit. c DSGVO (soweit gesetzliche Nachweis-/Aufbewahrungspflichten bestehen), im Übrigen lit. f | IT-Compliance, Revision, Sicherheitsanforderungen (z. B. Art. 32 DSGVO) |
| Sicherheitsprotokollierung, Authentisierung (Z4) | Art. 6 Abs. 1 lit. c i. V. m. Art. 32 DSGVO; Art. 6 Abs. 1 lit. f DSGVO | Gewährleistung der Sicherheit der Verarbeitung, Erkennung von Missbrauch |
| Aggregierte Service-Kennzahlen (Z5) | Art. 6 Abs. 1 lit. f DSGVO | Steuerung des IT-Service; nur aggregiert |
| Fahraufträge und Raumbuchung (Z6) | Art. 6 Abs. 1 lit. f DSGVO, ggf. Betriebsvereinbarung | Berechtigtes Interesse an geordneter Nutzung, Haftung und Verkehrssicherheit der Dienstfahrzeuge sowie an der Raumplanung |
| Terminbuchung beim UHD (Z6) | Art. 6 Abs. 1 lit. f DSGVO; für Fehlzeiten der Beschäftigten ggf. Betriebsvereinbarung | Berechtigtes Interesse an planbaren Terminen und deren Besetzung |
| Feedback zum Portal, Zufriedenheitsbewertung | Art. 6 Abs. 1 lit. f DSGVO | Verbesserung des Portals und des IT-Service; Angabe freiwillig, Feedback auch ohne Namen |
| Speicherung der Darstellungspräferenz | § 25 Abs. 2 Nr. 2 TDDDG; Art. 6 Abs. 1 lit. f DSGVO | Unbedingt erforderlich für die gewünschte Darstellung |

::: warning
**Hinweis zu § 26 BDSG:** Nach der Rechtsprechung des EuGH (Urteil vom 30.03.2023, C-34/21) ist die Eignung nationaler Beschäftigtendatenschutz-Regelungen als „spezifischere Vorschrift“ i. S. d. Art. 88 DSGVO eingeschränkt. Die Verarbeitung wird daher vorrangig auf **Art. 6 Abs. 1 lit. b, c und f DSGVO** gestützt; die/der DSB prüft die aktuelle Rechtslage.
:::

## Mitbestimmung

Das Portal ist objektiv geeignet, Verhalten oder Leistung von Beschäftigten zu überwachen (Audit-Log, Bearbeitungszeiten). Vor Einführung ist daher der **Betriebsrat** nach § 87 Abs. 1 Nr. 6 BetrVG zu beteiligen. Empfohlene Regelungsinhalte einer Betriebsvereinbarung:

* Ausschluss der Leistungs- und Verhaltenskontrolle; Auswertungen nur aggregiert auf Team-/Kategorieebene,
* Zugriff auf das Audit-Log nur durch die Rolle `admin` und nur anlassbezogen (Sicherheitsvorfall, Revision, Betroffenenanfrage),
* Vier-Augen-Prinzip und Information des Betriebsrats bei personenbezogenen Auswertungen im Verdachtsfall,
* Nutzung der Fehlzeiten des UHD nur, um buchbare Zeiten zu berechnen; angezeigt wird nur die Zahl der Anwesenden,
* Fahraufträge (Ziele, Kilometer, Schäden) nur zur Fahrzeugverwaltung, nicht zur Verhaltenskontrolle,
* Speicherfristen gemäß Kap. 6.

# Datenschutz durch Technikgestaltung (Art. 25 DSGVO)

| Maßnahme | Wirkung |
|---|---|
| Pseudonyme Schlüssel | Datensätze referenzieren die Keycloak-ID (`sub`) statt Name/E-Mail |
| Minimale Token-Claims | Nur `sub`, Benutzername, Name, E-Mail, Rollen; keine weiteren Attribute (Abteilung, Kostenstelle) werden aus dem IdP übernommen |
| Rollenabhängige Sichten | Nutzende sehen nur eigene Tickets; interne Notizen und E-Mail-Adressen nur für Support; Begünstigte eines Gruppenantrags sehen nur Status und ihren eigenen Eintrag |
| Benachrichtigungen ohne E-Mail | Hinweise nur im Portal (optional als Browser-Hinweis auf dem eigenen Gerät); kein Mailversand, Meldungen enthalten nur Ticketnummer, Titel und Ereignis; jede Person kann eigene Meldungen jederzeit löschen |
| Keine Datei-Uploads an Tickets | Verhindert unkontrollierte Ablage von Dokumenten (Screenshots mit Fremddaten). Dateien gibt es nur bei Fahraufträgen (PDF), Fahrzeugen und Schäden (Bilder, PDF) |
| Buchungen anderer nur als *belegt* | Mitarbeitende sehen bei Fahrzeugen und Räumen nur, ob etwas frei ist, nicht von wem und wofür; Namen und Anlass sehen nur Fahrzeugverwalter bzw. die dem Raum zugewiesenen Raumverwalter und die Administration |
| Eingabehinweise | „Bitte keine Passwörter oder sonstigen Zugangsdaten angeben“ in Formularen |
| Kein Tracking | Keine externen Dienste, keine Analyse-Cookies, keine Fremdschriften |
| Log-Minimierung | Proxy protokolliert Pfade ohne Query-Parameter; Tokens/Cookies werden nie geloggt; IP-Adressen im Audit-Log werden nach 90 Tagen entfernt |
| Minimale Angaben beim Onboarding | Für neue Beschäftigte werden nur Personalnummer, Abteilung, benötigte Hardware und Berechtigungen erfasst – keine Privatanschrift, Geburtsdaten o. Ä. |
| Feedback auch anonym | Rückmeldungen zum Portal lassen sich ohne Namen senden; erledigtes Feedback wird nach 365 Tagen gelöscht |
| Zufriedenheit nur zusammengefasst | Bewertungen erscheinen in der Statistik erst ab 3 Bewertungen und nie je bearbeitender Person; Kommentare sieht nur die Administration, sie werden mit dem Ticket anonymisiert |
| Statistiken nur aggregiert | Kennzahlen ausschließlich als Summen/Durchschnitte; keine Auswertung je bearbeitender Person; allgemeine Kennzahlen unterdrücken Gruppen mit weniger als 3 Tickets; Umfang je Rolle serverseitig begrenzt |
| Assistent ohne Speicherung | Eingaben im Hilfe-Assistenten werden nur für die Suche verarbeitet, weder gespeichert noch protokolliert; keine KI, keine externen Dienste; Ticketstatus nur für eigene Tickets (Support: alle) |
| Grafana-Dashboards | Lesezugriff ausschließlich auf anonymisierte Sichten (DB-Rolle ohne Tabellenrechte, nur lesend); Zugang nur für UHD/Administration über Keycloak mit Zwei-Faktor; keine externen Abrufe; keine Auswertung einzelner Bearbeitender |
| Anonymisierter Statistik-Export | XML-Export (UHD/Admin) enthält nur Aggregate und strukturierte Ticketmerkmale (gerundete Zeitpunkte, laufende Nummer statt Ticketnummer); keine Personen, Adressen, Texte oder Bearbeitenden; jeder Export wird protokolliert; Weitergabe an externe Dienste nur nach Freigabe |
| Prognosen ohne Personenbezug | Vorhersagen (Aufkommen, Fristrisiko, Dauer) nutzen nur Zeitpunkte, Kategorie, Katalogeintrag und Priorität von Tickets – keine Inhalte, keine bearbeitende Person; Dauer-Erfahrungswerte erst ab 8 Vergleichstickets und nur als Quantile; Berechnung im Portal, keine externen Dienste |
| Anonymisierung statt Löschung | Abgeschlossene Tickets verlieren nach Fristablauf alle Inhalte und Personenbezüge; aggregierte Statistik bleibt möglich |
| Befristete Berechtigungen | Das Formular für VPN-Zugänge erzwingt ein Ablaufdatum; bei Mail- und Fileservice-Rechten prüft der Support die Befristung |

# Speicher- und Löschfristen

| Datenkategorie | Frist | Umsetzung |
|---|---|---|
| Ticketinhalte (Titel, Beschreibung, Formulardaten) abgeschlossener Tickets | **3 Jahre** nach Abschluss (`RETENTION_TICKET_DAYS=1095`) | Automatische **Anonymisierung** durch täglichen Löschlauf (`apply_retention`) |
| Begünstigte eines Gruppenantrags (Name, Personalnummer, E-Mail, Hinweis) | mit Anonymisierung des Tickets | Entfernung im selben Lauf (Trigger) |
| Benachrichtigungen im Portal | gelesen: **30 Tage**, ungelesen: **180 Tage**; bei Anonymisierung des Tickets sofort | Täglicher Löschlauf bzw. Trigger. Endet eine Verwalterrolle, bleiben bereits zugestellte Meldungen für die Person bis zu dieser Frist lesbar |
| Kommentare und interne Notizen | mit Anonymisierung des Tickets | Löschung im selben Lauf |
| Fahraufträge und Schäden | **3 Jahre** nach Rückgabe, Ablehnung oder Stornierung bzw. nach der Reparatur (`RETENTION_TICKET_DAYS`) | Namen, Ziele, Texte und zugehörige Dateien werden im täglichen Lauf entfernt; Fahrzeug, Zeitraum und Kilometer bleiben. Der Lauf arbeitet auch bei ausgeschaltetem Bereich |
| Raumbuchungen | **3 Jahre** nach dem Termin (`RETENTION_TICKET_DAYS`) | Löschung im täglichen Lauf |
| Termine beim UHD, gesperrte Zeiten | **3 Jahre** nach dem Termin (`RETENTION_TICKET_DAYS`) | Löschung im täglichen Lauf |
| Fehlzeiten des UHD | höchstens 24 Stunden, nur im Arbeitsspeicher | verfällt von selbst, spätestens beim Neustart |
| Bewertungskommentar (Zufriedenheit) | mit Anonymisierung des Tickets; die Sternezahl bleibt ohne Personenbezug für die Statistik | Löschung im selben Lauf |
| Feedback zum Portal | **365 Tage** nach dem Erledigt-Vermerk | Täglicher Löschlauf |
| Freischaltung als Abteilungsleitung, Vertretungsregelungen, Eintrag in der Pilotgruppe, Benachrichtigungen der Person | solange das Konto besteht; abgelehnte bzw. entzogene Freischaltungen können UHD/Administration jederzeit löschen | Beim Löschen des Kontos (von Hand oder automatisch wegen Inaktivität) sofort entfernt; zugleich werden die Rollen im Portal-Profil geleert, Verwalterrollen entzogen und offene Buchungen storniert |
| Pilotgruppe (Personalnummern) | bis zum Ende des Pilotbetriebs | Entfernen unter *Administration → Pilot & Feedback* |
| Grafana-Benutzerliste (Name, E-Mail der UHD/Admins) | bis zur Löschung in Grafana | Im Rahmen der quartalsweisen Rezertifizierung ausgeschiedene Konten in Grafana (*Verwaltung → Benutzer*) löschen; ohne Portal-Rolle ist keine Anmeldung mehr möglich |
| Benutzerprofile (Name, E-Mail, Benutzername) | 3 Jahre nach letzter Anmeldung, sofern keine offenen Tickets | Pseudonymisierung („Ehemalige Person“) im selben Lauf |
| Audit-Log-Einträge (einschließlich E-Mail-Adresse und Begründung in den Einträgen zur Kontolöschung) | **365 Tage** (`RETENTION_AUDIT_DAYS`) | Löschung im täglichen Lauf (einzige zulässige Löschung) |
| IP-Adressen im Audit-Log | **90 Tage** (`RETENTION_IP_DAYS`) | Feld wird geleert |
| Benutzerkonten ohne Anmeldung (Keycloak) | Sperre nach **90 Tagen**, Löschung nach **180 Tagen** ohne Anmeldung im Portal (`ACCOUNT_LOCK_AFTER_DAYS`, `ACCOUNT_DELETE_AFTER_DAYS`); Admin-Konten ausgenommen | Täglicher Lauf im Backend; gelöscht werden nur vom Lauf selbst gesperrte Konten, Tickets bleiben (Profil wird mit den Ticketfristen pseudonymisiert) |
| Keycloak-Anmeldeereignisse | 90 Tage | Realm-Einstellung `eventsExpiration` |
| Gesperrte, unplausible Registrierungen | 30 Tage nach Sperrung | Löschung in Keycloak im Rahmen der monatlichen Admin-Checkliste |
| System-/Containerprotokolle (journald) | 180 Tage | `MaxRetentionSec=180day` |
| Protokolle auf dem zentralen Log-Server | nach dem Konzept des Log-Servers *[Frist mit DSB festlegen]* | Löschung auf dem Log-Server |
| Lagerausgaben in der Admin-Werkbank | nach dem Konzept der Admin-Werkbank *[Frist mit DSB festlegen]* | Löschung in der Admin-Werkbank; der Löschlauf des Portals wirkt dort nicht |
| Datensicherungen | 30 Tage rollierend (`BACKUP_RETENTION_DAYS`) | Rotation im Backup-Skript; Löschungen wirken spätestens nach 30 Tagen auch in Backups |
| Darstellungspräferenz | bis zur Löschung durch den Nutzer | Browserdaten löschen |

**Begründung der 3-Jahres-Frist:** Nachweis von Hardware-Ausgaben und Berechtigungsfreigaben für Revision, Lizenz-Audits und Gewährleistung; Orientierung an der regelmäßigen Verjährungsfrist (§ 195 BGB). Kürzere Fristen sind über die Umgebungsvariablen konfigurierbar (Mindestwerte im Code: 30 bzw. 7 Tage). Steuer- oder handelsrechtlich relevante Belege (Rechnungen, Bestellungen) werden **nicht** im Portal, sondern in den dafür vorgesehenen Systemen aufbewahrt.

Die Ausführung des Löschlaufs wird im Audit-Log (`system.retention`) mit Anzahl der betroffenen Datensätze protokolliert.

# Betroffenenrechte

| Recht | Umsetzung |
|---|---|
| Information (Art. 13) | Datenschutzhinweis im Intranet und im Benutzerhandbuch (Muster im Anhang) |
| Auskunft (Art. 15) | Die Person sieht ihre Tickets jederzeit selbst. Die vollständige Auskunft erstellt die Administration auf Anforderung der/des DSB unter *Admin → Benutzer & Rollen* (Download-Symbol): eine Datei mit Konto, Profil, eigenen Tickets inkl. Formularangaben, Nachrichten und Verlauf, Freigaben, Benachrichtigungen, Feedback, Fahraufträgen, Raumbuchungen, Terminen beim UHD, Verwalterrollen und Protokolleinträgen – lesbar (HTML) oder maschinenlesbar (JSON). Handelnde Dritte erscheinen nur als Rolle; interne Notizen nur nach Auswahl und Prüfung (Art. 15 Abs. 4). Buchungen, die Verwalter nur mit dem Namen einer Person eingetragen haben, sind keinem Konto zugeordnet und stehen nicht in der Datei; sie sind bei Bedarf in Fahraufträgen, Raumbelegung und Terminkalender zu suchen. Ebenfalls nicht enthalten ist, ob ein UHD-Konto für Termine eingeteilt ist; das steht unter *Terminbuchung → Einstellungen* und ist bei UHD-Beschäftigten von Hand zu ergänzen. Jeder Export steht mit Vorgangsnummer im Audit-Log (`admin.user.data_export`). |
| Berichtigung (Art. 16) | Name/E-Mail im zentralen Verzeichnis bzw. Keycloak; Ticketinhalte über Kommentar oder Korrektur durch Administration |
| Löschung (Art. 17) | Automatische Fristen; vorzeitige Löschung/Anonymisierung einzelner Inhalte auf Antrag, sofern keine Aufbewahrungsgründe (Art. 17 Abs. 3 lit. b, e) entgegenstehen |
| Einschränkung (Art. 18) | Kennzeichnung durch Administration, Ausschluss aus Löschlauf nach Abstimmung mit DSB |
| Widerspruch (Art. 21) | Für auf Art. 6 Abs. 1 lit. f gestützte Verarbeitungen; Einzelfallprüfung durch DSB |
| Datenübertragbarkeit (Art. 20) | Maschinenlesbare Datei (JSON) über die Auskunftsfunktion unter *Admin → Benutzer & Rollen* |

Anfragen werden über die/den DSB koordiniert und innerhalb **eines Monats** beantwortet (Art. 12 Abs. 3 DSGVO). Die Identität der anfragenden Person wird über das Unternehmenskonto geprüft.

**Information nach Art. 13 im Portal:** Die Datenschutzerklärung (Vorlage: Anhang) erscheint beim ersten Login und nach jeder inhaltlichen Änderung; die Person bestätigt mit „Gelesen und akzeptiert“, dass sie sie zur Kenntnis genommen hat. Das ist **keine Einwilligung** nach Art. 6 Abs. 1 lit. a DSGVO – die Verarbeitung stützt sich auf die oben genannten Rechtsgrundlagen; gespeichert werden nur Version und Zeitpunkt (Nachweis der Information). Die Erklärung ist jederzeit über die Fußzeile der Startseite und – ohne Anmeldung – über die Anmeldeseite abrufbar. Den Text pflegt die Administration in Abstimmung mit der/dem DSB. **Der ausgelieferte Text im Portal nennt Fahrzeug-, Raum- und Terminbuchung noch nicht.** Vor dem Start dieser Bereiche ist er um den Absatz zu Buchungen aus dem Anhang zu ergänzen (*Admin → Mitteilungen → Datenschutzerklärung*, als neue Version).

# Auftragsverarbeitung und Dienstleister

* Das Portal wird **on-premises** auf unternehmenseigenen Servern betrieben; eine Auftragsverarbeitung findet im Regelbetrieb nicht statt.
* Werden externe Dienstleister für Betrieb, Wartung oder Fernsupport eingesetzt, ist vor Zugriffsgewährung ein **Vertrag nach Art. 28 DSGVO** abzuschließen; Zugriffe erfolgen ausschließlich über personalisierte Konten, MFA und protokolliert.
* Software-Komponenten (Keycloak, PostgreSQL, Node.js, nginx, React) sind Open-Source-Software, die lokal betrieben wird. Beim Bezug von Container-Images und Paketen werden **keine personenbezogenen Daten** übermittelt.

# Technische und organisatorische Maßnahmen (Art. 32 DSGVO)

Die Maßnahmen sind im *Informationssicherheitskonzept* detailliert beschrieben. Zusammenfassung:

| Schutzziel | Maßnahmen |
|---|---|
| **Vertraulichkeit – Zutritt** | Server im gesicherten Rechenzentrum, Zutrittskontrolle, Besucherregelung |
| **Vertraulichkeit – Zugang** | Single Sign-On (Keycloak), Passwortrichtlinie, MFA für privilegierte Rollen, Brute-Force-Schutz, SSH nur mit Schlüssel (Rate-Limit, optional nur aus dem Admin-Netz), gesperrter Root-Login |
| **Vertraulichkeit – Zugriff** | RBAC (user / first-level / admin), Objektberechtigungen, getrennte Datenbankrollen, Least Privilege für Container und Dienste |
| **Vertraulichkeit – Trennung** | Getrennte Datenbanken für Portal und Keycloak, segmentierte Container-Netze, eigener Keycloak-Realm |
| **Pseudonymisierung / Verschlüsselung** | Pseudonyme Benutzer-IDs, TLS 1.2/1.3, LUKS2-verschlüsselte Datenpartition, age-verschlüsselte Backups |
| **Integrität – Weitergabe** | TLS, HSTS, keine Übermittlung an Dritte |
| **Integrität – Eingabe** | Audit-Log (wer hat wann was geändert), Hash-Kette, unveränderliche Einträge, Verlauf je Ticket |
| **Verfügbarkeit & Belastbarkeit** | Healthchecks, automatische Neustarts, Ressourcenlimits, Rate Limiting, USV/Redundanz des Rechenzentrums |
| **Wiederherstellbarkeit** | Tägliche Backups, dokumentiertes Restore-Verfahren, quartalsweiser Restore-Test |
| **Regelmäßige Überprüfung** | Monatlicher Härtungsnachweis (`verify.sh`), Audit-Integritätsprüfung, jährliche Überprüfung dieses Konzepts, Penetrationstest |

# Datenschutz-Folgenabschätzung (Schwellwertanalyse)

| Kriterium (WP 248 / DSK-Liste) | Bewertung |
|---|---|
| Bewertung/Scoring, Profiling | Nein |
| Automatisierte Entscheidungen mit Rechtswirkung | Nein – alle Entscheidungen treffen Menschen |
| Systematische Überwachung | Nein – Protokollierung dient der IT-Sicherheit, keine Verhaltensauswertung (Betriebsvereinbarung) |
| Besondere Kategorien / höchstpersönliche Daten | Nicht planmäßig |
| Umfangreiche Verarbeitung | Mittel (Beschäftigte eines Unternehmens) |
| Zusammenführung von Datensätzen | Nein |
| Schutzbedürftige Betroffene (Beschäftigte) | Ja |
| Innovative Technologie | Nein |

**Ergebnis:** Es ist lediglich ein Kriterium (Beschäftigte als schutzbedürftige Gruppe) erfüllt; ein voraussichtlich hohes Risiko i. S. v. Art. 35 DSGVO liegt nicht vor. Eine DSFA ist derzeit **nicht erforderlich**. Die 2026 ergänzten Datei-Uploads bei Fahraufträgen sind auf Fahrzeugdokumente beschränkt; die Bewertung dazu bestätigt die/der DSB. Die Bewertung ist zu wiederholen, wenn personenbezogene Auswertungen von Bearbeitenden, weitere Datei-Uploads, KI-gestützte Klassifizierung oder Schnittstellen zu HR-Systemen ergänzt werden.

# Verletzungen des Schutzes personenbezogener Daten

1. Feststellung (z. B. durch Support, Monitoring, Hinweis von Beschäftigten) → **unverzügliche Meldung** an DSB und ISB.
2. Bewertung von Art, Umfang und Risiko für die Betroffenen durch DSB (gemeinsam mit ISB).
3. Meldung an die zuständige Aufsichtsbehörde **binnen 72 Stunden** nach Bekanntwerden, sofern ein Risiko nicht unwahrscheinlich ist (Art. 33 DSGVO).
4. Benachrichtigung der Betroffenen bei voraussichtlich hohem Risiko (Art. 34 DSGVO).
5. Dokumentation jeder Verletzung (auch nicht meldepflichtiger) im Vorfallregister (Art. 33 Abs. 5).

Technische Unterstützung: Das Audit-Log ermöglicht die Feststellung, wer wann auf welche Tickets zugegriffen bzw. sie verändert hat; Keycloak-Ereignisse zeigen Anmeldungen und Fehlversuche.

# Anhang: Muster-Datenschutzhinweis für Beschäftigte

> **Datenschutzhinweis zum IT-Service-Portal**
>
> Im IT-Service-Portal verarbeiten wir Ihren Namen, Ihre Benutzerkennung, Ihre E-Mail-Adresse und Ihre Portal-Rolle (aus der zentralen Anmeldung) sowie die von Ihnen eingegebenen Angaben zu Ihren IT-Anfragen und die Kommunikation mit dem IT-Support. Zweck ist die Bearbeitung Ihrer Anfragen und die Bereitstellung Ihrer Arbeitsmittel (Art. 6 Abs. 1 lit. b DSGVO) sowie die Sicherheit unserer IT-Systeme (Art. 6 Abs. 1 lit. c i. V. m. Art. 32, lit. f DSGVO). Zur Sicherheit protokollieren wir Anmeldungen und Änderungen einschließlich IP-Adresse; IP-Adressen werden nach 90 Tagen, Protokolleinträge nach einem Jahr gelöscht. Abgeschlossene Tickets werden nach drei Jahren anonymisiert.
>
> Freiwillig können Sie Ihre Zufriedenheit mit einem gelösten Ticket bewerten und Feedback zum Portal geben – auf Wunsch ohne Namen. Kennzahlen werden nur zusammengefasst ausgewertet.
>
> Wenn Sie über das Portal ein Dienstfahrzeug, einen Raum oder einen Termin beim IT-Support buchen, verarbeiten wir Ihren Namen, den Zeitraum und Ihre Angaben dazu (z. B. Fahrtziel, Anlass oder Anliegen, bei Fahrzeugen auch Kilometerstand und Schäden), um Fahrzeuge, Räume und Termine zu verwalten (Art. 6 Abs. 1 lit. f DSGVO). Andere Mitarbeitende sehen nur, ob etwas frei oder belegt ist. Raumbuchungen und Termine werden drei Jahre nach dem Termin gelöscht, Fahraufträge und Schäden drei Jahre nach Abschluss anonymisiert. *[Nur bei Kopplung mit der Admin-Werkbank:]* Für die Terminplanung nutzen wir von Beschäftigten des IT-Supports die Tage, an denen sie nicht vor Ort sind, ohne Angabe des Grundes.
>
> Zugriff haben Sie selbst (eigene Tickets und Buchungen), der IT-Support, die Portal-Administration und bei Buchungen die für Fahrzeuge, Räume oder Termine zuständigen Personen. Eine Weitergabe an Dritte erfolgt nicht. Eine Leistungs- oder Verhaltenskontrolle findet nicht statt.
>
> Sie haben das Recht auf Auskunft, Berichtigung, Löschung, Einschränkung der Verarbeitung, Widerspruch sowie Beschwerde bei einer Aufsichtsbehörde. Kontakt: *[Datenschutzbeauftragte/r]*.

# Änderungshistorie

| Version | Datum | Änderung | Freigabe |
|---|---|---|---|
| 1.0 | November 2026 | Erstfassung | DSB (ausstehend) |
| 1.1 | November 2026 | Bestellformulare v3: zusätzlich Personalnummer und Abteilung in jedem Formular, Seriennummern, Standortdaten, Telefonnummer für Rückfragen; Onboarding ersetzt „Neues Benutzerkonto“ (keine Referenzperson mehr) | DSB (ausstehend) |
| 1.2 | November 2026 | Gruppenanträge (Liste begünstigter Personen bzw. Abteilung, Sicht der Begünstigten), Benachrichtigungen im Portal mit Löschfristen | DSB (ausstehend) |
| 1.3 | Dezember 2026 | Personalnummer als Anmeldename bei Registrierung (und Vorbelegung in Formularen), Benachrichtigungen durch Nutzende löschbar, Anzeige des 2FA-Status von UHD-/Admin-Konten für Administratoren | DSB (ausstehend) |
| 1.4 | Dezember 2026 | Datenschutzerklärung im Portal mit Bestätigung der Kenntnisnahme, Grafana (anonymisierte Sichten), Freischaltung von Abteilungsleitungen, Freigabe im Portal, Ticket im Auftrag, Zufriedenheit, Feedback zum Portal, Pilotgruppe, Hilfe-Assistent, Prognosen und XML-Export; zugehörige Fristen | DSB (ausstehend) |
| 1.5 | Dezember 2026 | Auskunft nach Art. 15 als Datei im Portal (HTML/JSON, Handelnde Dritte nur als Rolle, interne Notizen nur nach Prüfung), Test-Tickets nur mit Kennzeichnung und ohne Benachrichtigungen | DSB (ausstehend) |
| 1.6 | Dezember 2026 | Löschen eines Kontos entfernt Freischaltung, Vertretungen, Pilot-Eintrag und Benachrichtigungen; Inhalt der Audit-Einträge zur Kontolöschung (E-Mail, Begründung) benannt; Seite *Links* (keine personenbezogenen Daten) | DSB (ausstehend) |
| 1.7 | Dezember 2026 | Admin-Werkbank und zentraler Log-Server als interne Empfänger, Lagerausgabe und Vertretungen als Datenkategorien, Datenübertragbarkeit über die Auskunftsdatei (JSON), Befristung von Berechtigungen richtiggestellt, Anzeigezustände im Browser | DSB (ausstehend) |
| 1.8 | Dezember 2026 | Trennung von UHD und Administration nach Dienststellen: Dienststelle als Merkmal von Ticket und Person (einmal selbst gewählt), Zuordnung der UHD- und Admin-Konten, engerer Empfängerkreis | DSB (ausstehend) |
| 1.9 | Dezember 2026 | Statistik je Dienststelle mit Schutz kleiner Dienststellen (mindestens drei beteiligte Personen); Grafana nur mit Sicht auf alle Dienststellen | DSB (ausstehend) |
| 1.10 | Dezember 2026 | Einsicht in andere Dienststellen je UHD- und Admin-Konto beschränkbar (engerer Empfängerkreis); Übermittlung dieser Beschränkung an die Admin-Werkbank | DSB (ausstehend) |
| 1.11 | Dezember 2026 | Einsicht in andere Dienststellen nur noch am *Hauptstandort* möglich (engerer Empfängerkreis) | DSB (ausstehend) |
| 1.12 | Dezember 2026 | Dienststelle wird schon bei der Registrierung angegeben (Speicherung in Keycloak und im Portal) | DSB (ausstehend) |
| 1.13 | Dezember 2026 | Trennung nach Dienststellen zurückgestellt (1.8 bis 1.12): UHD und Administration sehen wieder alle Tickets. Bereits gespeicherte Dienststellen liegen ungenutzt in der Datenbank, stehen in der Auskunftsdatei und werden mit dem Konto gelöscht | DSB (ausstehend) |
| 1.14 | Dezember 2026 | Fahraufträge und Raumbuchung (Z6): Datenkategorien, Empfänger, Rechtsgrundlage, Fristen, Dateien zu Fahrzeugen | DSB (ausstehend) |
| 1.15 | Dezember 2026 | Terminbuchung beim UHD (Z6): Datenkategorien, Empfänger, Rechtsgrundlage, Fristen; Fehlzeiten aus der Admin-Werkbank | DSB (ausstehend) |
| 1.16 | Dezember 2026 | Verwalterrollen für Fahrzeuge, Räume und Termine: Terminverwalter als Empfänger der Terminbuchung | DSB (ausstehend) |
| 1.17 | Dezember 2026 | Raumbuchungen und Termine, die Verwalter für andere eintragen: nur Name, ohne Keycloak-ID | DSB (ausstehend) |
| 1.18 | Dezember 2026 | Muster-Datenschutzhinweis um Buchungen ergänzt, Hinweis zur Datenschutzerklärung im Portal; betroffene Personen, Einteilung für UHD-Termine, Grenzen der Auskunftsdatei, Empfehlungen zur Betriebsvereinbarung | DSB (ausstehend) |
