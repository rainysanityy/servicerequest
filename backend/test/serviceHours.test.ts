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
