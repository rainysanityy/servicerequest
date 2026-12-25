import type { ModuleId } from '../api/types';

interface Area {
  id: ModuleId; title: string; icon: string; to: string; tone: string;
  /** Kachel im Katalog; keywords nur für die Suche */
  desc: string; keywords: string;
  /** Zusatzrolle unter Benutzer & Rollen, falls der Bereich eine hat */
  role?: { name: string; text: string };
  /** Sonst: wer verwaltet und wo das festgelegt wird (Admin → Buchungen) */
  managed?: { text: string; to: string; label: string };
}

/** Buchungsbereiche: Seitenleiste, Katalog, Admin → Buchungen und Benutzer & Rollen lesen alle diese Liste. */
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
];

/** Kategorie der Buchungsbereiche im Katalog (/katalog/buchungen) */
export const BOOKINGS = { id: 'buchungen', name: 'Buchungen', description: 'Direkt im Kalender buchen, ohne Ticket.', icon: 'calendar_stats' };
