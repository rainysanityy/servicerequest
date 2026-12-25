import { describe, expect, it } from 'vitest';
import { dayKey } from '../src/holidays.js';
import {
  backtest, cdfFromProfile, comparable, conditionalEta, forecastDaily, hourlyProfile, peakSlots, poissonBand, profile, quantile, slaRisk,
  type DoneTicket,
} from '../src/forecast.js';

describe('Verteilungen', () => {
  it('Quantile und Profil', () => {
    expect(quantile([1, 2, 3, 4, 5], 0.5)).toBe(3);
    expect(quantile([0, 10], 0.25)).toBe(2.5);
    const p = profile(Array.from({ length: 101 }, (_, i) => i));
    expect(p).toHaveLength(21);
    expect(p[10]).toBe(50);
    expect(cdfFromProfile(p, 50)).toBeCloseTo(0.5, 5);
    expect(cdfFromProfile(p, -1)).toBe(0);
    expect(cdfFromProfile(p, 1000)).toBe(1);
  });
  it('Restdauer abhängig vom bisherigen Alter', () => {
    const p = profile(Array.from({ length: 101 }, (_, i) => i));   // 0 … 100 h gleichverteilt
    expect(conditionalEta(p, 0)!.medianH).toBeCloseTo(50, 5);
    expect(conditionalEta(p, 60)!.medianH).toBeCloseTo(80, 5);    // Mitte von 60 … 100
    expect(conditionalEta(p, 60)!.p80H).toBeCloseTo(92, 5);
    expect(conditionalEta(p, 99)).toBeNull();                      // länger als fast alle
  });
  it('SLA-Risiko', () => {
    const h = Array.from({ length: 20 }, (_, i) => i + 1);           // 1 … 20 h
    expect(slaRisk(h, 0, 30).risk).toBeLessThan(0.05);
    expect(slaRisk(h, 0, 5).risk).toBeCloseTo(1 - 5.5 / 21, 2);
    expect(slaRisk(h, 10, 12).risk).toBeCloseTo(1 - 2.5 / 11, 2);   // von 10 noch offenen schaffen 2 die Frist
    expect(slaRisk(h, 19, 25).risk).toBe(0.9);                      // kaum Vergleichsfälle so lange offen
    expect(slaRisk(h, 5, 5).risk).toBe(1);
  });
});

describe('Vergleichsgruppe', () => {
  const mk = (itemId: string | null, categoryId: string, h: number): DoneTicket => ({
    siteId: null, itemId, categoryId, priority: 'medium', createdAt: new Date(0), firstResponseAt: new Date(h * 1800_000), resolvedAt: new Date(h * 3600_000),
  });
  it('nimmt die engste Gruppe mit genug Daten', () => {
    const done = [...Array.from({ length: 8 }, (_, i) => mk('a', 'hw', i + 1)), ...Array.from({ length: 5 }, () => mk('b', 'hw', 50))];
    expect(comparable(done, { itemId: 'a', categoryId: 'hw', priority: 'medium' }, 'resolution')!.basis).toBe('item');
    const b = comparable(done, { itemId: 'b', categoryId: 'hw', priority: 'medium' }, 'resolution')!;
    expect(b.basis).toBe('category');
    expect(b.hours).toHaveLength(13);
    expect(comparable(done, { itemId: 'a', categoryId: 'hw', priority: 'medium' }, 'response')!.hours[0]).toBe(0.5);
    expect(comparable(done.slice(0, 7), { itemId: 'a', categoryId: 'x', priority: 'low' }, 'resolution')).toBeNull();
  });
});

describe('Aufkommen', () => {
  // 10 Wochen: werktags Mo 10, Di–Fr 5, Wochenende 0
  const today = new Date(2026, 11, 7, 9);                            // Montag
  const since = new Date(2026, 8, 28);
  const counts = new Map<string, number>();
  for (let d = new Date(since); d < new Date(2026, 11, 7); d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)) {
    counts.set(dayKey(d), d.getDay() === 1 ? 10 : d.getDay() === 0 || d.getDay() === 6 ? 0 : 5);
  }
  it('Wochentagsmuster und Bandbreite', () => {
    const f = forecastDaily(counts, today, 14, since);
    expect(f).toHaveLength(14);
    expect(f[0]).toMatchObject({ date: '2026-12-07', expected: 10 });
    expect(f[1]!.expected).toBe(5);
    expect(f[5]!.expected).toBe(0);
    expect(f[0]!.lo).toBeLessThan(10);
    expect(f[0]!.hi).toBeGreaterThan(10);
    expect(poissonBand(0)).toEqual([0, 0]);
  });
  it('Feiertage wie Wochenende, ohne den Wochentag zu verzerren', () => {
    const f = forecastDaily(counts, new Date(2026, 11, 21), 7, since, new Set(['2026-12-25']));
    const xmas = f.find((d) => d.date === '2026-12-25')!;
    expect(xmas).toMatchObject({ closed: true, expected: 0 });
  });
  it('kurze Historie zählt nicht als 0', () => {
    const short = new Map([['2026-12-01', 4], ['2026-11-24', 4]]);
    expect(forecastDaily(short, new Date(2026, 11, 8), 1, new Date(2026, 10, 24))[0]!.expected).toBe(4);
  });
  it('Rückblick-Test trifft ein stabiles Muster exakt', () => {
    expect(backtest(counts, today, since, new Set())).toEqual({ days: 14, mae: 0, meanActual: expect.any(Number) });
  });
});

describe('Spitzenzeiten', () => {
  it('Durchschnitt je Wochentag und Stunde, Spitzenfenster', () => {
    const now = new Date(2026, 11, 7, 18);
    const created: Date[] = [];
    for (let w = 0; w < 4; w++) for (let k = 0; k < 6; k++) created.push(new Date(2026, 10, 16 + 7 * w, 8, k * 5));  // Mo 8 Uhr
    for (let w = 0; w < 4; w++) created.push(new Date(2026, 10, 13 + 7 * w, 14));                                      // Fr 14 Uhr
    const p = hourlyProfile(created, now, 4, new Date(2026, 0, 1));
    expect(p.weeks).toBe(4);
    expect(p.cells[0]![8]).toBe(6);
    expect(p.cells[4]![14]).toBe(1);
    const peaks = peakSlots(p.cells, 2);
    expect(peaks[0]).toMatchObject({ weekday: 1 });
    expect(peaks[1]).toMatchObject({ weekday: 5 });
  });
});

describe('XML-Export', () => {
  it('erzeugt gültiges, maskiertes XML ohne Freitext', async () => {
    const { buildExportXml, toXml } = await import('../src/statsExport.js');
    expect(toXml('a', { 'b c': 1, list: [1, null], s: '<x & "y">' }, '')).toBe(
      '<a>\n  <v_b_c>1</v_b_c>\n  <list>\n    <item>1</item>\n    <item nil="true"/>\n  </list>\n  <s>&lt;x &amp; &quot;y&quot;&gt;</s>\n</a>\n');
    const xml = buildExportXml({
      days: 30, site: 'Hauptstandort', generatedAt: new Date('2026-12-08T10:00:00Z'), stats: { general: { openNow: 3 } },
      tickets: [{
        site: 'Hauptstandort', category: 'hardware', categoryName: 'Hardware & Zubehör', item: 'Monitor', priority: 'medium', status: 'closed', final: true,
        createdHour: '2026-12-01T08:00:00.000Z', weekday: 2, hour: 9, firstResponseMin: 30, resolutionMin: 600,
        responseSlaMet: true, resolutionSlaMet: false, approval: null, approvalWaitH: null, groupMode: 'self', groupSize: 0,
        reopened: 0, publicMessages: 2, internalNotes: 1, merged: false, snoozed: false, rating: 4,
      }],
    });
    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
    expect(xml).toContain('<category id="hardware" name="Hardware &amp; Zubehör"/>');
    expect(xml).toContain('<ticket seq="1" site="Hauptstandort" category="hardware"');
    expect(xml).toContain('rating="4"');
    expect(xml).toContain('item="1"');
    expect(xml).not.toContain('approval=');      // null-Werte entfallen
  });
});
