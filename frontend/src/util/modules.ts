import type { AreaId, ModuleId, NavId } from '../api/types';

interface Area {
  id: ModuleId; title: string; icon: string; to: string; tone: string; /** Symbolfarbe im Design Apple */ hue: string;
  /** Kachel im Katalog; keywords nur für die Suche */
  desc: string; keywords: string;
  /** Verwalterrolle, zusätzlich zur Rolle im Portal vergeben unter Benutzer & Rollen; grant/revoke stehen in der Rückfrage */
  role: { name: string; text: string; grant?: string; revoke?: string };
  /** Weitere Einstellungen im Bereich selbst (Admin → Bereiche je Rolle) */
  settings?: { to: string; label: string };
}

/** Buchungsbereiche: Seitenleiste, Katalog, Admin → Bereiche je Rolle und Benutzer & Rollen lesen alle diese Liste. */
export const AREAS: Area[] = [
  {
    id: 'fleet', title: 'Fahrzeugbuchung', icon: 'car', to: '/fahrzeuge', tone: 'tone-primary', hue: 'red',
    desc: 'Dienstfahrzeug für eine Fahrt suchen und anfragen.',
    keywords: 'kfz auto wagen dienstwagen dienstfahrzeug fuhrpark fahrauftrag fahrt dienstreise fahrzeug buchen reservieren',
    role: { name: 'Fahrzeugverwalter', text: 'Gibt Anfragen frei, gibt Fahrzeuge aus und nimmt sie zurück, führt Bestand, Schäden und Sperren.' },
  },
  {
    id: 'rooms', title: 'Raumbuchung', icon: 'door', to: '/raeume', tone: 'tone-tertiary', hue: 'brown',
    desc: 'Belegung ansehen und einen Raum für eine Besprechung buchen.',
    keywords: 'raum räume besprechungsraum besprechung meeting konferenz sitzung schulung buchen reservieren',
    role: {
      name: 'Raumverwalter', text: 'Bestätigt, ändert und storniert Buchungen der zugewiesenen Räume und pflegt deren Angaben.',
      grant: 'Welche Räume das sind, legen Sie unter Raumbuchung → Räume verwalten fest.', revoke: 'Alle Zuweisungen zu Räumen werden dabei aufgehoben.',
    },
    settings: { to: '/raeume/verwalten', label: 'Räume zuweisen' },
  },
  {
    id: 'appointments', title: 'Terminbuchung', icon: 'calendar', to: '/termine', tone: 'tone-secondary', hue: 'pink',
    desc: 'Einen Termin vor Ort beim User-Help-Desk buchen.',
    keywords: 'termin uhd help desk helpdesk support vor ort sprechstunde abholen abgeben vorbeikommen buchen reservieren',
    role: { name: 'Terminverwalter', text: 'Sieht alle Termine beim UHD, sagt Termine ab und sperrt Zeiten. Tickets und Konten gehören nicht dazu.' },
    settings: { to: '/termine/einstellungen', label: 'Termine einstellen' },
  },
];

/** Kategorie der Buchungsbereiche im Katalog (/katalog/buchungen) */
export const BOOKINGS = { id: 'buchungen', name: 'Buchungen', description: 'Direkt im Kalender buchen, ohne Ticket.', icon: 'calendar_stats' };

/** Punkte der Seitenleiste, von oben nach unten: Seitenleiste, Kontomenü und Admin → Bereiche je Rolle lesen alle diese Liste. */
export const NAV: { id: NavId; title: string; icon: string; to?: string; /** untere Leiste am Handy im Design Apple */ short?: string; /** nur UHD und Administration */ staff?: boolean; /** Weg zur Seite ohne Menüpunkt */ way: string }[] = [
  { id: 'start', title: 'Start', icon: 'home', to: '/', way: 'Klick auf „IT-Service-Portal“ oben links und Kontomenü' },
  { id: 'catalog', title: 'Katalog', icon: 'category', to: '/katalog', way: 'Plus-Knopf „Neue Anfrage“ und Kontomenü' },
  { id: 'tickets', title: 'Meine Tickets', short: 'Tickets', icon: 'ticket', to: '/tickets', way: 'Startseite und Kontomenü' },
  { id: 'approvals', title: 'Freigaben', icon: 'approvals', to: '/freigaben', way: 'Startseite, Glocke und Kontomenü' },
  ...AREAS.map((a) => ({ id: a.id, title: a.title, icon: a.icon, to: a.to, way: 'Katalog, Kategorie „Buchungen“' })),
  { id: 'links', title: 'Links', icon: 'bookmark', to: '/links', way: 'Kontomenü' },
  { id: 'stats', title: 'Statistik', icon: 'chart', to: '/statistik', way: 'Kontomenü' },
  { id: 'support', title: 'Support', icon: 'support', to: '/support', staff: true, way: 'Kontomenü' },
  { id: 'accounts', title: 'Konten', icon: 'group', to: '/konten', staff: true, way: 'Kontomenü' },
  { id: 'news', title: 'Neuigkeiten', icon: 'history', way: 'Kontomenü' },
];

/** Alle schaltbaren Bereiche in der Reihenfolge von Admin → Bereiche je Rolle */
export const SWITCHABLE: { id: AreaId; title: string; icon: string; tone: string; /** Symbolfarbe im Design Apple */ hue: string; desc: string; /** Buchungsbereich */ booking?: Area }[] = [
  ...AREAS.map((a) => ({ id: a.id, title: a.title, icon: a.icon, tone: a.tone, hue: a.hue, desc: a.desc, booking: a })),
  { id: 'links', title: 'Links', icon: 'bookmark', tone: 'tone-primary', hue: 'blue', desc: 'Seite mit wichtigen Adressen und Anwendungen.' },
  { id: 'stats', title: 'Statistik', icon: 'chart', tone: 'tone-tertiary', hue: 'indigo', desc: 'Kennzahlen, Prognosen und XML-Export. Grafana hat eigene Zugriffsrechte.' },
  { id: 'assistant', title: 'Hilfe-Assistent', icon: 'assistant', tone: 'tone-secondary', hue: 'teal', desc: 'Suchfeld in der Kopfzeile und runder Knopf mit Anleitungen und Vorschlägen.' },
  { id: 'feedback', title: 'Feedback zum Portal', icon: 'chat', tone: 'tone-primary', hue: 'green', desc: 'Knopf „Feedback“. Eingegangene Rückmeldungen bleiben unter Pilot & Feedback.' },
  { id: 'design', title: 'Design wählen', icon: 'palette', tone: 'tone-tertiary', hue: 'purple', desc: 'Auswahl „Standard“ oder „Apple“ im Kontomenü. Ausgeschaltet gilt Standard.' },
];
