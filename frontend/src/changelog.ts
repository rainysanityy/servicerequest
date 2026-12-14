/**
 * Neuigkeiten für die Startseite (Knopf „Neuigkeiten“): kurze, verständliche Änderungen für die
 * jeweilige Rolle. Neueste zuerst. Technische Details stehen in CHANGELOG.md im Repository.
 * Neuer Eintrag: oben einfügen, Datum im Format JJJJ-MM-TT.
 */
export type Audience = 'all' | 'support' | 'admin';
export interface ChangeEntry { date: string; items: { text: string; for?: Audience }[] }

// Zum Start des Pilotbetriebs (2026-12-14) geleert – ältere Änderungen stehen in CHANGELOG.md.
export const CHANGELOG: ChangeEntry[] = [];

/** Stand eines Eintrags: Datum + Anzahl Punkte – so gilt auch ein am selben Tag ergänzter Eintrag als neu. */
export const stampOf = (e: ChangeEntry) => `${e.date}.${String(e.items.length).padStart(2, '0')}`;
export const LATEST_CHANGE = CHANGELOG[0] ? stampOf(CHANGELOG[0]) : '';
