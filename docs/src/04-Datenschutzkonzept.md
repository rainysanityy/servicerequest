---
title: "Datenschutzkonzept"
subtitle: "IT-Service-Request-Portal – Verarbeitung personenbezogener Daten nach DSGVO/BDSG"
version: "1.21"
date: "Januar 2027"
classification: "Intern"
audience: "Datenschutzbeauftragte/r, Service Owner, IT-Leitung, Personalvertretung"
---

# Einleitung

## Zweck des Dokuments

Dieses Datenschutzkonzept beschreibt, welche personenbezogenen Daten das IT-Service-Request-Portal (*Portal*) zu welchen Zwecken und auf welcher Rechtsgrundlage verarbeitet, wie lange sie gespeichert werden und mit welchen technischen und organisatorischen Maßnahmen (TOM) sie geschützt sind. Es ist Grundlage für den Eintrag im **Verzeichnis von Verarbeitungstätigkeiten** (Art. 30 DSGVO), die Information der Beschäftigten (Art. 13 und 14 DSGVO) und die Beteiligung der Personalvertretung.

Das Konzept geht davon aus, dass eine **öffentliche Stelle des Bundes** das Portal betreibt (Bundesbehörde oder Dienststelle der Bundeswehr). Rechtsgrundlagen, Beteiligungsrechte und Aufsicht sind darauf zugeschnitten.

::: info
Dieses Konzept ist eine fachlich-technische Vorlage. Die abschließende rechtliche Bewertung, vor allem der Rechtsgrundlagen und Fristen, trifft die/der Datenschutzbeauftragte (DSB). Die Freigabe steht aus (siehe *Änderungshistorie*).
:::

## Verantwortlichkeit

| Rolle | Angabe |
|---|---|
| Verantwortlicher (Art. 4 Nr. 7 DSGVO) | *[Dienststelle, Anschrift, Leitung]* |
| Datenschutzbeauftragte/r | *[Name, Kontakt]* |
| Fachlich verantwortlich (Service Owner) | *[IT-Service-Management]* |
| Technisch verantwortlich | *[IT-Betrieb]* |

## Grundsätze (Art. 5 DSGVO)

| Grundsatz | Umsetzung im Portal |
|---|---|
| Rechtmäßigkeit, Transparenz | *Rechtsgrundlagen*, Datenschutzerklärung im Portal (Vorlage im Anhang), Dienstvereinbarung |
| Zweckbindung | Daten ausschließlich zur Bearbeitung von IT-Anfragen, zur Verwaltung von Buchungen und zur IT-Sicherheit; **keine Leistungs- oder Verhaltenskontrolle** |
| Datenminimierung | Nur Token-Basisdaten, Formulare mit notwendigen Feldern, keine Datei-Uploads an Tickets, kein Tracking |
| Richtigkeit | Name und E-Mail-Adresse werden bei jeder Anmeldung aus dem Anmeldedienst (Keycloak) aktualisiert |
| Speicherbegrenzung | Automatische Anonymisierung und Löschung (*Speicher- und Löschfristen*) |
| Integrität und Vertraulichkeit | *Technische und organisatorische Maßnahmen*, Informationssicherheitskonzept |
| Rechenschaftspflicht | Dieses Konzept, Audit-Log, Verzeichnis der Verarbeitungstätigkeiten |

# Beschreibung der Verarbeitung

## Zwecke

| Nr. | Zweck |
|---|---|
| Z1 | Entgegennahme, Bearbeitung und Dokumentation von IT-Anfragen (Onboarding, Hardware, Neuinstallation, Umzug, LAN-Port, Software, Telefonie, Berechtigungen für Mail und Fileservice, VPN, virtuelle Maschinen, Zertifikate, Störungen) |
| Z2 | Kommunikation zwischen anfragender Person und IT-Support zum jeweiligen Ticket |
| Z3 | Nachvollziehbarkeit von Freigaben und Berechtigungsvergaben (Revisionssicherheit, IT-Compliance) |
| Z4 | Gewährleistung der Informationssicherheit (Authentisierung, Zugriffskontrolle, Protokollierung, Missbrauchserkennung) |
| Z5 | Steuerung des IT-Service (SLA-Fristen, zusammengefasste Kennzahlen **ohne** Personenbezug zu Bearbeitenden) |
| Z6 | Verwaltung von Dienstfahrzeugen (Buchung, Ausgabe, Rückgabe, Schäden) sowie Buchung von Besprechungsräumen und Terminen beim UHD, sofern der jeweilige Bereich eingeschaltet ist |

## Betroffene Personen

* Beschäftigte, die Anfragen stellen (Beamtinnen und Beamte, Tarifbeschäftigte, Soldatinnen und Soldaten, Auszubildende sowie weitere Personen mit einem Konto der Dienststelle),
* Beschäftigte des IT-Supports (bei der Terminbuchung auch deren Abwesenheitstage) und der Portal-Administration,
* Fahrerinnen und Fahrer von Dienstfahrzeugen, Personen, die Räume oder Termine buchen oder für die gebucht wird, sowie Fahrzeug-, Raum- und Terminverwalter,
* in Formularen benannte Dritte: Vorgesetzte und andere freigebende Personen (E-Mail-Adresse; bei Freigabe im Portal zusätzlich Entscheidung, Zeitpunkt und Kommentar) sowie Personen, für die Berechtigungen oder Geräte beantragt werden (Personalnummer, Abteilung; bei Gruppenanträgen je Person Name, Personalnummer und/oder dienstliche E-Mail-Adresse sowie Umsetzungsstand),
* künftige Beschäftigte, für die vor dem Eintritt ein Onboarding beantragt wird (Personalnummer, Abteilung, benötigte Hardware und Berechtigungen).

## Datenkategorien

Die Tabellen sind nach den Bereichen des Portals geordnet. Die Spalte *Zweck* verweist auf die Zwecke Z1 bis Z6.

**Konto und Anmeldung**

| Kategorie | Datenfelder | Quelle | Zweck |
|---|---|---|---|
| Identitätsdaten | Keycloak-Kennung (`sub`), Benutzername (bei neuen Konten die Personalnummer), Anzeigename, E-Mail-Adresse, Rollen im Portal, erster und letzter Zugriff | ID-Token und Access-Token (Keycloak) | Z1, Z2, Z4 |
| Registrierungsdaten | Vorname, Nachname, dienstliche E-Mail-Adresse, Personalnummer als Anmeldename, Zeitpunkt der Registrierung | betroffene Person (Selbstregistrierung in Keycloak) | Z1, Z4 |
| Authentisierungsdaten | Anmeldeereignisse, Fehlversuche, IP-Adresse, Sitzungen, Stand der Zwei-Faktor-Anmeldung; Passwort-Hash und TOTP-Geheimnis liegen ausschließlich in Keycloak | Keycloak | Z4 |
| Bestätigung der Datenschutzerklärung | bestätigte Version und Zeitpunkt je Konto; Audit-Eintrag | Klick der Person beim ersten Login | Z3 (Nachweis der Information nach Art. 13) |
| Pilotgruppe | Personalnummer, Notiz, wer den Eintrag wann angelegt hat | Administration | Z4 (Zugriffskontrolle) |
| Rollen Fahrzeug-, Raum- und Terminverwalter, Zuweisung zu Räumen | Keycloak-Kennung, Name und Benutzername der Personen; gelöscht mit dem Konto | Administration | Z4 |

**Tickets und Anträge**

| Kategorie | Datenfelder | Quelle | Zweck |
|---|---|---|---|
| Ticketdaten | Ticketnummer, Kategorie, Katalogeintrag, Titel, Beschreibung, Status, Priorität, Zuweisung, Zeitstempel, SLA-Fristen, Wiedervorlage (Zeitpunkt, Grund), bei Anlage im Auftrag die anlegende Person (UHD oder Administration) | Eingabe der Person / Support | Z1, Z5 |
| Antragsdaten | **Personalnummer**, E-Mail-Adresse der antragstellenden Person (vorbelegt aus dem Konto) und Abteilung; in acht der zwölf mitgelieferten Formulare, nicht bei Software, VPN-Zugang, virtueller Maschine und allgemeiner Anfrage | Eingabe der Person | Z1, Z3 |
| Formulardaten | z. B. benötigte Hardware, Seriennummern, Liegenschaft, Gebäude, Raum und LAN-Dose, Dienstposten, Telefonnummer für Rückfragen, Wunschrufnummer, Postfach oder Laufwerk mit Recht (Lesen/Schreiben), Hostname, VM-Spezifikation, Zertifikatsdaten (Art, Anliegen, Servername), Begründung, Anmerkungen | Eingabe der Person | Z1, Z3 |
| Daten neuer Beschäftigter | Personalnummer, Abteilung, benötigte Hardware, Berechtigungen für Mail und Fileservice, Anmerkungen (z. B. Eintrittsdatum) | Eingabe der Führungskraft oder Assistenz | Z1, Z3 |
| Daten Dritter | E-Mail-Adresse der freigebenden oder technisch verantwortlichen Person, Benutzerkennung der berechtigten Person oder Referenzperson; bei Gruppenanträgen je Person Name, Personalnummer und/oder E-Mail-Adresse, Hinweis und Umsetzungsstand | Eingabe der Person | Z1, Z3 |
| Kommunikationsdaten | Nachrichten, interne Notizen, Verlaufsereignisse | Person / Support | Z2, Z3 |
| Benachrichtigungen | Empfänger, Ereignis, Ticketnummer und Titel bzw. Buchung, auslösende Person, Zeitpunkt, gelesen am | System | Z1, Z2, Z6 |

**Freigaben**

| Kategorie | Datenfelder | Quelle | Zweck |
|---|---|---|---|
| Freigabe eines Antrags | E-Mail-Adresse der freigebenden Person, Entscheidung, Zeitpunkt, Kommentar | Antrag / freigebende Person | Z3 |
| Freischaltung als Abteilungsleitung | Status, angegebene Abteilung, optionaler Hinweis, Zeitpunkte, entscheidende Person (UHD oder Administration) und Begründung; gelöscht mit dem Konto | Antrag der Person / Entscheidung von UHD oder Administration | Z3, Z4 |
| Vertretung bei Freigaben | E-Mail-Adressen der freigebenden Person und der Vertretung, Zeitraum | Eintrag der freigebenden Person | Z3 |

**Buchungen** (jeder Bereich ist abschaltbar)

| Kategorie | Datenfelder | Quelle | Zweck |
|---|---|---|---|
| Fahraufträge | Fahrer/in (Name, bei eigener Buchung Keycloak-Kennung), Abteilung, Ziel, Zweck, Zeitraum, Personenzahl, Kilometer- und Tankstand, Bemerkungen, auf Wunsch der KFZ-Stelle ein PDF dazu; bei Schäden meldende Person, Beschreibung und Fotos. Der Führerschein wird bei der Ausgabe nur vorgezeigt; das Portal speichert weder Kopie noch Nummer | Eingabe der Person / KFZ-Stelle | Z6 |
| Raumbuchungen | buchende Person (Name, Keycloak-Kennung; bei Eintrag durch Raumverwalter nur der Name), Raum, Zeitraum, Anlass, Personenzahl, Bemerkung | Eingabe der Person | Z6 |
| Termine beim UHD | buchende Person (Name, Keycloak-Kennung; bei Eintrag durch UHD oder Terminverwalter nur der Name), Zeitraum, Anliegen, Bemerkung, bei Absage Nachricht des UHD | Eingabe der Person / UHD | Z6 |
| Einteilung für Termine beim UHD | Keycloak-Kennung der UHD-Konten, die Termine übernehmen (ohne Auswahl alle) | Administration | Z6 |

**Rückmeldungen**

| Kategorie | Datenfelder | Quelle | Zweck |
|---|---|---|---|
| Zufriedenheit | 1 bis 5 Sterne, optionaler Kommentar, Zeitpunkt; einmal je Ticket, freiwillig | Eingabe der anfragenden Person | Z5 |
| Feedback zum Portal | Stimmung, Freitext, aufgerufene Seite, Zeitpunkt, verfassende Person (entfällt bei „ohne Namen“), Erledigt-Vermerk | Eingabe der Person | Z4, Verbesserung des Portals |

**Protokolle**

| Kategorie | Datenfelder | Quelle | Zweck |
|---|---|---|---|
| Audit-Daten | Akteur (Kennung, Name, Rollen), Aktion, Objekt, Ergebnis, Zeitpunkt, Request-ID, IP-Adresse; bei Sperre, Rollenwechsel und Löschung eines Kontos zusätzlich die eingegebene Begründung (Freitext), bei der Löschung außerdem die E-Mail-Adresse des gelöschten Kontos (Nachweis, wessen Konto gelöscht wurde) | System | Z3, Z4 |
| Technische Protokolle | IP-Adresse, Zeit, Pfad (ohne Parameter), Statuscode, User-Agent | Reverse Proxy, Backend | Z4 |
| Verwaltungsereignisse in Keycloak | wer welches Konto wann wie geändert hat (z. B. Passwort zurückgesetzt, Rolle vergeben), mit IP-Adresse | Keycloak | Z3, Z4 |

**Kopplung mit der Admin-Werkbank** (nur bei eingeschalteter Kopplung; Vorgabe: aus)

| Kategorie | Datenfelder | Quelle | Zweck |
|---|---|---|---|
| Lagerausgabe | Name der empfangenden Person, bei Ausgabe an die anfragende Person zusätzlich deren Keycloak-Kennung und Anmeldename; Ticketnummer, Artikel oder Seriennummer, Menge, Notiz, Anmeldename der ausgebenden Person | UHD / Administration | Z1, Z3 |
| Fehlzeiten des UHD | Keycloak-Kennung oder Name und Tage, an denen die Person nicht vor Ort ist, ohne Art und Grund; nur im Arbeitsspeicher | Admin-Werkbank | Z6 |

**Ohne Personenbezug oder nur auf dem eigenen Gerät**

| Kategorie | Datenfelder | Quelle | Zweck |
|---|---|---|---|
| Links für Mitarbeitende | Titel, Adresse, Notiz, Kategorie; keine personenbezogenen Daten. Wer einen Link geändert hat, steht nur im Audit-Log | UHD / Administration | Bedienkomfort |
| Präferenzen | Farbmodus, Blur-, Acryl- und Körnungseffekt, gelesene Neuigkeiten, ausgeblendete Hinweise, Desktop-Hinweise an oder aus (nur im Browser, `localStorage`) | Endgerät | Bedienkomfort |

**Besondere Kategorien (Art. 9 DSGVO)** werden nicht planmäßig verarbeitet. Freitextfelder enthalten den Hinweis, keine sensiblen Daten und keine Zugangsdaten einzutragen. Werden dennoch z. B. Gesundheitsangaben eingetragen (etwa zur Begründung ergonomischer Hardware), bewertet der Support, ob die Angabe erforderlich ist, und veranlasst wenn nötig die Entfernung durch die Administration.

## Empfänger und Zugriff

| Empfänger | Umfang |
|---|---|
| Anfragende Person | eigene Tickets mit den öffentlichen Nachrichten (keine internen Notizen), eigene Buchungen |
| Begünstigte eines Gruppenantrags | Status des Antrags und der eigene Eintrag |
| Freigebende Personen (freigeschaltete Abteilungsleitungen und deren Vertretung) | im Menü *Freigaben* die Angaben der zur Freigabe anstehenden Anträge mit Name und E-Mail-Adresse der anfragenden Person, bei Gruppenanträgen die Liste der Personen. Ohne freigeschaltetes Konto holt der Support die Freigabe außerhalb des Portals ein |
| User Help Desk (UHD, Rolle `first-level`) | alle Tickets mit internen Notizen, E-Mail-Adresse der anfragenden Person sowie Sternebewertung und Bewertungskommentar am Ticket; die Kontenliste (Name, Anmeldename, E-Mail-Adresse, Rolle, Status); Anträge auf Freischaltung als Abteilungsleitung mit Abteilung und Hinweis; alle Termine beim UHD mit Person und Anliegen, aus den Fehlzeiten nur die Zahl der Anwesenden je Tag |
| Portal-Administration (Rolle `admin`) | zusätzlich Audit-Log (mit IP-Adressen bis zur Löschfrist), Benutzer- und Rollenverwaltung mit letzter Anmeldung und Stand der Zwei-Faktor-Anmeldung, Feedback zum Portal (Name nur, wenn nicht „ohne meinen Namen“ gesendet), die letzten Bewertungskommentare in der Statistik und alle Buchungen |
| Fahrzeugverwalter | alle Fahraufträge, Fahrzeuge, Schäden und Dateien |
| Raumverwalter | die Buchungen der zugewiesenen Räume mit Person und Anlass |
| Terminverwalter | alle Termine beim UHD mit Person und Anliegen; aus den Fehlzeiten nur die Zahl der Anwesenden je Tag |
| IT-Betrieb (Server-Administration) | technischer Zugriff auf Datenbank und Datensicherungen bei Wartung und Störungsbeseitigung, protokolliert (auditd, sudo-I/O-Log) |
| Grafana (Kennzahlen; UHD lesend, Administration bearbeitend) | nur anonymisierte Sichten: je Ticket Kategorie, Katalogeintrag, Priorität, Status, Zeitpunkte auf volle Stunden gerundet, Reaktions- und Lösungsdauer, SLA eingehalten, Freigabeergebnis, Gruppengröße, Wiedereröffnungen, Anzahl öffentlicher Nachrichten, Sternebewertung. Keine Ticketnummern, Kennungen, Personen, E-Mail-Adressen, Titel, Texte oder Bewertungskommentare; technisch durch die Datenbankrolle `portal_grafana` erzwungen. In Grafana selbst gespeichert: Benutzername, Name und E-Mail-Adresse der angemeldeten Personen aus UHD und Administration (Volume `grafana_data`) |
| Zentraler Keycloak (internes System, sofern eingerichtet; sonst eigener Keycloak im Portal) | Registrierungs- und Authentisierungsdaten, Anmelde- und Verwaltungsereignisse (siehe *Datenkategorien*). Das Portal, die Admin-Werkbank und der vCenter-Bastion nutzen dort dieselben Konten; die Administration des Keycloak sieht alle |
| Admin-Werkbank (internes System, nur bei eingeschalteter Kopplung) | Daten der Lagerausgabe (siehe *Datenkategorien*). Beim Öffnen des Tickets fragt das Portal mit Ticketnummer und Keycloak-Kennung ab, was ausgegeben wurde und welche Geräte die anfragende Person hat. Keine Ticketinhalte, keine Verbindung der Datenbanken |
| Zentraler Log-Server (internes System, sofern eingerichtet) | Journal, auditd und Container-Protokolle einschließlich IP-Adressen, verschlüsselt per TLS |

Den Zugriff auf Passwort und Zwei-Faktor-Anmeldung regelt das Portal nach Rolle: Der UHD setzt sie nur für Konten ohne erweiterte Rechte zurück, also für Mitarbeitende einschließlich der Fahrzeug-, Raum- und Terminverwalter. Konten der Administration, des UHD und Konten mit Rechten in der Admin-Werkbank setzt nur die Administration zurück.

Eine Übermittlung an Dritte außerhalb der Dienststelle oder in Drittländer findet **nicht** statt. Das Portal lädt keine externen Ressourcen (Schriften, Skripte, CDNs, Analyse-Dienste).

## Cookies und Endgerätezugriff

Das Portal setzt **keine Tracking- oder Analyse-Cookies**. Keycloak verwendet technisch notwendige Sitzungscookies für die Anmeldung, Grafana für die Kennzahlenansicht von UHD und Administration. Portal und Anmeldeseite speichern die Darstellungspräferenz (Farbmodus, Blur-, Acryl- und Körnungseffekt), das Portal außerdem Anzeigezustände (gelesene Neuigkeiten, ausgeblendete Hinweise, Desktop-Hinweise) im `localStorage` des Browsers. Beides ist für den ausdrücklich gewünschten Dienst unbedingt erforderlich (§ 25 Abs. 2 Nr. 2 TDDDG); eine Einwilligung ist nicht erforderlich. Zugriffstoken werden nur im Arbeitsspeicher gehalten.

# Rechtsgrundlagen

| Verarbeitung | Rechtsgrundlage | Erläuterung |
|---|---|---|
| Bearbeitung von IT-Anfragen (Z1, Z2) | Art. 6 Abs. 1 lit. e, Abs. 3 DSGVO i. V. m. § 3 BDSG | Arbeitsmittel und Berechtigungen bereitzustellen gehört zu einem geordneten Dienstbetrieb; ohne funktionierende IT kann die Dienststelle ihre Aufgaben nicht erfüllen |
| Daten Dritter in Formularen (freigebende, berechtigte und begünstigte Personen) | wie oben | Geordnete Freigabe- und Berechtigungsverfahren; die Betroffenen werden über die Datenschutzerklärung informiert (Art. 14 DSGVO) |
| Nachweis von Freigaben und Berechtigungen (Z3) | Art. 6 Abs. 1 lit. e, Abs. 3 DSGVO i. V. m. § 3 BDSG; Art. 6 Abs. 1 lit. c DSGVO, soweit eine Rechtsvorschrift den Nachweis verlangt | Revision, IT-Compliance, Sicherheitsanforderungen (z. B. Art. 32 DSGVO) |
| Sicherheitsprotokollierung, Authentisierung (Z4) | Art. 6 Abs. 1 lit. c i. V. m. Art. 32 DSGVO; Art. 6 Abs. 1 lit. e DSGVO i. V. m. § 3 BDSG | Sicherheit der Verarbeitung, Erkennen von Missbrauch |
| Zusammengefasste Service-Kennzahlen (Z5) | Art. 6 Abs. 1 lit. e, Abs. 3 DSGVO i. V. m. § 3 BDSG | Steuerung des IT-Service; nur zusammengefasst |
| Fahraufträge und Raumbuchung (Z6) | Art. 6 Abs. 1 lit. e, Abs. 3 DSGVO i. V. m. § 3 BDSG, ggf. Dienstvereinbarung | Geordnete Nutzung, Haftung und Verkehrssicherheit der Dienstfahrzeuge, Raumplanung |
| Terminbuchung beim UHD (Z6) | wie Fahraufträge; für die Fehlzeiten der Beschäftigten ggf. Dienstvereinbarung | Planbare Termine und deren Besetzung |
| Feedback zum Portal, Zufriedenheitsbewertung | Art. 6 Abs. 1 lit. e, Abs. 3 DSGVO i. V. m. § 3 BDSG | Verbesserung des Portals und des IT-Service; die Angabe ist freiwillig, Feedback geht auch ohne Namen |
| Speicherung der Darstellungspräferenz im Browser | § 25 Abs. 2 Nr. 2 TDDDG | Unbedingt erforderlich für die gewünschte Darstellung |

Auf ein berechtigtes Interesse (Art. 6 Abs. 1 lit. f DSGVO) können sich Behörden bei der Erfüllung ihrer Aufgaben nicht stützen. Auf eine Einwilligung (lit. a) oder einen Vertrag (lit. b) stützt sich die Verarbeitung nicht.

::: warning
**Hinweis zu § 26 BDSG:** Nach dem Urteil des EuGH vom 30.03.2023 (C-34/21) ist § 26 Abs. 1 BDSG als „spezifischere Vorschrift“ im Sinne von Art. 88 DSGVO nur eingeschränkt tragfähig. Dieses Konzept stützt sich deshalb, wie die Datenschutzerklärung im Anhang, unmittelbar auf Art. 6 DSGVO und § 3 BDSG. Die/der DSB prüft die aktuelle Rechtslage.
:::

## Beteiligung der Personalvertretung

Das Portal ist objektiv geeignet, Verhalten oder Leistung von Beschäftigten zu überwachen (Audit-Log, Bearbeitungszeiten). Vor der Einführung ist deshalb die Personalvertretung zu beteiligen: Der Personalrat bestimmt nach § 80 Abs. 1 Nr. 21 BPersVG mit, für Soldatinnen und Soldaten die Vertrauensperson nach § 25 Abs. 3 Nr. 4 SBG. Empfohlene Regelungen für eine Dienstvereinbarung:

* Ausschluss der Leistungs- und Verhaltenskontrolle; Auswertungen nur zusammengefasst auf Team- oder Kategorieebene,
* Zugriff auf das Audit-Log nur durch die Rolle `admin` und nur anlassbezogen (Sicherheitsvorfall, Revision, Betroffenenanfrage),
* Vier-Augen-Prinzip und Information der Personalvertretung bei personenbezogenen Auswertungen im Verdachtsfall,
* Nutzung der Fehlzeiten des UHD nur, um buchbare Zeiten zu berechnen; angezeigt wird nur die Zahl der Anwesenden,
* Fahraufträge (Ziele, Kilometer, Schäden) nur zur Fahrzeugverwaltung, nicht zur Verhaltenskontrolle,
* Speicherfristen gemäß *Speicher- und Löschfristen*.

# Datenschutz durch Technikgestaltung (Art. 25 DSGVO)

| Maßnahme | Wirkung |
|---|---|
| Pseudonyme Schlüssel | Datensätze verweisen auf die Keycloak-Kennung (`sub`) statt auf Name oder E-Mail-Adresse |
| Minimale Token-Claims | Nur `sub`, Benutzername, Name, E-Mail-Adresse und Rollen; weitere Attribute (Abteilung, Kostenstelle) werden nicht aus dem Anmeldedienst übernommen |
| Rollenabhängige Sichten | Mitarbeitende sehen nur eigene Tickets; interne Notizen und E-Mail-Adressen sieht nur der Support; Begünstigte eines Gruppenantrags sehen nur den Status und ihren eigenen Eintrag |
| Benachrichtigungen ohne E-Mail | Hinweise nur im Portal (optional als Browser-Hinweis auf dem eigenen Gerät); kein Mailversand. Meldungen enthalten nur Ticketnummer, Titel und Ereignis bzw. die Buchung. Jede Person kann eigene Meldungen jederzeit löschen |
| Verwalter-Meldungen nur während der Aufgabe | Meldungen über Buchungen anderer sehen Fahrzeug-, Raum- und Terminverwalter nur, solange sie den Bereich verwalten. Endet die Rolle, verschwinden diese Meldungen aus der Glocke; Meldungen zu eigenen Buchungen bleiben |
| Keine Datei-Uploads an Tickets | Verhindert die unkontrollierte Ablage von Dokumenten (z. B. Screenshots mit Daten anderer). Dateien gibt es nur in der Fahrzeugverwaltung, und nur die KFZ-Stelle legt sie ab: ein PDF je Fahrauftrag, Bilder und PDF zu Fahrzeugen und Schäden |
| Buchungen anderer nur als *belegt* | Mitarbeitende sehen bei Fahrzeugen und Räumen nur, ob etwas frei ist, nicht von wem und wofür. Namen und Anlass sehen nur Fahrzeugverwalter, die dem Raum zugewiesenen Raumverwalter und die Administration |
| Eingabehinweise | „Bitte keine Passwörter oder sonstigen Zugangsdaten angeben“ in Formularen |
| Kein Tracking | Keine externen Dienste, keine Analyse-Cookies, keine fremden Schriften |
| Log-Minimierung | Der Proxy protokolliert Pfade ohne Query-Parameter; Token und Cookies werden nie protokolliert; IP-Adressen im Audit-Log werden nach 90 Tagen entfernt |
| Minimale Angaben beim Onboarding | Für neue Beschäftigte werden nur Personalnummer, Abteilung, benötigte Hardware und Berechtigungen erfasst, keine Privatanschrift und keine Geburtsdaten |
| Feedback auch ohne Namen | Rückmeldungen zum Portal lassen sich ohne Namen senden; erledigtes Feedback wird nach 365 Tagen gelöscht |
| Zufriedenheit nur zusammengefasst | Bewertungen erscheinen in der Statistik erst ab 3 Bewertungen und nie je bearbeitender Person. Den Kommentar sehen UHD und Administration am Ticket, die Administration zusätzlich die letzten Kommentare in der Statistik; er wird mit dem Ticket gelöscht |
| Statistiken nur zusammengefasst | Kennzahlen ausschließlich als Summen und Durchschnitte; keine Auswertung je bearbeitender Person; allgemeine Kennzahlen unterdrücken Gruppen mit weniger als 3 Tickets; der Umfang je Rolle ist serverseitig begrenzt |
| Assistent ohne Speicherung | Eingaben im Hilfe-Assistenten werden nur für die Suche verarbeitet, weder gespeichert noch protokolliert; keine KI, keine externen Dienste; Ticketstatus nur für eigene Tickets (Support: alle) |
| Grafana-Dashboards | Lesezugriff ausschließlich auf anonymisierte Sichten (Datenbankrolle ohne Tabellenrechte, nur lesend); Zugang nur für UHD und Administration über Keycloak mit Zwei-Faktor-Anmeldung; keine externen Abrufe; keine Auswertung einzelner Bearbeitender |
| Anonymisierter Statistik-Export | Der XML-Export (UHD, Administration) enthält nur Summen und strukturierte Ticketmerkmale (gerundete Zeitpunkte, laufende Nummer statt Ticketnummer); keine Personen, Adressen, Texte oder Bearbeitenden. Jeder Export wird protokolliert; Weitergabe an externe Dienste nur nach Freigabe |
| Prognosen ohne Personenbezug | Vorhersagen (Aufkommen, Fristrisiko, Dauer) nutzen nur Zeitpunkte, Kategorie, Katalogeintrag und Priorität von Tickets, keine Inhalte und keine bearbeitende Person. Erfahrungswerte zur Dauer erst ab 8 Vergleichstickets und nur als Quantile; Berechnung im Portal, keine externen Dienste |
| Anonymisierung statt Löschung | Abgeschlossene Tickets verlieren nach Fristablauf ihre Inhalte; die zusammengefasste Statistik bleibt möglich (Einzelheiten unter *Speicher- und Löschfristen*) |
| Befristete Berechtigungen | Das Formular für VPN-Zugänge erzwingt ein Ablaufdatum; bei Rechten für Mail und Fileservice prüft der Support die Befristung |

# Speicher- und Löschfristen

Den Löschlauf führt das Portal täglich aus (`apply_retention` und ergänzende Schritte im Backend). Er wird im Audit-Log (`system.retention`) mit der Zahl der betroffenen Datensätze protokolliert.

**Tickets**

| Datenkategorie | Frist | Umsetzung |
|---|---|---|
| Inhalte abgeschlossener Tickets (Titel, Beschreibung, Formulardaten) | **3 Jahre** nach Abschluss (`RETENTION_TICKET_DAYS=1095`) | Automatische **Anonymisierung** im täglichen Löschlauf |
| Nachrichten und interne Notizen | mit Anonymisierung des Tickets | Löschung im selben Lauf |
| Freigabe (E-Mail-Adresse der freigebenden Person, Kommentar) | mit Anonymisierung des Tickets | Entfernung im selben Lauf (Trigger) |
| Begünstigte eines Gruppenantrags (Name, Personalnummer, E-Mail-Adresse, Hinweis) | mit Anonymisierung des Tickets | Entfernung im selben Lauf (Trigger) |
| Bewertungskommentar (Zufriedenheit) | mit Anonymisierung des Tickets; die Sternezahl bleibt für die Statistik | Löschung im selben Lauf |
| Benachrichtigungen im Portal | gelesen: **30 Tage**, ungelesen: **180 Tage**; bei Anonymisierung des Tickets sofort | Täglicher Löschlauf bzw. Trigger |
| Benutzerprofile (Name, E-Mail-Adresse, Benutzername) | 3 Jahre nach der letzten Anmeldung, sofern kein Ticket der Person offen ist | Pseudonymisierung („Ehemalige Person“) im selben Lauf |

Ein anonymisiertes Ticket behält für die Statistik Ticketnummer, Kategorie, Katalogeintrag, Status, Priorität, Zeitpunkte, Bearbeitungsschritte und Sternebewertung. Diese Angaben bleiben mit den Kennungen der beteiligten Konten verknüpft (anfragende, zugewiesene und anlegende Person). Einer Person lassen sie sich deshalb noch zuordnen, bis auch deren Profil pseudonymisiert oder das Konto gelöscht ist. Ebenfalls erhalten bleibt der Grund einer Wiedervorlage (Freitext, höchstens 300 Zeichen), falls der Support einen eingetragen hat. Personenbezogene Angaben gehören deshalb nicht in dieses Feld.

**Buchungen**

| Datenkategorie | Frist | Umsetzung |
|---|---|---|
| Fahraufträge und Schäden | **3 Jahre** nach Rückgabe, Ablehnung oder Stornierung bzw. nach der Reparatur (`RETENTION_TICKET_DAYS`) | Namen, Ziele, Texte und zugehörige Dateien werden im täglichen Lauf entfernt; Fahrzeug, Zeitraum und Kilometer bleiben. Der Lauf arbeitet auch bei ausgeschaltetem Bereich |
| Raumbuchungen | **3 Jahre** nach dem Termin (`RETENTION_TICKET_DAYS`) | Löschung im täglichen Lauf |
| Termine beim UHD, gesperrte Zeiten | **3 Jahre** nach dem Termin (`RETENTION_TICKET_DAYS`) | Löschung im täglichen Lauf |
| Fehlzeiten des UHD | höchstens 24 Stunden, nur im Arbeitsspeicher | verfällt von selbst, spätestens beim Neustart |

**Konten und Rückmeldungen**

| Datenkategorie | Frist | Umsetzung |
|---|---|---|
| Benutzerkonten ohne Anmeldung (Keycloak) | Sperre nach **90 Tagen**, Löschung nach **180 Tagen** ohne Anmeldung (`ACCOUNT_LOCK_AFTER_DAYS`, `ACCOUNT_DELETE_AFTER_DAYS`); Admin-Konten ausgenommen | Täglicher Lauf im Backend. Gelöscht werden nur Konten, die der Lauf selbst gesperrt hat; Tickets bleiben bis zum Ablauf ihrer Frist. Beim zentralen Keycloak zählt auch eine Anmeldung an Admin-Werkbank oder vCenter-Bastion. Dafür liest der Lauf den Zeitpunkt der letzten Anmeldung aus Keycloak und speichert ihn beim Konto, ohne die genutzte Anwendung (Betriebskonzept, *Zentraler Keycloak*) |
| Freischaltung als Abteilungsleitung, Vertretungsregelungen, Verwalterrollen, Eintrag in der Pilotgruppe, Benachrichtigungen der Person | solange das Konto besteht; abgelehnte und entzogene Freischaltungen können UHD und Administration jederzeit löschen | Beim Löschen des Kontos (von Hand oder automatisch wegen Inaktivität) sofort entfernt; zugleich werden die Rollen im Portal-Profil geleert und offene Buchungen storniert |
| Pilotgruppe (Personalnummern) | bis zum Ende des Pilotbetriebs | Entfernen unter *Admin → Pilot & Feedback* |
| Feedback zum Portal | **365 Tage** nach dem Erledigt-Vermerk | Täglicher Löschlauf |
| Gesperrte, unplausible Registrierungen | 30 Tage nach der Sperrung | Löschung im Rahmen der monatlichen Admin-Checkliste |
| Grafana-Benutzerliste (Name, E-Mail-Adresse von UHD und Administration) | bis zur Löschung in Grafana | Bei der vierteljährlichen Rezertifizierung ausgeschiedene Konten in Grafana löschen (*Verwaltung → Benutzer*); ohne Rolle im Portal ist keine Anmeldung mehr möglich |
| Darstellungspräferenz | bis zur Löschung durch die Person | Browserdaten löschen |

**Protokolle**

| Datenkategorie | Frist | Umsetzung |
|---|---|---|
| Audit-Log-Einträge (einschließlich E-Mail-Adresse und Begründung in den Einträgen zur Kontolöschung) | **365 Tage** (`RETENTION_AUDIT_DAYS`) | Löschung im täglichen Lauf (einzige zulässige Löschung) |
| IP-Adressen im Audit-Log | **90 Tage** (`RETENTION_IP_DAYS`) | Feld wird geleert |
| Anmeldeereignisse in Keycloak | 90 Tage | Realm-Einstellung `eventsExpiration` |
| Verwaltungsereignisse in Keycloak | derzeit ohne automatische Löschung (im Realm ist keine Frist gesetzt) *[Frist mit DSB festlegen]* | Frist nach der Festlegung im Realm eintragen (Attribut `adminEventsExpiration`, in der Keycloak-Konsole bei den Einstellungen der Admin-Ereignisse) |
| System- und Containerprotokolle (journald) | 180 Tage | `MaxRetentionSec=180day` |

**Systeme außerhalb des Portals**

| Datenkategorie | Frist | Umsetzung |
|---|---|---|
| Datensicherungen des Portals (`BACKUP_MODE=age`) | 30 Tage rollierend (`BACKUP_RETENTION_DAYS`) | Rotation im Backup-Skript; Löschungen wirken spätestens nach 30 Tagen auch in den Sicherungen |
| Sicherung über die Virtualisierung (`BACKUP_MODE=vm`) | nach dem Sicherungskonzept der Virtualisierung *[Frist mit DSB festlegen]* | Aufbewahrung im Sicherungssystem; die 30 Tage des Portals gelten dort nicht |
| Datensicherungen des zentralen Keycloak (Konten, Passwort-Hashes, Zwei-Faktor-Geheimnisse) | technisch voreingestellt 14 Tage (`SICHERUNG_TAGE`) *[Frist mit DSB festlegen]* | Löschung auf dem Keycloak-Cluster; Verschlüsselung mit age, wenn dort ein Schlüssel hinterlegt ist |
| Protokolle auf dem zentralen Log-Server | nach dem Konzept des Log-Servers *[Frist mit DSB festlegen]* | Löschung auf dem Log-Server |
| Lagerausgaben in der Admin-Werkbank | nach dem Konzept der Admin-Werkbank *[Frist mit DSB festlegen]* | Löschung in der Admin-Werkbank; der Löschlauf des Portals wirkt dort nicht |

**Begründung der 3-Jahres-Frist:** Nachweis von Geräteausgaben und Berechtigungsfreigaben für Revision und Lizenz-Audits sowie für Gewährleistungsfälle; die Frist orientiert sich an der regelmäßigen Verjährungsfrist (§ 195 BGB) und ist von der/dem DSB zu bestätigen. Kürzere Fristen lassen sich über die Umgebungsvariablen einstellen (Mindestwerte im Code: 30 Tage, für IP-Adressen 7 Tage). Haushalts- und kassenrechtlich relevante Belege (Rechnungen, Bestellungen) werden **nicht** im Portal, sondern in den dafür vorgesehenen Systemen aufbewahrt.

# Betroffenenrechte

| Recht | Umsetzung |
|---|---|
| Information (Art. 13, 14) | Datenschutzerklärung im Portal (Vorlage im Anhang): beim ersten Login, in der Fußzeile der Startseite und ohne Anmeldung unter `/api/public/privacy.txt`. Die Anmeldeseite verlinkt diesen Text; beim zentralen Keycloak ist dafür `PORTAL_ORIGIN` auf den Knoten zu setzen und der Link vor dem Start zu prüfen |
| Auskunft (Art. 15) | Die Person sieht ihre Tickets und Buchungen jederzeit selbst. Die vollständige Auskunft erstellt die Administration auf Anforderung der/des DSB unter *Admin → Benutzer & Rollen* (Download-Symbol): eine Datei mit Konto, Profil, eigenen Tickets samt Formularangaben, Nachrichten und Verlauf, Freigaben, Benachrichtigungen, Feedback, Fahraufträgen, Raumbuchungen, Terminen beim UHD, Verwalterrollen und Protokolleinträgen, lesbar (HTML) oder maschinenlesbar (JSON). Handelnde Dritte erscheinen nur als Rolle; interne Notizen nur nach Auswahl und Prüfung (Art. 15 Abs. 4). Jeder Export steht mit Vorgangsnummer im Audit-Log (`admin.user.data_export`) |
| Berichtigung (Art. 16) | Name und E-Mail-Adresse ändert die Person selbst im Kontomenü unter *Konto & Sicherheit (Keycloak)*; Ticketinhalte über eine Nachricht oder durch Korrektur der Administration |
| Löschung (Art. 17) | Automatische Fristen; vorzeitige Löschung oder Anonymisierung einzelner Inhalte auf Antrag, sofern keine Aufbewahrungsgründe entgegenstehen (Art. 17 Abs. 3 lit. b, e) |
| Einschränkung (Art. 18) | Kennzeichnung durch die Administration, Ausschluss aus dem Löschlauf nach Abstimmung mit der/dem DSB |
| Widerspruch (Art. 21) | Gegen die auf Art. 6 Abs. 1 lit. e gestützten Verarbeitungen aus Gründen, die sich aus der besonderen Situation der Person ergeben; Einzelfallprüfung durch die/den DSB |
| Beschwerde (Art. 77) | Bei der oder dem Bundesbeauftragten für den Datenschutz und die Informationsfreiheit (BfDI) |

Ein Recht auf **Datenübertragbarkeit** (Art. 20 DSGVO) besteht nicht, weil die Verarbeitung weder auf einer Einwilligung noch auf einem Vertrag beruht. Die maschinenlesbare Auskunftsdatei (JSON) steht trotzdem zur Verfügung. Einschränkungen der Rechte können sich aus den §§ 34 bis 36 BDSG ergeben.

**Grenzen der Auskunftsdatei:** Buchungen, die Verwalter nur mit dem Namen einer Person eingetragen haben, sind keinem Konto zugeordnet und stehen nicht in der Datei; sie sind bei Bedarf in Fahraufträgen, Raumbelegung und Terminkalender zu suchen. Ebenfalls nicht enthalten ist, ob ein UHD-Konto für Termine eingeteilt ist; das steht unter *Terminbuchung → Einstellungen* und ist bei Beschäftigten des UHD von Hand zu ergänzen.

Anfragen koordiniert die/der DSB; sie werden innerhalb **eines Monats** beantwortet (Art. 12 Abs. 3 DSGVO). Die Identität der anfragenden Person wird über das dienstliche Konto geprüft.

**Datenschutzerklärung im Portal:** Sie erscheint beim ersten Login und nach jeder inhaltlichen Änderung; die Person bestätigt mit „Gelesen und akzeptiert“, dass sie sie zur Kenntnis genommen hat. Das ist **keine Einwilligung** nach Art. 6 Abs. 1 lit. a DSGVO. Gespeichert werden nur Version und Zeitpunkt (Nachweis der Information). Den Text pflegt die Administration in Abstimmung mit der/dem DSB unter *Admin → Mitteilungen → Datenschutzerklärung*.

::: warning
**Der mitgelieferte Text im Portal ist nur ein Platzhalter.** Er ist kürzer als die Vorlage im Anhang, nennt Fahrzeug-, Raum- und Terminbuchung nicht und beruft sich noch auf andere Rechtsgrundlagen. Vor dem Start ist er durch die Vorlage zu ersetzen: Platzhalter ausfüllen, Freigabe der/des DSB einholen, als neue Version veröffentlichen.
:::

# Auftragsverarbeitung und Dienstleister

* Das Portal wird **on-premises** auf eigenen Servern der Dienststelle betrieben; eine Auftragsverarbeitung findet im Regelbetrieb nicht statt.
* Werden externe Dienstleister für Betrieb, Wartung oder Fernsupport eingesetzt, ist vor dem ersten Zugriff ein **Vertrag nach Art. 28 DSGVO** abzuschließen; Zugriffe erfolgen ausschließlich über personalisierte Konten, mit Zwei-Faktor-Anmeldung und protokolliert.
* Die Software-Komponenten (Keycloak, PostgreSQL, Node.js, nginx, React, Grafana) sind Open-Source-Software und laufen lokal. Beim Bezug von Container-Images und Paketen werden **keine personenbezogenen Daten** übermittelt.

# Technische und organisatorische Maßnahmen (Art. 32 DSGVO)

Die Maßnahmen beschreibt das *Informationssicherheitskonzept* im Einzelnen. Zusammenfassung:

| Schutzziel | Maßnahmen |
|---|---|
| **Vertraulichkeit – Zutritt** | Server im gesicherten Rechenzentrum, Zutrittskontrolle, Besucherregelung |
| **Vertraulichkeit – Zugang** | Single Sign-on (Keycloak), Passwortrichtlinie, Zwei-Faktor-Anmeldung für privilegierte Rollen, Schutz vor Passwortraten, SSH nur mit Schlüssel (Rate-Limit, optional nur aus dem Admin-Netz), gesperrter Root-Login |
| **Vertraulichkeit – Zugriff** | Rollen (Mitarbeitende, UHD, Administration), Objektberechtigungen, getrennte Datenbankrollen, geringste Rechte für Container und Dienste |
| **Vertraulichkeit – Trennung** | Getrennte Datenbanken für Portal und Keycloak, segmentierte Container-Netze, eigener Keycloak-Realm (beim zentralen Keycloak gemeinsam mit Admin-Werkbank und vCenter-Bastion; Rechte getrennt über eigene Gruppen und Rollen) |
| **Pseudonymisierung / Verschlüsselung** | Pseudonyme Benutzerkennungen, TLS 1.2/1.3, LUKS2-verschlüsselte Datenpartition, age-verschlüsselte Datensicherungen |
| **Integrität – Weitergabe** | TLS, HSTS, keine Übermittlung an Dritte |
| **Integrität – Eingabe** | Audit-Log (wer hat wann was geändert), Hash-Kette, unveränderliche Einträge, Verlauf je Ticket |
| **Verfügbarkeit und Belastbarkeit** | Healthchecks, automatische Neustarts, Ressourcenlimits, Rate-Limiting, USV und Redundanz des Rechenzentrums |
| **Wiederherstellbarkeit** | Tägliche Datensicherung, dokumentiertes Wiederherstellungsverfahren, vierteljährlicher Wiederherstellungstest |
| **Regelmäßige Überprüfung** | Monatlicher Härtungsnachweis (`verify.sh`), Prüfung der Audit-Integrität, jährliche Überprüfung dieses Konzepts, Penetrationstest |

# Datenschutz-Folgenabschätzung (Schwellwertanalyse)

| Kriterium (WP 248 / DSK-Liste) | Bewertung |
|---|---|
| Bewertung/Scoring, Profiling | Nein |
| Automatisierte Entscheidungen mit Rechtswirkung | Nein, alle Entscheidungen treffen Menschen |
| Systematische Überwachung | Nein; die Protokollierung dient der IT-Sicherheit, eine Verhaltensauswertung ist ausgeschlossen (Dienstvereinbarung) |
| Besondere Kategorien / höchstpersönliche Daten | Nicht planmäßig |
| Umfangreiche Verarbeitung | Mittel (Beschäftigte der Dienststelle) |
| Zusammenführung von Datensätzen | Nein |
| Schutzbedürftige Betroffene (Beschäftigte) | Ja |
| Innovative Technologie | Nein |

**Ergebnis:** Es ist lediglich ein Kriterium erfüllt (Beschäftigte als schutzbedürftige Gruppe); ein voraussichtlich hohes Risiko im Sinne von Art. 35 DSGVO liegt nicht vor. Eine DSFA ist derzeit **nicht erforderlich**. Die Dateien der Fahrzeugverwaltung sind auf Fahrzeugdokumente und Schadensfotos beschränkt und werden nur von der KFZ-Stelle abgelegt; die Bewertung dazu bestätigt die/der DSB. Die Bewertung ist zu wiederholen, wenn personenbezogene Auswertungen von Bearbeitenden, weitere Datei-Uploads, KI-gestützte Klassifizierung oder Schnittstellen zu Personalsystemen hinzukommen.

# Verletzungen des Schutzes personenbezogener Daten

1. Feststellung (z. B. durch Support, Monitoring oder Hinweis von Beschäftigten) und **unverzügliche Meldung** an DSB und ISB.
2. Bewertung von Art, Umfang und Risiko für die Betroffenen durch die/den DSB gemeinsam mit der/dem ISB.
3. Meldung an die/den BfDI **binnen 72 Stunden** nach Bekanntwerden, sofern ein Risiko nicht unwahrscheinlich ist (Art. 33 DSGVO).
4. Benachrichtigung der Betroffenen bei voraussichtlich hohem Risiko (Art. 34 DSGVO).
5. Dokumentation jeder Verletzung, auch der nicht meldepflichtigen, im Vorfallregister (Art. 33 Abs. 5 DSGVO).

Technische Unterstützung: Das Audit-Log zeigt, wer wann auf welche Tickets zugegriffen oder sie verändert hat; die Ereignisse in Keycloak zeigen Anmeldungen und Fehlversuche.

# Anhang: Vorlage der Datenschutzerklärung

Die Vorlage ist für eine öffentliche Stelle des Bundes geschrieben. Angaben in eckigen Klammern sind Platzhalter: elf Kontaktangaben und vier Fristen (Verwaltungsereignisse im Anmeldedienst, Datensicherungen, Log-Server, Lagerausgaben der Admin-Werkbank). Bereiche, die nicht eingeschaltet sind, lassen sich streichen. Die Freigabe durch die/den DSB steht aus.

**Datenschutzerklärung zum IT-Service-Portal**

Diese Erklärung informiert Sie nach Art. 13 und 14 der Datenschutz-Grundverordnung (DSGVO) darüber, wie wir Ihre personenbezogenen Daten im IT-Service-Portal verarbeiten. Mit „Gelesen und akzeptiert“ bestätigen Sie nur, dass Sie diese Information erhalten haben. Eine Einwilligung ist das nicht.

**Das Wichtigste in Kürze**

* Wir verarbeiten Ihre Kontodaten, Ihre Anfragen und Buchungen sowie Protokolle, um IT-Anfragen zu bearbeiten und das Portal sicher zu betreiben.
* Ihre Anfragen sehen Sie selbst, der IT-Support, die Administration des Portals und die Personen, die über eine Freigabe entscheiden.
* Die Inhalte abgeschlossener Tickets löschen wir nach drei Jahren, Protokolleinträge nach einem Jahr.
* Das Portal läuft auf eigenen Servern, ohne Tracking und ohne externe Dienste. Wir geben Ihre Daten nicht an Dritte weiter.
* Eine Leistungs- oder Verhaltenskontrolle findet nicht statt.

**1. Verantwortlicher**

*[Name der Dienststelle]*, vertreten durch *[Funktionsbezeichnung der Leitung]*, *[Straße und Hausnummer]*, *[Postleitzahl und Ort]*, E-Mail: *[E-Mail-Adresse der Dienststelle]*, Telefon: *[Telefonnummer der Dienststelle]*

Fragen zum Portal beantwortet der IT-Support: *[E-Mail-Adresse und Telefonnummer des IT-Supports]*

**2. Datenschutzbeauftragte oder Datenschutzbeauftragter**

*[Bezeichnung der oder des Datenschutzbeauftragten]*, *[Anschrift der oder des Datenschutzbeauftragten]*, E-Mail: *[E-Mail-Adresse der oder des Datenschutzbeauftragten]*, Telefon: *[Telefonnummer der oder des Datenschutzbeauftragten]*

**3. Welche Daten wir verarbeiten**

* **Konto und Anmeldung:** Vorname, Nachname, dienstliche E-Mail-Adresse und Personalnummer (zugleich Ihr Anmeldename), die Sie bei der Registrierung angeben. Dazu kommen Ihre Rolle im Portal, die Zeitpunkte der Registrierung sowie der ersten und letzten Nutzung, Anmeldungen und Fehlversuche mit IP-Adresse, der Stand der Zwei-Faktor-Anmeldung (eingerichtet oder nicht) und die bestätigte Fassung dieser Erklärung mit Zeitpunkt. Ihr Passwort und das Geheimnis einer Zwei-Faktor-App liegen ausschließlich im Anmeldedienst (Keycloak), das Passwort nur als Prüfwert (Hash). Solange das Portal nur für eine Pilotgruppe geöffnet ist, führt die Administration eine Liste der zugelassenen Personalnummern.
* **Anfragen (Tickets):** Titel, Beschreibung und die Angaben im jeweiligen Formular, zum Beispiel Personalnummer, dienstliche E-Mail-Adresse, Abteilung, Dienstposten, benötigte Hardware oder Software, Seriennummern, Gebäude, Raum und LAN-Dose, Telefonnummer für Rückfragen, gewünschte Berechtigungen und Begründung. Außerdem Status, Priorität, Fristen, zuständige Person, Nachrichten zwischen Ihnen und dem IT-Support, interne Notizen des IT-Supports und der Verlauf. Dateien lassen sich an Tickets nicht anhängen. Bitte tragen Sie keine Passwörter und keine Gesundheitsdaten oder andere besonders schützenswerte Angaben ein.
* **Freigaben:** Braucht ein Antrag eine Freigabe, speichern wir die dienstliche E-Mail-Adresse der freigebenden Person sowie Entscheidung, Zeitpunkt und Kommentar. Wer sich als Abteilungsleitung für Freigaben freischalten lässt, gibt Abteilung und optional einen Hinweis an. Gespeichert werden auch die Entscheidung darüber und eine eingetragene Vertretung (E-Mail-Adressen und Zeitraum).
* **Fahrzeugbuchung, soweit eingeschaltet:** Name, Abteilung, Ziel, Zweck, Zeitraum, Personenzahl, Kilometer- und Tankstand, Bemerkungen und, wenn die Fahrzeugverwaltung eines hinterlegt, ein PDF zum Fahrauftrag. Bei Schäden die meldende Person, Beschreibung und Fotos. Ihren Führerschein zeigen Sie bei der Ausgabe nur vor, das Portal speichert weder Kopie noch Nummer.
* **Raumbuchung, soweit eingeschaltet:** Name, Raum, Zeitraum, Anlass, Personenzahl und Bemerkung.
* **Termine beim IT-Support, soweit eingeschaltet:** Name, Zeitraum, Anliegen, Bemerkung und bei einer Absage die Nachricht des IT-Supports.
* **Freiwillige Rückmeldungen:** Bewertung eines gelösten Tickets (ein bis fünf Sterne, optionaler Kommentar) und Feedback zum Portal (Stimmung, Text, aufgerufene Seite), auf Wunsch ohne Ihren Namen.
* **Benachrichtigungen:** Hinweise zu Tickets, Freigaben und Buchungen erscheinen nur im Portal, auf Wunsch zusätzlich als Hinweis Ihres Browsers. E-Mails versendet das Portal nicht. Eingaben im Hilfe-Assistenten werden nur für die Suche verwendet und nicht gespeichert.
* **Protokolle:** Das Portal hält fest, wer (Kennung, Name, Rollen) was wann mit welchem Ergebnis getan hat, einschließlich der IP-Adresse. Bei Sperre, Rollenwechsel und Löschung eines Kontos gehört die eingegebene Begründung dazu, bei der Löschung auch die E-Mail-Adresse des Kontos. Die Server protokollieren technische Zugriffe (IP-Adresse, Zeit, aufgerufener Pfad ohne Parameter, Statuscode, Browserkennung).
* **Daten, die nicht von Ihnen stammen:** Name und E-Mail-Adresse übernimmt das Portal bei jeder Anmeldung aus dem Anmeldedienst. Außerdem kann eine andere Person Sie in ihrem Antrag nennen, etwa als freigebende Person oder als Person, für die ein Gerät, eine Berechtigung oder ein Onboarding beantragt wird. Dann speichern wir die dabei genannten Angaben zu Ihnen, zum Beispiel Name, Personalnummer, dienstliche E-Mail-Adresse oder Abteilung, und den Vermerk, ob der Antrag für Sie umgesetzt ist. Der IT-Support, die Administration und die für Fahrzeuge, Räume oder Termine zuständigen Personen können ein Ticket oder eine Buchung für Sie anlegen.
* **Zusätzlich bei Beschäftigten des IT-Supports, der Administration und der Fahrzeug-, Raum- und Terminverwaltung:** zugewiesene Bereiche und Tickets, verfasste Nachrichten und Notizen sowie Protokolleinträge zu den eigenen Handlungen. Beim Aufruf der Kennzahlen (Grafana) werden dort Anmeldename, Name und E-Mail-Adresse gespeichert.
* **Lagerausgabe:** Gibt der IT-Support zu einem Ticket Geräte oder Material aus, übermittelt das Portal an die Lagerverwaltung (Admin-Werkbank, ein internes System) den Namen der empfangenden Person, bei Ausgabe an die anfragende Person auch deren Kennung und Anmeldenamen, außerdem Ticketnummer, Artikel oder Seriennummer, Menge, Notiz und den Anmeldenamen der ausgebenden Person. Beim Öffnen eines Tickets fragt das Portal dort ab, was ausgegeben wurde und welche Geräte die anfragende Person hat. Für die Terminplanung ruft das Portal dort außerdem die Tage ab, an denen Beschäftigte des IT-Supports nicht vor Ort sind, ohne Art und Grund, und speichert sie nicht dauerhaft.

**4. Zwecke und Rechtsgrundlagen**

Wir verarbeiten Ihre Daten, um

* IT-Anfragen entgegenzunehmen, zu bearbeiten und zu dokumentieren und Ihnen Arbeitsmittel und Berechtigungen bereitzustellen,
* Freigaben und die Vergabe von Berechtigungen nachvollziehbar zu halten,
* Dienstfahrzeuge, Räume und Termine beim IT-Support zu verwalten,
* den IT-Service zu steuern und zu verbessern (Fristen, zusammengefasste Kennzahlen, Rückmeldungen),
* das Portal sicher zu betreiben (Anmeldung, Zugriffskontrolle, Protokollierung, Erkennen von Missbrauch).

Diese Verarbeitung ist erforderlich, damit wir unsere Aufgaben erfüllen können. Dazu gehört ein geordneter Dienstbetrieb mit funktionierender IT. Rechtsgrundlage ist Art. 6 Abs. 1 Buchstabe e und Abs. 3 DSGVO in Verbindung mit § 3 des Bundesdatenschutzgesetzes (BDSG). Die Protokollierung dient auch der Sicherheit der Verarbeitung (Art. 6 Abs. 1 Buchstabe c in Verbindung mit Art. 32 DSGVO). Auf eine Einwilligung stützen wir die Verarbeitung nicht.

Kennzahlen werten wir nur zusammengefasst aus, nicht je anfragender oder bearbeitender Person. Eine Leistungs- oder Verhaltenskontrolle findet nicht statt. Es gibt keine automatisierte Entscheidung im Sinne von Art. 22 DSGVO und kein Profiling. Der Hilfe-Assistent und die Prognosen arbeiten ohne KI-Dienste.

**5. Wer Ihre Daten sieht**

* **Sie selbst:** Ihre Tickets ohne interne Notizen und Ihre Buchungen.
* **IT-Support (User Help Desk, UHD):** alle Tickets mit internen Notizen und Bewertungen, die Kontenliste (Name, Anmeldename, E-Mail-Adresse, Rolle, Status), die Anträge auf Freischaltung als Abteilungsleitung und die Termine beim IT-Support. Der IT-Support kann Passwörter und die Zwei-Faktor-Anmeldung zurücksetzen.
* **Administration des Portals:** zusätzlich die Benutzer- und Rollenverwaltung mit dem Zeitpunkt der letzten Nutzung und dem Stand der Zwei-Faktor-Anmeldung, die Protokolle, das Feedback zum Portal und alle Buchungen.
* **Freigebende Personen und ihre Vertretung:** die Angaben der Anträge, die ihnen zur Freigabe vorliegen, mit Name und E-Mail-Adresse der anfragenden Person.
* **Begünstigte eines Gruppenantrags:** den Status und ihren eigenen Eintrag.
* **Fahrzeug-, Raum- und Terminverwaltung:** die Buchungen ihres Bereichs mit Namen und Angaben, bei Räumen nur für die zugewiesenen Räume. Andere Beschäftigte sehen bei Fahrzeugen und Räumen nur, ob etwas frei oder belegt ist.
* **IT-Betrieb:** technischer Zugriff auf Server, Datenbank, Protokolle und Datensicherungen für Wartung und Störungsbeseitigung.
* **Zentraler Log-Server (internes System):** System- und Zugriffsprotokolle der Server einschließlich IP-Adressen, verschlüsselt übertragen.
* **Lagerverwaltung (Admin-Werkbank, internes System):** die unter Nummer 3 genannten Daten zur Lagerausgabe.

Das Portal läuft auf eigenen Servern und lädt keine Inhalte von fremden Servern. Wir geben Ihre Daten nicht an Dritte weiter und übermitteln sie nicht in Staaten außerhalb der Europäischen Union. An andere Stellen übermitteln wir Daten nur im Einzelfall, wenn eine Rechtsvorschrift das erlaubt oder vorschreibt.

**6. Wie lange wir Ihre Daten speichern**

* **Tickets:** Drei Jahre nach dem Abschluss löschen wir Titel, Beschreibung, Formularangaben, Nachrichten, interne Notizen, E-Mail-Adresse und Kommentar der Freigabe, die Angaben zu begünstigten Personen und den Bewertungskommentar. Für die Statistik bleiben Ticketnummer, Kategorie, Status, Zeitpunkte, Bearbeitungsschritte und Sternebewertung, verknüpft mit den Kennungen der beteiligten Konten. Einer Person lassen sie sich danach nur noch zuordnen, bis auch deren Profil pseudonymisiert ist.
* **Profil im Portal (Name, E-Mail-Adresse, Anmeldename):** Drei Jahre nach Ihrer letzten Anmeldung ersetzen wir es durch ein Pseudonym, wenn kein Ticket von Ihnen mehr offen ist.
* **Konto:** Ohne Anmeldung am Portal oder einer anderen Anwendung mit demselben Anmeldedienst wird es nach 90 Tagen gesperrt und nach 180 Tagen gelöscht. Administratorkonten sind ausgenommen. Mit dem Konto löschen wir Freischaltung, Vertretungen, Verwalterrollen, Benachrichtigungen und den Eintrag in der Pilotliste. Offene Buchungen werden storniert. Tickets bleiben bis zum Ablauf ihrer Frist.
* **Fahraufträge und Schäden:** Drei Jahre nach Rückgabe, Ablehnung oder Stornierung, bei Schäden nach der Reparatur, entfernen wir Namen, Ziele, Texte und Dateien. Fahrzeug, Zeitraum und Kilometerstand bleiben.
* **Raumbuchungen und Termine beim IT-Support:** Löschung drei Jahre nach dem Termin.
* **Benachrichtigungen:** gelesene nach 30 Tagen, ungelesene nach 180 Tagen. Sie können sie jederzeit selbst löschen.
* **Feedback zum Portal:** 365 Tage, nachdem die Administration es als erledigt markiert hat.
* **Protokoll des Portals:** IP-Adressen nach 90 Tagen, die Einträge nach einem Jahr.
* **Anmeldeereignisse im Anmeldedienst:** 90 Tage.
* **Verwaltungsvorgänge an Konten im Anmeldedienst**, zum Beispiel ein zurückgesetztes Passwort: *[Aufbewahrungsfrist der Verwaltungsereignisse im Anmeldedienst]*.
* **System- und Zugriffsprotokolle der Server:** höchstens 180 Tage.
* **Benutzereintrag in der Kennzahlenansicht** (nur IT-Support und Administration): bis er dort nach dem Wechsel der Aufgabe oder dem Ausscheiden gelöscht wird.
* **Datensicherungen:** *[Aufbewahrungsfrist der Datensicherungen]*. Gelöschte Daten sind danach auch dort nicht mehr vorhanden.
* **Protokolle auf dem zentralen Log-Server:** *[Aufbewahrungsfrist auf dem Log-Server]*.
* **Lagerausgaben in der Admin-Werkbank:** *[Aufbewahrungsfrist der Lagerausgaben in der Admin-Werkbank]*.

**7. Cookies und Speicher im Browser**

Das Portal setzt keine Cookies zur Analyse oder Nachverfolgung. Der Anmeldedienst verwendet technisch notwendige Sitzungs-Cookies, ebenso die Kennzahlenansicht für IT-Support und Administration. Im lokalen Speicher Ihres Browsers merken sich Portal und Anmeldeseite nur den Farbmodus (hell, dunkel oder automatisch), ob die Effekte Blur, Acryl und Körnung eingeschaltet sind, gelesene Neuigkeiten, ausgeblendete Hinweise und ob Sie Hinweise Ihres Browsers eingeschaltet haben. Das ist für den von Ihnen gewünschten Dienst unbedingt erforderlich (§ 25 Abs. 2 Nr. 2 TDDDG), eine Einwilligung ist dafür nicht nötig. Sie können diese Angaben jederzeit in den Einstellungen Ihres Browsers löschen.

**8. Ihre Rechte**

Sie haben nach der DSGVO das Recht auf

* Auskunft über Ihre Daten (Art. 15),
* Berichtigung unrichtiger Daten (Art. 16),
* Löschung (Art. 17) oder Einschränkung der Verarbeitung (Art. 18), soweit die Voraussetzungen vorliegen,
* Widerspruch gegen die Verarbeitung aus Gründen, die sich aus Ihrer besonderen Situation ergeben (Art. 21).

Einschränkungen dieser Rechte können sich aus den §§ 34 bis 36 BDSG ergeben.

Ihre Tickets und Buchungen sehen Sie jederzeit selbst im Portal. Eine vollständige Auskunft über die im Portal gespeicherten Daten erstellt die Administration als Datei, auf Wunsch auch maschinenlesbar. Name und E-Mail-Adresse können Sie im Kontomenü unter „Konto & Sicherheit“ selbst ändern. Für alle Anliegen wenden Sie sich an die Datenschutzbeauftragte oder den Datenschutzbeauftragten (Nummer 2) oder an den IT-Support (Nummer 1).

Sie können sich außerdem bei der Aufsichtsbehörde beschweren (Art. 77 DSGVO): Die oder der Bundesbeauftragte für den Datenschutz und die Informationsfreiheit (BfDI), Graurheindorfer Straße 153, 53117 Bonn, Telefon: +49 228 997799-0, E-Mail: poststelle@bfdi.bund.de

**9. Pflicht zur Angabe von Daten**

Die Pflichtangaben bei der Registrierung und in den Formularen benötigen wir, um Ihr Konto einzurichten und Ihre Anfrage zu bearbeiten. Ohne sie können Sie das Portal nicht nutzen oder die Anfrage nicht absenden. Gesetzlich vorgeschrieben ist die Angabe nicht. Bewertungen und Feedback sind freiwillig.

::: keep
**10. Änderungen dieser Erklärung**

Ändern wir diese Erklärung inhaltlich, legen wir Ihnen die neue Fassung bei der nächsten Anmeldung zur Bestätigung vor. Die aktuelle Fassung finden Sie jederzeit unten auf der Startseite des Portals und auf der Anmeldeseite.
:::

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
| 1.19 | Dezember 2026 | Überarbeitung für eine öffentliche Stelle des Bundes: Rechtsgrundlagen (Art. 6 Abs. 1 lit. e DSGVO mit § 3 BDSG), Personalvertretung statt Betriebsrat, BfDI als Aufsicht, kein Recht auf Datenübertragbarkeit. Datenkategorien und Fristen nach Bereichen gegliedert. Berichtigt: Bewertungskommentare sieht auch der UHD; Stand anonymisierter Tickets; Verwaltungsereignisse in Keycloak ohne Frist; Datensicherungen bei VM-Sicherung; Verwalter-Meldungen enden mit der Rolle; Zurücksetzen von Zugangsdaten nach Rolle. Anhang: vollständige Vorlage der Datenschutzerklärung. Blur-Effekt als Einstellung im Browser ergänzt | DSB (ausstehend) |
| 1.20 | Januar 2027 | Zentraler Keycloak: gemeinsame Konten mit Admin-Werkbank und vCenter-Bastion, Empfänger, Sicherungen, Trennung; Acryl- und Körnungseffekt bei den im Browser gespeicherten Einstellungen | DSB (ausstehend) |
| 1.21 | Januar 2027 | Sperre und Löschung inaktiver Konten: Jede Anmeldung am gemeinsamen Keycloak zählt, der Zeitpunkt wird beim Konto gespeichert; Link zur Datenschutzerklärung am zentralen Keycloak | DSB (ausstehend) |
