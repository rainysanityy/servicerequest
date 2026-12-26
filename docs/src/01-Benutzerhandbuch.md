---
title: "Benutzerhandbuch"
subtitle: "IT-Service-Request-Portal – für Mitarbeitende"
version: "1.13"
date: "Dezember 2026"
classification: "Intern"
audience: "Alle Mitarbeitenden"
---

# Einleitung

Das **IT-Service-Portal** ist der zentrale Einstiegspunkt für alle Anliegen an die IT. Über das Portal beantragen Sie neue Hardware, Software und Berechtigungen, melden Störungen und verfolgen jederzeit den Bearbeitungsstand Ihrer Anfragen.

Dieses Handbuch richtet sich an alle Mitarbeitenden und beschreibt:

* die Anmeldung über das zentrale Unternehmenskonto (Keycloak),
* den Aufbau der Oberfläche und die Darstellung (heller/dunkler Modus),
* das Erstellen von Anfragen für **Onboarding, Hardware, Neuinstallation, Umzug, LAN-Port, Software, Telefonie, Berechtigungen (Mail/Fileservice) und VPN, virtuelle Maschinen, Zertifikate** und **sonstige IT-Anliegen**,
* die Verfolgung, Kommentierung und den Abschluss Ihrer Tickets,
* das Buchen von **Dienstfahrzeugen, Räumen und Terminen beim UHD**, soweit die Administration diese Bereiche eingeschaltet hat.

::: tip
**Kurz gesagt:** Anmelden → „Neue Anfrage“ → passenden Katalogeintrag wählen → Formular ausfüllen → absenden. Den Fortschritt sehen Sie unter **„Meine Tickets“**.
:::

## Begriffe

| Begriff | Bedeutung |
|---|---|
| **Anfrage / Request** | Ihr Anliegen an die IT, z. B. ein neuer Monitor oder ein Laufwerkszugriff. |
| **APC** | Interne Bezeichnung für den Arbeitsplatz-PC. |
| **Personalnummer** | Ihre Personalnummer bzw. die der Person, für die Sie beantragen – steht in jedem Formular. |
| **Fileservice** | Netzlaufwerke und freigegebene Ordner (z. B. `S:\Vertrieb`). |
| **Dienstposten** | Stellenbezeichnung bzw. -nummer laut Organisationsplan (für neue Notebooks). |
| **Ticket** | Die im Portal angelegte Anfrage mit eindeutiger Nummer im Format `SR-001234`. |
| **Katalog** | Übersicht aller Leistungen, die Sie über das Portal beantragen können. |
| **Status** | Bearbeitungsstand eines Tickets (z. B. *Neu*, *In Bearbeitung*, *Gelöst*). |
| **Rückfrage** | Der Support benötigt weitere Informationen von Ihnen. |
| **Freigabe** | Zustimmung von Vorgesetzten oder Ressourcenverantwortlichen (z. B. bei Kosten oder Zugriffsrechten). |
| **SLA** | Vereinbarte Reaktions- und Lösungszeit, abhängig von der Priorität. |

# Anmeldung über Keycloak

Das Portal verwendet die zentrale Anmeldung des Unternehmens (**Single Sign-On über Keycloak**). Sie benötigen kein separates Passwort.

1. Öffnen Sie die Portal-Adresse im Browser (z. B. `https://portal.example.local`). Unterstützt werden aktuelle Versionen von Edge, Chrome, Firefox und Safari.
2. Sie werden automatisch zur Anmeldeseite im Portal-Design weitergeleitet (heller oder dunkler Modus je nach Systemeinstellung). Prüfen Sie, dass die Adresszeile **dieselbe Portal-Domain** und ein **Schloss-Symbol** zeigt.
3. Geben Sie Ihre **Personalnummer** (bzw. bei älteren Konten Ihren Benutzernamen) und Ihr **Passwort** ein. Mit der E-Mail-Adresse ist keine Anmeldung möglich.
4. Beim **ersten Login** werden Sie aufgefordert, Ihr Initialpasswort zu ändern. Das neue Passwort muss mindestens 12 Zeichen lang sein und Groß-/Kleinbuchstaben, Ziffern und Sonderzeichen enthalten.
5. Beim **ersten Login** (und wenn sich die Datenschutzerklärung geändert hat) zeigt das Portal die **Datenschutzerklärung**. Lesen Sie sie und klicken Sie auf **„Gelesen und akzeptiert“**; erst dann geht es weiter. Ohne Bestätigung können Sie sich nur abmelden.
6. Danach gelangen Sie auf die Startseite.

Die Datenschutzerklärung finden Sie jederzeit unten auf der Startseite (**Datenschutzerklärung**, neben Version und Laufzeit) und auf der Anmeldeseite unter dem Formular. Dort steht auch, wann Sie sie bestätigt haben.

::: warning
**Sicherheitshinweise**

* Die IT fragt Sie **niemals** per E-Mail oder Telefon nach Ihrem Passwort.
* Nach **5 Fehlversuchen** wird Ihr Konto vorübergehend gesperrt (ca. 15 Minuten).
* **Passwort vergessen?** Ein Zurücksetzen per E-Mail gibt es nicht. Wenden Sie sich an den Service Desk; die IT setzt ein temporäres Passwort, das Sie bei der nächsten Anmeldung ändern.
* Ihre Sitzung endet automatisch nach 30 Minuten Inaktivität. Melden Sie sich an gemeinsam genutzten Geräten immer aktiv ab.
:::

## Zwei-Faktor-Authentisierung (UHD und Administration)

Für Konten mit Support- oder Administrationsrechten ist ein zweiter Faktor Pflicht. Bei der Einrichtung (beim ersten Login oder nach Aufforderung durch die Administration) zeigt die Anmeldeseite einen QR-Code und einen Schlüssel:

* **Diensthandy:** App **Aegis Authenticator** öffnen, auf **„+“** tippen und den QR-Code scannen.
* **Dienstrechner:** In **KeePass/KeePassXC** einen Eintrag anlegen, **„TOTP einrichten“** wählen und den Schlüssel über **„Sie können den Barcode nicht scannen?“** eintragen.

Geben Sie danach den angezeigten 6-stelligen Code ein. Private Apps (z. B. Microsoft oder Google Authenticator) sind nicht vorgesehen. Bei Verlust des Geräts setzt die Administration den zweiten Faktor zurück.

## Selbst registrieren (neues Konto)

Haben Sie noch kein Konto für das Portal, können Sie sich selbst registrieren:

1. Öffnen Sie die Portal-Adresse. Auf der Anmeldeseite klicken Sie auf **„Registrieren“**.
2. Geben Sie **Vorname, Nachname, Ihre geschäftliche E-Mail-Adresse, Ihre Personalnummer** (8 Ziffern, beginnt mit 1, 6 oder 9 – sie ist Ihr Anmeldename; angemeldet wird ausschließlich mit der Personalnummer, nicht mit der E-Mail-Adresse) und ein **Passwort** ein.
3. Klicken Sie auf **„Konto erstellen“**. Sie werden direkt angemeldet und können das Portal mit der Rolle **Mitarbeitende** nutzen.

::: info
Zugriff erhalten nur Konten mit **geschäftlicher E-Mail-Adresse** (z. B. `@firma.de`). Das Formular zeigt die zulässige Domain unter dem E-Mail-Feld an und lehnt private Adressen schon beim Absenden ab. Ist ein älteres Konto noch mit privater Adresse angelegt, zeigt das Portal nach der Anmeldung **„E-Mail-Adresse ändern“** und **„Abmelden“** an. Verwenden Sie ausschließlich Ihre eigene Adresse – neue Konten werden von der IT gesichtet. Rollen für den Support (UHD) oder die Administration werden nicht bei der Registrierung vergeben, sondern von der Portal-Administration zugewiesen.
:::

## Freigaben erteilen (für Vorgesetzte)

Nennen Mitarbeitende Ihre E-Mail-Adresse als Freigabe, erscheint im Menü der Punkt **„Freigaben“** mit der Zahl offener Anfragen; die Startseite weist ebenfalls darauf hin.

**Einmalig: Freischaltung als Abteilungsleitung.** Freigaben sehen und entscheiden Sie erst, wenn UHD oder Administration Sie als Abteilungsleitung freigeschaltet haben – so kann sich niemand als Vorgesetzte/r ausgeben. Unter **Freigaben** (oder Kontomenü → *Freigaben & Vertretung*) klicken Sie auf **Freischaltung beantragen**, geben die Abteilung an, die Sie leiten, und optional einen Hinweis für die Prüfung. Bis zur Freischaltung zeigt die Seite nur, wie viele Freigaben auf Sie warten. Nach der Freischaltung erscheint ein grüner Hinweis, und Sie können wie unten beschrieben entscheiden.

1. Öffnen Sie **Freigaben** und bei Bedarf **„Angaben anzeigen“**.
2. Klicken Sie auf **„Genehmigen“** (Kommentar optional) oder **„Ablehnen“** (Begründung Pflicht).
3. Genehmigte Anfragen gehen an den Service Desk, abgelehnte werden geschlossen. Die antragstellende Person sieht Ihre Entscheidung und Ihren Kommentar im Ticket.

Voraussetzung ist ein Portal-Konto mit genau der angegebenen E-Mail-Adresse und die Freischaltung als Abteilungsleitung. Sonst holt der Service Desk die Freigabe auf anderem Weg ein. Im Antragsformular schlägt das Feld *E-Mail der/des Vorgesetzten* die freigeschalteten Abteilungsleitungen vor.

**Erinnerung:** Bleibt eine Freigabe liegen, erinnert Sie das Portal nach zwei Tagen per Benachrichtigung; nach fünf Tagen erfährt es der Service Desk und fasst nach.

**Vertretung bei Abwesenheit:** Die Vertretung muss ebenfalls als Abteilungsleitung freigeschaltet sein. Unter **Freigaben** (oder im Kontomenü oben rechts → *Freigaben & Vertretung*) tragen Sie unter *Vertretung bei Abwesenheit* die dienstliche E-Mail-Adresse Ihrer Vertretung und optional einen Zeitraum ein. In dieser Zeit sieht die Vertretung Ihre offenen und neuen Freigaben (gekennzeichnet „in Vertretung für …“) und kann entscheiden; Sie selbst können weiterhin entscheiden. Nach dem Ende-Datum wird die Vertretung automatisch entfernt, **Vertretung beenden** beendet sie sofort. Im Ticket steht bei der Entscheidung „in Vertretung für …“.

## Abmelden und Konto verwalten

Klicken Sie oben rechts auf Ihr **Initialen-Symbol**. Im Menü finden Sie:

* **Konto & Sicherheit (Keycloak)** – Passwort ändern, Zwei-Faktor-Authentisierung (falls für Sie eingerichtet) verwalten, aktive Sitzungen einsehen.
* **Darstellung** (Hell, Dunkel, System) und, falls für Sie freigegeben, **Design** (Standard, Apple) – siehe unten.
* **Freigaben & Vertretung** – für Abteilungsleitungen.
* **Abmelden** – beendet die Sitzung im Portal und bei Keycloak.

# Die Oberfläche im Überblick

Das Portal erscheint im Stil **Standard**: ruhige Graustufen mit einem Indigo-Akzent, feine Linien statt Schatten, klare Linien-Symbole, eine breite Seitenleiste mit Beschriftung und ein Suchfeld oben.

| Bereich | Beschreibung |
|---|---|
| **Navigationsleiste** (links, auf Smartphones unten) | *Start*, *Katalog*, *Meine Tickets*, *Links*, *Statistik*; Fahrzeuge, Räume und Termine buchen Sie im *Katalog* unter *Buchungen*, je nach Einstellung auch direkt in der Navigation. Welche Bereiche Sie sehen, legt die Administration fest; Abteilungsleitungen zusätzlich *Freigaben*, Support bzw. Administration zusätzlich *Support*, *Konten* bzw. *Admin*. Unten: **Neuigkeiten** und **Feedback**. |
| **„Neue Anfrage“** (oben in der Navigationsleiste, auf Smartphones unten rechts) | Startet eine neue Anfrage. |
| **Kopfzeile** | Portal-Logo (zurück zur Startseite), **Suchfeld** „Suchen oder Problem beschreiben“ (öffnet den Hilfe-Assistenten, auch mit `Strg`+`K` bzw. `⌘`+`K` von jeder Seite), Umschalter für den Farbmodus, Glocke (Benachrichtigungen), Benutzermenü. |
| **Startseite** | Begrüßung, Kategorien, Ihre offenen Tickets, Hinweise auf Rückfragen. |

## Startseite

Ganz unten auf der Startseite stehen klein Version und Code-Stand des Portals, seit wann es läuft – hilfreich bei Rückfragen an den Service Desk – und der Link zur **Datenschutzerklärung**.

Die Startseite passt auf einen Bildschirm und zeigt auf einen Blick:

* oben die Begrüßung,
* **Was auf Sie wartet** – je Rückfrage des Service Desks eine Karte mit Knopf **Antworten**, für Abteilungsleitungen offene Freigaben mit Knopf **Entscheiden**; dazu Mitteilungen der IT (z. B. eine geplante Wartung oder eine Störung),
* links **Meine offenen Tickets** (bis zu acht, die zuletzt aktualisierten zuerst) mit einer **Fortschrittsleiste** in vier Schritten (Eingegangen, In Bearbeitung, Gelöst, Geschlossen); wartet ein Ticket auf Sie oder eine Freigabe, ist der aktuelle Schritt gelb,
* rechts **Anfrage stellen** mit allen Kategorien als kurze Liste und darunter **Häufig gebraucht** (direkte Links zu oft genutzten Anträgen),
* darunter die **Telefonnummer des Service Desks** für dringende Störungen mit den **Servicezeiten** („jetzt erreichbar“ bzw. „derzeit geschlossen“, Feier- und Schließtage).

**Neuigkeiten** unten in der Seitenleiste (auf dem Smartphone im Kontomenü) zeigt, was sich im Portal zuletzt geändert hat, neueste oben; ein roter Punkt zeigt Neues seit dem letzten Öffnen. Ältere Einträge blendet das Portal nach einiger Zeit aus. Das Fenster schließen Sie mit **✕** oben rechts, mit `Esc` oder per Klick daneben.

## Heller und dunkler Modus

Das Portal unterstützt einen **hellen** und einen **dunklen** Modus sowie die automatische Übernahme Ihrer **Systemeinstellung**.

* **Schnellumschalter:** Klicken Sie in der Kopfzeile auf das Sonnen-/Mond-Symbol. Jeder Klick wechselt zwischen *Hell → Dunkel → System*.
* **Im Benutzermenü** unter *Darstellung* können Sie den Modus direkt wählen.
* Ihre Auswahl wird in Ihrem Browser gespeichert und beim nächsten Besuch wiederhergestellt.

::: tip
Im Modus **System** folgt das Portal automatisch der Einstellung Ihres Betriebssystems – etwa wenn Ihr Rechner abends in den Dunkelmodus wechselt.
:::

### Stil Standard

Das Portal ist bewusst ruhig gestaltet: Graustufen mit Indigo als einziger Akzentfarbe, feine Linien, große Radien, die Schrift Inter, Seitenleiste mit Text statt nur Symbolen und hervorgehobene Hinweise, wenn etwas auf Sie wartet; Diagramme nutzen eine darauf abgestimmte, für Farbfehlsichtigkeit geprüfte Farbreihe.

Die Anmeldeseite erscheint im selben Stil (am Desktop links eine kurze Erklärung des Portals, rechts das Formular) und übernimmt Hell/Dunkel aus dem Portal. Die früheren Stile „Material 3“, „Nothing“ und „Omarchy“ sind seit Dezember 2026 entfallen; wer sie genutzt hat, sieht automatisch den Stil Standard.

### Design Apple

Neben *Standard* gibt es das Design **Apple** im Aufbau eines Mac-Programms: durchscheinende Seitenleiste, schmale Werkzeugleiste mit der Suche rechts, dichte Listen und kleine farbige Symbole. Sie wechseln im Benutzermenü unter **Design**; Inhalte und Funktionen bleiben gleich, *Hell*, *Dunkel* und *System* gelten für beide. Auf der Startseite stehen die Kategorien dann oben über die ganze Breite und *Häufig gebraucht* als eigene Liste.

Ihre Wahl wird in Ihrem Browser gespeichert. Fehlt die Auswahl **Design**, hat die Administration sie für Ihre Rolle nicht freigegeben, und es gilt *Standard*. Die Anmeldeseite erscheint immer im Design Standard.

## Barrierefreiheit

* Alle Funktionen sind **per Tastatur** bedienbar (`Tab`, `Umschalt+Tab`, `Enter`, `Leertaste`, `Esc` schließt Dialoge und Menüs).
* Über den Link **„Zum Inhalt springen“** (erscheint beim ersten `Tab`) überspringen Sie die Navigation.
* Farben erfüllen die Kontrastanforderungen der WCAG; Statusangaben sind zusätzlich als Text vorhanden.
* Bildschirmleser erhalten Beschriftungen für alle Symbole und Rückmeldungen (z. B. „Anfrage wurde erstellt“).
* Animationen werden reduziert, wenn Ihr System „Bewegung reduzieren“ aktiviert hat.

# Hilfe-Assistent

Den Assistenten öffnen Sie über den **runden Knopf mit dem Funkel-Symbol** unten rechts, über das **Suchfeld** oben („Suchen oder Problem beschreiben“) oder mit `Strg`+`K` bzw. `⌘`+`K` – auf dem Smartphone über die **Lupe** oben oder das Menü hinter Ihrem Namenskürzel. Er antwortet automatisch; es ist **kein Chat mit dem Service Desk**. Für Rückfragen an den Service Desk stellen Sie eine Anfrage. Beschreiben Sie Ihr Anliegen in eigenen Worten, z. B. *„Drucker im 2. OG druckt nicht“*, *„brauche eine neue Maus“* oder *„Status SR-001234“*:

* Gibt es eine **Anleitung zum Selbermachen**, zeigt er sie an. Hat sie nicht geholfen, klicken Sie „Nein“ – der Assistent bietet dann eine Anfrage an.
* Passt ein **Antrag**, öffnet ein Klick das Formular; Ihre Beschreibung steht schon unter *Weitere Hinweise*.
* Mit einer **Ticketnummer** oder „Status meiner Anfragen“ sehen Sie je Anfrage, was gerade passiert und ob Sie etwas tun müssen (z. B. „Rückfrage – bitte antworten“), wer sie bearbeitet, die letzte Nachricht des Service Desks, die voraussichtliche Erledigung und den Zieltermin.
* Ist es dringend oder betrifft es mehrere Personen, nennt er die Servicezeiten des Service Desks – rufen Sie dann bitte an.

Der Assistent arbeitet ohne künstliche Intelligenz mit den Anleitungen und dem Katalog des Portals. Ihre Eingaben werden nicht gespeichert.

Haben Sie zum selben Thema schon eine offene Anfrage, weist das Formular darauf hin. Geht es um dasselbe, schreiben Sie besser im bestehenden Ticket eine Nachricht. Führt der Service Desk zwei Anfragen zusammen, erhalten Sie eine Nachricht mit der Nummer, unter der es weitergeht.

# Eine Anfrage erstellen

## Allgemeiner Ablauf

1. Klicken Sie auf **„Neue Anfrage“** oder öffnen Sie den **Katalog**.
2. Der Katalog zeigt oben die **Buchungen** (Fahrzeuge und Räume, sofern eingeschaltet) und darunter alle Anträge auf einer Seite, jeden als eigene Kachel mit kurzer Beschreibung. Symbol und Farbe zeigen, was zusammengehört. Mit dem **Suchfeld** finden Sie Anträge auch über Alltagsbegriffe (z. B. „Monitor“, „Lizenz“, „Laufwerk“). Über die Kategorien auf der Startseite sehen Sie nur die Anträge dieser Kategorie.
3. Wählen Sie den passenden **Katalogeintrag**. Der Hinweis **„Freigabe nötig“** bedeutet, dass Ihre Vorgesetzte bzw. Ihr Vorgesetzter zustimmen muss.
4. Füllen Sie das Formular aus:
    * **Formularfelder** des Katalogeintrags – Pflichtfelder sind mit `*` markiert.
    * **Weitere Hinweise** (optional) – Freitext für zusätzliche Informationen.
    * Bei **Freigabe erforderlich**: die **E-Mail-Adresse Ihrer/Ihres Vorgesetzten** (dienstlich, nicht Ihre eigene).
5. Klicken Sie auf **„Anfrage absenden“**. Den Titel des Tickets bildet das Portal automatisch aus dem Namen des Antrags und Ihrer ersten Angabe (z. B. „Hardware beantragen: Monitor 27 Zoll“). Sie erhalten eine Bestätigung mit der **Ticketnummer** und gelangen direkt zur Ticketansicht.

::: warning
Geben Sie in Formularen und Kommentaren **niemals Passwörter, PINs oder andere Zugangsdaten** an. Fehlerhafte Eingaben werden direkt am Feld erklärt; das Formular wird erst gesendet, wenn alle Pflichtangaben gültig sind.
:::

## Angaben in jedem Formular

Alle Bestellformulare beginnen mit denselben drei Angaben:

| Feld | Hinweis |
|---|---|
| **Personalnummer** | Pflicht; 8 Ziffern, beginnt mit 1, 6 oder 9 – meist schon mit Ihrer vorbelegt. Bei Anträgen für andere die Personalnummer der betroffenen Person. |
| **E-Mail Antragsteller/in** | Pflicht; ist mit Ihrer Adresse **vorbelegt** und kann geändert werden. |
| **Abteilung** | Pflicht. |

## Onboarding

Mit **Onboarding** beantragen Führungskräfte bzw. Teamassistenzen alles für neue Mitarbeitende in **einem** Antrag:

| Feld | Hinweis |
|---|---|
| Personalnummer | der **neuen** Person |
| Benötigte Hardware | Ankreuzen: APC, Notebook, Monitor, Mobiltelefon, Tablet, Headset, Maus und Tastatur, Webcam; weiteres unter *Weitere Hardware* |
| Berechtigungen Mail | Postfächer mit gewünschtem Recht, eine Zeile je Postfach (z. B. `vertrieb@firma.de – Schreiben`) |
| Berechtigungen Fileservice | Laufwerke/Ordner mit Recht, eine Zeile je Laufwerk (z. B. `S:\Vertrieb – Lesen`) |
| Sonstige Anmerkungen | z. B. Eintrittsdatum, Arbeitsplatz, Besonderheiten |

## Hardware

| Katalogeintrag | Angaben | Freigabe |
|---|---|:-:|
| **Hardware beantragen** | *Was wird benötigt?* – **Zusätzliche Hardware für mein aktuelles Notebook**: Seriennummer des Notebooks (Pflicht) und Auswahl Headset, Monitor, Dockingstation, Maus, Tastatur, Webcam, Weitere Hardware. **Neues Notebook**: Dienstposten (Pflicht). In beiden Fällen der Standort: Liegenschaft, Gebäude, Raum und LAN-Dose. | ✓ |
| **Neuinstallation Notebook** | Seriennummer des Notebooks und eine **Telefonnummer** für Rückfragen bzw. Terminabsprache | – |

::: tip
**Bedingte Felder:** Felder erscheinen erst, wenn sie gebraucht werden – z. B. die Zubehörauswahl nur bei *Zusätzliche Hardware*, das Feld *Dienstposten* nur bei *Neues Notebook*. Die **Seriennummer** steht auf dem Aufkleber an der Geräteunterseite.
:::

## Arbeitsplatz und Netzwerk

| Katalogeintrag | Angaben |
|---|---|
| **Umzug (Bürowechsel)** | Ob **mehrere Geräte** betroffen sind, die **Seriennummern** aller Geräte (eine pro Zeile), der **neue Raum** (Liegenschaft, Gebäude, Raumnummer) und die **LAN-Dose** im neuen Raum |
| **LAN-Port beantragen** | Lokation (**Liegenschaft, Gebäude, Raum**) und **Dosennummer** |

Die Dosennummer steht auf der Netzwerkdose (z. B. `B2.14-03`).

## Software anfordern

Software beantragen Sie über **Software anfordern** als **Freitext**:

* **Gewünschte Software** – Name, Version, Hersteller und gern einen Link zur Produktseite,
* **Zielgerät** – Hostname oder Inventarnummer (steht auf dem Aufkleber am Gerät),
* **Geschäftlicher Zweck**.

Die IT prüft Lizenz, Sicherheit und Kompatibilität. Bereits freigegebene Programme können oft sofort über das **Softwarecenter** installiert werden – der Support antwortet dann mit einer Anleitung. Noch nicht geprüfte Software durchläuft vor der Bereitstellung eine Sicherheits- und Lizenzprüfung.

## Telefonie

Über **Telefonie beantragen** wählen Sie:

* den **Telefon-Service**: **Softphone** (Telefonie am Rechner) oder **Hardphone** (Tischtelefon),
* die **Rufnummer**: **neue Rufnummer** oder **Wunschnummer** – dann erscheint das Feld *Wunschnummer*.

::: info
Eine **Wunschnummer kann nicht garantiert werden**. Ist sie vergeben oder technisch nicht möglich, meldet sich der Support mit einem Vorschlag.
:::

## Berechtigungen und VPN

| Katalogeintrag | Wofür | Angaben |
|---|---|---|
| **Berechtigungen Mail & Fileservice** | Zugriff auf ein **Mail-Postfach** und/oder ein **Laufwerk** | Ankreuzen, was benötigt wird (mindestens eins). Postfach: **Briefkasten** (Adresse) und **Rechte** *Lesen* oder *Schreiben*. Laufwerk: **Laufwerk/Ordner** (z. B. `S:\Vertrieb\Angebote`) und **Rechte** *Lesen* oder *Schreiben* |
| **VPN-Zugang** | Fernzugriff auf das Unternehmensnetz | Art (Mitarbeitende, externe Dienstleister, administrativ), verwaltetes Gerät, Befristung, Freigabe, Begründung |

*Schreiben* schließt *Lesen* ein. Für mehrere Postfächer oder Laufwerke stellen Sie je eine Anfrage – so bleibt jede Berechtigung einzeln nachvollziehbar.

## Gruppenanträge: eine Anfrage für mehrere Personen oder eine Abteilung

Braucht ein ganzes Team denselben Zugriff – z. B. die Abteilung Vertrieb Lesezugriff auf `S:\Vertrieb` –, muss nicht jede Person ein eigenes Ticket stellen. Bei Katalogeinträgen mit dem Hinweis **Gruppenantrag möglich** (Berechtigungen, VPN, Software) wählen Sie im Formular unter **Für wen ist die Anfrage?**:

| Auswahl | Wann | Angaben |
|---|---|---|
| **Für mich** | Standard | – |
| **Mehrere Personen** | Eine Liste bestimmter Personen (bis 200) | Je Person **Name** sowie **Personalnummer** und/oder **dienstliche E-Mail** |
| **Ganze Abteilung** | Alle Mitglieder einer Abteilung bzw. eines Teams | **Abteilung**, optional ungefähre Anzahl, ob **künftige Mitglieder** den Zugriff automatisch erhalten sollen, Hinweis |

* **Liste einfügen:** Personen lassen sich aus Excel (Spalten Name, Personalnummer, E-Mail) oder aus einer Outlook-Empfängerzeile („Anna Müller <anna.mueller@firma.de>; …“) übernehmen – eine Person pro Zeile.
* Die **Freigabe** durch Ihre Vorgesetzte bzw. Ihren Vorgesetzten gilt für alle eingetragenen Personen; sie sieht die vollständige Liste.
* Der Service Desk hakt jede Person einzeln ab. Im Ticket sehen Sie den Fortschritt („12 von 25 umgesetzt“) und erhalten eine Benachrichtigung, sobald alles umgesetzt ist.
* Eingetragene Personen mit Portal-Konto (gleiche E-Mail-Adresse) werden benachrichtigt und finden die Anfrage unter **Meine Tickets → Für mich beantragt**. Sie sehen dort nur den Stand und ihren eigenen Eintrag, nicht die Angaben der anderen.

::: info
Nach dem Prinzip der *minimalen Rechte* beantragen Sie nur, was Sie für Ihre Aufgaben brauchen. VPN-Zugänge sind nur von verwalteten Unternehmensgeräten möglich.
:::

## Virtuelle Maschinen

Über **Virtuelle Maschine** fordern IT-nahe Teams Server-Ressourcen mit eigenen Spezifikationen an:

| Feld | Werte |
|---|---|
| Gewünschter Hostname | optional; Kleinbuchstaben, Ziffern, Bindestrich |
| Betriebssystem | RHEL 9, Fedora Server, Ubuntu Server 24.04 LTS, Windows Server 2022/2025 |
| Umgebung | Produktion, Test/Staging, Entwicklung |
| vCPU | 1–32 |
| Arbeitsspeicher | 1–256 GB |
| Systemplatte | 20–2048 GB |
| Zusätzliche Datenplatte | 0–16384 GB |
| Netzsegment | Server-LAN, DMZ, isoliertes Netz |
| Datensicherung / Monitoring | Ankreuzen, falls gewünscht |
| Technisch verantwortlich | E-Mail der verantwortlichen Person |
| Benötigt bis | Laufzeit (VMs ohne Laufzeit werden jährlich überprüft) |
| Zweck | Beschreibung der Anwendung |

## Zertifikate

Über **Zertifikat beantragen, sperren oder Verlust melden** wählen Sie:

| Feld | Werte |
|---|---|
| Zertifikatsart | **SSL/TLS-Zertifikat** (Server, Webseite) oder **Mail-Verschlüsselungszertifikat** (S/MIME) |
| Anliegen | **Neues Zertifikat**, **Zertifikat sperren** oder **Zertifikat verloren** |
| Servername(n) | nur bei SSL/TLS: vollständige Namen, kommagetrennt (z. B. `intranet.firma.de`) |
| Begründung | Pflicht – bei Sperrung oder Verlust: was ist passiert und seit wann? |

::: warning
**Verlust sofort melden** (z. B. gestohlenes Notebook mit Mail-Zertifikat) – das Zertifikat wird dann gesperrt, damit niemand in Ihrem Namen signieren kann. **Private Schlüssel niemals übermitteln** – weder im Ticket noch per E-Mail.
:::

## Sonstige / Allgemeine IT-Anfragen

Für alles, was in keine Kategorie passt – Fragen, Störungen, Wünsche – nutzen Sie **Allgemeine Anfrage / Störung**.

* **Auswirkung:** Nur ich / mein Team / viele bzw. ganze Abteilung betroffen.
* **Rückrufnummer:** optional, falls telefonische Klärung sinnvoll ist.
* **„Ich kann nicht weiterarbeiten“:** markiert das Ticket als dringend.

Bei „viele betroffen“ oder „Ich kann nicht weiterarbeiten“ setzt das Portal automatisch die Priorität **Hoch**. Bei echten Betriebsunterbrechungen rufen Sie zusätzlich den Service Desk an (Telefonnummer auf der Startseite).

# Tickets verfolgen

## Bewertung nach der Lösung

Ist Ihr Anliegen gelöst, fragt das Ticket: **Wie zufrieden sind Sie mit der Erledigung?** Ein bis fünf Sterne genügen, ein Kommentar ist freiwillig. Jedes Ticket kann einmal bewertet werden. Ausgewertet wird nur zusammengefasst – nicht je bearbeitender Person.

## Ticketliste „Meine Tickets“

Unter **Meine Tickets** sehen Sie alle Ihre Anfragen.

::: tip
**Wie lange dauert das?** Sobald genügend vergleichbare Anfragen erledigt wurden, zeigt das Antragsformular rechts einen **Erfahrungswert** und das offene Ticket unter *Übersicht* **„Voraussichtlich erledigt“**. Das ist eine Schätzung aus bisherigen Tickets, keine Zusage.
:::

* **Von mir / Für mich beantragt:** eigene Anfragen bzw. Gruppenanträge anderer, in denen Sie eingetragen sind.
* **Filter:** *Offen*, *Abgeschlossen*, *Alle*.
* **Suche:** nach Titel oder Ticketnummer (z. B. `SR-001234`).
* **Aktualisieren:** Symbol mit kreisförmigem Pfeil.
* Jede Zeile zeigt Titel, Ticketnummer, Katalogeintrag, letzte Aktualisierung und den **Status-Chip**. Ein **farbiger Punkt** vor dem Titel bedeutet: Es gibt Neuigkeiten, die Sie noch nicht angesehen haben.

Hat der Service Desk ein Ticket **für Sie angelegt** (z. B. nach einem Anruf), erhalten Sie eine Benachrichtigung; im Ticket steht, wer es angelegt hat. Sie bearbeiten es wie Ihre eigenen Anfragen.

## Links

Unter **Links** in der Navigation stehen Seiten und Anwendungen, die Sie im Alltag brauchen, nach Kategorien sortiert. Ein Klick öffnet den Link in einem neuen Tab. Gepflegt wird die Liste vom IT-Support. Fehlt ein Link, melden Sie es über **Feedback**.

## Fahrzeugbuchung

*Fahrzeugbuchung* steht im *Katalog* unter *Buchungen*, wenn die Administration den Bereich für Sie eingeschaltet hat.

1. Unter **Buchen** Abholung, Rückgabe und bei Bedarf Personenzahl oder Fahrzeugart wählen. Verfügbare Fahrzeuge stehen oben; bei den anderen steht, ab wann sie frei sind.
2. **Buchen** anklicken, Ziel, Zweck und Personenzahl eintragen. Unterlagen brauchen Sie dafür nicht hochzuladen.
3. Die KFZ-Stelle gibt die Buchung frei oder lehnt sie mit Begründung ab. Bis dahin ist das Fahrzeug für Sie vorgemerkt. Das Ergebnis kommt über die Glocke.
4. Schlüssel bei der KFZ-Stelle abholen und den Führerschein mitbringen.

Unter **Meine Buchungen** sehen Sie den Stand oder stornieren, solange das Fahrzeug nicht ausgegeben ist. Wer ein Fahrzeug sonst gebucht hat, sehen Sie nicht.

## Raumbuchung

*Raumbuchung* steht im *Katalog* unter *Buchungen*, wenn die Administration den Bereich für Sie eingeschaltet hat.

- **Belegung** zeigt alle Räume als Tages- oder Wochenplan. Ein Klick in eine freie Zeit öffnet die Buchung; Räume lassen sich nach Plätzen und Ausstattung filtern.
- Die meisten Räume sind sofort gebucht. Manche muss die zuständige Person bestätigen; bis dahin ist die Zeit für Sie vorgemerkt.
- Unter **Meine Buchungen** ändern oder stornieren Sie Ihre Buchungen. Auf einen vergangenen Zeitpunkt lässt sich der Beginn nicht verlegen; Raum, Ende und Angaben einer laufenden Buchung können Sie weiter ändern.
- Bei fremden Buchungen steht nur *Belegt*. Den Anlass sehen nur Sie und die Personen, die den Raum verwalten.

## Terminbuchung beim UHD

*Terminbuchung* steht im *Katalog* unter *Buchungen*, wenn die Administration den Bereich für Sie eingeschaltet hat.

1. Unter **Termin buchen** eine freie Zeit anklicken. Umrandete Zeiten sind frei, graue sind nicht buchbar.
2. Kurz angeben, worum es geht, und **Buchen** anklicken. Der Termin steht sofort fest; Ort und Dauer stehen oben auf der Seite.

Unter **Meine Termine** sehen Sie Ihre Termine und stornieren sie bei Bedarf. Muss der UHD absagen, kommt eine Meldung über die Glocke. Wie viele offene Termine Sie gleichzeitig haben dürfen, legt die Administration fest.

## Feedback zum Portal

Unten in der Seitenleiste (auf dem Handy im Kontomenü) öffnet **Feedback** ein kleines Fenster: Wählen Sie *Gut*, *Geht so* oder *Hat gestört* und beschreiben Sie kurz, was Ihnen auffällt – etwa einen Antrag, den Sie nicht gefunden haben. Die aktuelle Seite wird mitgeschickt. Mit *Ohne meinen Namen senden* bleibt die Rückmeldung anonym (dann sind keine Rückfragen möglich). Das Feedback geht an die Portal-Administration; für Anliegen an den IT-Support stellen Sie bitte weiterhin eine Anfrage.

## Benachrichtigungen

Die **Glocke** oben rechts zeigt, wie viele ungelesene Benachrichtigungen es gibt (auch im Browser-Tab, z. B. „(2) IT-Service-Portal“). Sie werden informiert, wenn

* der Support eine **Rückfrage** stellt, eine **Nachricht** schreibt, Ihr Ticket **übernimmt** oder den **Status** ändert – also wenn Ihr Ticket **gelöst**, **abgelehnt**, **abgeschlossen** oder wieder **in Bearbeitung** ist,
* Ihre Vorgesetzte bzw. Ihr Vorgesetzter die Anfrage **genehmigt** oder **ablehnt**,
* jemand eine **Freigabe** von Ihnen braucht,
* jemand etwas **für Sie beantragt** hat oder es für Sie **umgesetzt** wurde,
* Ihr Ticket mit einem anderen **zusammengeführt** oder nach der Lösung **automatisch abgeschlossen** wurde,
* Sie als **Abteilungsleitung freigeschaltet** wurden (oder der Antrag abgelehnt bzw. die Freischaltung aufgehoben wurde),
* jemand Sie als **Vertretung für Freigaben** eingetragen hat oder die Vertretung endet.

Jede Meldung hat ein Symbol: grüner Haken = gelöst, rotes Kreuz = abgelehnt, Schloss = abgeschlossen, gelbe Sprechblase = Rückfrage, Sprechblase = neue Nachricht. Das Portal verschickt keine E-Mails; wer nichts verpassen will, schaltet die Desktop-Hinweise ein (siehe unten).

Ein Klick auf eine Benachrichtigung öffnet das Ticket (bzw. bei Freischaltung und Vertretung die Seite *Freigaben*) und markiert sie als gelesen; **Alle gelesen** leert den Zähler. Mit dem **×** neben einer Meldung löschen Sie diese, **Alle löschen** leert die Liste vollständig. Wer das Portal im Hintergrund geöffnet lässt, kann unten in der Liste den Schalter **Desktop-Hinweise** einschalten (der Browser fragt einmal nach der Erlaubnis). E-Mails verschickt das Portal nicht. Benachrichtigungen werden nach 30 Tagen (gelesen) bzw. 180 Tagen gelöscht.

## Statuswerte

![Lebenszyklus eines Tickets](img/ticket-lebenszyklus.svg)

| Status | Bedeutung | Was ist zu tun? |
|---|---|---|
| **Neu** | Eingegangen, noch nicht gesichtet. | Nichts – Sie können die Anfrage noch zurückziehen. |
| **In Bearbeitung** | Der Support arbeitet daran. | Nichts. |
| **Rückfrage** | Der Support benötigt Informationen. | **Bitte antworten** (siehe unten). |
| **Wartet auf Freigabe** | Zustimmung der Freigabeperson steht aus. | Ggf. Freigabeperson informieren. |
| **Gelöst** | Eine Lösung wurde bereitgestellt. | Nichts – nach 7 Tagen wird das Ticket automatisch geschlossen. Hilft die Lösung nicht: **Nicht gelöst – erneut öffnen** (der Knopf erscheint nur in diesem Status; bei einer Rückfrage antworten Sie einfach über die Nachrichten). Gern bewerten. |
| **Geschlossen** | Abgeschlossen. | – |
| **Abgelehnt** | Die Anfrage wurde begründet abgelehnt. | Begründung im Verlauf lesen. |
| **Zurückgezogen** | Von Ihnen zurückgezogen. | – |

## Ticketdetails

Die Detailansicht enthält:

* **Kopfbereich:** Ticketnummer, Status, Priorität, ggf. Hinweis „SLA überschritten“, darunter der **Fortschritt** in vier Schritten (*Eingegangen → In Bearbeitung → Gelöst → Geschlossen*; wartet das Ticket auf Sie oder eine Freigabe, steht dort „Wartet auf Sie“ bzw. „Wartet auf Freigabe“).
* **Nachrichten:** der Austausch mit dem Service Desk wie in einem Chat – nach Tagen getrennt („Heute“, „Gestern“, Datum), mit Name, Uhrzeit und Kürzel; Ihre eigenen Nachrichten stehen rechts und heißen „Sie“. Statusänderungen erscheinen als schmale Zeile mit Symbol dazwischen. Mit **Nur Nachrichten** blenden Sie diese aus; bei langen Verläufen zeigt **… ältere Einträge anzeigen** den Anfang. Unten schreiben Sie Ihre Nachricht – das Feld wächst mit, `Strg`+`Enter` sendet.
* **Angaben zur Anfrage:** alle Formularangaben, unter den Nachrichten zum Aufklappen.
* **Übersicht** (rechte Spalte): Status, Priorität, Bearbeiter/in, Zieltermin und voraussichtliche Erledigung.

## Rückfragen beantworten und kommentieren

1. Öffnen Sie das Ticket – auf der Startseite über **Antworten** in der Karte „Rückfrage zu …“ oder über *Meine Tickets*.
2. Schreiben Sie Ihre Antwort unten im Bereich **Nachrichten** (das Feld ist bei einer Rückfrage farbig umrandet) und klicken Sie auf **Senden** oder drücken Sie `Strg`+`Enter`.
3. Das Ticket wechselt **automatisch** zurück auf *In Bearbeitung*.

Sie können jederzeit – solange das Ticket nicht abgeschlossen ist – weitere Nachrichten ergänzen.

## Erneut öffnen, zurückziehen

| Schaltfläche | Wann sichtbar | Wirkung |
|---|---|---|
| **Nicht gelöst – erneut öffnen** | Status *Gelöst* | Ticket geht zurück in *In Bearbeitung*. Bitte im Kommentar beschreiben, was noch fehlt. |
| **Anfrage zurückziehen** | Status *Neu* | Nach Bestätigung wird das Ticket geschlossen und nicht weiter bearbeitet. |

::: info
Gelöste Tickets müssen Sie nicht bestätigen: Sie werden nach 7 Tagen automatisch geschlossen. Besteht das Problem weiter, öffnen Sie das Ticket vorher erneut.
:::

# Statistik

Unter **Statistik** in der Navigation sehen alle Mitarbeitenden **allgemeine Service-Kennzahlen**. Oben wählen Sie den Zeitraum (7 Tage, 30 Tage, 90 Tage, 12 Monate).

| Kennzahl / Grafik | Bedeutung |
|---|---|
| Gelöst | Anzahl gelöster Tickets im Zeitraum |
| SLA-Erfüllung | Anteil der Tickets, die innerhalb der vereinbarten Lösungszeit gelöst wurden – mit Hinweis *im Ziel* (≥ 90 %), *knapp unter Ziel* oder *unter Ziel* |
| Ø Lösungszeit | Vom Absenden bis zur Lösung; Nächte und Wochenenden zählen mit |
| Erste Antwort (Median) | Die Hälfte der Anfragen wurde schneller beantwortet, die andere langsamer |
| Offene Tickets | Wie viele Tickets gerade noch nicht gelöst sind |
| Gelöste Tickets pro Woche | Säulendiagramm der letzten 12 Wochen |
| Ø Lösungszeit nach Kategorie | Wie lange z. B. Hardware- oder Berechtigungsanfragen im Mittel dauern |
| Meine Anfragen nach Status | Ihre eigenen Tickets als Liste mit Anzahl und Anteil |

Unter jeder Kennzahl steht in einem Satz, was sie bedeutet; über vielen Grafiken steht die wichtigste Aussage. Die Säule der laufenden Woche ist heller, weil die Woche noch nicht zu Ende ist.

**Bedienung:** Fahren Sie mit der Maus über eine Säule oder einen Balken, um den genauen Wert zu sehen. Über **Tabelle** wird jede Grafik als Tabelle angezeigt (auch für Bildschirmleser geeignet). Die Diagramme passen sich dem hellen bzw. dunklen Modus an.

::: info
Alle Werte sind zusammengefasst. Es gibt keine Auswertungen über einzelne Personen; Kategorien mit weniger als drei Tickets werden nicht angezeigt.
:::

# Häufige Fragen (FAQ)

**Ich sehe den Menüpunkt „Support“ bzw. „Admin“ nicht.**
Diese Bereiche sind nur für Mitarbeitende mit entsprechender Rolle sichtbar. Die Rollen werden von der IT-Administration vergeben.

**Ein Menüpunkt fehlt links, z. B. „Links“ oder „Meine Tickets“.**
Die IT-Administration kann Menüpunkte ausblenden. Sie finden die Seite dann im Kontomenü oben rechts (Ihre Initialen).

**Ich bin Abteilungsleitung, kann aber nicht genehmigen.**
Beantragen Sie unter *Freigaben* die Freischaltung als Abteilungsleitung. Sobald UHD oder Administration sie geprüft haben, erhalten Sie eine Benachrichtigung und können entscheiden.

**Das Portal zeigt „Portal vorübergehend gesperrt“.**
Die IT hat den Zugang für eine Wartung oder für einen Pilotbetrieb mit ausgewählten Personen gesperrt. Der Hinweistext nennt den Grund und meist das voraussichtliche Ende. Dringendes bitte telefonisch an den Service Desk.

**Ich habe mich vertippt – kann ich das Ticket ändern?**
Formularangaben können nach dem Absenden nicht geändert werden. Ergänzen Sie Korrekturen als Nachricht im Ticket.

**Kann ich Dateien anhängen?**
Aus Sicherheitsgründen ist kein Datei-Upload an Tickets vorgesehen. Beschreiben Sie Fehler bitte als Text; der Support meldet sich bei Bedarf.

**Wie lange dauert die Bearbeitung?**
Die Fristen hängen von der Priorität ab und werden in der Ticketübersicht unter *Reaktion bis* und *Lösung bis* angezeigt.

**Die Anmeldung schlägt fehl.**
Prüfen Sie Personalnummer bzw. Benutzername und Passwort. Nach mehreren Fehlversuchen warten Sie ca. 15 Minuten. Bei weiterhin bestehenden Problemen wenden Sie sich telefonisch an den Service Desk.

**Welche Daten werden über mich gespeichert?**
Name, Benutzerkennung, E-Mail-Adresse und Ihre Ticketinhalte – ausschließlich zur Bearbeitung Ihrer Anfragen. Details enthält die Datenschutzinformation des Unternehmens; abgeschlossene Tickets werden nach Ablauf der Aufbewahrungsfrist anonymisiert.

# Kontakt

| Kanal | Erreichbarkeit |
|---|---|
| IT-Service-Portal | 24/7 |
| Service Desk (Telefon) | Servicezeiten und Nummer auf der Startseite |
| Notfälle außerhalb der Servicezeiten | gemäß Aushang / Intranet |
