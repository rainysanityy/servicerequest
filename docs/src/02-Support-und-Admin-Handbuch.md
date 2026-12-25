---
title: "Support- & Admin-Handbuch"
subtitle: "Ticketbearbeitung im First-Level-Bereich und Administration des Portals"
version: "1.11"
date: "Dezember 2026"
classification: "Intern"
audience: "First-Level-Support (UHD), Portal-Administration"
---

# Zweck und Zielgruppe

Dieses Handbuch beschreibt die Arbeit mit den geschützten Bereichen des IT-Service-Request-Portals:

* **Teil A – Support-Arbeitsbereich** für Mitarbeitende des First-Level-Supports / User Help Desk (Rolle `first-level`),
* **Teil B – Administration** für Portal-Administratorinnen und -Administratoren (Rolle `admin`).

Grundlegende Bedienung (Anmeldung, Oberfläche, Dark/Light Mode, der Stil Standard, Erstellen von Anfragen) ist im *Benutzerhandbuch* beschrieben.

## Rollen und Rechte

| Funktion | `user` | `first-level` | `admin` |
|---|:-:|:-:|:-:|
| Katalog nutzen, Requests erstellen, eigene Tickets | ✓ | ✓ | ✓ |
| Support-Queue, Tickets einsehen | – | eigene Dienststellen ** | eigene Dienststellen ** |
| Tickets annehmen/zuweisen, Priorität, Status | – | ✓ | ✓ |
| Interne Notizen, Standardlösungen anwenden | – | ✓ | ✓ |
| Sammelaktionen, Duplikate zusammenführen | – | ✓ | ✓ |
| Tickets im Auftrag anlegen, an eine andere Dienststelle weitergeben | – | ✓ * | ✓ |
| Abteilungsleitungen freischalten/entziehen (*Konten*) | – | ✓ * (nicht sich selbst) | ✓ (auch sich selbst) |
| Passwort & 2FA zurücksetzen (*Konten*) | – | nur Mitarbeitende * | ✓ |
| Grafana-Dashboards (nur mit Sicht auf alle Dienststellen) | – | ansehen | ansehen, eigene anlegen |
| Support-Kennzahlen, Prognosen, XML-Export in der Statistik | – | ✓ * | ✓ |
| Seite *Links* | ansehen | bearbeiten * | bearbeiten, Rechte vergeben |
| Abgeschlossene/abgelehnte Tickets wiedereröffnen | – | – | ✓ |
| Katalog, Formulare, Kategorien | – | – | ganzes Portal |
| Servicezeiten, SLA-Fristen, Hinweisbanner, Standardlösungen, Antwortvorlagen der eigenen Dienststelle | – | – | ✓ |
| Dasselbe für alle Dienststellen; Status und Workflow | – | – | ganzes Portal |
| Dienststellen und Rechte der UHD-Rollen | – | – | ganzes Portal |
| Benutzer & Rollen (UHD/Admin vergeben, sperren), Audit-Log, Systemansicht | – | – | ganzes Portal |
| Zugangssperre, Pilotgruppe, Wartung, Neuigkeiten, Go-live, Sicherheits-Audit, Zertifikat | – | – | ganzes Portal |

\* Standard. Die Administration kann diese Rechte je Dienststelle einschränken (*Admin → Dienststellen*, siehe Teil B).

\*\* Wer zum *Hauptstandort* gehört, sieht alle, außer das Konto ist beschränkt (siehe *Einsicht je Person*).

*Ganzes Portal:* nur Admins des *Hauptstandorts* ohne Beschränkung. Übrige Admins verwalten nur ihre eigene Dienststelle.

Freigaben erteilen ist keine Portal-Rolle: Das darf jedes Konto, das als **Abteilungsleitung freigeschaltet** ist (siehe *Freigaben*).

Rollen werden über Keycloak-Gruppen abgebildet (`/Mitarbeitende`, `/IT-UHD`, `/IT-Portal-Admins`) und von Administratoren direkt im Portal unter **Admin → Benutzer & Rollen** vergeben (siehe Teil B). Neue Konten aus der **Selbstregistrierung** erhalten automatisch die Rolle `user` (Gruppe `/Mitarbeitende`). Das Portal prüft jede Aktion **serverseitig**; ausgeblendete Schaltflächen sind keine Sicherheitsmaßnahme, sondern Komfort.

::: warning
**Pflicht für Support und Administration:** Zwei-Faktor-Authentisierung (TOTP: KeePass/KeePassXC am Dienstrechner oder Aegis Authenticator am Diensthandy). Keycloak fordert die Einrichtung beim ersten Login an – auch nach einer Hochstufung zu UHD/Admin (die Person wird dann sofort abgemeldet). Konten ohne zweiten Faktor zeigt das Portal den Administratoren als Warnung an (Startseite und *Benutzer & Rollen*). Zugangsdaten und Authenticator-Gerät dürfen nicht weitergegeben werden.
:::

# Teil A – Support-Arbeitsbereich

## Aufbau der Support-Queue

Den Arbeitsbereich öffnen Sie über **Support** in der Navigation.

**Nur eigene Dienststellen:** Sie sehen die Tickets der Dienststellen, denen Ihr Konto zugeordnet ist; sie stehen unter der Überschrift. Das gilt überall: Liste, Suche, Kennzahlen, Benachrichtigungen, Duplikate, Hilfe-Assistent und Support-Statistik. Gehören Sie zu mehreren Dienststellen, zeigt jede Zeile die Dienststelle, und Sie können danach filtern. Sehen Sie auch andere Dienststellen ein, öffnet sich die Queue mit Ihrer eigenen; unter *Dienststelle* wählen Sie eine andere oder alle, die Sie sehen dürfen. Benachrichtigungen bekommen Sie nur zu Ihrer eigenen. Tickets **ohne Dienststelle** (aus der Zeit vor der Trennung) sieht nur, wer alle Dienststellen einsieht, bis sie zugeordnet sind. Eigene Anfragen an einer anderen Dienststelle sehen Sie wie alle anderen unter *Meine Tickets*, ohne Bearbeitung und interne Notizen.

**Kennzahlen = Schnellfilter (oben):** Jede Kachel zeigt eine Zahl und filtert per Klick die Liste darunter; ein zweiter Klick hebt den Filter auf. Kacheln mit 0 sind grau.

| Kachel | Bedeutung |
|---|---|
| Neu | Tickets im Status *Neu* |
| Nicht zugewiesen | Neue Tickets ohne Bearbeiter/in |
| Mir zugewiesen | Ihre offenen Tickets |
| SLA überschritten | Offene Tickets, deren Lösungsfrist abgelaufen ist (rot) |
| Kritisch | Offene Tickets mit Priorität *Kritisch* |

Die Zahl der in den letzten 7 Tagen gelösten Tickets steht unter der Überschrift.

**Erste Reaktion:** Als Reaktion zählt die erste Nachricht, Statusänderung, Übernahme („Mir zuweisen“ bei einem neuen Ticket) oder Lösung durch den Support – nicht Aktionen der anfragenden Person selbst.

**SLA-Ampel:** Jedes offene Ticket zeigt die Restzeit bis zur nächsten Frist – bis zur ersten Reaktion „Reaktion noch 1 h 20 min“, danach „Lösung noch …“. Grün: weniger als die Hälfte der Zeit verbraucht, gelb: ab 50 %, rot: ab 80 % oder „überfällig seit …“. Die Anzeige aktualisiert sich jede Minute; der Tooltip nennt Fälligkeit und verbrauchten Anteil. Dieselbe Ampel steht im Ticket neben dem Status.

**Werkzeugleiste:** Ansicht (*Offen / Abgeschlossen / Alle*), Suche (Ticketnummer, Titel, Name der anfragenden Person), *Zurückgestellt*, *Mehrere auswählen* und – sobald etwas gefiltert ist – *Filter zurücksetzen*. Unter **Weitere Filter und Sortierung** (eingeklappt; die Zahl zeigt aktive Filter) stehen Priorität, Kategorie, Bearbeiter/in und Sortierung (*Priorität*, *SLA-Fälligkeit*, *Neueste*, *Älteste*, *Zuletzt aktualisiert*).

::: tip
Empfohlene Arbeitsweise zu Schichtbeginn: unter *Weitere Filter* Sortierung **„Nach SLA-Fälligkeit“**, dann Kachel **„Nicht zugewiesen“** – so werden die dringendsten Tickets zuerst sichtbar. Filter bleiben in der Adresszeile erhalten und können als Lesezeichen gespeichert werden.
:::

## Bearbeitungsablauf

![Statusmodell (Standard-Workflow)](img/ticket-lebenszyklus.svg)

### 1. Sichten und annehmen

1. Ticket in der Queue öffnen.
2. Angaben prüfen (Formularfelder, Hinweise, Freigabeperson, Kostenstelle).
3. Im Bereich **Bearbeitung** auf **„Mir zuweisen“** klicken oder eine Person im Feld *Zugewiesen an* wählen.

Ein Ticket im Status *Neu* wechselt bei der Zuweisung **automatisch** auf *In Bearbeitung*. Übernahme, Statuswechsel oder die erste öffentliche Nachricht an die anfragende Person setzen den Zeitpunkt der **Erstreaktion** (SLA-Reaktionszeit).

### 2. Priorisieren

Die Priorität wird beim Anlegen aus dem Katalogeintrag übernommen und bei „viele betroffen“ bzw. „kann nicht weiterarbeiten“ automatisch auf *Hoch* angehoben. Passen Sie die Priorität bei Bedarf im Feld **Priorität** an – die SLA-Fristen werden ab Erstellungszeitpunkt neu berechnet.

| Priorität | Typische Kriterien | Reaktion | Lösung |
|---|---|---|---|
| Kritisch | Betriebsunterbrechung, viele Personen, Sicherheitsvorfall | 30 min (24/7) | 4 h |
| Hoch | Einzelperson kann nicht arbeiten, wichtige Termine | 1 h | 8 h |
| Mittel | Standardanfrage | 4 h | 40 h |
| Niedrig | Planbar, Komfort | 8 h | 120 h |

*Standardwerte; Zeiten in den Servicezeiten aus* Administration → SLA & Servicezeiten *(ohne Feier- und Schließtage), sofern nicht anders konfiguriert.*

### 3. Rückfragen stellen

1. Im Bereich **Status ändern** auf **Rückfrage** klicken.
2. Im Dialog die **Rückfrage formulieren** (Pflichtfeld) und bestätigen.

Die anfragende Person sieht ein Hinweisbanner. Sobald sie antwortet, geht das Ticket **automatisch** zurück auf *In Bearbeitung*.

### 4. Freigaben

Für Katalogeinträge mit Kennzeichen *Freigabe erforderlich* (z. B. Onboarding, Berechtigungen, Hardware) gibt die antragstellende Person die **E-Mail-Adresse der/des Vorgesetzten** an. Das Ticket startet im Status **Wartet auf Freigabe**.

* **Nur freigeschaltete Abteilungsleitungen entscheiden.** Wer Freigaben erteilen will, beantragt die Freischaltung im Portal; Sie prüfen unter **Konten → Abteilungsleitungen** (ganz oben, Zähler am Menüpunkt *Konten*): Ansicht **Anträge** – freischalten oder mit Begründung ablehnen; Ansicht **Aktuell** – Liste aller freigeschalteten Abteilungsleitungen mit Suche, dort **Rolle entziehen** (Begründung optional, die Person wird benachrichtigt); Ansicht **Abgelehnt/entzogen** – alte Einträge **löschen**. Vor dem Freischalten prüfen, ob die Person die Abteilung wirklich leitet (Organigramm, Rückruf über das Telefonverzeichnis). Beim UHD entscheidet über die eigene Freischaltung immer eine andere Person; die **Administration kann alle freischalten – auch sich selbst** (erst unter *Freigaben* beantragen, dann unter *Konten* freischalten; Audit mit `self: true`). **Rolle entziehen** sperrt die Person sofort für Freigaben und beendet ihre Vertretungsregelungen. Die Spalte *Offene Freigaben* zeigt, wie viele Anträge auf die Person warten. Audit `approver.request`/`.approve`/`.reject`/`.revoke`/`.delete`.
* **Vorgesetzte/r ist freigeschaltet** (gleiche E-Mail-Adresse): Die Anfrage erscheint dort im Menü **Freigaben** (mit Zähler) und auf der Startseite. Nach **Genehmigen** geht das Ticket in den Status **Neu** und damit in Ihre Queue; nach **Ablehnen** (Begründung Pflicht) wird es geschlossen. Die Entscheidung steht als Kommentar und in der Zeitleiste im Ticket.
* **Kein Konto, nicht freigeschaltet oder Freigabe auf anderem Weg:** Freigabe wie bisher einholen (Telefon, E-Mail mit Ticketnummer), als **interne Notiz** dokumentieren und den Status auf **In Bearbeitung** bzw. **Abgelehnt** setzen. Das Portal vermerkt die Freigabe dann als „durch Support gesetzt“.
* **Erinnerung und Hinweis:** Offene Freigaben erinnert das Portal nach 48 Stunden bei der Freigabeperson (und ihrer Vertretung); nach 120 Stunden erhält die zugewiesene Person – sonst alle UHD-Konten – die Benachrichtigung „Freigabe … seit über 5 Tagen offen – bitte nachfassen“ (einmalig je Ticket, Audit `system.approval.reminder`/`.escalate`). Die Zeiten stellt der Betrieb über `APPROVAL_REMIND_HOURS`/`APPROVAL_ESCALATE_HOURS` in `.env` ein (0 = aus).
* **Vertretung:** Freigeschaltete Vorgesetzte können eine ebenfalls freigeschaltete Vertretung mit Zeitraum eintragen (Seite *Freigaben*). Die Vertretung sieht und entscheidet die Freigaben; Kommentar und Zeitleiste vermerken „in Vertretung für …“.
* Im Ticket zeigt ein Kasten den Stand der Freigabe. Bei Entscheidungen im Portal sehen Sie das entscheidende Konto; wurde es **erst kurz vor der Freigabe erstmals angemeldet**, weist ein gelber Hinweis darauf hin – dann im Zweifel per Rückruf bestätigen lassen (E-Mail-Adressen werden bei der Registrierung nicht per Mail bestätigt).
* Eigene Anfragen kann niemand selbst freigeben; die Freigabe-Adresse muss eine dienstliche Domain haben.

### Gruppenanträge (mehrere Personen oder ganze Abteilung)

Bei Katalogeinträgen mit *Gruppenantrag möglich* kann ein Ticket für viele Personen gelten. In der Liste zeigt die Zeile „25 Personen“ bzw. „Abteilung“, im Ticket steht oben die Karte **Gruppenantrag**:

* **Mehrere Personen:** je Zeile Name, Personalnummer und/oder E-Mail; „noch kein Portal-Konto“ heißt nur, dass die Person nicht benachrichtigt werden kann. Nach der Umsetzung je Person das **Häkchen** setzen oder **Alle als umgesetzt markieren**. Der Fortschritt erscheint in der Zeitleiste („12 von 25“); Begünstigte mit Konto werden je Häkchen benachrichtigt, die antragstellende Person erst, wenn alles erledigt ist.
* **Ganze Abteilung:** Umsetzung möglichst über die **Abteilungsgruppe** im Verzeichnisdienst – besonders, wenn *auch künftige Mitglieder* angekreuzt ist. Ein Häkchen genügt.
* Vor der Freigabe lässt sich nichts abhaken. Sind alle Einträge umgesetzt, das Ticket wie gewohnt auf **Gelöst** setzen.
* Prüfen Sie Abteilungsanträge besonders auf *minimale Rechte*: Brauchen wirklich alle Mitglieder Schreibrechte?

### Prüfhinweise je Anfrageart

| Anfrage | Vor Freigabe bzw. Umsetzung prüfen |
|---|---|
| **Alle Formulare** | Personalnummer und Abteilung plausibel? Passt die Antragsteller-E-Mail zur anfragenden Person? Bei Anträgen für Dritte Berechtigung der Antragstellenden prüfen |
| **Onboarding** | Personalnummer der neuen Person mit Personalabteilung abgleichen; Hardware als Positionen buchen; Mail-/Fileservice-Rechte einzeln mit den Ressourcenverantwortlichen freigeben (Least Privilege) |
| **Hardware beantragen** | *Zubehör*: Seriennummer des Notebooks im Inventar prüfen; *Neues Notebook*: Dienstposten laut Stellenplan berechtigt? Lieferort (Liegenschaft, Gebäude, Raum, LAN-Dose) |
| **Neuinstallation Notebook** | Seriennummer im Inventar, Termin über die angegebene Telefonnummer abstimmen; Datensicherung der Person vorher klären |
| **Umzug (Bürowechsel)** | Seriennummern aller Geräte erfassen; LAN-Dose im neuen Raum patchen bzw. freischalten; alte Dose deaktivieren |
| **LAN-Port beantragen** | Dose vor Ort bzw. im Patchplan prüfen, richtiges VLAN zuweisen |
| **Software (Freitext)** | Ist die Software bereits freigegeben (Softwarecenter)? Sonst Lizenz- und Sicherheitsprüfung beauftragen |
| **Telefonie beantragen** | Softphone: Lizenz freischalten; Hardphone: Gerät und Standort; **Wunschnummer** nur wenn frei – sonst Alternative anbieten (keine Zusage im Voraus) |
| **Berechtigungen Mail & Fileservice** | Ressourcenverantwortliche/r als Freigabe; **Schreiben** nur, wenn fachlich nötig; je Postfach bzw. Laufwerk ein Ticket |
| **VPN-Zugang** | Verwaltetes Gerät, Befristung; Zugänge für Externe und administrative Zugänge nur mit zusätzlicher Freigabe durch ISB/Netzwerkteam |
| **Virtuelle Maschine** | Ressourcen plausibel? DMZ nur mit Freigabe durch ISB; Backup/Monitoring; Laufzeit erfassen |
| **Zertifikate** | *Neu*: Besitz der Domain bzw. Berechtigung für das Postfach; *Sperren* / *Verlust*: **sofort sperren** (CRL/OCSP), Begründung dokumentieren, bei Verlust Sicherheitsvorfall prüfen; **niemals private Schlüssel annehmen** – enthält ein Ticket einen Schlüssel, Inhalt vom Admin entfernen lassen und als Sicherheitsvorfall melden |

::: warning
Bei **Berechtigungen** immer prüfen: Ist die Freigabeperson tatsächlich ressourcenverantwortlich? Ist eine **Befristung** gesetzt? Entspricht die Berechtigungsstufe dem Minimum (Least Privilege)? Zweifelsfälle an den Second Level bzw. die Ressourcenverantwortlichen eskalieren.
:::

### Ticket im Auftrag anlegen

Ruft jemand an oder schreibt eine Mail, legen Sie das Ticket direkt für die Person an: Antrag im Katalog öffnen, oben bei **Für wen ist das Ticket?** *Für eine andere Person* wählen und nach Name, Personalnummer oder E-Mail suchen. Gefunden werden Personen, die sich schon einmal im Portal angemeldet haben. Profilfelder (Name, E-Mail, Personalnummer) werden mit den Daten der Person vorbelegt; Freigabe und Gruppenantrag funktionieren wie sonst. Die Person wird anfragende Person, erhält eine Benachrichtigung und sieht im Ticket „hat dieses Ticket für Sie angelegt“. Weil der Kontakt bereits stattgefunden hat, gilt die erste Reaktion als erfolgt. Audit `ticket.create` mit `onBehalfOf`.

Im Antrag wählen Sie auch die **Dienststelle**; vorausgewählt ist die der Person. Gehört sie nicht zu Ihren, landet das Ticket direkt beim UHD dort; Sie kommen dann zurück zur Queue.

### An eine andere Dienststelle weitergeben

Hat jemand die falsche Dienststelle gewählt, klicken Sie im Ticket unter *Bearbeitung → Dienststelle* auf **Weitergeben** und wählen die neue Dienststelle. Danach sieht nur noch der UHD dort das Ticket. Eine Zuweisung an Personen ohne Zugriff und eine Wiedervorlage werden aufgehoben. Verlauf und **interne Notizen gehen mit**. Tickets ohne Dienststelle ordnen Sie an derselben Stelle zu (**Zuordnen**). Zuweisen können Sie nur an Personen, die das Ticket sehen dürfen. Die Fristen berechnet das Portal nach den Servicezeiten und SLA-Fristen der neuen Dienststelle neu. Audit `ticket.site`.

### Freigabestatus im Ticket

Wartet ein Ticket auf Freigabe, zeigt der Hinweis oben, ob die Freigabeperson ein Konto hat und **als Abteilungsleitung freigeschaltet** ist. Ist sie es nicht (noch nicht beantragt, beantragt, abgelehnt oder entzogen), ist der Hinweis gelb: Die Person kann dann nicht entscheiden. Schalten Sie sie nach Prüfung unter *Konten* frei, oder holen Sie die Freigabe auf anderem Weg ein.

### Benachrichtigungen für den Support

Die **Glocke** meldet Ihnen: Ihnen **zugewiesene** Tickets, neue **Nachrichten** und **interne Notizen** in Ihren Tickets, **Antworten** auf Rückfragen, erneutes Öffnen oder Zurückziehen durch die anfragende Person, geänderte Prioritäten, **entschiedene Freigaben** in Ihren Tickets („kann umgesetzt werden“), **neue Tickets mit hoher oder kritischer Priorität** (allen UHD-Konten der Dienststelle) und **Anträge auf Freischaltung als Abteilungsleitung** (Administration und UHD mit dem Recht, darüber zu entscheiden; Klick führt zu *Konten*). Tickets mit Neuigkeiten tragen in der Queue einen **farbigen Punkt**. Erledigte Meldungen entfernen Sie mit **×** oder **Alle löschen**. Übrige neue Tickets (Priorität mittel/niedrig) erscheinen in der Queue (Ansicht *Nicht zugewiesen*), nicht als Benachrichtigung.

### Wiedervorlage

Wartet ein Ticket auf etwas (Lieferung, Termin), stellen Sie es in der Karte *Bearbeitung* unter **Wiedervorlage** zurück: *Morgen 8 Uhr*, *In 3 Tagen*, *Nächster Montag* oder ein eigener Zeitpunkt, optional mit Grund. Zurückgestellte Tickets sind in der Ansicht *Offen* ausgeblendet (Schnellfilter **Zurückgestellt (n)** zeigt sie) und tragen in Listen den Hinweis „zurückgestellt bis …“. Zum Zeitpunkt erscheint das Ticket wieder, die zugewiesene Person erhält „Wiedervorlage fällig“. Schreibt die anfragende Person vorher eine Nachricht, ist das Ticket sofort zurück. SLA-Fristen laufen weiter.

### Sammelaktionen und Antwortvorlagen

**Mehrere auswählen** (oben in der Queue) blendet Häkchen ein. Für die ausgewählten Tickets: *Mir zuweisen*, *Zuweisen an …*, *Priorität …*, *Zurückstellen …* oder *Mit Standardlösung lösen …* (Rückfrage; jede Person erhält den Text). Tickets, bei denen die Aktion nicht möglich ist, werden mit Grund gemeldet; jede Änderung steht einzeln im Audit-Log.

Im Ticket fügt **Antwortvorlage einfügen …** eine Vorlage in das Nachrichtenfeld ein. Platzhalter werden ausgefüllt: {Name}, {Ticketnummer}, {Titel}, {Antrag}, {Status}, {Zieltermin}, {Bearbeiter}. Der Text lässt sich vor dem Senden anpassen. Standardlösungen verstehen dieselben Platzhalter. Vorlagen pflegt die Administration unter *Lösungen & Selbsthilfe* → *Antwortvorlagen* (vier Beispiele sind ausgeliefert).

### Zufriedenheit

Nach Lösung bzw. Abschluss kann die anfragende Person einmal 1–5 Sterne vergeben (Kommentar optional). Der Support sieht die Bewertung im Ticket; die Statistik zeigt Durchschnitt, Verteilung und Beteiligung erst ab 3 Bewertungen, Kommentare nur der Administration. Keine Auswertung je bearbeitender Person; der Kommentar wird mit der Anonymisierung des Tickets gelöscht.

### Duplikate zusammenführen

Im offenen Ticket zeigt die Karte **Mögliche Duplikate** bis zu fünf offene Tickets der letzten 60 Tage mit ähnlichem Titel bzw. ähnlicher Beschreibung (Prozentwert; gleiche Person und gleicher Antrag erhöhen ihn). **Hierhin zusammenführen** bzw. eine Ticketnummer eingeben und **Zusammenführen …** schließt das aktuelle Ticket nach Rückfrage als Duplikat:

* Die anfragende Person erhält eine Nachricht, dass ihr Anliegen unter der anderen Ticketnummer bearbeitet wird.
* Das Ziel-Ticket bekommt eine **interne Notiz** mit Titel und Beschreibung des Duplikats.
* Beide Zeitleisten zeigen die Zusammenführung, das Duplikat einen Hinweis mit Verweis; Audit `ticket.merge`.

Mitarbeitende sehen schon beim Antrag einen Hinweis, wenn sie zum selben Eintrag oder mit ähnlichem Text bereits eine offene Anfrage haben – sie können trotzdem absenden.

### 5. Kommunikation und interne Notizen

Im Bereich **Nachrichten** wählen Sie über dem Eingabefeld, was Sie schreiben:

* **Antwort an *Vorname*:** sichtbar für die anfragende Person. Über **Vorlage einfügen** übernehmen Sie eine Antwortvorlage (Platzhalter werden ausgefüllt).
* **Interne Notiz:** nur für UHD und Administration sichtbar – das Eingabefeld wird gelb umrandet, der Knopf heißt *Notiz speichern*; im Verlauf trägt die Notiz ein Schloss und „Interne Notiz – nur für den Support“. Nutzen Sie interne Notizen für technische Details, Freigabenachweise und Übergaben.

`Strg`+`Enter` sendet. Mehrere Nachrichten derselben Person kurz hintereinander werden zusammengefasst; **Nur Nachrichten** blendet Statusereignisse aus. In der Support-Ansicht stehen die **Angaben zur Anfrage** oben (aufgeklappt), für Anfragende unter den Nachrichten.

::: info
Notieren Sie **keine Passwörter, Einmalcodes oder vollständigen personenbezogenen Daten Dritter** in Tickets – auch nicht intern. Schreiben Sie sachlich: Tickets können im Rahmen von Auskunftsersuchen (Art. 15 DSGVO) offengelegt werden.
:::

### 6. Lösen – mit oder ohne Standardlösung

* **Standardlösung:** Im Feld *Standardlösung anwenden* einen Textbaustein wählen und **Anwenden** klicken. Der Text wird als Nachricht gesendet, das Ticket wird *Gelöst* und – falls noch nicht geschehen – Ihnen zugewiesen.
* **Individuelle Lösung:** Status **Gelöst** wählen und im Dialog die Lösung beschreiben.

Die anfragende Person kann das Ticket **erneut öffnen** (→ *In Bearbeitung*); eine Bestätigung der Lösung ist nicht nötig. Gelöste Tickets schließt das Portal nach **7 Tagen automatisch** (Audit `system.ticket.autoclose`, Einstellung `AUTO_CLOSE_DAYS` in `.env`, 0 = aus). Sie können früher über **Geschlossen** abschließen.

### 7. Ablehnen

Status **Abgelehnt** mit verständlicher Begründung und ggf. Alternative (z. B. „Bitte Standardmodell beantragen“). Abgelehnte Tickets können nur Administratoren wieder öffnen.

## Links für Mitarbeitende pflegen

Die Seite **Links** sieht aus und funktioniert wie die Abteilungs-Links der Admin-Werkbank:

- **Link hinzufügen:** Titel, Adresse (nur `https://`), dazu optional Kategorie, Notiz und Symbol. Bearbeiten und Löschen über den Stift auf der Kachel.
- **Kategorien:** anlegen, umbenennen, einfärben, sortieren; eine Ebene Unterkategorien ist möglich. Beim Löschen einer Kategorie bleiben die Links erhalten.
- Keine Zugangsdaten in Adresse oder Notiz schreiben. Jede Änderung steht im Audit-Log.

Ob UHD und Mitarbeitende die Seite sehen und ob der UHD sie bearbeiten darf, stellt die Administration unter **Admin → Dienststellen → UHD-Rechte** ein, für den UHD je Dienststelle. Standard: Mitarbeitende *Ansehen*, UHD *Bearbeiten*. Mitarbeitende können nie bearbeiten, die Administration immer.

**Je Dienststelle:** Ein Link gilt für alle Dienststellen oder nur für eine (*Sichtbar für*). Mitarbeitende sehen die gemeinsamen und die ihrer Dienststelle. Gemeinsame Links sowie Reihenfolge und Namen der Kategorien pflegt nur, wer alle Dienststellen einsieht; alle anderen pflegen die Links ihrer eigenen.

## Lager der Admin-Werkbank

Ist das Portal mit der Admin-Werkbank gekoppelt (Betriebskonzept, Abschnitt *Kopplung mit der Admin-Werkbank*), gilt für UHD und Admins:

- **Je Dienststelle:** Jede Dienststelle hat in der Werkbank ein eigenes Lager. Im Ticket gilt das Lager der Ticket-Dienststelle, auch beim Ausgeben. Wer nur seine Dienststelle einsieht, sieht nur deren Lager. Ein altes Ticket ohne Dienststelle zeigt kein Lager, bis Sie es zuordnen.
- **Lagerhinweis:** Über der Support-Queue steht, welche Artikel im Lager leer (rot) oder unter Mindestbestand (gelb) sind, bei mehreren Dienststellen je Dienststelle. Im Ticket erscheint der Hinweis in Kurzform.
- **Aus dem Lager ausgeben:** Im offenen Ticket die Karte *Aus dem Lager ausgeben* nutzen: nacheinander alles auswählen, was die Person bekommt (z. B. Laptop, Dockingstation und Headset, bis zu 20 Positionen), je Gerät die Seriennummer, sonst die Menge, und die Person prüfen (vorbelegt mit der antragstellenden Person). *Ausbuchen* bucht alles zusammen in der Werkbank mit der Ticketnummer aus und vermerkt es in einer internen Notiz im Ticket.
- **Wenn etwas nicht klappt:** Ist ein Teil nicht mehr auf Lager, wird der Rest trotzdem gebucht. Die Karte nennt, was gebucht ist; was fehlt, bleibt mit dem Grund stehen. Antwortet die Werkbank mittendrin nicht, einfach noch einmal ausbuchen: Schon Gebuchtes wird nicht doppelt gebucht. Vorher die Seite nicht neu laden; falls doch, zeigt die Karte *Lager*, was gebucht ist.
- **Geräte mit der Person verknüpft:** Bleibt im Feld *Ausgegeben an* die antragstellende Person stehen, verknüpft die Werkbank das Gerät mit deren Keycloak-Konto. Es erscheint dann in der Werkbank unter *Lager → Personen*, auch wenn sich der angezeigte Name später ändert. Wird ein anderer Name eingetragen, bucht die Werkbank nur mit diesem Namen.
- **Karte *Lager* im Ticket:** zeigt, was zu diesem Ticket ausgegeben und schon zurückgegeben wurde, und welche Geräte und Transponder die antragstellende Person gerade aus dem Lager hat (nur Geräte, die mit ihrem Konto verknüpft sind). So fällt beim Austausch oder Austritt sofort auf, was zurückkommen muss.
- Rückgaben, Korrekturen und Übernahmeprotokolle laufen weiter in der Werkbank (*Lager*, auch gesammelt unter *Lager → Personen*).
- „Die Werkbank kennt diese Dienststelle noch nicht“: Eine neue Dienststelle ist dort noch nicht angekommen (spätestens nach 15 Minuten) oder die Werkbank ist noch nicht auf dem passenden Stand.
- Steht dort „Lager der Werkbank gerade nicht erreichbar“, funktioniert das Ticket normal weiter; Ausbuchen dann direkt in der Werkbank.

## Gleichzeitige Bearbeitung (Konflikte)

Jedes Ticket besitzt eine Versionsnummer. Ändert eine andere Person das Ticket zwischen Ihrem Laden und Ihrer Aktion, erscheint die Meldung **„Der Datensatz wurde zwischenzeitlich geändert“** und die Ansicht wird neu geladen. Prüfen Sie den Verlauf und wiederholen Sie die Aktion bei Bedarf.

## Eskalation

| Situation | Maßnahme |
|---|---|
| SLA-Lösungsfrist droht zu reißen | Priorität prüfen, Teamleitung informieren, ggf. an Second Level übergeben (Zuweisung + interne Notiz) |
| Sicherheitsvorfall erkennbar (Phishing, Schadsoftware, Kontomissbrauch, Datenabfluss) | Priorität **Kritisch**, sofort CERT/ISB nach Notfallprozess informieren (siehe *Infosicherheitskonzept*), keine Beweise verändern |
| Datenschutzvorfall (z. B. Fehlversand personenbezogener Daten) | Unverzüglich Datenschutzkoordination informieren (72-h-Frist nach Art. 33 DSGVO) |
| Portal fehlerhaft / nicht erreichbar | Betriebsteam gemäß *Betriebskonzept* (Eskalationsmatrix) |

## Statistik für den Support

Unter **Statistik** sehen UHD-Mitarbeitende zusätzlich zum Service-Überblick den Bereich **Support-Betrieb**. Ob eine UHD-Rolle den Bereich sieht und exportieren darf, legt die Administration fest.

**Dienststelle wählen:** Alle Zahlen, die Prognosen und der XML-Export gelten für die oben gewählte Dienststelle; ihr Name steht unter der Überschrift. Zur Auswahl stehen nur Ihre eigenen Dienststellen, einzeln oder zusammen (*Alle meine Dienststellen*). Wer alle Dienststellen einsehen darf, kann zusätzlich *Alle Dienststellen* und, falls es noch ältere Tickets ohne Zuordnung gibt, *Ohne Dienststelle* wählen. Bei nur einer Dienststelle entfällt die Auswahl.

**Kleine Dienststellen:** Haben im Zeitraum weniger als drei verschiedene Personen Tickets gelöst, sind gelöste Tickets, Zeiten, SLA und Zufriedenheit ausgeblendet, weil sich sonst auf Einzelne schließen ließe. Damit sich die Werte auch nicht aus der Differenz errechnen lassen, kann das weitere Dienststellen mit betreffen. Offene Tickets und Eingang bleiben sichtbar. Oft hilft ein längerer Zeitraum.

Als *offen* zählen nur ungelöste Tickets. Tage und Wochen beginnen um Mitternacht deutscher Zeit.

| Grafik | Nutzen |
|---|---|
| Kennzahlen *Nicht zugewiesen*, *SLA überschritten*, *Warten auf Rückmeldung* | aktueller Handlungsbedarf |
| Zufriedenheit | Durchschnitt der Sterne, Ziel ab 4 von 5, dazu Zahl der Bewertungen und Verteilung |
| Eingang und Erledigung (Säulenpaare) | Wächst der Rückstand? Neu eingegangene und gelöste Tickets je Tag, bei 90 Tagen je 7 Tage, bei 12 Monaten je 4 Wochen; die Tabelle zeigt alle Einzelwerte |
| Offene Tickets nach Status / nach Priorität | Zusammensetzung der Queue |
| Alter offener Tickets | Wie viele Tickets liegen länger als 7 bzw. 14 Tage? |
| Neue Tickets nach Kategorie | Wofür wird die IT angefragt? |
| SLA-Erfüllung nach Priorität | mit gelöster Anzahl und Median der ersten Antwort; Marke beim Ziel von 90 %; „–“ heißt, dass es noch keine gelösten Tickets gibt |

::: info
Es gibt bewusst **keine Auswertungen je bearbeitender Person** (Datenschutz- und Mitbestimmungsvorgaben). Kennzahlen dienen der Steuerung des Teams, nicht der Leistungskontrolle.
:::

### XML-Export (anonymisiert)

**XML-Export (anonymisiert)** oben rechts auf der Statistikseite (UHD und Administration) lädt für den gewählten Zeitraum und die gewählte Dienststelle eine XML-Datei herunter – z. B. zur weiteren Auswertung in Tabellen- oder KI-Werkzeugen:

* `<statistics>`: alle Kennzahlen der Seite (ohne Freitext-Kommentare und ohne „Meine Anfragen“),
* `<tickets>`: je Ticket nur strukturierte Merkmale – laufende Nummer (nicht die Ticketnummer), Dienststelle (bei kleinen Dienststellen fehlen je nach Auswahl der Name oder Zeiten, SLA und Bewertung), Kategorie, Katalogeintrag, Priorität, Status, Erstellung auf volle Stunde gerundet mit Wochentag/Stunde, Zeit bis zur ersten Reaktion und bis zur Lösung, SLA eingehalten, Freigabe (Ergebnis, Wartezeit), Gruppenantrag, Wiedereröffnungen, Anzahl Nachrichten/Notizen, zusammengeführt, zurückgestellt, Sternebewertung.

**Nicht enthalten** sind Namen, E-Mail-Adressen, anfragende, bearbeitende und freigebende Personen, Titel, Beschreibungen, Formularangaben, Nachrichten und Bewertungskommentare. Jeder Export steht im Audit-Log (`stats.export`). Auch anonymisierte Daten können bei sehr kleinen Fallzahlen Rückschlüsse erlauben – vor der Weitergabe an externe Dienste die Vorgaben des Datenschutzkonzepts beachten.

### Grafana-Dashboards

**In Grafana öffnen** oben auf der Statistikseite öffnet die Kennzahlen in Grafana (`/grafana/`). Die Anmeldung erfolgt mit Ihrem Portal-Konto. **Zugang haben nur UHD und Portal-Administration mit Sicht auf alle Dienststellen**; nur sie sehen den Knopf, alle anderen weist die Anmeldung ab. UHD sieht die Dashboards, Administratoren können zusätzlich eigene anlegen. Das Portal prüft den Zugang bei jeder Anmeldung. Eine Grafana-Sitzung endet nach 8 Stunden: Wird jemandem die Sicht auf alle Dienststellen entzogen, wirkt das im Portal sofort, in Grafana spätestens nach 8 Stunden.

Nach der Anmeldung öffnet sich direkt das Dashboard **Servicerequest – Auswertung**. Alle Zahlen gelten für den oben rechts gewählten Zeitraum (Standard: 30 Tage), „jetzt“ markiert den aktuellen Stand:

| Bereich | Inhalt |
|---|---|
| Überblick | neue, erledigte, offene und überfällige Tickets, erste Reaktion und Lösungszeit (Median), SLA-Quote Reaktion/Lösung, Zufriedenheit, Bewertungs- und Wiedereröffnungsquote, offene Freigaben |
| Eingang und Bestand | Eingang und Erledigung pro Tag, offene Tickets je Tag, offene Tickets nach Status, Alter und Priorität |
| Fristen und Bearbeitungszeiten | SLA-Quote und Bearbeitungszeiten pro Woche (Median und 90 %), SLA und Lösungszeit nach Priorität, Verteilung der Lösungszeiten |
| Kategorien und Anträge | Vergleichstabelle der Kategorien, Prioritätsverteilung, Tabelle aller Anträge mit Mengen, Zeiten, SLA und Bewertung |
| Wann kommen Tickets? | Wochentag × Uhrzeit (je dunkler, desto mehr), Eingang nach Uhrzeit |
| Freigaben | Anzahl, Genehmigungsquote, Ablehnungen, Wartezeit, je Antrag |
| Qualität | Sterneverteilung, Zufriedenheit pro Woche, Wiedereröffnungen, Duplikate, Gruppenanträge |
| Alle Tickets | jedes Ticket als Zeile (bis 2 000) mit Eingang, Kategorie, Antrag, Priorität, Status, Zeiten, SLA, Freigabe, Bewertung – sortier- und filterbar |

Als *offen* gelten Tickets, die noch nicht gelöst sind. Zusammengeführte Duplikate zählen nur unter *Qualität*.

Mit **Dienststelle**, **Kategorie**, **Antrag** und **Priorität** oben links filtern Sie alle Panels. Dienststellen, an denen in den letzten 90 Tagen weniger als drei Personen Tickets gelöst haben, erscheinen gemeinsam als *Kleine Dienststellen (zusammengefasst)*. Grafana sieht nur anonymisierte Daten – dieselben Merkmale wie der XML-Export, keine Namen, Titel oder Texte. Das mitgelieferte Dashboard lässt sich nicht überschreiben; für eigene Varianten **Speichern unter** und einen anderen Ordner wählen.

### Prognosen

Darunter folgt der Bereich **Prognosen**. Er rechnet nur mit den eigenen Tickets, ohne externe Dienste und ohne Auswertung einzelner Personen. Es sind Schätzungen zur Planung, keine Zusagen.

| Anzeige | Wie gerechnet wird |
|---|---|
| *Erwartet heute / nächste 7 Tage*, Grafik *Ist und Prognose* | Für jeden Wochentag der gewichtete Mittelwert der letzten 8 gleichen Wochentage (jüngere zählen mehr), mal einem gedämpften Trend (letzte 4 Wochen gegenüber den 4 davor, begrenzt auf −20 %/+25 %). Der Strich über der Säule ist die 80-%-Spanne. Feier- und Schließtage werden wie das Wochenende geschätzt und verzerren den Wochentag nicht. |
| *Treffergenauigkeit* | Rückblick: Das Modell sagt jeden der letzten 14 Tage nur mit den Daten davor vorher; angezeigt wird die mittlere Abweichung in Tickets pro Tag. |
| *Erwartet nach Kategorie* | Wochenprognose verteilt nach dem Anteil der Kategorien in den letzten 8 Wochen. |
| *Gefährdete Fristen* und Hinweis **„Frist gefährdet (x %)“** in der Queue | Für jedes offene Ticket mit laufender Frist: Wie viele vergleichbare erledigte Tickets, die schon so lange offen waren, wurden noch rechtzeitig fertig? Vergleichsgruppe ist der gleiche Katalogeintrag, sonst die Kategorie, die Priorität oder alle Tickets – jeweils erst ab 8 erledigten Tickets der letzten 12 Monate. Vor der ersten Antwort zählt die Reaktionsfrist, danach die Lösungsfrist. Die Queue zeigt den Hinweis ab 60 %, die Liste in der Statistik ab 50 %. Bereits überfällige Tickets zeigt die rote Ampel. |
| *Spitzenzeiten* | Durchschnittlicher Eingang je Wochentag und Stunde der letzten 8 Wochen; darunter die drei stärksten Zwei-Stunden-Fenster. |

Aufkommens-Prognosen erscheinen ab 14 Tagen Historie und 10 Tickets – nach dem Werkszustand also erst nach rund zwei Wochen Betrieb – und werden mit jeder Woche genauer.

**Für Antragstellende:** Im Antragsformular steht ein **Erfahrungswert** („meist nach etwa 2 Tagen erledigt, 8 von 10 nach höchstens 4 Tagen“), im offenen Ticket unter *Übersicht* **Voraussichtlich erledigt**. Grundlage sind erledigte Tickets desselben Katalogeintrags oder derselben Kategorie (mindestens 8); ist ein Ticket schon länger offen, rechnet die Anzeige nur mit Vergleichstickets, die mindestens so lange gedauert haben.

# Teil B – Administration

Den Admin-Bereich öffnen Sie über **Admin** in der Navigation. Er gliedert sich in Registerkarten. **Jede Änderung wird im Audit-Log protokolliert** (wer, wann, was, vorher/nachher-Kennzahlen).

## Statistik für Administratoren

Administratoren sehen unter **Statistik** alle Bereiche: Service-Überblick, Support-Betrieb und zusätzlich **Administration**. Katalogeinträge und Abschlüsse richten sich nach der gewählten Dienststelle; Benutzer, verweigerte Zugriffe und Audit-Aktionen gelten für das ganze Portal und stehen nur unter *Alle Dienststellen*:

* **Benutzer gesamt, aktiv (30 Tage), UHD, Administratoren** sowie **Rollenverteilung**,
* **Neue Benutzer pro Woche** (erste Anmeldung im Portal – zeigt z. B. Registrierungswellen),
* **Top 10 Katalogeinträge** im Zeitraum (Grundlage für Katalogpflege und Standardlösungen),
* **Abschlüsse nach Ergebnis** (geschlossen, abgelehnt, zurückgezogen),
* **Verweigerte Zugriffe** pro Tag (Audit-Ergebnis *verweigert* – Ausreißer prüfen) und **häufigste Audit-Aktionen** (mit deutschen Namen, der technische Name steht in der Tabelle).

Jede Grafik lässt sich als Tabelle anzeigen. Der Umfang wird serverseitig nach Rolle bestimmt.

## Aufbau der Administration

Links stehen die Bereiche in drei Gruppen (auf schmalen Bildschirmen als Auswahlliste „Bereich“ oben):

| Gruppe | Bereiche |
|---|---|
| **Betrieb** | Übersicht · Zugang & Wartung · Mitteilungen (Banner, Neuigkeiten, Datenschutzerklärung) · Go-live · Pilot & Feedback · Dokumente |
| **Service** | Katalog & Formulare · Status & Workflow · SLA & Servicezeiten · Lösungen & Vorlagen |
| **Konten & Sicherheit** | Benutzer & Rollen · Dienststellen · Zertifikat · Sicherheit · Audit-Log |

Jeder Bereich zeigt oben in einem Satz, wofür er da ist. Längere Erklärungen stehen eingeklappt unter **Mehr dazu**.

## Übersicht

Zeigt Kennzahlen (Tickets gesamt/offen, bekannte Benutzer, aktive Katalogeinträge, Audit-Einträge), Systeminformationen (Portalversion, Node.js, Datenbankversion, Anzahl und letzte Migration, Laufzeit) und die aktiven **Aufbewahrungsfristen**. Alle Tickets sehen Sie in der Support-Queue mit der Ansicht *Alle*.

**Pilotbetrieb mit begrenzter Nutzerzahl:** Unter **Pilot & Feedback** tragen Sie die Personalnummern der Pilotgruppe ein (auch mehrere auf einmal, auch vor der Registrierung). Unter *Zugang & Wartung → Zugang für Mitarbeitende* sperren Sie den Zugang mit **Pilotgruppe trotz Sperre zulassen** – dann kommen nur die Pilotgruppe sowie UHD und Administration hinein; alle anderen sehen den Hinweistext. Ein Wartungsfenster sperrt vorübergehend auch die Pilotgruppe und stellt danach den Pilotmodus wieder her. Audit `admin.pilot.add`/`.remove`, `admin.access_lock.*` mit `pilot`.

**Feedback zum Portal:** Rückmeldungen über den Knopf *Feedback* erscheinen unter **Pilot & Feedback** (mit Stimmung, Text, Seite und – wenn nicht anonym – Name); neue Einträge melden sich in der Glocke. Mit **Erledigt** abhaken; erledigtes Feedback wird nach 365 Tagen gelöscht.

**Dokumente:** Unter **Dokumente** liegen alle Handbücher und Konzepte als PDF – Benutzerhandbuch, Support- und Admin-Handbuch, Informationssicherheits-, Datenschutz- und Betriebskonzept sowie die Installationsanleitung – mit Version und Stand. **Lesen** öffnet das PDF in einem neuen Tab, **Herunterladen** speichert es. Es ist immer genau die Fassung, die mit dem installierten Portal-Stand ausgeliefert wurde; nach `git pull && ./scripts/prod-setup.sh` (bzw. `update.sh`) erscheinen automatisch die neuen Versionen.

**Datenschutzerklärung** (Bereich *Mitteilungen*): Den Text, den alle Konten beim ersten Login bestätigen, pflegen Sie unter *Datenschutzerklärung* (ausgeliefert ist der Muster-Datenschutzhinweis aus dem Datenschutzkonzept – **vor dem Go-live Kontakt der/des Datenschutzbeauftragten eintragen** und mit DSB abstimmen). Kleine Korrekturen (Tippfehler, Kontakt) speichern Sie in der aktuellen Version; bei inhaltlichen Änderungen setzen Sie **Als neue Version veröffentlichen** – dann sehen alle beim nächsten Seitenaufruf den Dialog erneut. Die Karte zeigt, wie viele bekannte Konten die aktuelle Version bestätigt haben. Öffentlich (ohne Anmeldung, z. B. über den Link auf der Anmeldeseite) liefert das Portal den Text unter `/api/public/privacy.txt`. Audit `admin.privacy.update`/`.version`, je Bestätigung `user.privacy_accept`.

**Neuigkeiten** (Bereich *Mitteilungen*): Unter *Neuigkeiten* stellen Sie ein, wie viele Tage Einträge im Fenster „Neuigkeiten“ sichtbar bleiben (Standard 60, 0 = alle). Ältere Einträge verschwinden für alle; die vollständige Liste bleibt in `CHANGELOG.md`. Audit `admin.changelog.days`.

**Zugang für Mitarbeitende** (Bereich *Zugang & Wartung*): Mit **Zugang sperren** (mit Rückfrage) wird das Portal sofort für alle Konten mit der Rolle *Mitarbeitende* gesperrt – auch für bereits angemeldete. Sie sehen statt des Portals „Portal vorübergehend gesperrt“ mit Ihrem **Hinweistext** (leer = Standardtext) und können sich abmelden. UHD und Administration arbeiten normal weiter und sehen oben auf jeder Seite einen roten Hinweis „Portal für Mitarbeitende gesperrt“ (Admins mit Link *Freigeben …*). **Zugang freigeben** hebt die Sperre sofort auf. Während der Sperre sperrt der Inaktivitäts-Lauf keine Konten; nach der Freigabe beginnt die 90-Tage-Frist für alle aktiven Konten neu. Tickets, Konten und Registrierung bleiben unverändert – neu registrierte Mitarbeitende sehen ebenfalls die Sperrseite. Audit `admin.access_lock.enable`/`.update`/`.disable`.

**Go-live-Checkliste** (Reiter *Go-live*; bis zum Abschluss weist die Übersicht darauf hin): Automatisch geprüft werden Werkszustand/Testdaten, Admin-Konten mit Personalnummer, mindestens zwei Admins, 2FA bei allen UHD- und Admin-Konten, ob die ausgelieferten Selbsthilfe-Artikel und Antwortvorlagen bearbeitet wurden, ob Servicezeiten gespeichert wurden, das Zertifikat (eigene PKI statt selbstsigniert), die Portal-Adresse (DNS-Name statt IP) und das Sicherheits-Audit ohne rote Punkte; dazu der Stand der Zugangssperre. Zum Abhaken: VM-Sicherung und Wiederherstellungstest, DNS-Name, Information von Datenschutz/Personalrat, Telefonnummer des Service Desks in Hinweisen und Artikeln, Pilotbetrieb, Information der Mitarbeitenden. **Go-live abschließen** blendet den Hinweis in der Übersicht aus (auch mit offenen Punkten möglich, wieder öffnbar). Alles steht im Audit-Log (`admin.golive.*`).


**Wartung planen** (Bereich *Zugang & Wartung*): *+ Wartungsfenster* mit Beginn, Ende (höchstens 7 Tage), Hinweis, Vorlauf der Ankündigung (Standard 3 Tage) und Schalter *Zugang für Mitarbeitende sperren*. Ab dem Vorlauf zeigt ein ausblendbares Banner die Wartung an, während der Wartung ein nicht ausblendbares. Zu Beginn sperrt das Portal (wenn gewählt) den Zugang für Mitarbeitende mit dem Hinweis und der voraussichtlichen Endzeit, zum Ende gibt es ihn automatisch frei (Prüfung alle 5 Minuten). Eine bereits manuell gesetzte Sperre bleibt unberührt. **Absagen** bzw. **Vorzeitig beenden** hebt eine Wartungssperre sofort auf. Audit `admin.maintenance.*`, `system.maintenance.*`.

**Hinweisbanner:** *Für wen?* – alle Dienststellen oder eine; der Hinweis einer Dienststelle erscheint mit deren Namen zusätzlich zum gemeinsamen. Text (bis 500 Zeichen), Art *Information*, *Warnung* oder *Störung* und optional ein Zeitpunkt, ab dem das Banner automatisch verschwindet. Das Banner erscheint für die gewählten Personen über jeder Seite (nicht im Ausdruck); *Information* und *Warnung* lassen sich ausblenden, bis der Text geändert wird, *Störung* nicht. **Entfernen** blendet es sofort aus. Audit `admin.announcement.update`/`.clear`.

## Katalog & Formulare

### Kategorien

Tabelle aller Kategorien mit ID, Name, Beschreibung, Reihenfolge und Aktiv-Status. Über **+ Kategorie** bzw. das Stiftsymbol werden Kategorien angelegt/bearbeitet.

* **ID:** nur Kleinbuchstaben, Ziffern und Bindestrich (2–40 Zeichen); nach Verwendung nicht ändern.
* **Inaktiv** gesetzte Kategorien verschwinden für Nutzer samt ihrer Einträge; bestehende Tickets bleiben unverändert.

### Ausgelieferter Katalog

| Kategorie | Einträge |
|---|---|
| Onboarding | Onboarding (Hardware, Berechtigungen Mail und Fileservice, Anmerkungen) |
| Hardware | Hardware beantragen (Zubehör für aktuelles Notebook oder neues Notebook), Neuinstallation Notebook |
| Arbeitsplatz & Netzwerk | Umzug (Bürowechsel), LAN-Port beantragen |
| Software | Software anfordern (Freitext) |
| Telefonie | Telefonie beantragen (Softphone/Hardphone, neue Nummer oder Wunschnummer) |
| Berechtigungen & VPN | Berechtigungen Mail & Fileservice (Lesen/Schreiben), VPN-Zugang |
| Server & VMs | Virtuelle Maschine (CPU, RAM, Speicher, Netz, Backup, Monitoring) |
| Zertifikate | Zertifikat beantragen, sperren oder Verlust melden (SSL/TLS oder S/MIME) |
| Allgemeine IT-Anfrage | Allgemeine Anfrage / Störung |

Der Katalog wird per Datenbankmigration ausgeliefert (`backend/migrations/004_catalog_v3.sql`, Basis `003_catalog_v2.sql`) und kann anschließend im Admin-Bereich angepasst werden. Abgelöste Einträge aus v2 (z. B. Hardware-Bundle, Neues Benutzerkonto) sind deaktiviert und lassen sich unter *Katalog & Formulare* bei Bedarf wieder aktivieren; ihre Tickets bleiben unverändert.

### Katalogeinträge

Über **Neuer Eintrag** oder das Stiftsymbol öffnen Sie den Editor. In der Tabelle zeigt das **Auge** den Antrag in der **Vorschau wie Mitarbeitende** (komplettes Formular mit Freigabe- und Gruppenfeldern, mit Ihren Profildaten vorbelegt; „Prüfen“ testet die Pflichtfelder, es entsteht kein Ticket), das **Kopier-Symbol** **dupliziert** den Eintrag. Beides gibt es auch im Editor – die Vorschau zeigt dort den gerade bearbeiteten, noch nicht gespeicherten Stand. Eine Kopie heißt „Kopie von …“, ist zunächst inaktiv und wird erst mit *Speichern* als neuer Eintrag angelegt.

**Endgültig löschen** (Papierkorb in der Tabelle der Katalogeinträge bzw. der Kategorien): Nach Eingabe des Namens wird der Eintrag samt Formular bzw. die Kategorie samt ihren Einträgen gelöscht; Standardlösungen der Kategorie gelten danach für alle Kategorien. Gesperrt ist das, solange noch Tickets darauf verweisen – deren Angaben wären ohne Formular nicht mehr lesbar; dann bitte **deaktivieren** (nach dem Werkszustand ist Löschen möglich). Anonymisierte Alttickets verlieren nur den Verweis auf den Katalogeintrag. Die Kategorie *general* ist der Standard für neue Einträge und nicht löschbar. Audit `admin.catalog.delete` bzw. `admin.category.delete`.

| Feld | Bedeutung |
|---|---|
| Name, Beschreibung | Anzeige im Katalog |
| Kategorie | Zuordnung |
| Standardpriorität | Startpriorität neuer Tickets |
| Reihenfolge | Sortierung innerhalb der Kategorie |
| Freigabe erforderlich | Kennzeichnung im Katalog; steuert den Prozess *Wartet auf Freigabe* |
| Gruppenantrag möglich | Antrag für mehrere Personen (bis 200) oder eine ganze Abteilung; ausgeliefert für Berechtigungen & VPN und Software |
| Schnellzugriff | Anzeige auf der Startseite |
| Aktiv | Sichtbarkeit im Katalog |
| Formulardefinition (JSON) | Felder des geführten Formulars |

### Formulardefinition

Ein Formular besteht aus einer Liste `fields` (max. 30 Felder):

```json
{
  "fields": [
    { "name": "model", "label": "Modell", "type": "select", "required": true,
      "options": [ { "value": "standard-14", "label": "Standard 14\"" } ] },
    { "name": "costCenter", "label": "Kostenstelle", "type": "text",
      "required": true, "maxLength": 10, "pattern": "^[0-9]{3,10}$" },
    { "name": "quantity", "label": "Anzahl", "type": "number", "min": 1, "max": 4 },
    { "name": "validUntil", "label": "Befristet bis", "type": "date", "required": true,
      "help": "Berechtigungen werden befristet vergeben" },
    { "name": "justification", "label": "Begründung", "type": "textarea",
      "required": true, "maxLength": 2000 }
  ]
}
```

| Typ | Zusätzliche Attribute | Hinweis |
|---|---|---|
| `text` | `maxLength` (≤ 500), `pattern` | Einzeilig |
| `textarea` | `maxLength` (≤ 5000) | Mehrzeilig |
| `email` | `maxLength` | Formatprüfung |
| `number` | `min`, `max` | Zahl |
| `date` | – | ISO-Datum |
| `checkbox` | – | Ja/Nein |
| `select` | `options` (1–50, `value`: a–z, 0–9, `-`, `_`) | Auswahlliste |

Gemeinsame Attribute: `name` (eindeutig, Buchstabe am Anfang, max. 40 Zeichen), `label`, `required`, `help`, `when`, `requiredIfAny`, `prefill`, `section`.

**Bausteine:** Über der Formulardefinition fügen Sie häufige Felder per Klick ans Ende an – *Personalnummer* (Format und Vorbelegung), *E-Mail Antragsteller/in*, *Name*, *Abteilung*, *Telefon für Rückfragen*, *Kostenstelle*, *Datum*, *Begründung*, *Häkchen*, *Auswahlliste*, *Bestätigung* sowie *Hardware + Begründung* (Häkchen mit `requiredIfAny`-Begründung). Feldnamen werden automatisch eindeutig gemacht (z. B. `reason2`); Beschriftungen und Optionen passen Sie danach im JSON an. Darunter listet **Felder im Formular** alle vorhandenen Felder: ein Klick entfernt das Feld samt Verweisen darauf (`when`, `requiredIfAny`, `requireOneOf`), sodass die Definition gültig bleibt. **Rückgängig** stellt den Stand vor dem letzten Einfügen/Entfernen wieder her. Gespeichert wird erst mit **Speichern**.

**Live-Vorschau:** Im Dialog *Katalogeintrag bearbeiten* steht neben dem JSON eine Vorschau des Formulars, so wie Antragstellende es sehen. Sie können Felder ausfüllen und Häkchen setzen (bedingte Felder erscheinen entsprechend); **Prüfen** zeigt die Pflichtfeld-Meldungen. Ungültiges JSON wird direkt in der Vorschau gemeldet. Maßgeblich bleibt die serverseitige Prüfung beim Speichern.

**Erweiterte Formularlogik:**

| Attribut | Ebene | Wirkung | Beispiel |
|---|---|---|---|
| `when: { "field": "...", "equals": ... }` | Feld | Feld wird nur angezeigt und (falls `required`) nur dann Pflicht, wenn das Bezugsfeld den Wert hat; sonst wird sein Wert verworfen | *Wunschnummer* nur bei Rufnummer = `wish`; *Briefkasten* nur, wenn das Häkchen *Mail-Postfach* gesetzt ist (`equals: true`) |
| `when: { "anyOf": [ {…}, {…} ] }` bzw. `{ "allOf": [ … ] }` | Feld | Wie `when`, aber mit mehreren Bedingungen: `anyOf` = mindestens eine erfüllt (ODER), `allOf` = alle erfüllt (UND) | *MDM-Gruppe* nur, wenn *Notebook* **oder** *Tablet* angehakt ist |
| `requiredIfAny: ["feldA", "feldB", …]` | Feld | Feld bleibt sichtbar, wird aber erst Pflicht, sobald eines der genannten Felder ausgefüllt/angehakt ist | *Begründung Hardware* Pflicht, sobald ein Gerät angehakt ist |
| `requireOneOf: ["feldA", "feldB", …]` | Formular | Mindestens eines der Felder muss ausgefüllt sein (Zahl > 0, Häkchen oder Text) | Mail-Postfach **oder** Laufwerk in *Berechtigungen Mail & Fileservice* |
| `required: true` bei `checkbox` | Feld | Häkchen muss gesetzt sein (Bestätigung) | Bestätigung von Nutzungsbedingungen |
| `prefill: "email"`, `"name"` bzw. `"personnelNo"` | Feld | Feld wird mit E-Mail, Namen bzw. Personalnummer (= Anmeldename, nur wenn er wie eine Personalnummer aussieht) der angemeldeten Person vorbelegt (änderbar) | *E-Mail Antragsteller/in*, *Personalnummer* (nicht beim Onboarding – dort ist es die neue Person) |
| `section: "…"` | Feld | Abschnittsüberschrift vor dem ersten sichtbaren Feld eines neuen Abschnitts; Häkchen werden darunter kompakt nebeneinander angeordnet | *Benötigte Hardware*, *Standort* |
| `requireOneOfHint: "…"` | Formular | Hinweistext zur `requireOneOf`-Regel (über dem Formular und als Fehlermeldung) | „Bitte Mail-Postfach und/oder Laufwerk auswählen.“ |

**Personalnummer:** 8 Ziffern, beginnt mit 1, 6 oder 9 (Muster `^[169][0-9]{7}$`). Das gilt für Formularfelder `personnelNo` (Migration 007 stellt die ausgelieferten Formulare um), Personenlisten in Gruppenanträgen und – für neue Konten – den Anmeldenamen in Keycloak.

**Tickettitel:** Antragsformulare brauchen kein Feld *Kurzbeschreibung*. Der Server bildet den Titel aus dem Namen des Antrags und der ersten Angabe (*Weitere Hinweise* bzw. erstes Text- oder Auswahlfeld ohne Profil-Vorbelegung), z. B. „Hardware beantragen: Monitor 27 Zoll“.

```json
{
  "requireOneOf": ["needMail", "needFile"],
  "fields": [
    { "name": "requesterEmail", "label": "E-Mail Antragsteller/in", "type": "email", "required": true, "prefill": "email" },
    { "name": "needMail", "label": "Berechtigung für ein Mail-Postfach", "type": "checkbox" },
    { "name": "mailbox", "label": "Briefkasten", "type": "email", "required": true,
      "when": { "field": "needMail", "equals": true } },
    { "name": "mailRight", "label": "Rechte Postfach", "type": "select", "required": true,
      "when": { "field": "needMail", "equals": true },
      "options": [ { "value": "read", "label": "Lesen" }, { "value": "write", "label": "Schreiben (inkl. Lesen)" } ] },
    { "name": "needFile", "label": "Berechtigung für ein Laufwerk (Fileservice)", "type": "checkbox" }
  ]
}
```

Beispiel für bedingte Pflichtfelder bei Hardware:

```json
{ "name": "hwNotebook", "label": "Notebook", "type": "checkbox", "section": "Benötigte Hardware" },
{ "name": "hwTablet",   "label": "Tablet",   "type": "checkbox", "section": "Benötigte Hardware" },
{ "name": "mdmGroup", "label": "MDM-Gruppe", "type": "text", "required": true,
  "when": { "anyOf": [ { "field": "hwNotebook", "equals": true }, { "field": "hwTablet", "equals": true } ] } },
{ "name": "hwReason", "label": "Begründung Hardware", "type": "textarea", "maxLength": 200,
  "requiredIfAny": ["hwNotebook", "hwTablet"] }
```

::: info
**Sicherheit:** Das Backend validiert jede Formulardefinition gegen ein Meta-Schema. Unbekannte Attribute, doppelte Feldnamen, unbekannte Bezugsfelder in `when`/`requiredIfAny`, ungültige reguläre Ausdrücke sowie **ReDoS-anfällige Muster** (verschachtelte Quantoren wie `(a+)+`) werden abgelehnt. Eingaben der Nutzer werden serverseitig strikt gegen das Formular geprüft; unbekannte Felder werden verworfen.
:::

::: warning
Änderungen an Formularen wirken nur auf **neue** Tickets. Für bestehende Tickets werden gespeicherte Werte mit der aktuellen Definition angezeigt – benennen Sie Felder (`name`) daher nicht um, sondern legen Sie bei grundlegenden Änderungen einen neuen Eintrag an und deaktivieren Sie den alten.
:::

## Status & Workflow

### Status bearbeiten

Für jeden Status können **Anzeigename**, **Beschreibung** und **Farbrolle** (neutral, primary, secondary, tertiary, success, warning, error) angepasst werden. Die technischen Codes und die Eigenschaft *Endstatus* sind fest, da Fristen- und Löschlogik darauf aufbauen.

### Statusübergänge

Die Matrix definiert, welche Rolle von welchem Ausgangsstatus (Zeile) in welchen Zielstatus (Spalte) wechseln darf. Rolle über die Segmentschaltfläche oben wählen, Häkchen setzen/entfernen, **Workflow speichern**.

* Die Rolle **Mitarbeitende** gilt nur für **eigene** Tickets (z. B. *Neu → Zurückgezogen*, *Gelöst → In Bearbeitung* beim erneuten Öffnen). *Gelöst → Geschlossen* ist dem Support vorbehalten bzw. erfolgt automatisch nach `AUTO_CLOSE_DAYS`.
* Schutzregel: Mindestens ein Übergang aus *Neu* für Support/Admin muss bestehen bleiben.
* Die automatische Rückführung *Rückfrage → In Bearbeitung* bei einer Antwort der anfragenden Person ist systemseitig hinterlegt.

## SLA & Servicezeiten

**Je Dienststelle:** Servicezeiten, Schließtage, Telefonnummer und SLA-Fristen hat jede Dienststelle für sich; oben auswählen, welche Sie bearbeiten. Es gelten die der Dienststelle, zu der das Ticket gehört. Eine neue Dienststelle beginnt mit den Werten der ersten.

**Servicezeiten** je Wochentag: Schalter *Geöffnet*, ein oder mehrere **Zeitfenster** *von*/*bis* (bis zu vier, z. B. 07:30–12:00 und 13:00–16:00 für die Mittagspause; „+ Zeitfenster“ fügt eins hinzu, Überschneidungen werden abgelehnt) und ein optionaler Hinweis, z. B. zu Feiertagen. „Montag auf Di–Fr übernehmen“ füllt die Werktage gleich. Die Zeiten erscheinen auf der Startseite bei „Dringende Störung?“ (zusammengefasst, z. B. „Mo–Do 07:30–12:00, 13:00–16:00 · Fr 07:30–12:00“, mit „jetzt erreichbar“/„derzeit geschlossen“) und gelten für alle SLA-Fristen mit *Nur Geschäftszeiten* – Pausen zählen dabei nicht mit. Änderungen wirken sofort für neue Tickets; Audit `admin.service_hours.update`.

**Feiertage & Schließtage:** Der Schalter *Bundesweite gesetzliche Feiertage* (Standard: an) behandelt Neujahr, Karfreitag, Ostermontag, 1. Mai, Christi Himmelfahrt, Pfingstmontag, 3. Oktober und den 1./2. Weihnachtstag als geschlossen; die beweglichen Tage werden aus dem Osterdatum berechnet. Landesfeiertage (z. B. Fronleichnam), Brückentage, Heiligabend/Silvester oder Betriebsruhe tragen Sie als **Schließtag** mit Datum und Bezeichnung ein. An geschlossenen Tagen laufen SLA-Fristen mit *Nur Geschäftszeiten* nicht weiter; die Startseite zeigt „heute geschlossen – …“ und die geschlossenen Tage der nächsten zwei Wochen (Migration `011_service_closures.sql`).

**SLA-Fristen** je Priorität: Bezeichnung, Reaktionszeit, Lösungszeit (Minuten) und *Nur Geschäftszeiten*. Die Lösungszeit muss mindestens der Reaktionszeit entsprechen. Änderungen gelten für neue bzw. neu priorisierte Tickets. Abstimmung mit dem Service-Level-Management ist vor Änderungen erforderlich.

## Lösungen & Vorlagen

Textbausteine für häufige Lösungen. Felder: Titel, Kategorie (oder *alle*), *Gilt für* (alle Dienststellen oder eine; ebenso bei Antwortvorlagen), Text an die anfragende Person, Aktiv. Inaktive Bausteine stehen im Support nicht mehr zur Auswahl. Formulieren Sie Bausteine so, dass sie ohne Anpassung verständlich sind.

**Selbsthilfe:** Mit dem Häkchen *Selbsthilfe* schlägt der **Assistent** den Text auch Mitarbeitenden vor – formulieren Sie solche Artikel als Anleitung zum Selbermachen. *Suchbegriffe* sind Wörter, mit denen Mitarbeitende das Problem beschreiben würden (z. B. „toner papierstau scanner“). Ausgeliefert sind neun allgemeine Artikel (Gerät reagiert nicht, Netzwerk, Drucker, Laufwerk fehlt, VPN, E-Mail, Ton/Headset, Bildschirm, Passwort) – **bitte vor dem Go-live an die eigene Umgebung anpassen** (Programmnamen, Telefonnummern, Abläufe). Der Filter oben zeigt nur Selbsthilfe-Artikel oder nur Support-Bausteine. Auch Katalogeinträge haben ein Feld *Suchbegriffe für Katalogsuche und Assistent*; Mitarbeitende finden den Antrag damit auch über die Suche im Katalog. Änderungen wirken im Assistenten nach spätestens einer Minute.

## Hilfe-Assistent

Der runde Knopf unten rechts, das **Suchfeld** in der Kopfleiste (mobil die Lupe oder das Benutzermenü) bzw. `Strg`+`K` öffnen den Assistenten. Er stellt sich ausdrücklich als automatischer Assistent vor und ist kein Chat mit dem Service Desk. Er arbeitet **ohne KI-Modell**: Er vergleicht die Eingabe mit Selbsthilfe-Artikeln und Katalogeinträgen – Groß-/Kleinschreibung, Umlaute, Wortendungen, gängige Synonyme (z. B. Kennwort/Passwort, Laptop/Notebook, Kopfhörer/Headset) und Tippfehler werden berücksichtigt. Er zeigt die passende Anleitung („Hat das geholfen?“), bietet den passenden Antrag an (die Eingabe wird unter *Weitere Hinweise* übernommen), nennt bei „dringend“ oder „alle Kollegen“ die Telefonnummer des Service Desks bzw. die Servicezeiten, beantwortet Ticketnummern (nur eigene Tickets, für den Support die seiner Dienststellen) und „Status meiner Anfragen“ und weist auf eigene offene Anfragen zum selben Thema hin. Findet er nichts, bietet er die allgemeine Anfrage an. Eingaben werden weder gespeichert noch protokolliert.

## Benutzer & Rollen

Unter **Admin → Benutzer & Rollen** verwalten Sie alle Konten des Realms `itportal` direkt im Portal.

**Übersicht:** Drei Karten zeigen die Rollen *Mitarbeitende*, *UHD / First-Level-Support* und *Administration* mit zugehöriger Keycloak-Gruppe und Anzahl der Mitglieder. Warnungen weisen auf fehlende oder zu viele Administratoren sowie lange inaktive Admin-Konten hin.

**Benutzer suchen:** Suche nach Name, Benutzername (Personalnummer) oder E-Mail. Die Tabelle zeigt Person mit Benutzername und E-Mail (inkl. Hinweis *E-Mail nicht bestätigt*), Status (*aktiv* / *gesperrt*), bei UHD und Admin zusätzlich **2FA aktiv** bzw. **2FA fehlt**, die Rolle im Portal und darunter die **Dienststelle**: bei UHD und Admin die zugeordneten mit dem, was die Person darüber hinaus sieht, bei Mitarbeitenden die selbst gewählte. Mit den Auswahlfeldern neben der Suche filtern Sie nach Rolle, Status und Dienststelle, auch nach Konten *Ohne Dienststelle*. Rechts stehen die Aktionen als Symbole: **Schlüssel** (Passwort & 2FA), **Schild** (2FA erzwingen, nur wenn nötig), **Schloss** (Sperren bzw. Haken zum Entsperren), **Download** (DSGVO-Auskunft) und **Papierkorb** (Konto löschen); der Name erscheint beim Darüberfahren.

**Konten ohne Zwei-Faktor:** Hat ein UHD- oder Admin-Konto keinen zweiten Faktor eingerichtet, erscheint oben eine **rote Warnung** mit allen betroffenen Konten (unabhängig von Suche und Seite) und deren Stand: *gesperrt*, *Einrichtung beim nächsten Login angefordert* oder *Einrichtung nicht angefordert*. Administratoren sehen zusätzlich einen Hinweis auf der **Startseite**. Mit **2FA anfordern** wird die Person sofort abgemeldet und muss den zweiten Faktor bei der nächsten Anmeldung einrichten (Audit `admin.user.require_otp`).

**Rolle vergeben:**

1. In der Zeile der Person die gewünschte Rolle wählen: **Mitarbeitende**, **UHD** oder **Admin**.
2. Bei **UHD** und **Admin** fragt der Dialog die **Dienststelle(n)** ab; die bisherige der Person ist vorausgewählt. Ohne Auswahl lässt sich die Rolle nicht vergeben. Sie entscheiden, was die Person sieht und verwaltet (siehe *Dienststellen*). Beim *Hauptstandort* legen Sie zusätzlich fest, welche anderen sie sieht. Rolle und Zuordnung werden zusammen gespeichert; mit **Abbrechen** bleibt alles, wie es war.
3. Im Dialog die Änderung prüfen und eine **Begründung bzw. Ticketnummer** eintragen (wird im Audit-Log gespeichert).
4. **Bestätigen**.

| Änderung | Wirkung |
|---|---|
| Höhere Rolle (z. B. Mitarbeitende → UHD) | wirksam bei der nächsten Anmeldung bzw. spätestens nach 5 Minuten (Token-Laufzeit). **Ohne zweiten Faktor:** Einrichtung wird erzwungen und alle Sitzungen werden sofort beendet |
| Niedrigere Rolle (z. B. Admin → UHD) | **alle Sitzungen der Person werden sofort beendet**, die neue Rolle gilt ab der nächsten Anmeldung |
| Sperren | Anmeldung nicht mehr möglich, Sitzungen werden sofort beendet |
| Entsperren | Anmeldung wieder möglich |

**Dienststellen einer Person:** Bei UHD und Admin steht in der Spalte *Rolle und Dienststelle* immer der Knopf **Ändern**. Ankreuzen, **Speichern**; es gilt sofort und ohne neue Anmeldung. Mitarbeitende wählen ihre Dienststelle selbst, beim Erstellen des Kontos oder nach der Anmeldung. Die Liste dort zeigt immer die Dienststellen, die *Beim Antrag wählbar* sind.

- **Gehört zu:** eine oder mehrere Dienststellen. Wird eine herausgenommen, verliert die Person den Zugriff und die Zuweisung an deren offenen Tickets.
- **Darf außerdem sehen:** erscheint nur bei Personen des *Hauptstandorts* (siehe *Einsicht je Person* im Abschnitt *Dienststellen*). Die eigene Einsicht kann nur ein anderer Admin ändern.

Ist die Benutzerverwaltung nicht eingerichtet, zeigt die Seite trotzdem alle UHD- und Admin-Konten, damit Sie Dienststellen zuordnen können.

**Schutzregeln (serverseitig erzwungen):**

* Sie können sich die **eigene Administratorrolle nicht entziehen** und Ihr **eigenes Konto nicht sperren**.
* Der **letzte Administrator** kann weder herabgestuft noch gesperrt werden.
* Jede Änderung wird im Audit-Log protokolliert (`admin.user.role`, `admin.user.enable`, `admin.user.disable`) – mit alter und neuer Rolle, Begründung und Angabe, ob Sitzungen beendet wurden.

::: warning
Vergeben Sie die Rolle **Admin** nur nach Freigabe (Ticket) und nur an Personen mit eingerichteter Zwei-Faktor-Authentisierung. Prüfen Sie bei selbst registrierten Konten vor einer Rollenvergabe, dass E-Mail-Adresse und Person zusammenpassen.
:::

**DSGVO-Auskunft (Art. 15):** Das **Download-Symbol** in der Zeile der Person erstellt eine Datei mit allen im Portal gespeicherten Daten zu ihr: Konto und Profil, eigene Tickets mit Formularangaben, Nachrichten und Verlauf, Tickets, in denen sie als begünstigte Person steht, Freigaben und Vertretungen, Benachrichtigungen, Feedback und Protokolleinträge.

1. **Vorgang / Aktenzeichen** eintragen (Pflicht, steht im Audit-Log als `admin.user.data_export`) – vorher die Identität der anfragenden Person prüfen.
2. Format wählen: **Lesbare Übersicht (HTML)** für die Person – im Browser öffnen und bei Bedarf als PDF drucken – oder **maschinenlesbar (JSON)**.
3. **Interne Notizen** nur einbeziehen, wenn die/der DSB das nach Prüfung der Rechte Dritter freigegeben hat (Art. 15 Abs. 4 DSGVO).
4. Die Datei nur auf sicherem Weg übergeben (persönlich, geschütztes Laufwerk oder verschlüsselt) und nicht per unverschlüsselter E-Mail.

Wer an der Person gehandelt hat (UHD, Administration), erscheint in der Datei nur als Rolle. Passwörter und Zwei-Faktor-Schlüssel speichert das Portal nicht. Die Auskunft ist innerhalb eines Monats zu erteilen.

**Quartalsweise Rezertifizierung:** Filtern Sie die Liste nach UHD- und Admin-Konten, lassen Sie die Zuordnung von den Führungskräften bestätigen und stufen Sie nicht mehr benötigte Konten herab. Dokumentieren Sie den Abschluss als Ticket.

### Selbstregistrierung

* Neue Konten erhalten automatisch die Gruppe `/Mitarbeitende` (Rolle `user`). Es gibt **keinen Mailserver**: E-Mail-Adressen werden nicht bestätigt, Passwörter nicht per E-Mail zurückgesetzt.
* Nur Adressen aus den in `ALLOWED_EMAIL_DOMAINS` hinterlegten Domains erhalten Zugriff auf das Portal; andere Konten werden abgewiesen (Audit `auth.denied`, Grund `email_domain`). Da die Adresse nicht bestätigt wird, ist das eine **Plausibilitätsprüfung** – sichten Sie neue Konten (Hinweis *neu registriert* in der Liste) mindestens wöchentlich.
* Unplausible oder missbräuchliche Konten (fremder Name zur Adresse, Doppelkonten) sperren oder löschen Sie unter *Konten* bzw. *Benutzer & Rollen*.
* **Passwort vergessen / Zwei-Faktor-App verloren:** Nach Identitätsprüfung (z. B. Rückruf über Telefonverzeichnis) im Menü **Konten** (UHD und Administration) bzw. unter *Administration → Benutzer* die Schaltfläche **Passwort & 2FA**:
  * **Passwort zurücksetzen** – das Portal erzeugt ein zufälliges Passwort (16 Zeichen, ohne verwechselbare Zeichen) und zeigt es **einmalig** an. Persönlich oder telefonisch weitergeben, nicht per E-Mail. Beim nächsten Login wählt die Person ein eigenes Passwort; bestehende Sitzungen werden beendet.
  * **Zwei-Faktor zurücksetzen** – entfernt den hinterlegten zweiten Faktor (Aegis/KeePass, z. B. Handy verloren/getauscht); bei UHD und Admin wird die Neueinrichtung beim nächsten Login erzwungen.
  * Begründung/Ticketnummer ist Pflicht und steht im Audit-Log (`user.password_reset`, `user.otp_reset`), das Passwort selbst nie. Das eigene Konto lässt sich dort nicht zurücksetzen.
  * **Das UHD** setzt nur Konten mit Rolle *Mitarbeitende* zurück. Konten von UHD und Administration setzt ausschließlich die Administration zurück (Schutz vor Rechteausweitung).
  * Alternative auf dem Server: `./scripts/reset-password.sh <benutzername>`
* **Neuigkeiten pflegen:** Die Texte hinter dem Knopf „Neuigkeiten“ (unten in der Seitenleiste) stehen in `frontend/src/changelog.ts` (neuester Eintrag oben, je Punkt optional nur für Support oder Administration) und kommen mit jedem Update. Wie lange Einträge sichtbar bleiben, stellen Sie unter *Mitteilungen → Neuigkeiten* ein. Technische Details bleiben in `CHANGELOG.md`.
* **Sicherheits-Audit:** *Administration → Sicherheit* prüft auf Knopfdruck (nur lesend):
  * **Portal live:** Zertifikat (Laufzeit, Aussteller, Schlüssellänge), TLS 1.3 / keine Altprotokolle, Security-Header (HSTS, CSP, …), Keycloak (Brute-Force-Schutz, Passwortrichtlinie, HTTPS, Token-Laufzeit, Ereignisprotokoll, Domain-Prüfung der Registrierung, Fehlanmeldungen 24 h), Konten (2FA für UHD/Admin, Anzahl Admins, Inaktivitätsregel), Datenbank (Hash-Kette des Audit-Logs inkl. Inhaltsprüfung, Rechte der Anwendung, täglicher Löschlauf, abgewiesene Zugriffe) und Konfiguration.
  * **Server:** SELinux, Firewall, SSH, Kernel-Parameter, Dateisysteme, auditd, Updates/Neustart, AIDE, Uhrzeit, Plattenplatz, SSH-Fehlversuche, Container. Diese Werte liefert ein **stündlicher root-Timer** (`srp-security-report.timer`, Einrichtung `sudo fedora-hardening/scripts/install-security-report.sh`, bei neuen Installationen durch `harden.sh`); das Portal hat bewusst keinen Zugriff auf den Server. Sofort aktualisieren: `sudo systemctl start srp-security-report`.
  * Ergebnis als Liste mit Abweichungen zuerst, Filter „nur Abweichungen“, **Drucken / PDF** als Nachweis; jeder Lauf steht im Audit-Log (`admin.security_audit`).
* **Konto löschen** (nur Administration): unter *Konten* der Knopf **Löschen** oder unter *Administration → Benutzer & Rollen* das Papierkorb-Symbol. Begründung ist Pflicht, zur Bestätigung muss der Benutzername eingetippt werden. Das Konto wird in Keycloak endgültig gelöscht; zugleich entfallen im Portal die Freischaltung als Abteilungsleitung, Vertretungen, der Eintrag in der Pilotgruppe und die Benachrichtigungen der Person, und sie erscheint nicht mehr in der Zuweisungsliste. Tickets und Audit-Log bleiben erhalten (Audit: `admin.user.delete`). Das eigene Konto und der letzte Administrator lassen sich nicht löschen. Für eine vorübergehende Abwesenheit stattdessen **Sperren**. Meldet das Portal „Der Benutzerverwaltung fehlen Rechte in Keycloak“, fehlt dem Dienst-Client `portal-admin-api` eine Rolle (ältere Installation) – `./scripts/prod-setup.sh` ergänzt sie.
* **Sperr- und Löschstatus:** Unter dem Status steht bei gesperrten Konten, **wann** und **von wem** gesperrt wurde (automatisch wegen Inaktivität oder durch eine Administratorin/einen Administrator) und mit welcher **Begründung**; bei inaktiv gesperrten Konten zusätzlich das **Löschdatum**. Bei aktiven Konten steht, ab wann sie bei weiterer Inaktivität **gesperrt** werden (gelb, wenn weniger als 14 Tage). Admin-Konten: „keine automatische Sperre“.
* **Filter:** In *Benutzer & Rollen* und im Menü *Konten* lässt sich nach **Rolle** (Mitarbeitende, UHD, Administration) und **Status** (aktiv, gesperrt, inaktiv gesperrt) filtern, kombinierbar mit der Suche.
* **Letzte Anmeldung:** Die Benutzerliste zeigt je Konto Datum/Uhrzeit der letzten Anmeldung im Portal (genauer: letzte Aktivität, auf 5 Minuten genau) bzw. „noch nie“.
* **2FA erzwingen:** Bei UHD- und Admin-Konten ohne zweiten Faktor meldet das **Schild-Symbol** (2FA erzwingen) die Person ab; bei der nächsten Anmeldung muss sie eine Zwei-Faktor-App (KeePass/Aegis) einrichten und danach bei jeder Anmeldung den Code eingeben. Status in der Liste: „2FA aktiv“, „2FA angefordert“, „ohne 2FA“ bzw. bei UHD/Admin rot „2FA fehlt“ (Audit: `admin.user.require_otp`).
* **Inaktive Konten** werden automatisch behandelt: ohne Anmeldung im Portal nach **90 Tagen gesperrt** (Status „inaktiv gesperrt“) und nach **180 Tagen gelöscht** (Audit: `system.account.lock_inactive`, `system.account.delete_inactive`). Meldet sich jemand nach der Sperre beim Service Desk, genügt **Entsperren** – die Frist beginnt neu. Ausgenommen sind Admin-Konten; manuell gesperrte Konten werden nie automatisch gelöscht. Nach der Einführung gilt für alle bestehenden Konten zunächst die volle Frist. Fristen in `.env` (`ACCOUNT_LOCK_AFTER_DAYS`, `ACCOUNT_DELETE_AFTER_DAYS`, 0 = aus), danach `./scripts/prod-setup.sh`.
* **Test-Tickets zum Ausprobieren:** auf dem Server als `srp` in `/srv/srp/app` `./scripts/load-test-tickets.sh --list` zeigt die Konten, die sich schon angemeldet haben; `./scripts/load-test-tickets.sh --user <Personalnummer>` legt 16 Tickets in allen Status an (neu, in Bearbeitung inkl. Frist überschritten, Rückfrage, wartet auf Freigabe, gelöst, abgeschlossen, abgelehnt, zurückgezogen) – mit Nachrichten, internen Notizen und offener Freigabe. Optional `--support <Personalnummer>` (bearbeitendes UHD-Konto) und `--approver <E-Mail>` (Freigabeperson). Es entstehen keine Benachrichtigungen. `./scripts/load-test-tickets.sh --remove` löscht alle Test-Tickets wieder (sie sind markiert; echte Tickets bleiben).
* **Testdaten vor dem Go-live entfernen:** auf dem Server als `srp` in `/srv/srp/app` `./scripts/reset-tickets.sh` – löscht alle Tickets samt Kommentaren und Verlauf, die Nummerierung beginnt wieder bei SR-001000. Katalog, Workflow, SLA, Standardlösungen und Benutzerkonten bleiben. Mit `--audit` wird zusätzlich das Audit-Log geleert (nur vor dem Go-live). Bestätigung durch Eingabe von `LÖSCHEN`; vorher VM-Snapshot anlegen.
* **Werkszustand vor dem Go-live:** `./scripts/factory-reset.sh` (als `srp` in `/srv/srp/app`, vorher VM-Snapshot) löscht alle Tickets samt Verlauf, Freigaben, Gruppenanträgen und Benachrichtigungen, alle Benutzerprofile, das Audit-Log und **alle Konten im Portal** (auch Admin/UHD) samt Anmeldeprotokoll. Katalog, Workflow, SLA, Servicezeiten, Standardlösungen, Zertifikat und Konfiguration bleiben. Bestätigung mit `WERKSZUSTAND`; anschließend fragt das Skript die Personalnummer, E-Mail und den Namen für das erste Admin-Konto ab.

## Dienststellen

Jede Dienststelle hat einen eigenen UHD. Mitarbeitende wählen ihre Dienststelle einmal bei der ersten Anmeldung; im Antrag ist sie vorausgewählt und änderbar. Ausgeliefert werden **Hauptstandort** und **Nebenstandort**. Den Bereich sehen nur Admins, die das ganze Portal verwalten.

**Übersicht:** Jede Dienststelle hat eine Karte:

* **Zahlen** – offene (ohne gelöste), überfällige und nicht zugewiesene Tickets sowie *Wartende Konten* (Anträge auf Freischaltung als Abteilungsleitung). Ein Klick öffnet die passende Liste; die Support-Queue zeigt dort auch gelöste, noch nicht abgeschlossene Tickets.
* **Team, Mitarbeitende, Telefon, Servicezeiten** auf einen Blick.
* **Noch einzurichten** – was der Dienststelle fehlt: Team, eigene Telefonnummer, Servicezeiten oder SLA-Fristen. Ein Klick führt direkt zur Einstellung.

**Verwalten** öffnet die Seite der Dienststelle. Oben rechts wechseln Sie zu einer anderen, ohne den Reiter zu verlassen:

| Reiter | Inhalt |
|---|---|
| Überblick | Einrichtung mit offenen Punkten, Name, *Beim Antrag wählbar*, Löschen |
| Team | UHD- und Admin-Konten hinzufügen oder herausnehmen; wer vom *Hauptstandort* diese Dienststelle sieht |
| UHD-Rechte | Rechte der UHD-Rolle dieser Dienststelle |
| Zeiten & Fristen | Servicezeiten, Schließtage, Telefonnummer, SLA-Fristen |
| Hinweis | Hinweisbanner nur für diese Dienststelle |
| Lösungen & Vorlagen | eigene Einträge zuerst, danach die gemeinsamen |

Das Lager und Dienststellen, die nur die Werkbank nutzen, verwalten Sie in der Werkbank; bei gekoppelter Werkbank führt ein Link dorthin.

**Neue Dienststelle:** Mit **Dienststelle hinzufügen** genügt ein Name. Dabei entstehen Ticket-Warteschlange, die UHD-Rolle *UHD &lt;Name&gt;* mit allen Rechten sowie Servicezeiten und SLA-Fristen (Startwerte der ersten Dienststelle). Danach öffnet sich ihre Seite mit den offenen Punkten. Stimmen die Startwerte, genügt **Passt so**; auch Speichern erledigt den Punkt. Ist die Admin-Werkbank gekoppelt, geht das Anlegen auch dort: Sie fragt gleich, ob die Dienststelle ein eigenes Ticketsystem hat, und legt sie bei *Ja* hier mit an.

**Ändern und löschen:** Umbenennen ist jederzeit möglich, der neue Name gilt auch für vorhandene Tickets. Die Reihenfolge ändern Sie mit den Pfeilen auf den Karten. Ist *Beim Antrag wählbar* aus, kommen keine neuen Tickets hinzu, die vorhandenen bleiben sichtbar. Löschen geht nur ohne Tickets und nicht beim *Hauptstandort*; Zeiten, Fristen, Hinweis und die nur für sie angelegten Lösungen, Vorlagen und Links gehen mit. Mindestens eine Dienststelle muss wählbar bleiben, höchstens 50 sind möglich.

**Wer sieht was:** Nur der *Hauptstandort* sieht andere Dienststellen. Alle übrigen, auch neue, sehen nur sich selbst; das lässt sich nicht umstellen. Der *Hauptstandort* bleibt das auch nach einer Umbenennung.

| | *Hauptstandort* | übrige Dienststellen |
|---|---|---|
| UHD | Tickets, Konten und Abteilungsleitungen aller Dienststellen | nur die der eigenen |
| Admin | verwaltet das ganze Portal | wie der UHD mit allen Rechten, dazu im Admin-Bereich nur *Mitteilungen* (Hinweisbanner), *SLA & Servicezeiten* und *Lösungen & Vorlagen* der eigenen Dienststelle |

Konten gehören zu der Dienststelle, die die Person bei der Anmeldung gewählt hat. Personen ohne Auswahl und Tickets ohne Dienststelle sieht nur, wer alle Dienststellen einsieht. Gemeinsam bleiben Katalog, Status und Workflow, Link-Kategorien, Zugangssperre, Wartung und Datenschutzerklärung. Mindestens ein Admin-Konto muss das ganze Portal verwalten; das Portal verhindert, dass Sie sich diesen Zugriff selbst nehmen.

**Einsicht je Person:** Sie legen fest, wer vom *Hauptstandort* welche andere Dienststelle sieht. Ohne Einstellung sehen alle Konten dort alles, auch neue Dienststellen.

- **An der Dienststelle:** *Admin → Dienststellen → Nebenstandort → Team*. Unter **Wer sieht Nebenstandort noch?** hat jedes Konto des *Hauptstandorts* einen Schalter.
- **An der Person:** *Admin → Benutzer & Rollen*, in der Spalte *Rolle und Dienststelle* auf **Ändern**: *Alle Dienststellen, auch neue* oder *Nur ausgewählte*.

Wer beschränkt ist,

- sieht die eigene und die freigegebenen Dienststellen, überall: Tickets, Suche, Kennzahlen, Statistik und Export, Konten, Abteilungsleitungen, Lager, Links und Hilfe-Assistent;
- sieht **neue Dienststellen** erst, wenn Sie sie freigeben, und **Tickets und Personen ohne Dienststelle** gar nicht;
- verliert sofort die Zuweisung an offenen Tickets, die nicht mehr sichtbar sind;
- kommt nicht mehr in Grafana, denn dort lassen sich Daten nicht je Person begrenzen. Eine offene Grafana-Sitzung endet spätestens nach 8 Stunden.

Ein **beschränkter Admin** verwaltet nur noch die eigene Dienststelle, auch wenn er weitere sieht. Benutzer und Rollen, Katalog, Zertifikat, Audit-Log und die Übersicht der Dienststellen entfallen. Ändern kann die Einsicht nur ein Admin ohne Beschränkung und nie die eigene; so bleibt immer mindestens einer übrig, der alles verwaltet. Die Admin-Werkbank übernimmt die Einstellung bei eingeschalteter Kopplung.

**Rechte je UHD-Rolle:** Der Reiter *UHD-Rechte* der Übersicht vergleicht alle Dienststellen, je eine Spalte:

| Bereich | Stufen |
|---|---|
| Konten | *Aus* · *Ansehen* · *Bearbeiten* (Passwort und Zwei-Faktor zurücksetzen) |
| Abteilungsleitungen | *Aus* · *Ansehen* · *Bearbeiten* (freischalten, ablehnen, entziehen) |
| Support-Statistik | *Aus* · *Ansehen* · *Ansehen + Export* |
| Lager der Werkbank | *Aus* · *Ansehen* · *Ausbuchen* |
| Ticket für andere anlegen | *Aus* · *An* |
| Ticket weitergeben | *Aus* · *An* |
| Seite *Links* | *Aus* · *Ansehen* · *Bearbeiten* |

Tickets der eigenen Dienststelle bearbeiten darf jeder UHD, das ist nicht abschaltbar. Rechte gelten sofort, das Portal prüft sie bei jeder Anfrage auf dem Server; Menüpunkte ändern sich bei den Betroffenen nach dem Neuladen. Gehört ein Konto zu mehreren Dienststellen, zählt das höchste Recht, in einem Ticket das der Ticket-Dienststelle. Die Rechte gelten für den UHD; Admins haben an ihren Dienststellen immer alle.

**Konten zuordnen:** unter *Admin → Benutzer & Rollen* je Person (siehe *Dienststellen einer Person*) oder im Reiter *Team* der Dienststelle.

**Hinweise oben in der Übersicht:** Konten ohne Dienststelle (sehen keine Tickets, Admins auch keinen Admin-Bereich) und offene Tickets ohne Dienststelle. Die Go-live-Checkliste prüft ebenfalls, ob jede Dienststelle einen UHD hat.

::: info
**Nach dem Update auf diese Version** gehören alle vorhandenen UHD-Konten zu beiden Dienststellen und alle Admins zum *Hauptstandort*, damit niemand ausgesperrt ist. **Alle sehen damit zunächst alles.** Die Trennung wirkt, sobald Sie die Konten unter *Benutzer & Rollen* auf ihre Dienststelle eingrenzen. Der *Nebenstandort* erscheint mit offenen Punkten, weil seine Zeiten und Fristen noch Kopien sind.
:::

Die Keycloak-Rolle `admin` gilt unverändert auch in der Werkbank: Sie unterscheidet keine Dienststellen. In Grafana kommt nur hinein, wer alle Dienststellen einsehen darf.

## TLS-Zertifikat austauschen

Unter *Administration → Zertifikat* tauschen Sie das HTTPS-Zertifikat des Portals ohne Serverzugriff und ohne Unterbrechung aus – z. B. bei der jährlichen Erneuerung.

**Links** sehen Sie das aktuell ausgelieferte Zertifikat: Name, alternative Namen, Aussteller, Laufzeit mit Ampel (*noch n Tage*; gelb unter 30, rot unter 14 Tagen), Schlüsseltyp und SHA-256-Fingerabdruck sowie die Quelle (*Server-Datei* `proxy/certs` oder *hochgeladen*).

**So tauschen Sie das Zertifikat:**

1. PKCS#12-Datei (`.p12`/`.pfx`) mit Serverzertifikat, privatem Schlüssel **und Zwischenzertifikaten** bereitstellen (siehe unten).
2. Datei wählen, Passwort der Datei und Begründung/Change-Nummer eingeben → **Prüfen**.
3. Das Portal prüft: Passwort, Schlüssel passt zum Zertifikat, Zertifikat gilt für den Portal-Hostnamen, Laufzeit, Schlüsselstärke (RSA ≥ 2048, empfohlen ≥ 3072; ECDSA P-256/384/521), Verwendungszweck „TLS-Server“. Fehler (rot) verhindern die Aktivierung, Warnungen (gelb) – z. B. selbstsigniert, fehlende Zwischenzertifikate, Ablauf in < 30 Tagen – sollten Sie bewerten.
4. **Zertifikat aktivieren** → bestätigen. Der Proxy übernimmt es innerhalb von ca. 15 Sekunden; die Seite zeigt danach den neuen Fingerabdruck. Ist das Zertifikat trotz Prüfung für den Proxy unbrauchbar, bleibt das bisherige aktiv (Hinweis im Proxy-Log).
5. **Rückweg:** *Server-Zertifikat wiederherstellen* löscht das hochgeladene Zertifikat; der Proxy verwendet wieder `proxy/certs/tls.crt` vom Server.

![Zertifikat prüfen und aktivieren](img/admin-zertifikat.png)

| Werkzeug | Export |
|---|---|
| OpenSSL | `openssl pkcs12 -export -in server.crt -inkey server.key -certfile kette.pem -out portal.p12` (OpenSSL 3 verschlüsselt standardmäßig mit AES-256) |
| Windows (certlm.msc) | Zertifikat → *Alle Aufgaben → Exportieren* → „Ja, privaten Schlüssel exportieren“ → „Alle Zertifikate im Zertifizierungspfad einbeziehen“ → Verschlüsselung **AES256-SHA256** |

::: warning
Dateien mit veralteter Verschlüsselung (RC2/RC4, z. B. aus sehr alten Windows-Versionen oder `openssl -legacy`) werden abgelehnt – neu mit AES exportieren. Das Passwort der Datei wird nicht gespeichert, der private Schlüssel nur im geschützten Volume `tls`; beides erscheint in keinem Protokoll. Das Audit-Log enthält Aussteller, Seriennummer, Ablaufdatum und Fingerabdruck (`admin.tls.install`, `admin.tls.remove`).
:::

## Audit-Log

Das Audit-Log protokolliert sicherheits- und prüfungsrelevante Ereignisse, u. a.:

| Aktion | Auslöser |
|---|---|
| `ticket.create`, `ticket.status`, `ticket.assign`, `ticket.priority`, `ticket.comment`, `ticket.solution` | Ticketbearbeitung |
| `ticket.approval`, `approval.delegation.set`, `approval.delegation.clear` | Freigabe entschieden, Vertretung eingetragen bzw. beendet |
| `ticket.beneficiary`, `ticket.feedback` | Person eines Gruppenantrags abgehakt, Bewertung nach der Lösung |
| `ticket.stock_issue` | Gerät oder Zubehör aus dem Lager der Werkbank ausgegeben |
| `admin.catalog.*`, `admin.category.*`, `admin.workflow.update`, `admin.status.update`, `admin.sla.update`, `admin.solution.*`, `admin.reply_template.*`, `admin.service_hours.update` | Administration |
| `admin.user.role`, `admin.user.enable`, `admin.user.disable` | Rollenvergabe, Sperren/Entsperren |
| `admin.tls.install`, `admin.tls.remove`, `admin.tls.push` | TLS-Zertifikat hochgeladen/aktiviert (auch fehlgeschlagene Versuche), wiederhergestellt, von der Werkbank empfangen (auch abgelehnte Versuche) |
| `approver.request`, `.approve`, `.reject`, `.revoke`, `.delete` | Freischaltung als Abteilungsleitung |
| `ticket.merge`, `ticket.snooze`, `ticket.unsnooze`, `ticket.create` mit `onBehalfOf` | Duplikat zusammengeführt, Wiedervorlage, Ticket im Auftrag |
| `admin.access_lock.*`, `admin.pilot.*`, `admin.maintenance.*`, `admin.announcement.*`, `admin.changelog.days`, `admin.golive.*`, `admin.portal_feedback.*` | Zugangssperre, Pilotgruppe, Wartung, Hinweisbanner, Neuigkeiten, Go-live, Feedback erledigt bzw. wieder offen |
| `admin.factory_reset`, `admin.tickets.reset`, `admin.testdata.*` | Werkszustand, Tickets zurückgesetzt, Test-Tickets geladen bzw. entfernt (Skripte auf dem Server) |
| `link.*`, `admin.links.access` | Links und Kategorien geändert, Recht der Mitarbeitenden auf die Seite *Links* |
| `admin.site.create`, `.update`, `.confirm`, `.order`, `.rights`, `.delete`, `admin.user.sites`, `admin.user.views`, `ticket.site`, `user.site` | Dienststellen und Rechte der UHD-Rollen geändert, Konto zugeordnet, Einsicht je Person geändert, Ticket weitergegeben, eigene Dienststelle gewählt |
| `stats.export`, `admin.security_audit` | XML-Export, Sicherheits-Audit |
| `user.privacy_accept`, `admin.privacy.update`, `admin.privacy.version` | Datenschutzerklärung bestätigt bzw. geändert |
| `user.password_reset`, `user.otp_reset`, `admin.user.require_otp`, `admin.user.delete`, `admin.user.data_export` | Zugang zurückgesetzt, 2FA angefordert, Konto gelöscht, DSGVO-Auskunft erstellt |
| `system.ticket.autoclose`, `system.approval.*`, `system.account.*`, `system.maintenance.*` | automatische Abläufe |
| `authz.denied`, `auth.denied` | Zugriff ohne erforderliche Rolle oder ohne Recht der UHD-Rolle (`uhd:<Bereich>:<Stufe>`), nicht erlaubte E-Mail-Domain |
| `admin.audit.verify`, `system.retention` | Integritätsprüfung, Löschlauf |

**Filter:** Aktion (Präfix, z. B. `admin.`), Person, Objekt-ID (z. B. Ticketnummer `SR-001234`), Ergebnis (*Erfolg*, *Verweigert*, *Fehler*).

**Integrität prüfen:** Jeder Eintrag ist per SHA-256 mit seinem Vorgänger verkettet. Die Prüfung berechnet die Kette neu. Ergebnis *Manipulationsverdacht* ist ein **Sicherheitsvorfall** – sofort nach Notfallprozess melden und keine weiteren Änderungen am System vornehmen.

::: info
Audit-Einträge sind in der Datenbank **unveränderlich** (keine Änderungs- oder Löschrechte für die Anwendung). Sie werden ausschließlich durch den automatischen Löschlauf nach Ablauf der Aufbewahrungsfrist entfernt; IP-Adressen werden vorher gesondert gelöscht.
:::

## Keycloak-Administration (Kurzreferenz)

| Aufgabe | Ort in Keycloak (Realm `itportal`) |
|---|---|
| Rolle vergeben/entziehen | im Portal: *Admin → Benutzer & Rollen* (alternativ Keycloak: Users → Benutzer → Groups) |
| Konto sperren | im Portal: *Admin → Benutzer & Rollen → Sperren* |
| Registrierung | Realm settings → Login (*User registration* an, *Verify email* aus, *Forgot password* aus) |
| Passwort zurücksetzen | im Portal: Konten → Passwort & 2FA (UHD: nur Mitarbeitende) bzw. Administration → Benutzer → Passwort & 2FA; in Keycloak: Users → Benutzer → Credentials → Reset password (temporär) |
| MFA zurücksetzen | Users → Benutzer → Credentials → OTP löschen |
| Sitzungen beenden | Users → Benutzer → Sessions → Sign out |
| Anmeldeereignisse prüfen | Events → User events / Admin events |
| Token-Laufzeiten, Passwortrichtlinie | Realm settings → Tokens / Authentication → Policies |
| Grafana-Zugang | Clients → `grafana` (Anmelde-Flow `grafana-zugang`, nur Rolle `first-level`; ob das Konto alle Dienststellen sehen darf, prüft danach das Portal); wird von `keycloak-setup.sh` angelegt und abgeglichen |

::: warning
Die Keycloak-Admin-Konsole ist – je nach Einstellung `ADMIN_ALLOW_CIDR` – aus allen Netzen (`all`) oder nur aus einem Admin-Netz erreichbar. Für Konten mit der Rolle `admin` im Realm `master` ist **TOTP Pflicht** (Einrichtung beim ersten Login der Konsole). Verwenden Sie für Keycloak personalisierte Admin-Konten im Master-Realm mit MFA; das Bootstrap-Konto wird nach Inbetriebnahme gelöscht.
:::

# Checklisten

## Schichtbeginn (Support)

- [ ] Kennzahlen prüfen: *SLA überschritten*, *Kritisch offen*
- [ ] Nicht zugewiesene Tickets nach SLA-Fälligkeit sichten und verteilen
- [ ] Eigene Tickets mit Status *Rückfrage* > 3 Arbeitstage nachfassen
- [ ] Gelöste Tickets schließt das Portal nach 7 Tagen selbst – nur bei Bedarf früher schließen
- [ ] Fällige Wiedervorlagen und offene Freigaben (gelber Hinweis) nachfassen
- [ ] Anträge auf Freischaltung als Abteilungsleitung prüfen (Zähler an *Konten*)

## Monatlich (Administration)

- [ ] Audit-Log: Integrität prüfen, Ereignisse `authz.denied` sichten
- [ ] Katalog: veraltete Einträge deaktivieren, Formulare prüfen
- [ ] Standardlösungen, Selbsthilfe-Artikel und Antwortvorlagen aktualisieren
- [ ] Feedback unter *Pilot & Feedback* auswerten und abhaken
- [ ] SLA-Erfüllung auswerten (mit Service-Level-Management)

## Quartalsweise (Administration)

- [ ] Rollen-Rezertifizierung (siehe Abschnitt Benutzer & Rollen) mit Dienststellen und Rechten der UHD-Rollen (*Dienststellen*), dazu die Liste *Konten → Abteilungsleitungen → Aktuell* und die Benutzerliste in Grafana
- [ ] Warnung *Konten ohne Zwei-Faktor* in *Benutzer & Rollen* abarbeiten (2FA anfordern oder Rolle entziehen)
- [ ] Neu registrierte Konten sichten (wöchentlich); unplausible Konten sperren
- [ ] Keycloak: inaktive Konten, Admin-Konten, Clients und Redirect-URIs prüfen
- [ ] Restore-Test aus Backup (gemeinsam mit Betrieb, siehe *Betriebskonzept*)
