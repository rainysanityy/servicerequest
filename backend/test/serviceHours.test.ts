import { describe, expect, it } from 'vitest';
import { openNow, summarize } from '../src/routes/serviceHours.js';

const r = (open: string, close: string) => ({ open, close });
const week = (...per: { open: string; close: string }[][]) => per.map((ranges, i) => ({ weekday: i + 1, ranges }));

describe('Servicezeiten – Kurztext', () => {
  it('fasst gleiche Folgetage zusammen, mehrere Fenster je Tag', () => {
    const am = r('07:30', '12:00'); const pm = r('13:00', '16:00');
    expect(summarize(week([am, pm], [am, pm], [am, pm], [am, pm], [am], [], []))).toBe('Mo–Do 07:30–12:00, 13:00–16:00 · Fr 07:30–12:00');
  });
  it('trennt nicht aufeinanderfolgende gleiche Tage', () => {
    const x = [r('08:00', '15:00')];
    expect(summarize(week(x, [], x, [], [], [], []))).toBe('Mo 08:00–15:00 · Mi 08:00–15:00');
  });
  it('meldet fehlende Servicezeiten', () => {
    expect(summarize(week([], [], [], [], [], [], []))).toBe('derzeit keine Servicezeiten');
  });
  it('Mittagspause gilt als geschlossen', () => {
    const days = week([r('08:00', '12:00'), r('13:00', '16:00')], [], [], [], [], [], []);
    const mon = (h: number, m = 0) => new Date(2026, 10, 30, h, m);  // Mo 30.11.2026
    expect([openNow(days, mon(9)), openNow(days, mon(12, 30)), openNow(days, mon(13)), openNow(days, mon(16))]).toEqual([true, false, true, false]);
  });
});

describe('Feiertage und Schließtage', () => {
  it('berechnet bewegliche Feiertage aus dem Osterdatum', async () => {
    const { easterSunday, germanHolidays } = await import('../src/holidays.js');
    expect(easterSunday(2026).toDateString()).toBe(new Date(2026, 3, 5).toDateString());
    expect(easterSunday(2027).toDateString()).toBe(new Date(2027, 2, 28).toDateString());
    const h = germanHolidays(2026).map((x) => `${x.date} ${x.label}`);
    expect(h).toContain('2026-04-03 Karfreitag');
    expect(h).toContain('2026-04-06 Ostermontag');
    expect(h).toContain('2026-05-14 Christi Himmelfahrt');
    expect(h).toContain('2026-05-25 Pfingstmontag');
    expect(h).toContain('2026-10-03 Tag der Deutschen Einheit');
    expect(h).toHaveLength(9);
  });
  it('listet anstehende Schließtage nur an Tagen mit Servicezeiten', async () => {
    const { upcoming } = await import('../src/routes/serviceHours.js');
    const x = [r('08:00', '16:00')];
    const days = week(x, x, x, x, x, [], []);
    const now = new Date(2026, 11, 20, 10, 0);          // So 20.12.2026
    const u = upcoming(days, true, [{ date: '2026-12-24', label: 'Heiligabend' }, { date: '2026-12-27', label: 'Sonntag' }], now);
    expect(u.upcoming.map((c) => `${c.date} ${c.kind}`)).toEqual([
      '2026-12-24 custom', '2026-12-25 holiday', '2027-01-01 holiday',   // 26.12. ist Samstag, 27.12. Sonntag
    ]);
    expect(u.closedToday).toBeNull();
    expect(upcoming(days, true, [], new Date(2026, 9, 3, 9)).closedToday).toBe('Tag der Deutschen Einheit');
    expect(upcoming(days, false, [], new Date(2026, 9, 3, 9)).closedToday).toBeNull();
  });
});

describe('Update-Hinweis', () => {
  it('begrenzt Felder aus dem Server-Bericht', async () => {
    const { sanitizeUpdate } = await import('../src/routes/security.js');
    expect(sanitizeUpdate(null)).toBeNull();
    const u = sanitizeUpdate({ behind: '3', hostScripts: 'yes', commits: [{ hash: 'abc', subject: 'x'.repeat(500) }, null], extra: 1 })!;
    expect(u.behind).toBe(3);
    expect(u.hostScripts).toBe(false);
    expect(u.commits).toHaveLength(2);
    expect(u.commits[0]!.subject).toHaveLength(200);
    expect(u.commits[1]).toEqual({ hash: '', date: '', subject: '' });
  });
});
