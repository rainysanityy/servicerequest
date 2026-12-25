import { describe, expect, it } from 'vitest';
import { AbsenceSource } from '../src/absences.js';
import { presentCount, slotsOf, uncovered, unmatched, type Rules, type Situation } from '../src/appointments.js';
import type { AbsenceEntry } from '../src/werkbank.js';

// Montag, 2. März 2026
const DAY = '2026-03-02';
const at = (hm: string, day = DAY) => new Date(`${day}T${hm}:00`);
const now = at('06:00').getTime();
const rules: Rules = { slot: 30, parallel: 1, leadHours: 0, horizonDays: 28 };
const uwe = { sub: 'uwe', name: 'Uwe Helpdesk' }, ute = { sub: 'ute', name: 'Ute Support' };
const base = (over: Partial<Situation> = {}): Situation => ({
  days: [{ weekday: 1, ranges: [{ open: '08:00', close: '09:30' }, { open: '13:00', close: '13:45' }] }, { weekday: 2, ranges: [] }],
  holidays: true, closures: [], staff: [uwe, ute], absences: { state: 'ok', entries: [] }, blocks: [], booked: [], ...over,
});
const free = (s: Situation, r: Partial<Rules> = {}, t = now) => slotsOf(s, { ...rules, ...r }, DAY, t).filter((x) => x.free).map((x) => `${String(x.start.getHours()).padStart(2, '0')}:${String(x.start.getMinutes()).padStart(2, '0')}`);
const away = (...entries: AbsenceEntry[]): Situation['absences'] => ({ state: 'ok', entries });
const gone = (sub: string | null, name = '', from = DAY, to = DAY): AbsenceEntry => ({ sub, name, from, to });

describe('Terminbuchung: freie Zeiten', () => {
  it('nur volle Termine innerhalb der Servicezeiten', () => {
    expect(free(base())).toEqual(['08:00', '08:30', '09:00', '13:00']);
    expect(slotsOf(base(), rules, '2026-03-03', now)).toEqual([]);
  });
  it('belegt, solange nicht mehrere Termine gleichzeitig erlaubt sind', () => {
    const booked = [{ starts_at: at('08:30'), ends_at: at('09:00') }];
    expect(free(base({ booked }))).toEqual(['08:00', '09:00', '13:00']);
    expect(free(base({ booked }), { parallel: 2 })).toHaveLength(4);
    // zwei Plätze, aber nur eine Person da
    expect(free(base({ booked, absences: away(gone('ute')) }), { parallel: 2 })).toEqual(['08:00', '09:00', '13:00']);
    // andere Dauer nach der Buchung: jede berührte Zeit ist belegt
    expect(free(base({ booked }), { slot: 60 })).toEqual([]);
  });
  it('Fehlzeiten zählen über das Konto, ohne Konto über den Namen', () => {
    expect(free(base({ absences: away(gone('uwe')) }))).toHaveLength(4);
    expect(free(base({ absences: away(gone('uwe'), gone(null, ' ute support ')) }))).toEqual([]);
    expect(free(base({ absences: away(gone('uwe', '', '2026-02-20', '2026-03-01'), gone('ute')) }))).toHaveLength(4);
    expect(unmatched(base({ absences: away(gone(null, 'Fremde Person'), gone(null, 'Uwe Helpdesk')) }), [uwe, ute])).toBe(1);
  });
  it('ohne verlässlichen Stand der Fehlzeiten ist nichts frei, ohne Kopplung gelten alle als da', () => {
    expect(free(base({ absences: { state: 'error', entries: [] } }))).toEqual([]);
    expect(free(base({ absences: { state: 'off', entries: [] } }))).toHaveLength(4);
    expect(free(base({ staff: [] }))).toEqual([]);
  });
  it('jeder Grund ergibt dasselbe Raster: gleiche Zeiten, nur „nicht frei“', () => {
    const all = [
      base({ absences: away(gone('uwe'), gone('ute')) }), base({ closures: [{ date: DAY, label: 'Betriebsausflug' }] }),
      base({ blocks: [{ starts_at: at('00:00'), ends_at: at('23:59') }] }), base({ staff: [] }), base({ absences: { state: 'error', entries: [] } }),
      base({ booked: [{ starts_at: at('08:00'), ends_at: at('13:45') }] }),
    ].map((s) => JSON.stringify(slotsOf(s, rules, DAY, now)));
    expect(new Set(all).size).toBe(1);
    expect(JSON.stringify(slotsOf(base(), rules, DAY, at('20:00').getTime()))).toBe(all[0]);
  });
  it('Vorlauf und Sperre', () => {
    expect(free(base(), { leadHours: 3 })).toEqual(['09:00', '13:00']);
    expect(free(base({ blocks: [{ starts_at: at('08:15'), ends_at: at('08:45') }] }))).toEqual(['09:00', '13:00']);
  });
  it('meldet Termine, die nachträglich niemand mehr übernehmen kann', () => {
    const a = { starts_at: at('08:00'), ends_at: at('08:30') };
    expect(uncovered(base({ booked: [a] }), a)).toBe(false);
    expect(uncovered(base({ booked: [a], absences: away(gone('uwe'), gone('ute')) }), a)).toBe(true);
    expect(uncovered(base({ booked: [a], blocks: [a] }), a)).toBe(true);
    expect(uncovered(base({ booked: [a], absences: { state: 'error', entries: [] } }), a)).toBe(false);
    expect(presentCount(base({ absences: away(gone('uwe')) }), DAY)).toBe(1);
  });
});

describe('Fehlzeiten aus der Werkbank', () => {
  it('fragt höchstens alle zwei Minuten, behält bei einer Störung den letzten Stand für einen Tag', async () => {
    let calls = 0, broken = false;
    const src = new AbsenceSource({ absences: async () => { calls++; if (broken) throw new Error('weg'); return [gone('uwe')]; } });
    const t = at('08:00').getTime(), MIN = 60_000;
    expect((await Promise.all([src.get(t), src.get(t)])).map((r) => r.state)).toEqual(['ok', 'ok']);
    await src.get(t + MIN);
    expect(calls).toBe(1);
    broken = true;
    expect(await src.get(t + 3 * MIN)).toMatchObject({ state: 'stale', entries: [{ sub: 'uwe' }] });
    await src.get(t + 3 * MIN + 1000);
    expect(calls).toBe(2);
    expect((await src.get(t + 25 * 60 * MIN)).state).toBe('error');
    broken = false;
    expect((await src.get(t + 26 * 60 * MIN)).state).toBe('ok');
  });
  it('ohne Kopplung aus, ohne ersten Stand Störung', async () => {
    expect((await new AbsenceSource(null).get()).state).toBe('off');
    expect((await new AbsenceSource({ absences: async () => { throw new Error('404'); } }).get()).state).toBe('error');
  });
});
