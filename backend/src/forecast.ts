/**
 * Prognosen aus den eigenen Tickets – bewusst einfache, nachvollziehbare Statistik (kein externer Dienst,
 * keine personenbezogenen Auswertungen). Alle Funktionen hier sind rein und getestet; die Datenbank-
 * abfragen stehen in routes/forecast.ts.
 *
 *  - Aufkommen: gewichteter Mittelwert der letzten 8 gleichen Wochentage × gedämpfter Trend,
 *    Bandbreite 80 % nach Poisson; Rückblick-Test über die letzten 14 Tage.
 *  - SLA-Risiko: empirische Verteilung der Bearbeitungsdauer vergleichbarer, erledigter Tickets;
 *    bedingt auf „ist schon so lange offen“.
 *  - Dauer: Quantile derselben Verteilung, ebenfalls bedingt auf das bisherige Alter.
 *  - Spitzenzeiten: durchschnittlicher Eingang je Wochentag und Stunde.
 */
import { dayKey } from './holidays.js';

const H = 3_600_000;
const DAY = 86_400_000;

/* ------------------------------------------------------------------ Verteilungen */

/** Lineare Interpolation auf aufsteigend sortierten Werten, p in [0, 1]. */
export function quantile(sorted: readonly number[], p: number): number {
  if (!sorted.length) return NaN;
  const i = Math.max(0, Math.min(1, p)) * (sorted.length - 1);
  const lo = Math.floor(i), hi = Math.ceil(i);
  return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (i - lo);
}

/** 21 Stützstellen (0 %, 5 %, …, 100 %) – genügt für die Anzeige und verrät keine Einzelwerte. */
export function profile(hours: readonly number[]): number[] {
  const s = [...hours].filter((h) => Number.isFinite(h) && h >= 0).sort((a, b) => a - b);
  if (!s.length) return [];
  return Array.from({ length: 21 }, (_, k) => Math.round(quantile(s, k / 20) * 100) / 100);
}

/** Anteil ≤ x aus einem Profil (Umkehrung der Stützstellen, linear). */
export function cdfFromProfile(q: readonly number[], x: number): number {
  if (q.length < 2) return 0;
  if (x < q[0]!) return 0;
  if (x >= q[q.length - 1]!) return 1;
  const step = 1 / (q.length - 1);
  for (let k = 1; k < q.length; k++) {
    if (x < q[k]!) {
      const a = q[k - 1]!, b = q[k]!;
      return (k - 1) * step + (b > a ? ((x - a) / (b - a)) * step : 0);
    }
  }
  return 1;
}

/** Wert zum Anteil p aus einem Profil. */
export function invProfile(q: readonly number[], p: number): number {
  return quantile(q, p);
}

/**
 * Voraussichtliche Gesamtdauer (Stunden ab Erstellung), wenn das Ticket schon `ageH` offen ist:
 * Median und 80-%-Wert der Tickets, die mindestens so lange gedauert haben. null = ungewöhnlich lange.
 */
export function conditionalEta(q: readonly number[], ageH: number): { medianH: number; p80H: number } | null {
  if (q.length < 2) return null;
  const f = cdfFromProfile(q, Math.max(0, ageH));
  if (f >= 0.97) return null;
  return {
    medianH: Math.max(ageH, invProfile(q, f + (1 - f) * 0.5)),
    p80H: Math.max(ageH, invProfile(q, f + (1 - f) * 0.8)),
  };
}

/**
 * Wahrscheinlichkeit, dass die Frist gerissen wird: 1 − P(Dauer ≤ Frist | Dauer > Alter),
 * empirisch aus sortierten Dauern. `tail` = wie viele Vergleichstickets länger als das Alter liefen.
 */
export function slaRisk(sortedHours: readonly number[], ageH: number, dueH: number): { risk: number; tail: number } {
  const n = sortedHours.length;
  const le = (x: number) => { let c = 0; for (const h of sortedHours) { if (h <= x) c++; else break; } return c; };
  const aboveAge = n - le(ageH);
  if (dueH <= ageH) return { risk: 1, tail: aboveAge };
  // Liefen kaum Vergleichstickets so lange, ist das Ticket bereits ungewöhnlich – hohes Risiko
  if (aboveAge < 3) return { risk: 0.9, tail: aboveAge };
  const doneBeforeDue = le(dueH) - le(ageH);
  // leichte Glättung, damit kleine Stichproben nicht 0 % oder 100 % liefern
  const p = (doneBeforeDue + 0.5) / (aboveAge + 1);
  return { risk: Math.round((1 - p) * 100) / 100, tail: aboveAge };
}

/* ------------------------------------------------------------------ Vergleichsgruppe */

export interface DoneTicket {
  siteId: string | null;
  itemId: string | null; categoryId: string; priority: string;
  createdAt: Date; firstResponseAt: Date | null; resolvedAt: Date;
}
export type Basis = 'item' | 'category' | 'priority' | 'all';
export const BASIS_LABEL: Record<Basis, string> = {
  item: 'gleicher Katalogeintrag', category: 'gleiche Kategorie', priority: 'gleiche Priorität', all: 'alle Tickets',
};
export const MIN_SAMPLE = 8;

/** Engste Vergleichsgruppe mit mindestens MIN_SAMPLE Werten; Dauer in Stunden, aufsteigend. */
export function comparable(
  done: readonly DoneTicket[], t: { itemId: string | null; categoryId: string; priority: string }, phase: 'response' | 'resolution',
): { basis: Basis; hours: number[] } | null {
  const dur = (d: DoneTicket) => {
    const end = phase === 'response' ? d.firstResponseAt : d.resolvedAt;
    return end ? (end.getTime() - d.createdAt.getTime()) / H : NaN;
  };
  const groups: [Basis, (d: DoneTicket) => boolean][] = [
    ['item', (d) => !!t.itemId && d.itemId === t.itemId],
    ['category', (d) => d.categoryId === t.categoryId],
    ['priority', (d) => d.priority === t.priority],
    ['all', () => true],
  ];
  for (const [basis, match] of groups) {
    const hours = done.filter(match).map(dur).filter((h) => Number.isFinite(h) && h >= 0).sort((a, b) => a - b);
    if (hours.length >= MIN_SAMPLE) return { basis, hours };
  }
  return null;
}

/* ------------------------------------------------------------------ Aufkommen */

export interface DayForecast { date: string; expected: number; lo: number; hi: number; closed: boolean }

const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const round1 = (v: number) => Math.round(v * 10) / 10;

/** 80-%-Bandbreite einer Poisson-Zählung (Normalnäherung, mindestens ±1 ab Erwartung 0,5). */
export function poissonBand(m: number): [number, number] {
  if (m <= 0) return [0, 0];
  const z = 1.2816 * Math.sqrt(m);
  return [Math.max(0, Math.floor(m - z)), Math.ceil(m + z)];
}

/**
 * Tagesprognose. `counts`: neue Tickets je Tag (YYYY-MM-DD, lokale Zeit); `since`: erster Tag mit Daten
 * (davor zählt nicht als 0). `closed`: Feier-/Schließtage – dort gilt das Wochenend-Niveau.
 */
export function forecastDaily(
  counts: ReadonlyMap<string, number>, today: Date, horizon: number, since: Date, closed: ReadonlySet<string> = new Set(),
): DayForecast[] {
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const first = new Date(since.getFullYear(), since.getMonth(), since.getDate());
  const level = (weekday: number): number => {
    let sum = 0, wsum = 0;
    for (let k = 1, used = 0; k <= 26 && used < 8; k++) {
      const d = addDays(start, -7 * k + ((weekday - start.getDay() + 7) % 7));
      if (d >= start) continue;
      if (d < first) break;
      if (closed.has(dayKey(d))) continue;            // Feiertage verzerren den Wochentag
      const w = 0.85 ** used;
      sum += w * (counts.get(dayKey(d)) ?? 0); wsum += w; used++;
    }
    return wsum ? sum / wsum : 0;
  };
  const total = (from: number, to: number) => {
    let s = 0;
    for (let k = from; k < to; k++) { const d = addDays(start, -k - 1); if (d >= first) s += counts.get(dayKey(d)) ?? 0; }
    return s;
  };
  const recent = total(0, 28), prev = total(28, 56);
  // Trend nur mit genug Daten, gedämpft und begrenzt
  const trend = prev >= 20 && addDays(start, -56) >= first ? Math.min(1.25, Math.max(0.8, Math.sqrt(recent / Math.max(1, prev)))) : 1;
  const levels = Array.from({ length: 7 }, (_, wd) => level(wd));
  const weekend = (levels[0]! + levels[6]!) / 2;
  return Array.from({ length: horizon }, (_, i) => {
    const d = addDays(start, i);
    const isClosed = closed.has(dayKey(d));
    const m = (isClosed ? Math.min(weekend, levels[d.getDay()]!) : levels[d.getDay()]!) * trend;
    const [lo, hi] = poissonBand(m);
    return { date: dayKey(d), expected: round1(m), lo, hi, closed: isClosed };
  });
}

/** Wie gut hätte das Modell die letzten `days` Tage vorhergesagt? Mittlere Abweichung in Tickets/Tag. */
export function backtest(counts: ReadonlyMap<string, number>, today: Date, since: Date, closed: ReadonlySet<string>, days = 14) {
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  let err = 0, act = 0, n = 0;
  for (let k = days; k >= 1; k--) {
    const d = addDays(start, -k);
    if (addDays(d, -14) < new Date(since.getFullYear(), since.getMonth(), since.getDate())) continue;
    const f = forecastDaily(counts, d, 1, since, closed)[0]!;
    const a = counts.get(dayKey(d)) ?? 0;
    err += Math.abs(f.expected - a); act += a; n++;
  }
  return n ? { days: n, mae: round1(err / n), meanActual: round1(act / n) } : null;
}

/* ------------------------------------------------------------------ Spitzenzeiten */

/** Ø neue Tickets je Woche für jede Stunde [Wochentag 1=Mo … 7=So][0–23]. */
export function hourlyProfile(created: readonly Date[], now: Date, weeks: number, since: Date): { weeks: number; cells: number[][] } {
  const from = Math.max(now.getTime() - weeks * 7 * DAY, since.getTime());
  const span = Math.max(1, (now.getTime() - from) / (7 * DAY));
  const cells = Array.from({ length: 7 }, () => Array.from({ length: 24 }, () => 0));
  for (const c of created) {
    if (c.getTime() < from || c.getTime() > now.getTime()) continue;
    cells[(c.getDay() + 6) % 7]![c.getHours()]! += 1;
  }
  return { weeks: round1(span), cells: cells.map((r) => r.map((v) => Math.round((v / span) * 100) / 100)) };
}

/** Die `top` stärksten zusammenhängenden Zwei-Stunden-Fenster. */
export function peakSlots(cells: number[][], top = 3): { weekday: number; hour: number; perHour: number }[] {
  const slots: { weekday: number; hour: number; perHour: number }[] = [];
  cells.forEach((row, wd) => row.forEach((_, h) => {
    if (h < 23) slots.push({ weekday: wd + 1, hour: h, perHour: Math.round(((row[h]! + row[h + 1]!) / 2) * 100) / 100 });
  }));
  const out: typeof slots = [];
  for (const s of slots.sort((a, b) => b.perHour - a.perHour)) {
    if (s.perHour <= 0 || out.length >= top) break;
    if (out.some((o) => o.weekday === s.weekday && Math.abs(o.hour - s.hour) < 2)) continue;
    out.push(s);
  }
  return out;
}
