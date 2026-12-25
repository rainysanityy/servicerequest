import type { AreaId, ModuleId } from '../api/types';

interface Area {
  id: ModuleId; title: string; icon: string; to: string; tone: string;
  /** Kachel im Katalog; keywords nur für die Suche */
  desc: string; keywords: string;
  /** Zusatzrolle unter Benutzer & Rollen, falls der Bereich eine hat */
  role?: { name: string; text: string };
  /** Sonst: wer verwaltet und wo das festgelegt wird (Admin → Bereiche je Rolle) */
  managed?: { text: string; to: string; label: string };
}

/** Buchungsbereiche: Seitenleiste, Katalog, Admin → Bereiche je Rolle und Benutzer & Rollen lesen alle diese Liste. */
export const AREAS: Area[] = [
  {
    id: 'fleet', title: 'Fahrzeugbuchung', icon: 'car', to: '/fahrzeuge', tone: 'tone-primary',
    desc: 'Dienstfahrzeug für eine Fahrt anfragen und den Fahrauftrag hochladen.',
    keywords: 'kfz auto wagen dienstwagen dienstfahrzeug fuhrpark fahrauftrag fahrt dienstreise fahrzeug buchen reservieren',
    role: { name: 'Fahrzeugverwaltung', text: 'Verwaltet die Fahrzeugbuchung: Anfragen freigeben, Fahrzeuge ausgeben und zurücknehmen, Bestand, Schäden und Sperren.' },
  },
  {
    id: 'rooms', title: 'Raumbuchung', icon: 'door', to: '/raeume', tone: 'tone-tertiary',
    desc: 'Belegung ansehen und einen Raum für eine Besprechung buchen.',
    keywords: 'raum räume besprechungsraum besprechung meeting konferenz sitzung schulung buchen reservieren',
    managed: { text: 'Wer einen Raum verwaltet, legen Sie bei jedem Raum einzeln fest.', to: '/raeume/verwalten', label: 'Räume verwalten' },
  },
  {
    id: 'appointments', title: 'Terminbuchung', icon: 'calendar', to: '/termine', tone: 'tone-secondary',
    desc: 'Einen Termin vor Ort beim User-Help-Desk buchen.',
    keywords: 'termin uhd help desk helpdesk support vor ort sprechstunde abholen abgeben vorbeikommen buchen reservieren',
    managed: { text: 'UHD und Administration sehen alle Termine und sperren Zeiten. Dauer, Vorlauf und Personen stellen Sie in der Terminbuchung ein.', to: '/termine/einstellungen', label: 'Termine einstellen' },
  },
];

/** Kategorie der Buchungsbereiche im Katalog (/katalog/buchungen) */
export const BOOKINGS = { id: 'buchungen', name: 'Buchungen', description: 'Direkt im Kalender buchen, ohne Ticket.', icon: 'calendar_stats' };

/** Alle schaltbaren Bereiche in der Reihenfolge von Admin → Bereiche je Rolle */
export const SWITCHABLE: { id: AreaId; title: string; icon: string; tone: string; desc: string; /** Buchungsbereich */ booking?: Area }[] = [
  ...AREAS.map((a) => ({ id: a.id, title: a.title, icon: a.icon, tone: a.tone, desc: a.desc, booking: a })),
  { id: 'links', title: 'Links', icon: 'bookmark', tone: 'tone-primary', desc: 'Seite mit wichtigen Adressen und Anwendungen.' },
  { id: 'stats', title: 'Statistik', icon: 'chart', tone: 'tone-tertiary', desc: 'Kennzahlen, Prognosen und XML-Export. Grafana hat eigene Zugriffsrechte.' },
  { id: 'assistant', title: 'Hilfe-Assistent', icon: 'assistant', tone: 'tone-secondary', desc: 'Suchfeld in der Kopfzeile und runder Knopf mit Anleitungen und Vorschlägen.' },
  { id: 'feedback', title: 'Feedback zum Portal', icon: 'chat', tone: 'tone-primary', desc: 'Knopf „Feedback“. Eingegangene Rückmeldungen bleiben unter Pilot & Feedback.' },
];
