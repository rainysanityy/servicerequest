---
title: "Benutzerhandbuch"
subtitle: "IT-Service-Request-Portal – für Mitarbeitende"
version: "1.18"
date: "Januar 2027"
classification: "Intern"
audience: "Alle Mitarbeitenden"
---

# Einleitung

Das **IT-Service-Portal** ist der zentrale Einstieg für alle Anliegen an die IT. Über das Portal beantragen Sie Hardware, Software und Berechtigungen, melden Störungen und verfolgen den Stand Ihrer Anfragen. Außerdem buchen Sie dort Dienstfahrzeuge, Räume und Termine beim UHD.

Dieses Handbuch richtet sich an alle Mitarbeitenden. Es folgt dem Aufbau des Portals:

| Kapitel | Inhalt |
|---|---|
| *Anmeldung und Konto* | Anmelden, registrieren, Passwort und zweiter Faktor, abmelden |
| *Die Oberfläche im Überblick* | Seitenleiste, Kopfzeile, Startseite, Benachrichtigungen, Darstellung |
| *Hilfe-Assistent* | Anleitungen finden und den Stand einer Anfrage abfragen |
| *Eine Anfrage erstellen* | Katalog, Formulare, Freigabe und Gruppenanträge |
| *Tickets verfolgen* | Meine Tickets, Rückfragen beantworten, erneut öffnen, bewerten |
| *Freigaben erteilen* | Für Abteilungsleitungen: freischalten lassen, entscheiden, Vertretung |
| *Buchungen* | Fahrzeuge, Räume und Termine beim UHD |
| *Links, Statistik, Neuigkeiten und Feedback* | Die übrigen Seiten des Portals |

::: tip
**Kurz gesagt:** Anmelden → **Neue Anfrage** → passenden Antrag wählen → Formular ausfüllen → absenden. Den Fortschritt sehen Sie unter **Meine Tickets**.
:::

Welche Bereiche Sie sehen, legt die Administration fest. Fehlt bei Ihnen ein hier beschriebener Bereich, ist er für Ihre Rolle ausgeschaltet.

## Begriffe

| Begriff | Bedeutung |
|---|---|
| **Anfrage** | Ihr Anliegen an die IT, z. B. ein neuer Monitor oder ein Laufwerkszugriff. |
| **Ticket** | Die im Portal angelegte Anfrage mit eindeutiger Nummer im Format `SR-001234`. |
| **Katalog** | Übersicht aller Anträge und Buchungen, die das Portal anbietet. |
| **Status** | Bearbeitungsstand eines Tickets (z. B. *Neu*, *In Bearbeitung*, *Gelöst*). |
| **Rückfrage** | Der Service Desk braucht eine weitere Angabe von Ihnen. |
| **Freigabe** | Zustimmung Ihrer Abteilungsleitung, bevor die Bearbeitung beginnt. |
| **SLA** | Vereinbarte Reaktions- und Lösungszeit, abhängig von der Priorität. |
| **Service Desk (UHD)** | Der User-Help-Desk der IT. Er bearbeitet Ihre Anfragen; im Portal heißt die Rolle *UHD*. |
| **Administration** | Betreut das Portal selbst: Katalog, Rollen und Einstellungen. |
| **Kontomenü** | Das Menü hinter dem Kreis mit Ihren Initialen oben rechts. |
| **Personalnummer** | 8 Ziffern, beginnt mit 1, 6 oder 9. Sie ist zugleich Ihr Anmeldename. |
| **APC** | Arbeitsplatz-PC. |
| **Dienstposten** | Stellenbezeichnung bzw. -nummer laut Organisationsplan (für neue Notebooks). |
| **Fileservice** | Netzlaufwerke und freigegebene Ordner (z. B. `S:\Personal`). |

# Anmeldung und Konto

## Anmelden

Das Portal nutzt eine zentrale Anmeldung (**Single Sign-On über Keycloak**).

1. Öffnen Sie die Portal-Adresse im Browser (z. B. `https://portal.example.local`). Unterstützt werden aktuelle Versionen von Edge, Chrome, Firefox und Safari.
2. Sie werden zur Anmeldeseite weitergeleitet. Prüfen Sie, dass die Adresszeile ein **Schloss-Symbol** und die **Ihnen bekannte Adresse** zeigt: entweder dieselbe wie beim Portal oder die zentrale Anmeldung Ihrer Dienststelle (z. B. `https://login.example.local`). Kennen Sie die Adresse nicht, geben Sie nichts ein und fragen Sie den Service Desk.
3. Geben Sie Ihre **Personalnummer** (bei älteren Konten Ihren Benutzernamen) und Ihr **Passwort** ein. Mit der E-Mail-Adresse ist keine Anmeldung möglich.
4. Hat die IT Ihnen ein **vorläufiges Passwort** gegeben, ändern Sie es jetzt. Das neue Passwort muss mindestens 12 Zeichen lang sein und Groß- und Kleinbuchstaben, Ziffern und Sonderzeichen enthalten.
5. Bei der **ersten Anmeldung** und nach jeder Änderung zeigt das Portal die **Datenschutzerklärung**. Lesen Sie sie und klicken Sie auf **Gelesen und akzeptiert**; erst dann geht es weiter. Ohne Bestätigung können Sie sich nur abmelden.
6. Danach sehen Sie die Startseite.

![Anmeldeseite: Anmeldung mit Personalnummer und Passwort](../screenshots/20-login-hell.png)

Die Datenschutzerklärung finden Sie jederzeit wieder: über den Link **Datenschutz nach DSGVO** ganz unten auf der Startseite. Ohne Anmeldung steht der Text unter der Portal-Adresse mit dem Zusatz `/api/public/privacy.txt`; je nach Einrichtung führt auch der Link **Datenschutzerklärung** auf der Anmeldeseite dorthin. Auf der Seite steht auch, wann Sie sie bestätigt haben.

::: warning
**Sicherheitshinweise**

* Die IT fragt Sie **niemals** per E-Mail oder Telefon nach Ihrem Passwort.
* Nach **5 Fehlversuchen** ist Ihr Konto vorübergehend gesperrt (etwa 15 Minuten).
* **Passwort vergessen?** Ein Zurücksetzen per E-Mail gibt es nicht. Wenden Sie sich an den Service Desk. Sie erhalten ein vorläufiges Passwort, das Sie bei der nächsten Anmeldung ändern.
* Ihre Sitzung endet nach 30 Minuten ohne Eingabe. Melden Sie sich an gemeinsam genutzten Geräten immer selbst ab.
:::

## Selbst registrieren (neues Konto)

Haben Sie noch kein Konto, registrieren Sie sich selbst:

1. Öffnen Sie die Portal-Adresse und klicken Sie auf der Anmeldeseite auf **Registrieren**.
2. Geben Sie **Vorname, Nachname, Ihre dienstliche E-Mail-Adresse, Ihre Personalnummer** und ein **Passwort** ein. Die Personalnummer ist Ihr Anmeldename.
3. Klicken Sie auf **Konto erstellen**. Sie sind sofort angemeldet und nutzen das Portal mit der Rolle **Mitarbeitende**.

![Registrierung: neues Konto mit dienstlicher E-Mail-Adresse und Personalnummer](../screenshots/18-registrierung-hell.png)

::: info
Zugang erhalten nur Konten mit **dienstlicher E-Mail-Adresse** (z. B. `@dienststelle.example`). Das Formular zeigt die zulässige Domain unter dem E-Mail-Feld und lehnt andere Adressen schon beim Absenden ab. Ist ein älteres Konto noch mit einer privaten Adresse angelegt, bietet das Portal nach der Anmeldung nur **E-Mail-Adresse ändern** und **Abmelden** an.

Verwenden Sie ausschließlich Ihre eigene Adresse; neue Konten werden von der IT gesichtet. Die Rollen *UHD* und *Administration* vergibt die Administration, nicht die Registrierung.
:::

## Zwei-Faktor-Authentisierung (UHD und Administration)

Für Konten mit der Rolle UHD oder Administration ist ein zweiter Faktor Pflicht. Bei der Einrichtung (bei der ersten Anmeldung oder nach Aufforderung durch die Administration) zeigt die Anmeldeseite einen QR-Code und einen Schlüssel:

* **Diensthandy:** App **Aegis Authenticator** öffnen, auf **+** tippen und den QR-Code scannen.
* **Dienstrechner:** In **KeePass/KeePassXC** einen Eintrag anlegen, **TOTP einrichten** wählen und den Schlüssel über **Sie können den Barcode nicht scannen?** eintragen.

Geben Sie danach den angezeigten 6-stelligen Code ein. Private Apps (z. B. Microsoft oder Google Authenticator) sind nicht vorgesehen. Ist das Gerät verloren, setzt die Administration den zweiten Faktor zurück.

## Konto verwalten und abmelden

Klicken Sie oben rechts auf den Kreis mit Ihren **Initialen**. Das Kontomenü zeigt Ihren Namen, Ihre E-Mail-Adresse und Ihre Rollen und enthält:

| Eintrag | Zweck |
|---|---|
| **Darstellung** | Automatisch, Hell oder Dunkel (siehe *Heller und dunkler Modus*) |
| **Blur-Effekt** | Schalter für die durchscheinenden Flächen (siehe *Blur-Effekt, Acryl und Körnung*) |
| **Acryl-Effekt**, **Körnung** | Schalter für mattes Glas und für ein feines Korn auf dem Hintergrund |
| **Freigaben & Vertretung** | Für Abteilungsleitungen (siehe *Freigaben erteilen*) |
| **Konto & Sicherheit (Keycloak)** | Passwort ändern, zweiten Faktor verwalten, aktive Sitzungen einsehen |
| **Abmelden** | Beendet die Sitzung im Portal und bei Keycloak |

Hat die Administration Seiten aus der Seitenleiste ausgeblendet, stehen sie ebenfalls hier. Am Handy finden Sie im Kontomenü zusätzlich *Hilfe-Assistent*, *Neuigkeiten* und *Feedback zum Portal*.

# Die Oberfläche im Überblick

![Startseite mit Seitenleiste (links) und Kopfzeile (oben)](../screenshots/02-startseite-hell.png)

| Bereich | Beschreibung |
|---|---|
| **Seitenleiste** (links, am Handy als Leiste unten) | *Start*, *Katalog*, *Meine Tickets*, *Links* und *Statistik*. *Freigaben* erscheint, sobald eine Freigabe auf Sie wartet. UHD und Administration sehen zusätzlich *Support*, *Konten* und *Admin*. Ganz unten: **Neuigkeiten** und **Feedback**. |
| **Neue Anfrage** (oben in der Seitenleiste, am Handy unten rechts) | Öffnet den Katalog. |
| **Kopfzeile** | Schriftzug *IT-Service-Portal* (zurück zur Startseite), **Suchfeld** *Suchen oder Problem beschreiben* (öffnet den Hilfe-Assistenten), **Glocke** (Benachrichtigungen), Umschalter für den Farbmodus und das **Kontomenü**. |

Fahrzeuge, Räume und Termine buchen Sie im *Katalog* unter *Buchungen*. Die Administration kann diese Bereiche zusätzlich in die Seitenleiste legen.

## Startseite

Die Startseite passt auf einen Bildschirm und zeigt auf einen Blick:

* oben die Begrüßung,
* darunter, **was auf Sie wartet**: je Rückfrage des Service Desks eine Karte mit dem Knopf **Antworten**, für Abteilungsleitungen offene Freigaben mit dem Knopf **Entscheiden**, dazu Mitteilungen der IT (z. B. eine geplante Wartung oder eine Störung),
* links **Meine offenen Tickets** (bis zu acht, die zuletzt aktualisierten zuerst) mit einer **Fortschrittsleiste** in vier Schritten (*Eingegangen*, *In Bearbeitung*, *Gelöst*, *Geschlossen*); wartet ein Ticket auf Sie oder auf eine Freigabe, ist der aktuelle Schritt gelb,
* rechts **Anfrage stellen** mit allen Kategorien als kurze Liste und darunter **Häufig gebraucht** (direkte Links zu oft genutzten Anträgen),
* darunter die **Telefonnummer des Service Desks** für dringende Störungen mit den **Servicezeiten** (*jetzt erreichbar* oder *derzeit geschlossen*, dazu anstehende Feier- und Schließtage).

Ganz unten stehen klein die Version und der Stand des Portals, seit wann es läuft, und der Link zur **Datenschutzerklärung**. Version und Stand helfen bei Rückfragen an den Service Desk.

![Startseite am Handy: Navigation unten, Neue Anfrage unten rechts](../screenshots/14-mobil-startseite.png){width=38%}

## Benachrichtigungen

Die **Glocke** oben rechts zeigt, wie viele ungelesene Benachrichtigungen es gibt (auch im Browser-Tab, z. B. „(2) IT-Service-Portal“). **E-Mails verschickt das Portal nicht.**

![Benachrichtigungen hinter der Glocke](../screenshots/31-benachrichtigungen.png)

Sie werden benachrichtigt, wenn

* der Service Desk eine **Rückfrage** stellt, eine **Nachricht** schreibt, Ihr Ticket **übernimmt** oder den **Status** ändert (gelöst, abgelehnt, abgeschlossen, wieder in Bearbeitung),
* Ihre Abteilungsleitung die Anfrage **genehmigt** oder **ablehnt**,
* jemand eine **Freigabe** von Ihnen braucht,
* jemand etwas **für Sie beantragt** hat oder es für Sie **umgesetzt** wurde,
* Ihr Ticket mit einem anderen **zusammengeführt** oder nach der Lösung **automatisch abgeschlossen** wurde,
* Sie als **Abteilungsleitung freigeschaltet** wurden, der Antrag abgelehnt oder die Freischaltung aufgehoben wurde,
* jemand Sie als **Vertretung für Freigaben** eingetragen hat oder die Vertretung endet,
* sich bei einer Ihrer **Buchungen** etwas ändert (freigegeben, abgelehnt, geändert oder abgesagt).

Jede Meldung hat ein Symbol: grüner Haken = gelöst, rotes Kreuz = abgelehnt, Schloss = abgeschlossen, gelbe Sprechblase = Rückfrage, Sprechblase = neue Nachricht.

| Aktion | Wirkung |
|---|---|
| Klick auf eine Meldung | Öffnet das Ticket bzw. die zugehörige Seite und markiert die Meldung als gelesen |
| **Alle gelesen** | Setzt den Zähler zurück |
| **×** neben einer Meldung, **Alle löschen** | Löscht eine Meldung bzw. die ganze Liste |
| Schalter **Desktop-Hinweise** | Zeigt neue Meldungen auch dann an, wenn das Portal im Hintergrund geöffnet ist (der Browser fragt einmal nach der Erlaubnis) |

Gelesene Benachrichtigungen löscht das Portal nach 30 Tagen, alle übrigen nach 180 Tagen.

## Heller und dunkler Modus

Das Portal hat einen **hellen** und einen **dunklen** Modus. Ohne Ihr Zutun steht es auf **Automatisch** und folgt Ihrem Betriebssystem, auch wenn dieses wechselt, während das Portal offen ist.

* **Schnellumschalter:** Ein Klick auf das Symbol in der Kopfzeile wechselt zum jeweils anderen Modus, der nächste Klick zurück zu *Automatisch*.
* **Im Kontomenü** wählen Sie den Modus unter *Darstellung* direkt.
* Die Auswahl wird in Ihrem Browser gespeichert. Die Anmeldeseite übernimmt sie, wenn sie unter derselben Adresse wie das Portal liegt. Eine zentrale Anmeldung unter eigener Adresse folgt Ihrem Betriebssystem.

::: tip
Mit *Hell* oder *Dunkel* bleibt das Portal bei Ihrer Wahl, egal was das Betriebssystem einstellt. Mit **Automatisch** geht es wieder mit, etwa wenn Ihr Rechner abends in den Dunkelmodus wechselt.
:::

## Blur-Effekt, Acryl und Körnung

Karten, Seitenleiste, Kopfzeile, Menüs und Fenster sind leicht durchscheinend. Was dahinter liegt, erscheint weichgezeichnet. Stört Sie das oder reagiert das Portal auf Ihrem Rechner träge, schalten Sie den **Blur-Effekt** im Kontomenü aus. Alle Flächen sind dann einfarbig, sonst ändert sich nichts.

Zwei weitere Schalter im Kontomenü ergänzen ihn:

* **Acryl-Effekt:** Flächen wirken wie mattes Glas, die Farben dahinter sind kräftiger. Er braucht den Blur-Effekt und ist ohne ihn gesperrt.
* **Körnung:** Ein feines Korn liegt über dem Hintergrund, ähnlich wie bei einem Foto auf Film. Sie funktioniert auch ohne Blur-Effekt.

Solange Sie die beiden nicht selbst umstellen, gehen sie mit dem Blur-Effekt an und aus. Für alle drei gilt:

* Ihre Wahl wird in Ihrem Browser gespeichert.
* Die Anmeldeseite übernimmt sie, wenn sie unter derselben Adresse wie das Portal liegt. Dort schalten Sie unten im Formular mit **Effekte ausschalten** alle drei auf einmal ab, das gilt dann auch im Portal. Bei einer zentralen Anmeldung unter eigener Adresse stellen Sie beides getrennt ein.
* Ist in Ihrem Betriebssystem *Transparenz reduzieren* eingestellt, sind die Effekte von Anfang an aus.

## Barrierefreiheit

* Alle Funktionen sind **per Tastatur** bedienbar (`Tab`, `Umschalt+Tab`, `Enter`, `Leertaste`; `Esc` schließt Dialoge und Menüs).
* Der Link **Zum Inhalt springen** erscheint beim ersten `Tab` und überspringt die Navigation.
* Farben erfüllen die Kontrastanforderungen der WCAG; Statusangaben stehen zusätzlich als Text da.
* Bildschirmleser erhalten Beschriftungen für alle Symbole und Rückmeldungen (z. B. „Anfrage wurde erstellt“).
* Jede Grafik der Statistik lässt sich als Tabelle anzeigen.
* Animationen werden reduziert, wenn Ihr System „Bewegung reduzieren“ aktiviert hat.

# Hilfe-Assistent

Den Assistenten öffnen Sie über das **Suchfeld** in der Kopfzeile, über den **runden Knopf mit dem Funkel-Symbol** unten rechts oder mit `Strg`+`K` (am Mac `⌘`+`K`). Am Handy öffnen Sie ihn über die **Lupe** oben oder über das Kontomenü.

Der Assistent antwortet automatisch aus den Anleitungen und dem Katalog des Portals. Er arbeitet ohne künstliche Intelligenz, ist **kein Chat mit dem Service Desk** und speichert Ihre Eingaben nicht. Beschreiben Sie Ihr Anliegen in eigenen Worten, z. B. *„Drucker im 2. OG druckt nicht“*, *„brauche eine neue Maus“* oder *„Status SR-001234“*:

* Gibt es eine **Anleitung zum Selbermachen**, zeigt er sie an. Hat sie nicht geholfen, klicken Sie auf *Nein*; der Assistent bietet dann eine Anfrage an.
* Passt ein **Antrag**, öffnet ein Klick das Formular. Ihre Beschreibung steht schon unter *Weitere Hinweise*.
* Mit einer **Ticketnummer** oder „Status meiner Anfragen“ sehen Sie je Anfrage, was gerade passiert und ob Sie etwas tun müssen (z. B. „Rückfrage – bitte antworten“), wer sie bearbeitet, die letzte Nachricht des Service Desks, die voraussichtliche Erledigung und den Zieltermin.
* Ist es dringend oder sind mehrere Personen betroffen, nennt er die Servicezeiten des Service Desks. Rufen Sie dann bitte an.

# Eine Anfrage erstellen

## Allgemeiner Ablauf

1. Klicken Sie auf **Neue Anfrage** oder öffnen Sie den **Katalog**.
2. Der Katalog zeigt oben die **Buchungen** (soweit eingeschaltet) und darunter alle Anträge auf einer Seite, gegliedert in *Arbeitsplatz*, *Geräte & Telefonie*, *Software & Zugänge*, *Server & Zertifikate* und *Sonstiges*. Jede Gruppe hat eine eigene Farbe, die Sie auf der Startseite und in *Meine Tickets* wiederfinden. Das **Suchfeld** findet Anträge auch über Alltagsbegriffe (z. B. „Monitor“, „Lizenz“, „Laufwerk“). Über die Kategorien auf der Startseite sehen Sie nur die Anträge dieser Kategorie.
3. Wählen Sie den passenden **Antrag**. Der Hinweis **Freigabe nötig** bedeutet, dass Ihre Abteilungsleitung zustimmen muss, bevor die Bearbeitung beginnt.
4. Füllen Sie das Formular aus:
    * **Formularfelder** des Antrags; Pflichtfelder sind mit `*` markiert.
    * Bei *Freigabe nötig*: die dienstliche **E-Mail der/des Vorgesetzten**. Das Feld schlägt die freigeschalteten Abteilungsleitungen vor.
    * **Weitere Hinweise** (optional) für alles, was sonst wichtig ist.
5. Klicken Sie auf **Anfrage absenden**. Den Titel des Tickets bildet das Portal aus dem Namen des Antrags und Ihrer ersten Angabe (z. B. „Hardware beantragen: Monitor 27 Zoll“). Sie erhalten die **Ticketnummer** und gelangen direkt zum Ticket.

![Katalog: oben die Buchungen, darunter die Anträge nach Gruppen](../screenshots/03-katalog.png)

::: warning
Geben Sie in Formularen und Nachrichten **niemals Passwörter, PINs oder andere Zugangsdaten** an. Fehlerhafte Eingaben erklärt das Formular direkt am Feld; gesendet wird erst, wenn alle Pflichtangaben gültig sind.
:::

Haben Sie zum selben Thema schon eine offene Anfrage, weist das Formular darauf hin. Geht es um dasselbe, schreiben Sie besser im bestehenden Ticket eine Nachricht.

## Anträge im Überblick

| Antrag | Kategorie | Freigabe nötig | Gruppenantrag |
|---|---|:-:|:-:|
| Onboarding | Onboarding | ✓ | – |
| Hardware beantragen | Hardware | ✓ | – |
| Neuinstallation Notebook | Hardware | – | – |
| Umzug (Bürowechsel) | Arbeitsplatz & Netzwerk | – | – |
| LAN-Port beantragen | Arbeitsplatz & Netzwerk | – | – |
| Software anfordern | Software | – | ✓ |
| Telefonie beantragen | Telefonie | ✓ | – |
| Berechtigungen Mail & Fileservice | Berechtigungen & VPN | ✓ | ✓ |
| VPN-Zugang | Berechtigungen & VPN | ✓ | ✓ |
| Virtuelle Maschine | Server & VMs | ✓ | – |
| Zertifikat beantragen, sperren oder Verlust melden | Zertifikate | ✓ | – |
| Allgemeine Anfrage / Störung | Allgemeine IT-Anfrage | – | – |

Die Tabelle zeigt den mitgelieferten Katalog. Die Administration kann Anträge ändern, ergänzen oder ausblenden.

## Angaben zur Person

Acht der zwölf Anträge beginnen mit denselben drei Angaben. Sie fehlen nur bei *Software anfordern*, *VPN-Zugang*, *Virtuelle Maschine* und *Allgemeine Anfrage / Störung*.

| Feld | Hinweis |
|---|---|
| **Personalnummer** | Pflicht; 8 Ziffern, beginnt mit 1, 6 oder 9. Meist mit Ihrer eigenen vorbelegt; bei Anträgen für andere tragen Sie die Personalnummer der betroffenen Person ein. |
| **E-Mail Antragsteller/in** | Pflicht; mit Ihrer Adresse vorbelegt und änderbar. |
| **Abteilung** | Pflicht. |

## Onboarding

Mit **Onboarding** beantragen Führungskräfte oder Teamassistenzen alles für neue Mitarbeitende in **einem** Antrag:

| Feld | Hinweis |
|---|---|
| Personalnummer | die der **neuen** Person |
| Benötigte Hardware | Ankreuzen: APC, Notebook, Monitor, Mobiltelefon, Tablet, Headset, Maus und Tastatur, Webcam; Weiteres unter *Weitere Hardware* |
| Berechtigungen Mail | Postfächer mit gewünschtem Recht, eine Zeile je Postfach (z. B. `poststelle@dienststelle.example – Schreiben`) |
| Berechtigungen Fileservice | Laufwerke oder Ordner mit Recht, eine Zeile je Laufwerk (z. B. `S:\Personal – Lesen`) |
| Sonstige Anmerkungen | z. B. Eintrittsdatum, Arbeitsplatz, Besonderheiten |

## Hardware

| Antrag | Angaben |
|---|---|
| **Hardware beantragen** | *Was wird benötigt?* – **Zusätzliche Hardware für mein aktuelles Notebook**: Seriennummer des Notebooks (Pflicht) und Auswahl aus Headset, Monitor, Dockingstation, Maus, Tastatur, Webcam, Weitere Hardware. **Neues Notebook**: Dienstposten (Pflicht). In beiden Fällen der Standort: Liegenschaft, Gebäude, Raum und LAN-Dose. |
| **Neuinstallation Notebook** | Seriennummer des Notebooks und eine **Telefonnummer** für Rückfragen und die Terminabsprache |

::: tip
**Bedingte Felder:** Felder erscheinen erst, wenn sie gebraucht werden, z. B. die Zubehörauswahl nur bei *Zusätzliche Hardware* und das Feld *Dienstposten* nur bei *Neues Notebook*. Die **Seriennummer** steht auf dem Aufkleber an der Unterseite des Geräts.
:::

## Arbeitsplatz und Netzwerk

| Antrag | Angaben |
|---|---|
| **Umzug (Bürowechsel)** | Ob **mehrere Geräte** betroffen sind, die **Seriennummern** aller Geräte (eine pro Zeile), der **neue Raum** (Liegenschaft, Gebäude, Raumnummer) und die **LAN-Dose** im neuen Raum |
| **LAN-Port beantragen** | Lokation (**Liegenschaft, Gebäude, Raum**) und **Dosennummer** |

Die Dosennummer steht auf der Netzwerkdose (z. B. `B2.14-03`).

## Software anfordern

Software beantragen Sie über **Software anfordern** als Freitext:

* **Gewünschte Software** – Name, Version, Hersteller und gern einen Link zur Produktseite,
* **Zielgerät** – Hostname oder Inventarnummer (steht auf dem Aufkleber am Gerät),
* **Geschäftlicher Zweck**.

Die IT prüft Lizenz, Sicherheit und Kompatibilität. Bereits freigegebene Programme lassen sich oft sofort über das **Softwarecenter** installieren; der Service Desk antwortet dann mit einer Anleitung. Noch nicht geprüfte Software durchläuft vor der Bereitstellung eine Sicherheits- und Lizenzprüfung.

## Telefonie

Über **Telefonie beantragen** wählen Sie:

* den **Telefon-Service**: **Softphone** (Telefonie am Rechner) oder **Hardphone** (Tischtelefon),
* die **Rufnummer**: **neue Rufnummer** oder **Wunschnummer**; dann erscheint das Feld *Wunschnummer*.

::: info
Eine **Wunschnummer kann nicht garantiert werden**. Ist sie vergeben oder technisch nicht möglich, meldet sich der Service Desk mit einem Vorschlag.
:::

## Berechtigungen und VPN

| Antrag | Wofür | Angaben |
|---|---|---|
| **Berechtigungen Mail & Fileservice** | Zugriff auf ein **Mail-Postfach** und/oder ein **Laufwerk** | Ankreuzen, was benötigt wird (mindestens eins). Postfach: **Briefkasten** (Adresse) und **Rechte** *Lesen* oder *Schreiben*. Laufwerk: **Laufwerk / Ordner** (z. B. `S:\Personal\Vorgänge`) und **Rechte** *Lesen* oder *Schreiben* |
| **VPN-Zugang** | Fernzugriff auf das interne Netz | **Art des Zugangs** (Mitarbeitende, externe Dienstleister, administrativ), **Für Person** (Benutzerkennung), **Gerät** (Hostname oder Inventarnummer), **Befristet bis**, **Freigabe durch** und **Begründung** |

*Schreiben* schließt *Lesen* ein. Für mehrere Postfächer oder Laufwerke stellen Sie je eine Anfrage; so bleibt jede Berechtigung einzeln nachvollziehbar.

::: info
Nach dem Prinzip der *minimalen Rechte* beantragen Sie nur, was Sie für Ihre Aufgaben brauchen. VPN-Zugänge sind nur von verwalteten dienstlichen Geräten möglich.
:::

## Gruppenanträge: eine Anfrage für mehrere Personen oder eine Abteilung

Braucht ein ganzes Team denselben Zugriff, z. B. die Abteilung Personal Lesezugriff auf `S:\Personal`, muss nicht jede Person ein eigenes Ticket stellen. Bei Anträgen mit dem Hinweis **Gruppenantrag möglich** (Berechtigungen, VPN, Software) wählen Sie im Formular unter **Für wen ist die Anfrage?**:

| Auswahl | Wann | Angaben |
|---|---|---|
| **Für mich** | Standard | – |
| **Mehrere Personen** | Eine Liste bestimmter Personen (bis 200) | Je Person **Name** sowie **Personalnummer** und/oder **dienstliche E-Mail** |
| **Ganze Abteilung** | Alle Mitglieder einer Abteilung oder eines Teams | **Abteilung**, optional ungefähre Anzahl, ob **künftige Mitglieder** den Zugriff automatisch erhalten sollen, Hinweis |

![Antrag „Berechtigungen Mail & Fileservice“, unterer Teil mit der Auswahl „Für wen ist die Anfrage?“](../screenshots/27-formular-berechtigungen.png){width=85%}

* **Liste einfügen:** Personen lassen sich aus Excel (Spalten Name, Personalnummer, E-Mail) oder aus einer Outlook-Empfängerzeile (`Anna Müller <anna.mueller@dienststelle.example>; …`) übernehmen, eine Person pro Zeile.
* Die **Freigabe** durch Ihre Abteilungsleitung gilt für alle eingetragenen Personen; sie sieht die vollständige Liste.
* Der Service Desk hakt jede Person einzeln ab. Im Ticket sehen Sie den Fortschritt („12 von 25 umgesetzt“) und erhalten eine Benachrichtigung, sobald alles umgesetzt ist.
* Eingetragene Personen mit Portal-Konto (gleiche E-Mail-Adresse) werden benachrichtigt und finden die Anfrage unter **Meine Tickets → Für mich beantragt**. Sie sehen dort nur den Stand und ihren eigenen Eintrag, nicht die Angaben der anderen.

## Virtuelle Maschinen

Über **Virtuelle Maschine** fordern IT-nahe Teams Server-Ressourcen an:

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
| Servername(n) | nur bei SSL/TLS: vollständige Namen, kommagetrennt (z. B. `intranet.example.local`) |
| Begründung | Pflicht; bei Sperrung oder Verlust: Was ist passiert und seit wann? |

::: warning
**Verlust sofort melden** (z. B. gestohlenes Notebook mit Mail-Zertifikat). Das Zertifikat wird dann gesperrt, damit niemand in Ihrem Namen signieren kann. **Private Schlüssel niemals übermitteln**, weder im Ticket noch per E-Mail.
:::

## Allgemeine Anfrage oder Störung

Für alles, was in keine Kategorie passt (Fragen, Störungen, Wünsche), nutzen Sie **Allgemeine Anfrage / Störung**.

* **Auswirkung:** Nur ich, mein Team oder viele bzw. die ganze Abteilung betroffen.
* **Rückrufnummer:** optional, falls eine telefonische Klärung sinnvoll ist.
* **Ich kann nicht weiterarbeiten:** markiert das Ticket als dringend.

Bei „viele betroffen“ oder „Ich kann nicht weiterarbeiten“ setzt das Portal die Priorität **Hoch**. Bei echten Betriebsunterbrechungen rufen Sie zusätzlich den Service Desk an (Telefonnummer auf der Startseite).

# Tickets verfolgen

## Meine Tickets

Unter **Meine Tickets** sehen Sie alle Ihre Anfragen.

![Meine Tickets mit Filter, Suche und Status](../screenshots/07-meine-tickets.png)

* **Von mir / Für mich beantragt:** eigene Anfragen bzw. Gruppenanträge anderer, in denen Sie eingetragen sind.
* **Filter:** *Offen*, *Abgeschlossen*, *Alle*.
* **Suche:** nach Titel oder Ticketnummer (z. B. `SR-001234`).
* **Aktualisieren:** Symbol mit kreisförmigem Pfeil.
* Jede Zeile zeigt Titel, Ticketnummer, Antrag, letzte Aktualisierung und den **Status**. Ein **farbiger Punkt** vor dem Titel bedeutet: Es gibt Neues, das Sie noch nicht angesehen haben.

Hat der Service Desk ein Ticket **für Sie angelegt** (z. B. nach einem Anruf), erhalten Sie eine Benachrichtigung; im Ticket steht, wer es angelegt hat. Sie bearbeiten es wie Ihre eigenen Anfragen.

## Ticketdetails

![Ticket mit Nachrichten (links) und Übersicht (rechts)](../screenshots/28-ticket-nachrichten.png)

| Bereich | Inhalt |
|---|---|
| **Kopf** | Ticketnummer, Status, Priorität, gegebenenfalls der Hinweis *SLA überschritten*. Darunter der **Fortschritt** in vier Schritten (*Eingegangen → In Bearbeitung → Gelöst → Geschlossen*); wartet das Ticket auf Sie oder auf eine Freigabe, steht dort *Wartet auf Sie* bzw. *Wartet auf Freigabe*. |
| **Nachrichten** | Der Austausch mit dem Service Desk wie in einem Chat: nach Tagen getrennt, mit Name und Uhrzeit; Ihre eigenen Nachrichten stehen rechts. Statusänderungen erscheinen als schmale Zeile dazwischen. **Nur Nachrichten** blendet sie aus. Bei langen Verläufen zeigt **… ältere Einträge anzeigen** den Anfang. |
| **Angaben zur Anfrage** | Alle Formularangaben, unter den Nachrichten zum Aufklappen. |
| **Übersicht** (rechte Spalte) | Status, Priorität, wer angefragt hat, wer bearbeitet, der **Zieltermin** und, sobald genug Erfahrungswerte vorliegen, **Voraussichtlich erledigt**. |

::: tip
**Wie lange dauert das?** Der *Zieltermin* ergibt sich aus der Priorität. Sobald genügend vergleichbare Anfragen erledigt wurden, zeigt das Antragsformular zusätzlich einen **Erfahrungswert** und das offene Ticket **Voraussichtlich erledigt**. Beides ist eine Schätzung aus bisherigen Tickets, keine Zusage.
:::

## Statuswerte

![Lebenszyklus eines Tickets](img/ticket-lebenszyklus.svg)

| Status | Bedeutung | Was ist zu tun? |
|---|---|---|
| **Neu** | Eingegangen, noch nicht gesichtet. | Nichts. Sie können die Anfrage noch zurückziehen. |
| **In Bearbeitung** | Der Service Desk arbeitet daran. | Nichts. |
| **Rückfrage** | Der Service Desk braucht eine Angabe. | **Bitte antworten** (siehe *Rückfragen beantworten*). |
| **Wartet auf Freigabe** | Die Zustimmung der Abteilungsleitung steht aus. | Gegebenenfalls die Abteilungsleitung ansprechen. |
| **Gelöst** | Eine Lösung wurde bereitgestellt. | Nichts. Nach 7 Tagen wird das Ticket automatisch geschlossen. Hilft die Lösung nicht: **Nicht gelöst – erneut öffnen**. Gern bewerten. |
| **Geschlossen** | Abgeschlossen. | – |
| **Abgelehnt** | Die Anfrage wurde begründet abgelehnt. | Begründung in den Nachrichten lesen. |
| **Zurückgezogen** | Von Ihnen zurückgezogen. | – |

## Rückfragen beantworten

1. Öffnen Sie das Ticket: auf der Startseite über **Antworten** in der Karte „Rückfrage zu …“ oder über *Meine Tickets*.
2. Schreiben Sie Ihre Antwort unten im Bereich **Nachrichten** (bei einer Rückfrage ist das Feld farbig umrandet) und klicken Sie auf **Senden** oder drücken Sie `Strg`+`Enter`.
3. Das Ticket wechselt von selbst zurück auf *In Bearbeitung*.

Solange das Ticket nicht abgeschlossen ist, können Sie jederzeit weitere Nachrichten schreiben. Formularangaben lassen sich nach dem Absenden nicht mehr ändern; Korrekturen schreiben Sie als Nachricht.

## Erneut öffnen und zurückziehen

| Knopf | Wann sichtbar | Wirkung |
|---|---|---|
| **Nicht gelöst – erneut öffnen** | Status *Gelöst* | Das Ticket geht zurück in *In Bearbeitung*. Beschreiben Sie in einer Nachricht, was noch fehlt. |
| **Anfrage zurückziehen** | Status *Neu* | Nach Bestätigung wird das Ticket geschlossen und nicht weiter bearbeitet. |

::: info
Gelöste Tickets müssen Sie nicht bestätigen: Sie werden nach 7 Tagen automatisch geschlossen. Besteht das Problem weiter, öffnen Sie das Ticket vorher erneut.
:::

Führt der Service Desk zwei Ihrer Anfragen zusammen, erhalten Sie eine Nachricht mit der Nummer, unter der es weitergeht.

## Bewertung nach der Lösung

Ist Ihr Anliegen gelöst, fragt das Ticket: **Wie zufrieden sind Sie mit der Erledigung?** Ein bis fünf Sterne genügen, ein Kommentar ist freiwillig. Jedes Ticket kann einmal bewertet werden. Ausgewertet wird nur zusammengefasst, nicht je bearbeitender Person.

# Freigaben erteilen (für Abteilungsleitungen)

Nennen Mitarbeitende Ihre E-Mail-Adresse als Freigabe, erscheint in der Seitenleiste der Punkt **Freigaben** mit der Zahl offener Anfragen. Die Startseite und die Glocke weisen ebenfalls darauf hin.

## Freischaltung als Abteilungsleitung

Freigaben sehen und entscheiden Sie erst, wenn UHD oder Administration Sie als Abteilungsleitung freigeschaltet haben. So kann sich niemand als Vorgesetzte oder Vorgesetzter ausgeben.

1. Öffnen Sie **Freigaben** (oder Kontomenü → *Freigaben & Vertretung*).
2. Klicken Sie auf **Freischaltung beantragen**, geben Sie die Abteilung an, die Sie leiten, und bei Bedarf einen Hinweis für die Prüfung.
3. Bis zur Freischaltung zeigt die Seite nur, wie viele Freigaben auf Sie warten. Nach der Freischaltung erhalten Sie eine Benachrichtigung, und auf der Seite erscheint ein grüner Hinweis.

Voraussetzung ist ein Portal-Konto mit genau der E-Mail-Adresse, die im Antrag angegeben wurde. Sonst holt der Service Desk die Freigabe auf anderem Weg ein.

## Über Freigaben entscheiden

1. Öffnen Sie **Freigaben** und bei Bedarf **Angaben anzeigen**.
2. Klicken Sie auf **Genehmigen** (Kommentar optional) oder **Ablehnen** (Begründung Pflicht).
3. Genehmigte Anfragen gehen an den Service Desk, abgelehnte werden geschlossen. Die antragstellende Person sieht Ihre Entscheidung und Ihren Kommentar im Ticket.

**Erinnerung:** Bleibt eine Freigabe liegen, erinnert Sie das Portal nach zwei Tagen. Nach fünf Tagen erfährt es der Service Desk und fasst nach.

## Vertretung bei Abwesenheit

Die Vertretung muss ebenfalls als Abteilungsleitung freigeschaltet sein. Unter **Freigaben** tragen Sie unter *Vertretung bei Abwesenheit* die dienstliche E-Mail-Adresse Ihrer Vertretung und bei Bedarf einen Zeitraum ein.

* In dieser Zeit sieht die Vertretung Ihre offenen und neuen Freigaben (gekennzeichnet „in Vertretung für …“) und kann entscheiden. Sie selbst können weiterhin entscheiden.
* Nach dem Ende-Datum endet die Vertretung von selbst; **Vertretung beenden** beendet sie sofort.
* Im Ticket steht bei der Entscheidung „in Vertretung für …“.

# Buchungen

Fahrzeuge, Räume und Termine buchen Sie direkt im Kalender, ohne Ticket. Die drei Bereiche stehen im *Katalog* unter *Buchungen*, wenn die Administration sie für Sie eingeschaltet hat. Änderungen an Ihren Buchungen meldet die Glocke.

Wie viele offene Buchungen Sie gleichzeitig haben dürfen, legt die Administration fest. Die Vorgabe sind drei Fahrzeugbuchungen, drei Raumbuchungen und zwei Termine. Ist die Höchstzahl erreicht, weist das Portal beim Buchen darauf hin; schließen oder stornieren Sie dann zuerst eine Buchung.

**In den Kalender übernehmen:** Öffnen Sie eine kommende Buchung unter *Meine Buchungen* bzw. *Meine Termine* und klicken Sie auf **In den Kalender**. Sie erhalten eine Kalenderdatei, die Outlook mit einem Doppelklick öffnet. Ändern oder stornieren Sie später, ändert sich der Eintrag im Kalender nicht von selbst.

## Fahrzeugbuchung

1. Unter **Buchen** wählen Sie Abholung, Rückgabe und bei Bedarf Personenzahl oder Fahrzeugart. Verfügbare Fahrzeuge stehen oben; bei den anderen steht, ab wann sie frei sind.
2. Klicken Sie auf **Buchen** und tragen Sie Ziel, Zweck und Personenzahl ein. Unterlagen brauchen Sie nicht hochzuladen.
3. Die KFZ-Stelle gibt die Buchung frei oder lehnt sie mit Begründung ab. Bis dahin ist das Fahrzeug für Sie vorgemerkt.
4. Holen Sie den Schlüssel bei der KFZ-Stelle ab und bringen Sie Ihren Führerschein mit.

![Fahrzeugbuchung: Zeitraum wählen, verfügbare Fahrzeuge stehen oben](../screenshots/37-fahrzeug-buchen.png)

Unter **Meine Buchungen** sehen Sie den Stand und stornieren, solange das Fahrzeug nicht ausgegeben ist. Wer ein Fahrzeug sonst gebucht hat, sehen Sie nicht.

## Raumbuchung

* **Belegung** zeigt alle Räume als Tages- oder Wochenplan. Ein Klick in eine freie Zeit öffnet die Buchung; Räume lassen sich nach Plätzen und Ausstattung filtern.
* Die meisten Räume sind sofort gebucht. Manche muss die zuständige Person bestätigen; bis dahin ist die Zeit für Sie vorgemerkt.
* Unter **Meine Buchungen** ändern oder stornieren Sie Ihre Buchungen. Der Beginn lässt sich nicht in die Vergangenheit verlegen; Raum, Ende und Angaben einer laufenden Buchung können Sie weiter ändern.
* Bei fremden Buchungen steht nur *Belegt*. Den Anlass sehen nur Sie und die Personen, die den Raum verwalten.

![Raumbuchung: Belegung aller Räume als Tagesplan](../screenshots/35-raeume.png)

## Terminbuchung beim UHD

1. Unter **Termin buchen** klicken Sie eine freie Zeit an. Umrandete Zeiten sind frei, graue sind nicht buchbar.
2. Geben Sie kurz an, worum es geht, und klicken Sie auf **Buchen**. Der Termin steht sofort fest; Ort und Dauer stehen oben auf der Seite.

![Terminbuchung: freie Zeiten beim UHD](../screenshots/38-termin-buchen.png)

Unter **Meine Termine** sehen Sie Ihre Termine und stornieren sie bei Bedarf. Muss der UHD absagen, meldet es die Glocke.

# Links, Statistik, Neuigkeiten und Feedback

## Links

Unter **Links** stehen Seiten und Anwendungen, die Sie im Alltag brauchen, nach Kategorien sortiert. Ein Klick öffnet den Link in einem neuen Tab. Die Liste pflegt die IT. Fehlt ein Link, melden Sie es über **Feedback**.

![Links: wichtige Adressen nach Kategorien](../screenshots/33-links.png)

## Statistik

Unter **Statistik** sehen alle Mitarbeitenden **allgemeine Service-Kennzahlen**. Oben wählen Sie den Zeitraum (7 Tage, 30 Tage, 90 Tage, 12 Monate).

![Statistik für Mitarbeitende](../screenshots/25-statistik-mitarbeitende.png)

| Kennzahl oder Grafik | Bedeutung |
|---|---|
| Gelöst | Anzahl gelöster Tickets im Zeitraum |
| SLA-Erfüllung | Anteil der Tickets, die innerhalb der vereinbarten Lösungszeit gelöst wurden, mit dem Hinweis *im Ziel* (ab 90 %), *knapp unter Ziel* oder *unter Ziel* |
| Ø Lösungszeit | Vom Absenden bis zur Lösung; Nächte und Wochenenden zählen mit |
| Erste Antwort (Median) | Die Hälfte der Anfragen wurde schneller beantwortet, die andere langsamer |
| Offene Tickets | Wie viele Tickets gerade noch nicht gelöst sind |
| Gelöste Tickets pro Woche | Säulendiagramm der letzten 12 Wochen |
| Ø Lösungszeit nach Kategorie | Wie lange z. B. Hardware- oder Berechtigungsanfragen im Mittel dauern |
| Meine Anfragen nach Status | Ihre eigenen Tickets als Ring mit der Summe in der Mitte, daneben Anzahl und Anteil je Status |

Unter jeder Kennzahl steht in einem Satz, was sie bedeutet; über vielen Grafiken steht die wichtigste Aussage. Die Säule der laufenden Woche ist heller, weil die Woche noch nicht zu Ende ist.

**Bedienung:** Fahren Sie mit der Maus über eine Säule oder einen Balken, um den genauen Wert zu sehen. Das Symbol **Tabelle** oben rechts in jeder Karte zeigt die Werte der Grafik als Tabelle (auch für Bildschirmleser geeignet).

::: info
Alle Werte sind zusammengefasst. Es gibt keine Auswertungen über einzelne Personen; Kategorien mit weniger als drei Tickets werden nicht angezeigt.
:::

## Neuigkeiten

**Neuigkeiten** unten in der Seitenleiste (am Handy im Kontomenü) zeigt, was sich im Portal zuletzt geändert hat, das Neueste oben. Ein roter Punkt zeigt Neues seit dem letzten Öffnen. Ältere Einträge blendet das Portal nach einiger Zeit aus. Das Fenster schließen Sie mit **✕** oben rechts, mit `Esc` oder per Klick daneben.

## Feedback zum Portal

**Feedback** unten in der Seitenleiste (am Handy im Kontomenü) öffnet ein kleines Fenster: Wählen Sie *Gut*, *Geht so* oder *Hat gestört* und beschreiben Sie kurz, was Ihnen auffällt, etwa einen Antrag, den Sie nicht gefunden haben. Die aktuelle Seite wird mitgeschickt. Mit *Ohne meinen Namen senden* bleibt die Rückmeldung anonym; Rückfragen sind dann nicht möglich.

Das Feedback geht an die Administration des Portals. Für Anliegen an den Service Desk stellen Sie weiterhin eine Anfrage.

# Häufige Fragen (FAQ)

**Ich sehe den Menüpunkt „Support“ oder „Admin“ nicht.**
Diese Bereiche sind nur für Konten mit der Rolle UHD bzw. Administration sichtbar. Die Rollen vergibt die Administration.

**Ein Menüpunkt fehlt links, z. B. „Links“ oder „Meine Tickets“.**
Die Administration kann Menüpunkte ausblenden. Sie finden die Seite dann im Kontomenü oben rechts.

**Ich bin Abteilungsleitung, kann aber nicht genehmigen.**
Beantragen Sie unter *Freigaben* die Freischaltung als Abteilungsleitung. Sobald UHD oder Administration sie geprüft haben, erhalten Sie eine Benachrichtigung und können entscheiden.

**Das Portal zeigt „Portal vorübergehend gesperrt“.**
Die IT hat den Zugang für eine Wartung oder für einen Pilotbetrieb mit ausgewählten Personen gesperrt. Der Hinweistext nennt den Grund und meist das voraussichtliche Ende. Dringendes bitte telefonisch an den Service Desk.

**Was passiert, wenn ich einen halb ausgefüllten Antrag verlasse?**
Das Portal fragt nach, bevor Ihre Eingaben verloren gehen. Mit **Weiter ausfüllen** bleiben Sie im Antrag. Einen Entwurf speichert das Portal nicht.

**Ich habe mich vertippt. Kann ich das Ticket ändern?**
Formularangaben können nach dem Absenden nicht geändert werden. Schreiben Sie Korrekturen als Nachricht im Ticket.

**Kann ich Dateien anhängen?**
Aus Sicherheitsgründen ist kein Datei-Upload an Tickets vorgesehen. Beschreiben Sie Fehler bitte als Text; der Service Desk meldet sich bei Bedarf.

**Wie lange dauert die Bearbeitung?**
Die Frist hängt von der Priorität ab. Im Ticket steht sie in der Übersicht unter *Zieltermin*; liegen genug Erfahrungswerte vor, steht dort zusätzlich *Voraussichtlich erledigt*.

**Ich kann nicht buchen: „Sie haben schon … offene Buchungen“.**
Die Höchstzahl offener Buchungen je Person ist erreicht. Schließen oder stornieren Sie zuerst eine Buchung unter *Meine Buchungen* bzw. *Meine Termine*.

**Die Anmeldung schlägt fehl.**
Prüfen Sie Personalnummer bzw. Benutzernamen und Passwort. Nach mehreren Fehlversuchen warten Sie etwa 15 Minuten. Hilft das nicht, wenden Sie sich telefonisch an den Service Desk.

**Welche Daten werden über mich gespeichert?**
Name, Personalnummer bzw. Benutzername, E-Mail-Adresse sowie Ihre Tickets und Buchungen, ausschließlich für deren Bearbeitung. Einzelheiten stehen in der Datenschutzerklärung (Link unten auf der Startseite). Abgeschlossene Tickets werden nach Ablauf der Aufbewahrungsfrist anonymisiert.

# Kontakt

| Kanal | Erreichbarkeit |
|---|---|
| IT-Service-Portal | rund um die Uhr |
| Service Desk (Telefon) | Servicezeiten und Nummer auf der Startseite |
| Notfälle außerhalb der Servicezeiten | gemäß Aushang oder Intranet |
