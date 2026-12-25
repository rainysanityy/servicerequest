/** Terminbuchung beim UHD: welche Zeiten frei sind (ohne Datenbank, siehe test/appointments.test.ts). Zeiten in Serverzeit wie die Servicezeiten. */
import type { Absences } from './absences.js';
import { dayKey, germanHolidays } from './holidays.js';
import type { Day } from './routes/serviceHours.js';

export interface Person { sub: string; name: string }
export interface Span { starts_at: Date; ends_at: Date }
export interface Rules { slot: number; parallel: number; leadHours: number; horizonDays: number }
export interface Situation {
  days: Day[]; holidays: boolean; closures: { date: string; label: string }[];
  staff: Person[]; absences: Absences; blocks: Span[]; booked: Span[];
}
export interface Slot { start: Date; end: Date; free: boolean }

const MIN = 60_000;
const overlaps = (a: Span, from: number, to: number) => a.starts_at.getTime() < to && a.ends_at.getTime() > from;
const at = (date: string, hm: string) => new Date(`${date}T${hm}:00`);
const weekday = (date: string) => ((at(date, '12:00').getDay() + 6) % 7) + 1;
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Feier- oder Schließtag; nur für den UHD bestimmt */
export function closedLabel(s: Situation, date: string): string | null {
  return s.closures.find((c) => c.date === date)?.label
    ?? (s.holidays ? germanHolidays(Number(date.slice(0, 4))).find((h) => h.date === date)?.label : undefined) ?? null;
}

/** Wie viele an diesem Tag Termine übernehmen können. Ohne verlässlichen Stand der Fehlzeiten niemand. */
export function presentCount(s: Situation, date: string): number {
  if (s.absences.state === 'error') return 0;
  const gone = s.absences.entries.filter((e) => e.from <= date && e.to >= date);
  return s.staff.filter((p) => !gone.some((e) => (e.sub ? e.sub === p.sub : same(e.name, p.name)))).length;
}

const isOpen = (s: Situation, date: string, from: number, to: number) => !closedLabel(s, date)
  && (s.days.find((d) => d.weekday === weekday(date))?.ranges ?? []).some((r) => at(date, r.open).getTime() <= from && at(date, r.close).getTime() >= to)
  && !s.blocks.some((b) => overlaps(b, from, to));

/**
 * Raster eines Tages aus den regelmäßigen Servicezeiten. Warum eine Zeit nicht frei ist (belegt, niemand da, Sperre, Feiertag,
 * zu kurzfristig), steht bewusst nicht im Ergebnis: Es geht so an die Mitarbeitenden.
 */
export function slotsOf(s: Situation, r: Rules, date: string, now: number): Slot[] {
  const capacity = Math.min(r.parallel, presentCount(s, date));
  const out: Slot[] = [];
  for (const range of s.days.find((d) => d.weekday === weekday(date))?.ranges ?? []) {
    const close = at(date, range.close).getTime();
    for (let t = at(date, range.open).getTime(); t + r.slot * MIN <= close; t += r.slot * MIN) {
      const end = t + r.slot * MIN;
      const free = t >= now + r.leadHours * 60 * MIN && isOpen(s, date, t, end) && s.booked.filter((b) => overlaps(b, t, end)).length < capacity;
      out.push({ start: new Date(t), end: new Date(end), free });
    }
  }
  return out;
}

export function dates(from: Date, count: number): string[] {
  return Array.from({ length: count }, (_, i) => dayKey(new Date(from.getFullYear(), from.getMonth(), from.getDate() + i)));
}

/** Gebuchter Termin, für den inzwischen niemand mehr da ist (Fehlzeit, Sperre oder geänderte Servicezeit nach der Buchung) */
export function uncovered(s: Situation, a: Span): boolean {
  const from = a.starts_at.getTime(), to = a.ends_at.getTime(), date = dayKey(a.starts_at);
  if (!isOpen(s, date, from, to)) return true;
  // Eine Störung der Werkbank allein ist kein Grund zur Warnung an jedem Termin
  return s.absences.state !== 'error' && s.booked.filter((b) => overlaps(b, from, to)).length > presentCount(s, date);
}

/** Fehlzeiten ohne Konto, deren Name zu niemandem passt, der Termine übernimmt */
export function unmatched(s: Situation, known: Person[]): number {
  return new Set(s.absences.entries.filter((e) => !e.sub && !known.some((p) => same(p.name, e.name))).map((e) => e.name.trim().toLowerCase())).size;
}
