/** Bundesweite gesetzliche Feiertage in Deutschland (ohne landesspezifische – die als Schließtage pflegen). */

/** Lokales Datum als YYYY-MM-DD (Serverzeit, wie die SLA-Berechnung). */
export function dayKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Ostersonntag (gregorianisch, Anonymer Algorithmus nach Meeus/Jones/Butcher). */
export function easterSunday(year: number): Date {
  const a = year % 19, b = Math.floor(year / 100), c = year % 100;
  const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(year, month - 1, day);
}

export interface Closure { date: string; label: string; kind: 'holiday' | 'custom' }

export function germanHolidays(year: number): Closure[] {
  const easter = easterSunday(year);
  const rel = (days: number) => dayKey(new Date(year, easter.getMonth(), easter.getDate() + days));
  const fixed = (m: number, d: number) => `${year}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  return [
    { date: fixed(1, 1), label: 'Neujahr' },
    { date: rel(-2), label: 'Karfreitag' },
    { date: rel(1), label: 'Ostermontag' },
    { date: fixed(5, 1), label: 'Tag der Arbeit' },
    { date: rel(39), label: 'Christi Himmelfahrt' },
    { date: rel(50), label: 'Pfingstmontag' },
    { date: fixed(10, 3), label: 'Tag der Deutschen Einheit' },
    { date: fixed(12, 25), label: '1. Weihnachtstag' },
    { date: fixed(12, 26), label: '2. Weihnachtstag' },
  ].map((h) => ({ ...h, kind: 'holiday' as const })).sort((a, b) => a.date.localeCompare(b.date));
}
