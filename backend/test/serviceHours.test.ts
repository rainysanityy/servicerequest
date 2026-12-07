import { describe, expect, it } from 'vitest';
import { summarize } from '../src/routes/serviceHours.js';

const d = (weekday: number, open: string | null, close: string | null) => ({ weekday, open, close });

describe('Servicezeiten – Kurztext', () => {
  it('fasst gleiche Folgetage zusammen und lässt geschlossene Tage weg', () => {
    expect(summarize([d(1, '07:30', '16:00'), d(2, '07:30', '16:00'), d(3, '07:30', '16:00'), d(4, '07:30', '16:00'),
      d(5, '07:30', '12:00'), d(6, null, null), d(7, null, null)])).toBe('Mo–Do 07:30–16:00 · Fr 07:30–12:00');
  });
  it('trennt nicht aufeinanderfolgende gleiche Tage', () => {
    expect(summarize([d(1, '08:00', '15:00'), d(2, null, null), d(3, '08:00', '15:00'), d(4, null, null),
      d(5, null, null), d(6, null, null), d(7, null, null)])).toBe('Mo 08:00–15:00 · Mi 08:00–15:00');
  });
  it('meldet fehlende Servicezeiten', () => {
    expect(summarize([1, 2, 3, 4, 5, 6, 7].map((w) => d(w, null, null)))).toBe('derzeit keine Servicezeiten');
  });
});
