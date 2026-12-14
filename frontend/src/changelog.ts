/**
 * Neuigkeiten für die Startseite (Knopf „Neuigkeiten“): kurze, verständliche Änderungen für die
 * jeweilige Rolle. Neueste zuerst. Technische Details stehen in CHANGELOG.md im Repository.
 * Neuer Eintrag: oben einfügen, Datum im Format JJJJ-MM-TT.
 */
export type Audience = 'all' | 'support' | 'admin';
export interface ChangeEntry { date: string; items: { text: string; for?: Audience }[] }

export const CHANGELOG: ChangeEntry[] = [
  {
    date: '2026-12-14',
    items: [
      { text: 'Konten lassen sich jetzt auch unter „Konten“ löschen (Knopf „Löschen“, nur Administration) – nicht mehr nur unter Administration → Benutzer & Rollen.', for: 'admin' },
    ],
  },
  {
    date: '2026-12-13',
    items: [
      { text: 'Neu unter Administration → Dokumente: alle Handbücher und Konzepte als PDF zum Lesen und Herunterladen – immer in der aktuell installierten Fassung.', for: 'admin' },
    ],
  },
  {
    date: '2026-12-12',
    items: [
      { text: 'Den Hilfe-Assistenten öffnen Sie über den runden Knopf unten rechts – oder über das Suchfeld oben bzw. Strg+K.' },
      { text: 'Der Katalog ist übersichtlicher: jeder Antrag als eigene Kachel mit Beschreibung, „Freigabe nötig“ steht direkt dabei.' },
      { text: 'DSGVO-Auskunft: Unter Benutzer & Rollen exportiert das Download-Symbol alle Daten zu einer Person als Datei – lesbar (HTML) oder als JSON.', for: 'admin' },
      { text: 'Die Glocke zeigt jetzt mit Symbol und Farbe, was passiert ist – gelöst, abgelehnt, abgeschlossen oder eine Rückfrage. Tipp: Unten in der Glocke Desktop-Hinweise einschalten.' },
      { text: 'Die Anmeldeseite hat das neue Aussehen – mit kurzer Erklärung des Portals und Symbolen in den Feldern.' },
      { text: 'Support-Übersicht aufgeräumt: Die Kennzahlen oben sind jetzt die Schnellfilter, seltene Filter stehen eingeklappt darunter.', for: 'support' },
      { text: 'Statistik im neuen Look: Abschnitte und Diagramme mit Symbolen, Ampelfarben bei Zielwerten.', for: 'support' },
      { text: 'Startseite und Katalog sind kompakter – alles Wichtige ohne langes Scrollen. Der Stil „Nothing“ ist entfallen.' },
      { text: 'Nachrichten im Ticket sind jetzt ein übersichtlicher Chat: nach Tagen getrennt, Ihre Nachrichten rechts, Statusänderungen dezent dazwischen. Strg+Enter sendet.' },
      { text: 'Auf der Startseite sehen Sie oben, was auf Sie wartet – mit einem Knopf direkt zum Antworten oder Entscheiden – und darunter häufig gebrauchte Anträge.' },
      { text: 'Neue, klarere Symbole im ganzen Portal. Das Aussehen „Material 3“ gibt es nicht mehr; das neue Aussehen heißt „Standard“.' },
      { text: 'Im Ticket wählen Sie über dem Eingabefeld „Antwort“ oder „Interne Notiz“ – interne Notizen sind gelb umrandet.', for: 'support' },
      { text: 'Administration aufgeräumt: Bereiche links gruppiert, Zugang & Wartung und Mitteilungen auf eigenen Seiten, Erklärtexte unter „Mehr dazu“. Die GitHub-Update-Prüfung ist entfallen.', for: 'admin' },
    ],
  },
  {
    date: '2026-12-11',
    items: [
      { text: 'Neues Aussehen „Prism“: ruhiger, klarer, mit Beschriftung in der Seitenleiste – hell und dunkel, auch auf der Anmeldeseite. Das bisherige Aussehen finden Sie im Benutzermenü unter Stil → „Material 3“.' },
      { text: 'Oben neu: „Suchen oder Problem beschreiben“ – öffnet den Hilfe-Assistenten. Tipp: Strg+K funktioniert auf jeder Seite.' },
      { text: 'Ihre Tickets zeigen jetzt einen Fortschrittsbalken: Eingegangen, In Bearbeitung, Gelöst, Geschlossen.' },
    ],
  },
  {
    date: '2026-12-09',
    items: [
      { text: 'Datenschutzerklärung: beim ersten Login einmal bestätigen; jederzeit unten auf der Startseite und auf der Anmeldeseite abrufbar.' },
      { text: 'Datenschutzerklärung unter Übersicht pflegen – bei inhaltlichen Änderungen als neue Version veröffentlichen, dann bestätigen alle erneut.', for: 'admin' },
      { text: 'Stil „Nothing“ jetzt auch für Statistiken: Diagramme aus Punkten. Der bisherige Standard-Stil heißt jetzt „Material 3“.' },
      { text: 'Konten: Liste aller aktuellen Abteilungsleitungen mit Suche – dort die Rolle entziehen oder alte Einträge löschen.', for: 'support' },
      { text: 'Neuer Stil „Nothing“ im Benutzermenü: schwarz-weiß mit rotem Akzent und Punktmatrix-Schrift, hell oder dunkel.' },
      { text: 'Neu unten in der Seitenleiste: „Feedback“ – sagen Sie uns, was gut läuft und was stört (auf Wunsch ohne Namen).' },
      { text: 'Fenster lassen sich oben rechts mit ✕ schließen; „Neuigkeiten“ auch per Klick daneben.' },
      { text: 'Tickets für andere Personen anlegen (z. B. nach einem Anruf): im Antrag „Für eine andere Person“ wählen. Im Ticket sehen Sie jetzt, ob die Freigabeperson als Abteilungsleitung freigeschaltet ist.', for: 'support' },
      { text: 'Pilotbetrieb: Zugang sperren und nur die Pilotgruppe zulassen; Feedback auswerten unter Pilot & Feedback.', for: 'admin' },
      { text: 'Die Glocke meldet mehr: Freischaltung als Abteilungsleitung, Vertretungen, wieder geöffnete, zusammengeführte und automatisch abgeschlossene Tickets.' },
      { text: 'Neue dringende Tickets, entschiedene Freigaben und Anträge auf Freischaltung als Abteilungsleitung erscheinen in der Glocke.', for: 'support' },
    ],
  },
  {
    date: '2026-12-08',
    items: [
      { text: '„Neuigkeiten“ öffnet sich jetzt oben beim neuesten Eintrag.' },
      { text: 'Unter Übersicht → Neuigkeiten einstellen, wie lange Einträge sichtbar bleiben. Abteilungsleitungen freischalten – auch sich selbst.', for: 'admin' },
      { text: 'Gelöste Tickets müssen Sie nicht mehr bestätigen – sie werden nach 7 Tagen automatisch geschlossen. Erneut öffnen geht bis dahin weiter.' },
      { text: 'Vorgesetzte: Freigaben entscheiden Sie nach einmaliger Freischaltung als Abteilungsleitung (unter „Freigaben“ beantragen).' },
      { text: 'Abteilungsleitungen freischalten, ablehnen oder entziehen unter Konten → Abteilungsleitung – Freischaltungen.', for: 'support' },
      { text: 'Omarchy gibt es jetzt auch hell: Hell, Dunkel und System im Benutzermenü wirken auf alle sechs Omarchy-Themen.' },
      { text: 'Grafana: ausführliches Dashboard „Servicerequest – Auswertung“ mit allen Kennzahlen, Freigaben, Zufriedenheit und anonymisierter Ticketliste. Zugang nur für UHD und Administration.', for: 'support' },
      { text: 'Kennzahlen jetzt auch in Grafana: „In Grafana öffnen“ auf der Statistikseite, Anmeldung mit dem Portal-Konto, nur anonymisierte Daten.', for: 'support' },
      { text: 'Die Anmeldeseite erscheint im selben Stil wie das Portal – mit „Omarchy“ also auch dunkel und eckig.' },
      { text: 'Neuer Stil „Omarchy“ im Benutzermenü: dunkel, eckig, Schreibmaschinenschrift – mit sechs Farbthemen. „Standard“ bringt das gewohnte Aussehen zurück.' },
      { text: 'Übernahme und Statuswechsel zählen als erste Reaktion – die Reaktionsfrist ist damit erfüllt.', for: 'support' },
      { text: 'Go-live-Checkliste unter Administration → Go-live.', for: 'admin' },
      { text: 'Statistik als anonymisierter XML-Export (ohne Namen und Texte), z. B. zur weiteren Auswertung.', for: 'support' },
      { text: 'Antwortvorlagen: Eine andere Auswahl ersetzt die vorige Vorlage, statt sie anzuhängen.', for: 'support' },
      { text: 'Nach der Lösung können Sie Ihr Ticket mit 1–5 Sternen bewerten.' },
      { text: 'Vorgesetzte: Vertretung bei Abwesenheit für Freigaben eintragen; offene Freigaben werden nach zwei Tagen erinnert.' },
      { text: 'Wiedervorlage für Tickets, Sammelaktionen in der Queue und Antwortvorlagen mit Platzhaltern.', for: 'support' },
      { text: 'Wartung planen: Ankündigung, automatische Sperre und Freigabe des Zugangs.', for: 'admin' },
    ],
  },
  {
    date: '2026-12-07',
    items: [
      { text: 'Anträge sind kürzer: Das Feld „Kurzbeschreibung“ entfällt, den Tickettitel bildet das Portal automatisch.' },
      { text: 'Der Hilfe-Assistent zeigt bei Ihren Anfragen, was gerade passiert und ob Sie etwas tun müssen.' },
      { text: 'Kategorien und Katalogeinträge lassen sich endgültig löschen, sofern keine Tickets mehr darauf verweisen.', for: 'admin' },
      { text: 'Neu: der Hilfe-Assistent (Roboter-Symbol unten rechts) – automatische Antworten, kein Chat mit dem Service Desk. Anliegen in eigenen Worten beschreiben, passende Anleitung oder den richtigen Antrag finden, Ticketstatus abfragen.' },
      { text: 'Beim Antrag sehen Sie, ob Sie zum selben Thema schon eine offene Anfrage haben.' },
      { text: 'Mögliche Duplikate im Ticket und Zusammenführen mit einem Klick.', for: 'support' },
      { text: 'Standardlösungen als Selbsthilfe-Artikel freigeben und Suchbegriffe pflegen (Lösungen & Selbsthilfe, Katalog).', for: 'admin' },
      { text: 'Zugang für Mitarbeitende mit einem Klick sperren und freigeben (z. B. Wartung oder vor dem Go-live) – unter Administration → Übersicht.', for: 'admin' },
      { text: 'Im Antrag und im offenen Ticket sehen Sie, wie lange vergleichbare Anfragen meist dauern.' },
      { text: 'Prognosen unter Statistik: erwartetes Aufkommen, Spitzenzeiten und gefährdete Fristen; in der Queue der Hinweis „Frist gefährdet“.', for: 'support' },
      { text: 'Wichtige Hinweise des Service Desks (z. B. Wartungsarbeiten) erscheinen als Banner oben auf jeder Seite.' },
      { text: 'Die Startseite zeigt Feiertage und Schließtage des Service Desks.' },
      { text: 'SLA-Ampel in der Queue: Restzeit bis zur Reaktion bzw. Lösung, gelb ab 50 %, rot ab 80 % oder überfällig.', for: 'support' },
      { text: 'Hinweisbanner und Update-Hinweis mit Änderungsliste unter Administration → Übersicht.', for: 'admin' },
      { text: 'Feiertage und eigene Schließtage unter SLA & Servicezeiten – SLA-Fristen pausieren an diesen Tagen.', for: 'admin' },
      { text: 'Katalogeinträge duplizieren und als Vorschau aus Sicht der Mitarbeitenden ansehen.', for: 'admin' },
      { text: 'Die Startseite zeigt die Servicezeiten des Service Desks je Wochentag und ob er gerade erreichbar ist.' },
      { text: 'Servicezeiten je Wochentag – auch mit mehreren Zeitfenstern, z. B. Mittagspause – unter Administration → SLA & Servicezeiten; sie gelten auch für die SLA-Fristen.', for: 'admin' },
      { text: 'Anmeldung nur noch mit der Personalnummer; die Anmeldeseite ist nur auf Deutsch.' },
      { text: 'Startseite aufgeräumt: Ihre offenen Tickets stehen jetzt in voller Breite.' },
      { text: 'Konten, die 90 Tage nicht im Portal angemeldet waren, werden gesperrt und nach 180 Tagen gelöscht. Ihre Tickets bleiben erhalten.' },
      { text: 'Die Schaltfläche „Zugang“ heißt jetzt „Passwort & 2FA“.', for: 'support' },
      { text: 'Konten lassen sich nach Rolle und Status filtern.', for: 'support' },
      { text: 'Neuer Bereich Administration → Sicherheit: Sicherheits-Audit von Portal und Server, druckbar als Nachweis.', for: 'admin' },
      { text: 'Benutzerverwaltung: letzte Anmeldung, „2FA erzwingen“ für UHD- und Admin-Konten, Sperrgrund sowie geplante Sperre und Löschung.', for: 'admin' },
    ],
  },
  {
    date: '2026-12-04',
    items: [
      { text: 'Ihre Personalnummer ist Ihr Anmeldename und wird in Formularen vorbelegt.' },
      { text: 'Benachrichtigungen lassen sich einzeln oder alle auf einmal löschen.' },
      { text: 'Zwei-Faktor-Anmeldung mit KeePass (Dienstrechner) oder Aegis (Diensthandy).' },
      { text: 'Warnung, wenn UHD- oder Admin-Konten keinen zweiten Faktor haben; „2FA anfordern“.', for: 'admin' },
      { text: 'Formular-Editor mit Live-Vorschau und Feldbausteinen.', for: 'admin' },
    ],
  },
  {
    date: '2026-11-30',
    items: [
      { text: 'Benachrichtigungen im Portal: Die Glocke oben zeigt Rückfragen, Statuswechsel und Freigaben.' },
      { text: 'Freigabe durch Vorgesetzte direkt im Portal (Menü „Freigaben“).' },
      { text: 'Gruppenanträge: eine Anfrage für mehrere Personen oder eine ganze Abteilung.' },
      { text: 'Bei der Registrierung wird die dienstliche E-Mail-Adresse sofort geprüft.' },
      { text: 'Passwort und Zwei-Faktor-App können im Menü „Konten“ zurückgesetzt werden.', for: 'support' },
    ],
  },
];

/** Stand eines Eintrags: Datum + Anzahl Punkte – so gilt auch ein am selben Tag ergänzter Eintrag als neu. */
export const stampOf = (e: ChangeEntry) => `${e.date}.${String(e.items.length).padStart(2, '0')}`;
export const LATEST_CHANGE = CHANGELOG[0] ? stampOf(CHANGELOG[0]) : '';
