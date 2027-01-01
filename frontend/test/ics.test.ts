import { describe, expect, it } from 'vitest';
import { toIcs } from '../src/util/ics';

const entry = { id: 'raum-1', title: 'Planung; Teil 1, Budget', place: 'Raum 214', note: 'Zeile 1\nBEGIN:VEVENT', from: '2027-01-05T08:00:00.000Z', to: '2027-01-05T09:30:00.000Z' };
const now = Date.parse('2027-01-01T12:00:00Z');

describe('Kalenderdatei', () => {
  it('schreibt Zeiten in UTC und maskiert Sonderzeichen', () => {
    const lines = toIcs(entry, 'portal.example', now).split('\r\n');
    expect(lines).toEqual(expect.arrayContaining(['UID:raum-1@portal.example', 'DTSTART:20270105T080000Z', 'DTEND:20270105T093000Z',
      'SUMMARY:Planung\\; Teil 1\\, Budget', 'DESCRIPTION:Zeile 1\\nBEGIN:VEVENT', 'STATUS:CONFIRMED']));
    expect(lines.filter((l) => l === 'BEGIN:VEVENT')).toHaveLength(1);
  });
  it('kennzeichnet unbestätigte Buchungen', () => {
    const ics = toIcs({ ...entry, tentative: true }, 'p', now);
    expect(ics).toContain('(angefragt)');
    expect(ics).toContain('STATUS:TENTATIVE');
  });
  it('bricht lange Zeilen nach höchstens 75 Byte um, ohne Zeichen zu zerlegen', () => {
    const note = 'Größe für Übergabe 🚗 '.repeat(20);
    const ics = toIcs({ ...entry, note }, 'p', now);
    for (const l of ics.split('\r\n')) expect(new TextEncoder().encode(l).length).toBeLessThanOrEqual(75);
    expect(ics.replace(/\r\n /g, '')).toContain(`DESCRIPTION:${note}`);
  });
});
