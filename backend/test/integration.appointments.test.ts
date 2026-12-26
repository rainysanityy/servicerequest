/**
 * Terminbuchung beim UHD gegen eine echte PostgreSQL-Datenbank (CI-Job "Datenbank", INTEGRATION_PG=1):
 * Servicezeiten, Fehlzeiten der Werkbank, keine Gründe für Mitarbeitende, Doppelbuchung, Rechte, Abschalten, Auskunft.
 */
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type JWK } from 'jose';
import pg from 'pg';
import type { FastifyInstance } from 'fastify';
import { cleanupDeletedAccount } from '../src/accountCleanup.js';
import { buildApp } from '../src/app.js';
import { collectPersonalData } from '../src/dataExport.js';
import { dayKey } from '../src/holidays.js';
import type { AbsenceEntry, WerkbankClient } from '../src/werkbank.js';

const enabled = process.env['INTEGRATION_PG'] === '1';
const ISS = 'https://idp.test/realms/itportal';
const ORIGIN = 'https://portal.test';
const run = randomUUID().slice(0, 8);
const ROLE = { anna: 'user', ben: 'user', uwe: 'first-level', ute: 'first-level', admin: 'admin' } as const;
type Who = keyof typeof ROLE;
const SUB = Object.fromEntries(Object.keys(ROLE).map((w) => [w, randomUUID()])) as Record<Who, string>;

describe.skipIf(!enabled)('Terminbuchung beim UHD (API + PostgreSQL)', () => {
  let app: FastifyInstance;
  let pool: pg.Pool;
  let sign: (who: Who) => Promise<string>;
  let hoursBefore: Record<string, any>;
  // Fehlzeiten, wie die Werkbank sie liefert; die Uhr springt vor jeder Änderung über den Zwischenspeicher
  let away: AbsenceEntry[] | Error = [];
  let skew = 0;
  const setAway = (v: typeof away) => { away = v; skew += 3 * 60_000; vi.setSystemTime(realNow() + skew); };
  const realNow = Date.now.bind(Date);
  let callNo = 1;
  const call = async (who: Who, method: 'GET' | 'POST' | 'PUT', url: string, body?: unknown) => {
    const res = await app.inject({
      method, url, payload: body as object | undefined,
      headers: { authorization: `Bearer ${await sign(who)}`, origin: ORIGIN, 'x-forwarded-for': `10.3.0.${callNo++ % 250}` },
    });
    return { status: res.statusCode, body: res.json() as Record<string, any>, raw: res.body };
  };
  const SET = { slot: 30, parallel: 1, leadHours: 0, horizonDays: 28, maxOpen: 3, place: 'Raum 012', hint: '', useAbsences: true };
  const settings = (over: object = {}) => call('admin', 'PUT', '/api/appointments/settings', { ...SET, staff: [SUB.uwe, SUB.ute], ...over });
  const book = (who: Who, starts_at: string, topic = 'Notebook abholen') => call(who, 'POST', '/api/appointments', { starts_at, topic });
  const slots = async (who: Who = 'anna') => (await call(who, 'GET', '/api/appointments')).body['days'] as { date: string; slots: { start: string; free: boolean }[] }[];
  // ein Tag in der Zukunft, der im Raster liegt
  const dayN = (n: number) => dayKey(new Date(realNow() + n * 86_400_000));
  const day = dayN(8), other = dayN(9);
  const at = (hm: string, d = day) => new Date(`${d}T${hm}:00`).toISOString();
  const bell = async (who: Who) => ((await call(who, 'GET', '/api/notifications')).body['items'] as { kind: string; message: string }[]).filter((n) => n.kind.startsWith('appointment_'));

  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(realNow());
    const { publicKey, privateKey } = await generateKeyPair('RS256');
    const jwk: JWK = { ...(await exportJWK(publicKey)), kid: 'k1', alg: 'RS256' };
    sign = (who) => new SignJWT({ azp: 'portal-frontend', preferred_username: SUB[who], name: `${who} ${run}`, email: `${SUB[who]}@firma.de`, realm_access: { roles: [ROLE[who]] } })
      .setProtectedHeader({ alg: 'RS256', kid: 'k1' }).setSubject(SUB[who]).setIssuer(ISS).setAudience('portal-api')
      .setIssuedAt().setExpirationTime('5m').sign(privateKey);
    pool = new pg.Pool({ max: 4 });
    const werkbank = { o: {}, absences: async () => { if (away instanceof Error) throw away; return away; } } as unknown as WerkbankClient;
    app = await buildApp({
      pool, werkbank, publicOrigin: ORIGIN, logLevel: 'silent', rateLimitMax: 10_000,
      auth: { issuer: ISS, audience: 'portal-api', allowedAzp: 'portal-frontend', jwks: createLocalJWKSet({ keys: [jwk] }) },
    });
    await app.ready();
    for (const w of Object.keys(ROLE) as Who[]) await call(w, 'GET', '/api/me');
    await call('admin', 'PUT', '/api/admin/modules/appointments', { enabled: true });
    hoursBefore = (await call('admin', 'GET', '/api/service-hours')).body;
    // jeden Tag 09:00–11:00, ohne Feiertage, damit der Test an jedem Datum gleich läuft
    const res = await call('admin', 'PUT', '/api/admin/service-hours', {
      days: [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ weekday, ranges: [{ open: '09:00', close: '11:00' }] })), holidays: false, closures: [] });
    expect(res.status).toBe(200);
  });
  beforeEach(async () => {
    await pool.query('DELETE FROM portal.appointments'); await pool.query('DELETE FROM portal.appointment_blocks');
    setAway([]);
    expect((await settings()).status).toBe(200);
  });
  afterAll(async () => {
    await call('admin', 'PUT', '/api/admin/modules/appointments', { enabled: true });
    if (hoursBefore) await call('admin', 'PUT', '/api/admin/service-hours', { days: hoursBefore['days'], note: hoursBefore['note'], holidays: hoursBefore['holidays'], closures: hoursBefore['closures'].map((c: { date: string; label: string }) => ({ date: c.date, label: c.label })) });
    await settings({ maxOpen: 2, leadHours: 2, place: '', staff: [] });
    await pool.query('DELETE FROM portal.appointments'); await pool.query('DELETE FROM portal.appointment_blocks');
    await app?.close(); await pool?.end();
    vi.useRealTimers();
  });

  it('bucht einen freien Termin, der danach für andere belegt ist, und meldet ihn dem UHD', async () => {
    expect((await slots()).find((d) => d.date === day)!.slots).toEqual(['09:00', '09:30', '10:00', '10:30'].map((t) => ({ start: at(t), free: true })));
    expect((await book('anna', at('09:30'))).status).toBe(201);
    expect((await slots('ben')).find((d) => d.date === day)!.slots[1]).toEqual({ start: at('09:30'), free: false });
    expect(await book('ben', at('09:30'))).toMatchObject({ status: 409, body: { error: 'slot_not_free' } });
    expect((await bell('uwe'))[0]!.message).toContain(`anna ${run}`);
    // neben dem Raster, außerhalb der Servicezeit, vergangen, zu weit voraus
    for (const t of [at('09:15'), at('11:00'), at('09:00', dayN(-2)), at('09:00', dayN(60))]) expect((await book('ben', t)).body['error']).toBe('slot_not_free');
  });

  it('zwei gleichzeitige Buchungen: nur eine gelingt', async () => {
    const res = await Promise.all([book('anna', at('10:00')), book('ben', at('10:00'))]);
    expect(res.map((r) => r.status).sort()).toEqual([201, 409]);
  });

  it('Mitarbeitende erfahren keinen Grund: gleiche Antwort bei Fehlzeit, Schließtag, Sperre, belegt und Störung', async () => {
    const seen: string[] = [];
    const look = async () => {
      const list = await call('ben', 'GET', '/api/appointments');
      expect(list.raw).not.toMatch(new RegExp(`geheim|Uwe Fehlt|absen|anwes|fehlz|closed|present|${SUB.uwe}|${SUB.ute}|uwe ${run}|anna ${run}`, 'i'));
      const post = await book('ben', at('09:00'));
      seen.push(JSON.stringify([list.body['days'].find((d: { date: string }) => d.date === day), post.status, post.body]));
    };
    const both = [{ sub: SUB.uwe, name: '', from: day, to: day }, { sub: null, name: `ute ${run}`, from: day, to: day }];
    setAway(both); await look();
    setAway([]);
    const hours = (closures: object[]) => call('admin', 'PUT', '/api/admin/service-hours', { days: [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ weekday, ranges: [{ open: '09:00', close: '11:00' }] })), holidays: false, closures });
    await hours([{ date: day, label: 'geheim Betriebsausflug' }]); await look(); await hours([]);
    const block = await call('uwe', 'POST', '/api/appointments/blocks', { starts_at: at('08:00'), ends_at: at('12:00'), note: 'geheim Teamrunde' });
    expect(block.status).toBe(201);
    await look();
    expect((await call('uwe', 'POST', `/api/appointments/blocks/${block.body['id']}/delete`)).status).toBe(200);
    for (const t of ['09:00', '09:30', '10:00']) expect((await book('anna', at(t))).status).toBe(201);
    expect((await book('uwe', at('10:30'))).status).toBe(201);
    await look();
    await pool.query('DELETE FROM portal.appointments');
    // Störung: nach einem Tag ohne Antwort ist auch der letzte Stand nichts mehr wert
    away = new Error('HTTP 404'); skew += 25 * 3_600_000; vi.setSystemTime(realNow() + skew);
    await look();
    expect((await call('uwe', 'GET', `/api/appointments/calendar?from=${day}&days=1`)).body).toMatchObject({ absences: 'error', days: [{ present: null }] });
    expect(new Set(seen).size).toBe(1);
    expect(seen[0]).toContain('"free":false');
  });

  it('fehlt eine von zwei Personen, bleibt der Tag buchbar; der UHD sieht die Zahl, nicht die Namen', async () => {
    setAway([{ sub: SUB.uwe, name: '', from: day, to: day }]);
    expect((await settings({ parallel: 2 })).status).toBe(200);
    expect((await book('anna', at('09:00'))).status).toBe(201);
    expect((await book('ben', at('09:00'))).status).toBe(409);
    const cal = await call('ute', 'GET', `/api/appointments/calendar?from=${day}&days=2`);
    expect(cal.body).toMatchObject({ absences: 'ok', staff: 2, days: [{ date: day, present: 1 }, { date: other, present: 2 }], items: [{ person: `anna ${run}`, uncovered: false }] });
    expect(cal.raw).not.toContain(SUB.uwe);
    // Später fehlt auch die zweite Person: Der gebuchte Termin fällt auf
    setAway([SUB.uwe, SUB.ute].map((sub) => ({ sub, name: '', from: day, to: day })));
    expect((await call('ute', 'GET', `/api/appointments/calendar?from=${day}&days=1`)).body['items'][0]).toMatchObject({ uncovered: true });
    // Fehlzeiten abgeschaltet: alle gelten als da
    expect((await settings({ useAbsences: false })).body).toMatchObject({ absences: 'off', linked: true });
    expect((await book('ben', at('09:30'))).status).toBe(201);
  });

  it('UHD und Terminverwalter tragen Termine für andere ein, ohne Grenze je Person', async () => {
    expect((await settings({ maxOpen: 1 })).status).toBe(200);
    const enter = (who: Who, t: string, person = 'Eva Extern') => call(who, 'POST', '/api/appointments', { starts_at: at(t), topic: 'Notebook', person });
    expect((await enter('ben', '09:00')).status).toBe(403);
    await pool.query(`INSERT INTO module_managers (module, sub) VALUES ('appointments', $1)`, [SUB.ben]);
    try {
      expect((await enter('ben', '09:00')).status).toBe(201);
      const second = await enter('ben', '09:30');
      expect(second.status).toBe(201);
      // belegt ist belegt, auch für die Verwaltung
      expect((await enter('uwe', '09:30')).body['error']).toBe('slot_not_free');
      expect((await call('ben', 'GET', '/api/appointments')).body['mine']).toEqual([]);
      const cal = async () => (await call('ben', 'GET', `/api/appointments/calendar?from=${day}&days=1`)).body['items'] as object[];
      expect(await cal()).toMatchObject([{ person: 'Eva Extern', by_user: false }, { person: 'Eva Extern', by_user: false }]);
      expect((await bell('uwe'))[0]!.message).toContain('Eva Extern');
      expect((await call('anna', 'POST', `/api/appointments/${second.body['id']}/cancel`)).status).toBe(404);
      expect((await call('ben', 'POST', `/api/appointments/${second.body['id']}/cancel`)).status).toBe(200);
      expect(await cal()).toHaveLength(1);
    } finally { await pool.query(`DELETE FROM module_managers WHERE module = 'appointments' AND sub = $1`, [SUB.ben]); }
  });

  it('stornieren und absagen, Grenze je Person, fremde Termine bleiben unsichtbar', async () => {
    expect((await settings({ maxOpen: 1 })).status).toBe(200);
    const id = (await book('anna', at('09:00'))).body['id'] as string;
    expect((await book('anna', at('10:00'))).body['message']).toMatch(/schon einen offenen Termin/);
    expect((await call('ben', 'POST', `/api/appointments/${id}/cancel`)).status).toBe(404);
    expect((await call('anna', 'POST', `/api/appointments/${id}/cancel`)).status).toBe(200);
    const second = (await book('anna', at('09:00'))).body['id'] as string;
    expect((await call('uwe', 'POST', `/api/appointments/${second}/cancel`, { message: 'Bitte neu buchen' })).status).toBe(200);
    expect((await call('anna', 'GET', '/api/appointments')).body['mine'].find((a: { id: string }) => a.id === second)).toMatchObject({ status: 'cancelled', cancelled_by_uhd: true, message: 'Bitte neu buchen' });
    expect((await bell('anna'))[0]!.message).toMatch(/abgesagt.*Bitte neu buchen/);
    expect((await call('anna', 'POST', `/api/appointments/${second}/cancel`)).status).toBe(409);
  });

  it('Kalender und Sperren nur für UHD, Einstellungen nur für die Administration', async () => {
    expect((await call('anna', 'GET', `/api/appointments/calendar?from=${day}`)).status).toBe(403);
    expect((await call('anna', 'POST', '/api/appointments/blocks', { starts_at: at('09:00'), ends_at: at('10:00') })).status).toBe(403);
    expect((await call('uwe', 'GET', '/api/appointments/settings')).status).toBe(403);
    expect((await call('uwe', 'PUT', '/api/appointments/settings', { ...SET, staff: [] })).status).toBe(403);
    expect((await call('uwe', 'GET', '/api/modules')).body['appointments']).toMatchObject({ level: 'manage' });
    expect((await call('anna', 'GET', '/api/modules')).body['appointments']).toEqual({ level: 'use', sidebar: false, manager: false });
  });

  it('ausgeblendet bleibt buchbar, ausgeschaltet gibt es den Bereich für niemanden', async () => {
    await call('admin', 'PUT', '/api/admin/navigation/appointments', { role: 'user', on: true });
    expect((await call('anna', 'GET', '/api/modules')).body['appointments']).toEqual({ level: 'use', sidebar: true, manager: false });
    expect((await call('anna', 'GET', '/api/appointments')).status).toBe(200);
    await call('admin', 'PUT', '/api/admin/navigation/appointments', { role: 'user', on: false });
    await call('admin', 'PUT', '/api/admin/modules/appointments', { enabled: false });
    for (const who of ['anna', 'uwe', 'admin'] as const) expect((await call(who, 'GET', '/api/appointments')).status).toBe(404);
    expect((await call('admin', 'GET', '/api/appointments/settings')).status).toBe(404);
    await call('admin', 'PUT', '/api/admin/modules/appointments', { enabled: true });
  });

  it('steht in der Auskunft; mit dem Konto entfallen kommende Termine', async () => {
    await book('ben', at('10:30'), 'Smartphone einrichten');
    const data = await collectPersonalData(pool, { sub: SUB.ben, username: SUB.ben } as never) as Record<string, any>;
    expect(JSON.stringify(data)).toContain('Smartphone einrichten');
    await cleanupDeletedAccount(pool, SUB.ben);
    expect((await slots('anna')).find((d) => d.date === day)!.slots[3]!.free).toBe(true);
  });
});
