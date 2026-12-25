import type { ModuleId } from '../api/types';

interface Area {
  id: ModuleId; title: string; icon: string; to: string; tone: string;
  /** Kachel im Katalog; keywords nur für die Suche */
  desc: string; keywords: string;
  /** Zusatzrolle unter Benutzer & Rollen */
  role: string; roleText: string;
}

/** Buchungsbereiche: Seitenleiste, Katalog, Admin → Buchungen und Benutzer & Rollen lesen alle diese Liste. */
export const AREAS: Area[] = [
  {
    id: 'fleet', title: 'Fahrzeugbuchung', icon: 'car', to: '/fahrzeuge', tone: 'tone-primary',
    desc: 'Dienstfahrzeug für eine Fahrt anfragen und den Fahrauftrag hochladen.',
    keywords: 'kfz auto wagen dienstwagen dienstfahrzeug fuhrpark fahrauftrag fahrt dienstreise fahrzeug buchen reservieren',
    role: 'Fahrzeugverwaltung',
    roleText: 'Verwaltet die Fahrzeugbuchung: Anfragen freigeben, Fahrzeuge ausgeben und zurücknehmen, Bestand, Schäden und Sperren.',
  },
  {
    id: 'rooms', title: 'Raumbuchung', icon: 'door', to: '/raeume', tone: 'tone-tertiary',
    desc: 'Belegung ansehen und einen Raum für eine Besprechung buchen.',
    keywords: 'raum räume besprechungsraum besprechung meeting konferenz sitzung schulung buchen reservieren',
    role: 'Raumverwaltung',
    roleText: 'Verwaltet die Raumbuchung: Räume anlegen, Anfragen bestätigen, alle Buchungen sehen und ändern.',
  },
  {
    id: 'appointments', title: 'Terminbuchung', icon: 'calendar', to: '/termine', tone: 'tone-secondary',
    desc: 'Einen Termin vor Ort beim User-Help-Desk buchen.',
    keywords: 'termin uhd help desk helpdesk support vor ort sprechstunde abholen abgeben vorbeikommen buchen reservieren',
  },
];

/** Kategorie der Buchungsbereiche im Katalog (/katalog/buchungen) */
export const BOOKINGS = { id: 'buchungen', name: 'Buchungen', description: 'Direkt im Kalender buchen, ohne Ticket.', icon: 'calendar_stats' };
