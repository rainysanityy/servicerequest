/**
 * Neuigkeiten für die Startseite (Knopf „Neuigkeiten“): kurze, verständliche Änderungen für die
 * jeweilige Rolle. Neueste zuerst. Technische Details stehen in CHANGELOG.md im Repository.
 * Neuer Eintrag: oben einfügen, Datum im Format JJJJ-MM-TT.
 */
export type Audience = 'all' | 'support' | 'admin';
export interface ChangeEntry { date: string; items: { text: string; for?: Audience }[] }

export const CHANGELOG: ChangeEntry[] = [
  {
    date: '2026-12-07',
    items: [
      { text: 'Die Startseite zeigt die Servicezeiten des Service Desks je Wochentag und ob er gerade erreichbar ist.' },
      { text: 'Servicezeiten je Wochentag – auch mit mehreren Zeitfenstern, z. B. Mittagspause – unter Administration → SLA & Servicezeiten; sie gelten auch für die SLA-Fristen.', for: 'admin' },
      { text: 'Anmeldung nur noch mit der Personalnummer; die Anmeldeseite ist nur auf Deutsch.' },
      { text: 'Startseite aufgeräumt: Ihre offenen Tickets stehen jetzt in voller Breite.' },
      { text: 'Konten, die 90 Tage nicht im Portal angemeldet waren, werden gesperrt und nach 180 Tagen gelöscht. Ihre Tickets bleiben erhalten.' },
      { text: 'Die Schaltfläche „Zugang“ heißt jetzt „Passwort & 2FA“.', for: 'support' },
      { text: 'Konten lassen sich nach Rolle und Status filtern.', for: 'support' },
      { text: 'Neuer Bereich Administration → Sicherheit: Sicherheits-Audit von Portal und Server, druckbar als Nachweis.', for: 'admin' },
      { text: 'Benutzerverwaltung: letzte Anmeldung, „2FA erzwingen“ für jedes Konto, Sperrgrund sowie geplante Sperre und Löschung.', for: 'admin' },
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

export const LATEST_CHANGE = CHANGELOG[0]?.date ?? '';
