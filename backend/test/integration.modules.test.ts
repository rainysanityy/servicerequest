/**
 * Fahraufträge und Raumbuchung gegen eine echte PostgreSQL-Datenbank (CI-Job "Datenbank", INTEGRATION_PG=1):
 * Abschalten, Rechte, Überschneidungen, Ablauf eines Fahrauftrags, Dateien, Auskunft, Aufräumen.
 */
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type JWK } from 'jose';
import pg from 'pg';
import type { FastifyInstance } from 'fastify';
import { cleanupDeletedAccount } from '../src/accountCleanup.js';
import { buildApp } from '../src/app.js';
import { PORTAL_GROUPS, type KeycloakAdmin } from '../src/keycloakAdmin.js';
import { collectPersonalData } from '../src/dataExport.js';
import { pruneModules } from '../src/modules.js';

const enabled = process.env['INTEGRATION_PG'] === '1';
const ISS = 'https://idp.test/realms/itportal';
const ORIGIN = 'https://portal.test';
const run = randomUUID().slice(0, 8);
const ROLE = { anna: 'user', ben: 'user', kim: 'user', uhd: 'first-level', admin: 'admin' } as const;
type Who = keyof typeof ROLE;
const SUB = Object.fromEntries(Object.keys(ROLE).map((w) => [w, randomUUID()])) as Record<Who, string>;
const sub = (w: Who) => SUB[w];
/** named = Bereiche, für die die Person die Verwalterrolle hat */
const states = (fleet: string, rooms: string, appointments = 'use', links = 'use', named: string[] = []) => ({
  // Buchungen stehen ohne Zutun nur im Katalog, außer für ihre Verwalter
  ...Object.fromEntries(Object.entries({ fleet, rooms, appointments }).map(([a, level]) => [a, { level, sidebar: named.includes(a), manager: named.includes(a) }])),
  links: { level: links, sidebar: true, manager: false }, ...Object.fromEntries(['stats', 'assistant', 'feedback', 'design'].map((a) => [a, { level: 'use', sidebar: true, manager: false }])),
  hiddenNav: [] as string[],
});
const BOOKINGS = ['fleet', 'rooms', 'appointments'];
const HOUR = 3_600_000;
/** volle Stunden ab jetzt */
const at = (hours: number) => new Date(Math.ceil(Date.now() / HOUR) * HOUR + hours * HOUR).toISOString();
const PDF = Buffer.from('%PDF-1.4\nTest\n%%EOF').toString('base64');
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(40)]).toString('base64');

describe.skipIf(!enabled)('Fahraufträge und Räume (API + PostgreSQL)', () => {
  let app: FastifyInstance;
  let pool: pg.Pool;
  let sign: (who: Who) => Promise<string>;
  let callNo = 1;
  const raw = async (who: Who, method: 'GET' | 'POST' | 'PUT', url: string, body?: unknown) => app.inject({
    method, url, payload: body as object | undefined,
    headers: { authorization: `Bearer ${await sign(who)}`, origin: ORIGIN, 'x-forwarded-for': `10.2.0.${callNo++ % 250}` },
  });
  const call = async (...a: Parameters<typeof raw>) => {
    const res = await raw(...a);
    return { status: res.statusCode, body: res.json() as Record<string, any> };
  };
  const grant = (role: string, granted: boolean, who: Who = 'kim') => call('admin', 'PUT', `/api/admin/users/${sub(who)}/module-role`, { role, granted });
  const bell = async (who: Who) => (await call(who, 'GET', '/api/notifications')).body['items'] as { kind: string; message: string }[];
  const vehicle = (over: object = {}) => ({ plate: `T ${randomUUID().slice(0, 8)}`, name: `Testkombi ${run}`, type: 'kombi', fuel: 'Diesel', seats: 5, km: 1000, ...over });
  const newVehicle = async (over: object = {}) => (await call('kim', 'POST', '/api/fleet/vehicles', vehicle(over))).body['id'] as string;
  const request = (vehicle_id: string, from: number, to: number, over: object = {}) => ({ vehicle_id, starts_at: at(from), ends_at: at(to), dest: 'Musterstadt', purpose: 'Termin', persons: 2, ...over });

  beforeAll(async () => {
    const { publicKey, privateKey } = await generateKeyPair('RS256');
    const jwk: JWK = { ...(await exportJWK(publicKey)), kid: 'k1', alg: 'RS256' };
    sign = (who) => new SignJWT({ azp: 'portal-frontend', preferred_username: sub(who), name: `${who} ${run}`, email: `${sub(who)}@firma.de`, realm_access: { roles: [ROLE[who]] } })
      .setProtectedHeader({ alg: 'RS256', kid: 'k1' }).setSubject(sub(who)).setIssuer(ISS).setAudience('portal-api')
      .setIssuedAt().setExpirationTime('5m').sign(privateKey);
    pool = new pg.Pool({ max: 4 });
    const user = (id: string) => ({ id, username: id, enabled: true });
    const kc = {
      groupMemberIds: async (g: string) => new Set(g === PORTAL_GROUPS.admin ? [sub('admin')] : g === PORTAL_GROUPS['first-level'] ? [sub('uhd')] : []),
      getUser: async (id: string) => user(id), credentials: async () => [{ type: 'otp' }],
      searchUsers: async (_q: string, first: number) => ({ users: first ? [] : Object.values(SUB).map(user), total: Object.keys(SUB).length }),
    } as unknown as KeycloakAdmin;
    app = await buildApp({
      kc, pool, publicOrigin: ORIGIN, logLevel: 'warn', rateLimitMax: 10_000,
      auth: { issuer: ISS, audience: 'portal-api', allowedAzp: 'portal-frontend', jwks: createLocalJWKSet({ keys: [jwk] }) },
    });
    await app.ready();
    for (const w of Object.keys(ROLE) as Who[]) await call(w, 'GET', '/api/me');
    for (const m of ['fleet', 'rooms'] as const) {
      await call('admin', 'PUT', `/api/admin/modules/${m}`, { enabled: true });
      // Obergrenze offener Buchungen für die übrigen Szenarien abschalten (Konten häufen hier absichtlich viele Buchungen an);
      // die Obergrenze selbst prüft ein eigener Test.
      await call('admin', 'PUT', `/api/admin/modules/${m}`, { maxOpen: 0 });
    }
    expect((await grant('fleet', true)).status).toBe(200);
  });
  afterAll(async () => {
    for (const m of ['fleet', 'rooms'] as const) {
      await call('admin', 'PUT', `/api/admin/modules/${m}`, { enabled: true });
    }
    await grant('fleet', false);
    await app?.close();
    await pool?.end();
  });

  it('Zuständige bestimmt nur die Administration; der UHD hat keine Sonderrechte', async () => {
    expect((await call('kim', 'GET', '/api/modules')).body).toEqual(states('manage', 'use', 'use', 'use', ['fleet']));
    expect((await call('uhd', 'GET', '/api/modules')).body).toEqual(states('use', 'use', 'manage', 'manage'));
    expect((await call('admin', 'GET', '/api/me')).body['modules']).toEqual(states('manage', 'manage', 'manage', 'manage'));
    for (const w of ['anna', 'kim', 'uhd'] as const) {
      expect((await call(w, 'GET', '/api/admin/modules')).status).toBe(403);
      expect((await call(w, 'PUT', '/api/admin/modules/fleet', { enabled: false })).status).toBe(403);
      expect((await call(w, 'PUT', `/api/admin/users/${sub(w)}/module-role`, { role: 'fleet', granted: true })).status).toBe(403);
    }
    for (const w of ['anna', 'uhd'] as const) {
      expect((await call(w, 'GET', '/api/fleet/manage')).status).toBe(403);
      expect((await call(w, 'POST', '/api/fleet/vehicles', vehicle())).status).toBe(403);
      expect((await call(w, 'GET', '/api/rooms/requests')).status).toBe(403);
      expect((await call(w, 'POST', '/api/rooms/list', { name: 'X', seats: 4 })).status).toBe(403);
    }
  });

  it('Menüpunkt einer Buchung je Rolle: der Bereich bleibt auch ohne nutzbar', async () => {
    const nav = (on: boolean, who: Who = 'admin') => call(who, 'PUT', '/api/admin/navigation/fleet', { role: 'user', on });
    const fleet = async (w: Who) => (await call(w, 'GET', '/api/modules')).body['fleet'];
    expect((await nav(true, 'kim')).status).toBe(403);
    expect((await call('admin', 'PUT', '/api/admin/modules/fleet', {})).status).toBe(400);
    expect((await call('admin', 'PUT', '/api/admin/modules/fleet', { sidebar: true })).status).toBe(400);
    try {
      expect((await nav(true)).body['hiddenNav']).toEqual({ user: ['rooms', 'appointments'], 'first-level': BOOKINGS, admin: BOOKINGS });
      expect(await fleet('anna')).toEqual({ level: 'use', sidebar: true, manager: false });
      expect(await fleet('uhd')).toEqual({ level: 'use', sidebar: false, manager: false });
      await nav(false);
      expect(await fleet('anna')).toEqual({ level: 'use', sidebar: false, manager: false });
      expect((await call('anna', 'GET', '/api/fleet/mine')).status).toBe(200);
      // Verwalter behalten ihren Menüpunkt
      expect(await fleet('kim')).toEqual({ level: 'manage', sidebar: true, manager: true });
      // Das frühere Häkchen für alle gilt, solange für die Rolle nichts eingestellt ist
      await pool.query(`UPDATE portal_settings SET value = 'on' WHERE key = 'module.fleet.sidebar'`);
      expect([(await fleet('anna'))['sidebar'], (await fleet('uhd'))['sidebar']]).toEqual([false, true]);
    } finally {
      await pool.query(`UPDATE portal_settings SET value = 'off' WHERE key = 'module.fleet.sidebar'`);
      await nav(false);
    }
  });

  it('übrige Menüpunkte je Rolle: nur Anzeige, die Seiten antworten weiter', async () => {
    const put = (item: string, role: string, on: boolean, who: Who = 'admin') => call(who, 'PUT', `/api/admin/navigation/${item}`, { role, on });
    const hidden = async (w: Who) => (await call(w, 'GET', '/api/modules')).body['hiddenNav'];
    expect((await put('links', 'user', false, 'uhd')).status).toBe(403);
    // Admin lässt sich nicht ausblenden, und Mitarbeitende haben keinen Support
    expect((await put('admin', 'admin', false)).status).toBe(400);
    expect((await put('support', 'user', false)).status).toBe(400);
    expect((await call('admin', 'GET', '/api/admin/modules')).body['hiddenNav']).toEqual({ user: BOOKINGS, 'first-level': BOOKINGS, admin: BOOKINGS });
    try {
      expect((await put('links', 'user', false)).body['hiddenNav']).toEqual({ user: [...BOOKINGS, 'links'], 'first-level': BOOKINGS, admin: BOOKINGS });
      await put('support', 'first-level', false);
      expect(await hidden('anna')).toEqual(['links']);
      expect((await call('anna', 'GET', '/api/me')).body['modules'].hiddenNav).toEqual(['links']);
      expect(await hidden('uhd')).toEqual(['support']);
      expect(await hidden('admin')).toEqual([]);
      expect((await call('anna', 'GET', '/api/links')).status).toBe(200);
    } finally {
      await put('links', 'user', true);
      await put('support', 'first-level', true);
    }
    expect(await hidden('anna')).toEqual([]);
  });

  it('je Rolle: es zählt die höchste, Zuständige behalten ihren Bereich, der Schalter bleibt erreichbar', async () => {
    const role = (area: string, r: string, on: boolean) => call('admin', 'PUT', `/api/admin/modules/${area}`, { role: r, on });
    const status = async (who: Who, url: string) => (await call(who, 'GET', url)).status;
    const v = await newVehicle();
    await call('ben', 'POST', '/api/fleet/requests', request(v, 900, 901));
    expect((await bell('kim')).some((n) => n.kind === 'fleet_request')).toBe(true);
    expect((await call('kim', 'PUT', '/api/admin/modules/fleet', { role: 'user', on: false })).status).toBe(403);

    expect((await role('fleet', 'user', false)).body['fleet']).toMatchObject({ enabled: true, roles: { user: false, 'first-level': true, admin: true } });
    expect([await status('anna', '/api/fleet/mine'), await status('uhd', '/api/fleet/mine'), await status('kim', '/api/fleet/manage')]).toEqual([404, 200, 200]);
    expect((await call('anna', 'POST', '/api/fleet/requests', request(v, 902, 903))).status).toBe(404);
    expect((await call('anna', 'GET', '/api/modules')).body['fleet']).toEqual({ level: 'off', sidebar: false, manager: false });

    // Die Administration schaltet sich selbst aus und wieder ein; die Verwalterrolle lässt sich weiter vergeben
    await role('fleet', 'admin', false);
    expect([await status('admin', '/api/fleet/manage'), await status('admin', '/api/admin/modules')]).toEqual([404, 200]);
    expect((await call('admin', 'GET', '/api/admin/users/status')).body['moduleRoles']).toEqual(['fleet', 'rooms', 'appointments']);
    expect((await grant('fleet', true)).status).toBe(200);
    // Für alle aus schlägt die Zuständigkeit, die Rollen bleiben gespeichert
    await call('admin', 'PUT', '/api/admin/modules/fleet', { enabled: false });
    expect(await status('kim', '/api/fleet/manage')).toBe(404);
    expect((await bell('kim')).some((n) => n.kind.startsWith('fleet_'))).toBe(false);
    expect((await call('admin', 'PUT', '/api/admin/modules/fleet', { enabled: true })).body['fleet'].roles).toEqual({ user: false, 'first-level': true, admin: false });
    await role('fleet', 'admin', true);
    await role('fleet', 'user', true);
    expect(await status('anna', '/api/fleet/mine')).toBe(200);
  });

  it('Meldungen eines Bereichs verschwinden nur bei der betroffenen Rolle', async () => {
    await pool.query(`INSERT INTO notifications (recipient_sub, kind, message, link, module) SELECT s, 'rooms_changed', $2, '/raeume', 'rooms' FROM unnest($1::text[]) AS s`, [[sub('ben'), sub('uhd')], `Raum ${run}`]);
    const has = async (who: Who) => (await bell(who)).some((n) => n.message === `Raum ${run}`);
    await call('admin', 'PUT', '/api/admin/modules/rooms', { role: 'user', on: false });
    expect([await has('ben'), await has('uhd')]).toEqual([false, true]);
    await call('ben', 'POST', '/api/notifications/delete', { all: true });
    await call('admin', 'PUT', '/api/admin/modules/rooms', { role: 'user', on: true });
    expect(await has('ben')).toBe(true);
  });

  it.each([
    ['stats', [['GET', '/api/stats'], ['GET', '/api/stats/export.xml'], ['GET', '/api/forecast']]],
    ['assistant', [['GET', '/api/assistant?q=drucker'], ['GET', '/api/assistant/articles']]],
    ['feedback', [['POST', '/api/portal-feedback', { mood: 'good', message: 'Test' }]]],
    ['links', [['GET', '/api/links'], ['POST', '/api/links', { title: 'x', url: 'https://x.example' }]]],
  ] as const)('%s: für den UHD aus, sonst unverändert', async (area, routes) => {
    const set = (on: boolean) => call('admin', 'PUT', `/api/admin/modules/${area}`, { role: 'first-level', on });
    const codes = async (who: Who) => Promise.all(routes.map(async ([m, url, body]) => (await raw(who, m, url, body)).statusCode));
    await set(false);
    try {
      expect(await codes('uhd')).toEqual(routes.map(() => 404));
      expect((await codes('admin')).every((c) => c < 300)).toBe(true);
      expect((await codes('anna'))[0]).toBeLessThan(300);
    } finally { await set(true); }
    expect((await codes('uhd')).every((c) => c < 300)).toBe(true);
  });

  it('Fahrauftrag von der Anfrage bis zur Rückgabe', async () => {
    const v = await newVehicle();
    const made = await call('anna', 'POST', '/api/fleet/requests', request(v, 1, 5));
    expect(made.status).toBe(201);
    const id = made.body['id'] as string;
    expect(made.body['number']).toMatch(/^FA-\d{5}$/);
    expect((await bell('kim')).some((n) => n.kind === 'fleet_request' && n.message.includes(made.body['number']))).toBe(true);

    // vorgemerkt: niemand sonst bekommt es, ohne zu erfahren, warum
    const second = await call('ben', 'POST', '/api/fleet/requests', request(v, 4, 6));
    expect(second.status).toBe(409);
    expect(second.body['message']).not.toContain('anna');
    expect((await call('ben', 'POST', '/api/fleet/requests', request(v, 5, 6))).status).toBe(201);
    const free = async (from: number, to: number) => (await call('ben', 'GET', `/api/fleet/available?from=${at(from)}&to=${at(to)}`)).body['items'].find((x: { id: string }) => x.id === v);
    expect(await free(2, 3)).toMatchObject({ free: false, free_from: at(6) });
    expect(await free(6, 7)).toMatchObject({ free: true });
    expect(Object.keys(await free(6, 7))).not.toContain('plate');

    // Mitarbeitende entscheiden und bearbeiten nichts
    for (const a of ['approve', 'reject', 'cancel', 'issue', 'return', 'extend']) expect((await call('anna', 'POST', `/api/fleet/trips/${id}/${a}`, {})).status, a).toBe(403);
    expect((await call('ben', 'POST', `/api/fleet/requests/${id}/withdraw`, {})).status).toBe(404);

    expect((await call('kim', 'POST', `/api/fleet/trips/${id}/approve`, {})).status).toBe(200);
    expect((await bell('anna'))[0]).toMatchObject({ kind: 'fleet_approved' });

    const issue = { km: 1010, tank: 'voll', license_checked: true, key_handed: true };
    // Dokumente legt nur die KFZ-Stelle ab, die Person kann ihre ansehen
    const file = { owner: 'trip', id, name: 'Fahrauftrag.pdf', data: PDF };
    for (const w of ['anna', 'ben'] as const) expect((await call(w, 'POST', '/api/fleet/files', file)).status).toBe(403);
    expect((await call('kim', 'POST', '/api/fleet/files', { ...file, data: PNG })).status).toBe(400);
    const doc = (await call('kim', 'POST', '/api/fleet/files', file)).body['id'] as string;
    expect((await call('anna', 'POST', `/api/fleet/files/${doc}/delete`, {})).status).toBe(403);
    expect((await raw('ben', 'GET', `/api/fleet/files/${doc}`)).statusCode).toBe(404);
    const got = await raw('anna', 'GET', `/api/fleet/files/${doc}`);
    expect(got.headers['content-type']).toBe('application/pdf');
    expect(got.rawPayload.toString('base64')).toBe(PDF);

    expect((await call('kim', 'POST', `/api/fleet/trips/${id}/issue`, { ...issue, license_checked: false })).status).toBe(400);
    expect((await call('kim', 'POST', `/api/fleet/trips/${id}/issue`, { ...issue, km: 900 })).status).toBe(400);
    expect((await call('kim', 'POST', `/api/fleet/trips/${id}/issue`, issue)).status).toBe(200);
    expect((await call('anna', 'POST', `/api/fleet/requests/${id}/withdraw`, {})).status).toBe(409);
    expect((await call('kim', 'POST', `/api/fleet/files/${doc}/delete`, {})).status).toBe(409);
    expect((await call('kim', 'POST', `/api/fleet/trips/${id}/extend`, { ends_at: at(6) })).status).toBe(409); // Ben ist direkt danach dran
    expect((await call('kim', 'POST', `/api/fleet/trips/${id}/return`, { km: 1005, tank: '1/2' })).status).toBe(400);
    expect((await call('kim', 'POST', `/api/fleet/trips/${id}/return`, { km: 1100, tank: '1/2' })).status).toBe(200);
    const all = (await call('kim', 'GET', '/api/fleet/manage')).body;
    expect(all['vehicles'].find((x: { id: string }) => x.id === v).km).toBe(1100);
    expect(all['trips'].find((x: { id: string }) => x.id === id)).toMatchObject({ status: 'done', km_out: 1010, km_in: 1100 });
    expect((await call('anna', 'GET', '/api/fleet/mine')).body['items'].map((x: { id: string }) => x.id)).toEqual([id]);
  });

  it('gleichzeitige Anfragen vergeben ein Fahrzeug nur einmal', async () => {
    const v = await newVehicle();
    const r = await Promise.all((['anna', 'ben', 'uhd', 'admin'] as const).map((w) => call(w, 'POST', '/api/fleet/requests', request(v, 10, 12))));
    expect(r.map((x) => x.status).sort()).toEqual([201, 409, 409, 409]);
  });

  it('Buchbarkeit, Sitzplätze, Kennzeichen, Ausmustern und Löschen', async () => {
    const hidden = await newVehicle({ bookable: false });
    expect((await call('anna', 'POST', '/api/fleet/requests', request(hidden, 1, 2))).status).toBe(400);
    const photo = (await call('kim', 'POST', '/api/fleet/files', { owner: 'vehicle', id: hidden, name: 'a.png', data: PNG })).body['id'] as string;
    expect((await raw('anna', 'GET', `/api/fleet/files/${photo}`)).statusCode).toBe(404);
    expect((await raw('kim', 'GET', `/api/fleet/files/${photo}`)).statusCode).toBe(200);
    expect((await call('kim', 'POST', '/api/fleet/files', { owner: 'vehicle', id: hidden, name: 'a.pdf', data: PDF })).status).toBe(400);
    expect((await call('kim', 'POST', `/api/fleet/vehicles/${hidden}/delete`, {})).status).toBe(200);

    const body = vehicle();
    const v = (await call('kim', 'POST', '/api/fleet/vehicles', body)).body['id'] as string;
    expect((await call('kim', 'POST', '/api/fleet/vehicles', { ...body, plate: body.plate.toLowerCase() })).status).toBe(409);
    expect((await call('anna', 'POST', '/api/fleet/requests', request(v, 1, 2, { persons: 6 }))).status).toBe(400);
    expect((await call('anna', 'POST', '/api/fleet/requests', request(v, -5, 2))).status).toBe(400);
    expect((await call('anna', 'POST', '/api/fleet/requests', request(v, 2, 1))).status).toBe(400);
    const t = (await call('kim', 'POST', '/api/fleet/trips', { ...request(v, 1, 2), driver_name: 'Gast' })).body['id'] as string;
    expect((await call('kim', 'PUT', `/api/fleet/vehicles/${v}`, { ...body, active: false })).status).toBe(409);
    expect((await call('kim', 'POST', `/api/fleet/trips/${t}/cancel`, {})).status).toBe(200);
    expect((await call('kim', 'POST', `/api/fleet/vehicles/${v}/delete`, {})).status).toBe(409);
    expect((await call('kim', 'PUT', `/api/fleet/vehicles/${v}`, { ...body, active: false })).status).toBe(200);
    expect((await call('kim', 'POST', '/api/fleet/trips', { ...request(v, 1, 2), driver_name: 'Gast' })).status).toBe(400);
  });

  it('Freigabe, Ausgabe und Rückgabe gehen ohne Dokument', async () => {
    const v = await newVehicle();
    const id = (await call('anna', 'POST', '/api/fleet/requests', request(v, 1, 5))).body['id'] as string;
    for (const [step, body] of [['approve', {}], ['issue', { km: 1010, tank: 'voll', license_checked: true, key_handed: true }], ['return', { km: 1020, tank: 'voll' }]] as const) {
      expect((await call('kim', 'POST', `/api/fleet/trips/${id}/${step}`, body)).status, step).toBe(200);
    }
  });

  it('Schaden sperrt das Fahrzeug, „Behoben“ hebt die Sperre auf', async () => {
    const v = await newVehicle();
    const t = await call('kim', 'POST', '/api/fleet/trips', { ...request(v, 20, 22), driver_name: 'Gast' });
    const d = await call('kim', 'POST', '/api/fleet/damages', { vehicle_id: v, found_at: new Date().toISOString(), reported_by: 'Kim', place: 'Heck', severity: 'unsicher', description: 'Delle', block: true });
    expect(d.body['affected']).toEqual([t.body['number']]);
    expect((await call('anna', 'POST', '/api/fleet/requests', request(v, 30, 31))).status).toBe(409);
    const free = async () => (await call('anna', 'GET', `/api/fleet/available?from=${at(30)}&to=${at(31)}`)).body['items'].find((x: { id: string }) => x.id === v);
    expect(await free()).toMatchObject({ free: false, free_from: null });
    expect((await call('kim', 'POST', '/api/fleet/blocks', { vehicle_id: v, reason: 'Werkstatt', starts_at: at(1), ends_at: at(2) })).status).toBe(409);
    expect((await call('kim', 'PUT', `/api/fleet/damages/${d.body['id']}`, { status: 'behoben', note: 'ok', lift: true })).status).toBe(200);
    expect(await free()).toMatchObject({ free: true });
  });

  it('Räume: Belegung ohne Namen, Freigabe, Überschneidung, Ändern und Stornieren', async () => {
    const mk = async (over: object) => (await call('admin', 'POST', '/api/rooms/list', { managers: [sub('kim')], name: `Raum ${randomUUID().slice(0, 8)}`, seats: 6, equipment: ['Beamer'], ...over })).body['id'] as string;
    const direct = await mk({}), checked = await mk({ needs_approval: true });
    const book = (room_id: string, from: number, to: number, over: object = {}) => ({ room_id, title: 'Geheimes Thema', starts_at: at(from), ends_at: at(to), persons: 4, ...over });
    const a = await call('anna', 'POST', '/api/rooms/bookings', book(direct, 1, 3));
    expect(a.body['status']).toBe('confirmed');
    expect((await call('ben', 'POST', '/api/rooms/bookings', book(direct, 2, 4))).status).toBe(409);
    expect((await call('ben', 'POST', '/api/rooms/bookings', book(direct, 3, 4))).status).toBe(201);
    expect((await call('ben', 'POST', '/api/rooms/bookings', book(direct, 5, 6, { persons: 7 }))).status).toBe(400);
    const seen = async (w: Who) => (await call(w, 'GET', `/api/rooms?from=${at(0)}&to=${at(24)}`)).body['bookings'].find((x: { id: string }) => x.id === a.body['id']);
    expect(await seen('ben')).toMatchObject({ mine: false, title: null, person: null, note: null, persons: null });
    expect(await seen('uhd')).toMatchObject({ title: null, person: null });
    expect(await seen('kim')).toMatchObject({ title: 'Geheimes Thema', person: `anna ${run}` });
    expect((await call('ben', 'PUT', `/api/rooms/bookings/${a.body['id']}`, book(direct, 6, 7))).status).toBe(404);
    expect((await call('ben', 'POST', `/api/rooms/bookings/${a.body['id']}/cancel`, {})).status).toBe(404);
    expect((await call('anna', 'PUT', `/api/rooms/bookings/${a.body['id']}`, book(direct, 1, 2))).status).toBe(200);
    // Der Beginn lässt sich nicht in die Vergangenheit legen
    expect((await call('anna', 'PUT', `/api/rooms/bookings/${a.body['id']}`, book(direct, -48, 2))).body['error']).toBe('bad_range');

    const q = await call('anna', 'POST', '/api/rooms/bookings', book(checked, 1, 3));
    expect(q.body['status']).toBe('requested');
    expect((await call('kim', 'GET', '/api/rooms/requests')).body['items'].some((x: { id: string }) => x.id === q.body['id'])).toBe(true);
    expect((await call('anna', 'POST', `/api/rooms/bookings/${q.body['id']}/approve`, {})).status).toBe(403);
    expect((await call('kim', 'POST', `/api/rooms/bookings/${q.body['id']}/approve`, {})).status).toBe(200);
    expect((await bell('anna'))[0]).toMatchObject({ kind: 'rooms_approved' });
    // verschoben: braucht eine neue Freigabe
    expect((await call('anna', 'PUT', `/api/rooms/bookings/${q.body['id']}`, book(checked, 5, 6))).body['status']).toBe('requested');
    expect((await call('admin', 'POST', `/api/rooms/list/${checked}/delete`, {})).status).toBe(409);
  });

  it('ausgeschaltet sieht es niemand, auch nicht die Administration; danach ist alles wieder da', async () => {
    const v = await newVehicle();
    const id = (await call('anna', 'POST', '/api/fleet/requests', request(v, 40, 41))).body['id'] as string;
    await call('kim', 'POST', `/api/fleet/trips/${id}/approve`, {});
    const unread = async () => (await call('anna', 'GET', '/api/notifications')).body['unread'] as number;
    const before = await unread();
    const top = async () => JSON.stringify((await call('admin', 'GET', '/api/stats?days=30')).body['admin']['topActions']);
    expect(await top()).toContain('fleet.');

    for (const m of ['fleet', 'rooms']) expect((await call('admin', 'PUT', `/api/admin/modules/${m}`, { enabled: false })).status).toBe(200);
    for (const w of ['anna', 'kim', 'uhd', 'admin'] as const) {
      for (const [method, url] of [
        ['GET', `/api/fleet/available?from=${at(1)}&to=${at(2)}`], ['GET', '/api/fleet/mine'], ['GET', '/api/fleet/manage'], ['POST', '/api/fleet/requests'], ['POST', '/api/fleet/files'],
        ['GET', `/api/fleet/files/${id}`], ['POST', '/api/fleet/vehicles'], ['POST', `/api/fleet/trips/${id}/cancel`],
        ['GET', `/api/rooms?from=${at(1)}&to=${at(2)}`], ['GET', '/api/rooms/mine'], ['GET', '/api/rooms/requests'], ['POST', '/api/rooms/bookings'], ['POST', '/api/rooms/list'],
      ] as const) expect((await call(w, method, url, method === 'POST' ? {} : undefined)).status, `${w} ${method} ${url}`).toBe(404);
      expect((await call(w, 'GET', '/api/me')).body['modules']).toEqual(states('off', 'off', ...(w === 'admin' || w === 'uhd' ? ['manage', 'manage'] : [])));
      expect((await call(w, 'GET', '/api/tickets/summary')).body['modules']).toEqual(states('off', 'off', ...(w === 'admin' || w === 'uhd' ? ['manage', 'manage'] : [])));
      expect((await bell(w)).filter((n) => /^(fleet|rooms)_/.test(n.kind))).toEqual([]);
    }
    expect(await unread()).toBeLessThan(before);
    expect(await top()).not.toMatch(/"(fleet|rooms)\./);
    // „Alle löschen“ trifft keine verborgenen Meldungen
    await call('anna', 'POST', '/api/notifications/delete', { all: true });
    expect((await call('admin', 'GET', '/api/admin/modules')).body['fleet']).toMatchObject({ enabled: false, managers: [{ sub: sub('kim') }] });

    for (const m of ['fleet', 'rooms']) await call('admin', 'PUT', `/api/admin/modules/${m}`, { enabled: true });
    expect((await call('anna', 'GET', '/api/fleet/mine')).body['items'].some((x: { id: string; status: string }) => x.id === id && x.status === 'planned')).toBe(true);
    expect((await bell('anna')).some((n) => n.kind === 'fleet_approved')).toBe(true);
  });

  it('Räume: wer zugewiesen ist, verwaltet nur seine Räume', async () => {
    const body = (over: object = {}) => ({ name: `Raum ${randomUUID().slice(0, 8)}`, seats: 6, needs_approval: true, ...over });
    const [a, b] = [body({ managers: [sub('ben')] }), body({ managers: [sub('uhd')] })];
    for (const w of ['ben', 'kim', 'uhd'] as const) expect((await call(w, 'POST', '/api/rooms/list', body())).status).toBe(403);
    const mk = async (x: object) => (await call('admin', 'POST', '/api/rooms/list', x)).body['id'] as string;
    const [ra, rb] = [await mk(a), await mk(b)];
    expect((await call('ben', 'GET', '/api/modules')).body).toEqual(states('use', 'manage', 'use', 'use', ['rooms']));

    const book = async (who: Who, room_id: string, from: number) =>
      (await call(who, 'POST', '/api/rooms/bookings', { room_id, title: 'Thema', starts_at: at(from), ends_at: at(from + 1) })).body as { id: string; status: string };
    const [ba, bb] = [await book('anna', ra, 50), await book('anna', rb, 50)];
    expect([ba.status, bb.status]).toEqual(['requested', 'requested']);
    // eigener Raum sofort, fremder nur auf Anfrage
    expect((await book('ben', ra, 52)).status).toBe('confirmed');
    expect((await book('ben', rb, 52)).status).toBe('requested');
    expect((await bell('ben')).filter((n) => n.kind === 'rooms_request' && n.message.includes(a.name))).toHaveLength(1);
    expect((await bell('ben')).some((n) => n.message.includes(b.name))).toBe(false);

    const requests = (await call('ben', 'GET', '/api/rooms/requests')).body['items'] as { room_id: string }[];
    expect(requests.map((r) => r.room_id)).toEqual([ra]);
    const plan = (await call('ben', 'GET', `/api/rooms?from=${at(49)}&to=${at(52)}`)).body;
    expect(plan['bookings'].find((x: { id: string }) => x.id === ba.id)).toMatchObject({ title: 'Thema', person: `anna ${run}` });
    expect(plan['bookings'].find((x: { id: string }) => x.id === bb.id)).toMatchObject({ title: null, person: null });
    const seen = (id: string) => plan['rooms'].find((r: { id: string }) => r.id === id);
    expect([seen(ra).manage, seen(rb).manage, 'managers' in seen(ra)]).toEqual([true, false, false]);

    const move = (id: string, room_id: string) => call('ben', 'PUT', `/api/rooms/bookings/${id}`, { room_id, title: 'Thema', starts_at: at(54), ends_at: at(55) });
    for (const path of ['approve', 'reject', 'cancel']) expect((await call('ben', 'POST', `/api/rooms/bookings/${bb.id}/${path}`, {})).status).toBe(404);
    expect((await move(bb.id, ra)).status).toBe(404);
    expect((await move(ba.id, rb)).status).toBe(400);
    expect((await call('ben', 'POST', `/api/rooms/bookings/${ba.id}/approve`, {})).status).toBe(200);
    expect((await move(ba.id, ra)).body['status']).toBe('confirmed');

    const { managers: _, ...plain } = a;
    expect((await call('ben', 'PUT', `/api/rooms/list/${ra}`, { ...plain, note: 'neu' })).status).toBe(200);
    expect((await call('ben', 'PUT', `/api/rooms/list/${ra}`, { ...plain, managers: [sub('ben'), sub('anna')] })).status).toBe(403);
    expect((await call('ben', 'PUT', `/api/rooms/list/${rb}`, { ...plain, name: b.name })).status).toBe(404);
    expect((await call('ben', 'POST', `/api/rooms/list/${ra}/delete`, {})).status).toBe(403);

    // Zuweisung ohne Angabe unverändert, mit leerer Liste entzogen
    const managers = async () => (await call('admin', 'GET', `/api/rooms?from=${at(1)}&to=${at(2)}`)).body['rooms'].find((r: { id: string }) => r.id === ra).managers;
    expect(await managers()).toMatchObject([{ sub: sub('ben'), name: `ben ${run}` }]);
    expect((await call('admin', 'PUT', `/api/rooms/list/${ra}`, { ...plain, managers: [] })).status).toBe(200);
    expect((await call('ben', 'GET', '/api/modules')).body['rooms']['level']).toBe('use');
    expect((await call('ben', 'POST', `/api/rooms/bookings/${ba.id}/cancel`, {})).status).toBe(404);
    expect((await call('admin', 'POST', `/api/rooms/bookings/${ba.id}/cancel`, {})).status).toBe(200);
  });

  it('Rolle Fahrzeugverwalter: zusätzlich zur Portal-Rolle, ohne weitere Rechte', async () => {
    const list = async (role: string) => (await call('admin', 'GET', `/api/admin/users?role=${role}`)).body;
    expect((await grant('links', true, 'uhd')).status).toBe(400);
    expect((await grant('fleet', true, 'anna')).body).toMatchObject({ changed: true });
    expect((await call('anna', 'GET', '/api/modules')).body).toEqual(states('manage', 'use', 'use', 'use', ['fleet']));
    expect((await list('fleet'))['items'].map((u: { id: string }) => u.id).sort()).toEqual([sub('kim'), sub('anna')].sort());
    for (const url of ['/api/admin/users', '/api/support/users', '/api/support/tickets']) expect((await call('anna', 'GET', url)).status).toBe(403);
    // ausgeschalteter Bereich: Rolle weder sichtbar noch vergebbar, danach wieder da
    await call('admin', 'PUT', '/api/admin/modules/fleet', { enabled: false });
    expect((await list('all'))['items'].every((u: { moduleRoles: string[] }) => !u.moduleRoles.includes('fleet'))).toBe(true);
    expect((await grant('fleet', false, 'anna')).status).toBe(404);
    await call('admin', 'PUT', '/api/admin/modules/fleet', { enabled: true });
    expect((await call('anna', 'GET', '/api/modules')).body['fleet']['level']).toBe('manage');
    expect((await grant('fleet', false, 'anna')).status).toBe(200);
    expect((await call('anna', 'GET', '/api/modules')).body['fleet']['level']).toBe('use');
  });

  it('nur für Verwalter: Mitarbeitende und UHD sehen nichts, Verwalter arbeiten weiter', async () => {
    const role = (area: string, r: string, on: boolean) => call('admin', 'PUT', `/api/admin/modules/${area}`, { role: r, on });
    const status = async (who: Who, url: string) => (await call(who, 'GET', url)).status;
    const calendar = `/api/appointments/calendar?from=${at(0).slice(0, 10)}`;
    expect((await role('links', 'manager', false)).status).toBe(400);
    // Zuweisungen zu Räumen aus früheren Tests aufheben
    for (const w of ['kim', 'uhd'] as const) await grant('rooms', false, w);
    for (const m of ['rooms', 'appointments']) expect((await grant(m, true)).body).toMatchObject({ changed: true });
    const areas = ['fleet', 'rooms', 'appointments'];
    for (const a of areas) for (const r of ['user', 'first-level']) await role(a, r, false);
    expect((await call('kim', 'GET', '/api/modules')).body).toEqual(states('manage', 'manage', 'manage', 'use', areas));
    expect([await status('kim', '/api/fleet/manage'), await status('kim', '/api/rooms/requests'), await status('kim', calendar)]).toEqual([200, 200, 200]);
    // Einstellungen, Tickets und Konten gehören nicht dazu
    for (const url of ['/api/appointments/settings', '/api/support/tickets', '/api/support/users', '/api/admin/modules']) expect(await status('kim', url), url).toBe(403);
    for (const w of ['ben', 'uhd'] as const) {
      expect([await status(w, '/api/fleet/mine'), await status(w, '/api/rooms/mine'), await status(w, '/api/appointments'), await status(w, calendar)]).toEqual([404, 404, 404, 404]);
    }
    // Schalter „Verwalter“ aus: Es zählt wieder nur die Rolle im Portal, die Vergabe bleibt gespeichert
    expect((await role('appointments', 'manager', false)).body['appointments']).toMatchObject({ manager: false, managers: [{ sub: sub('kim') }] });
    expect([await status('kim', calendar), await status('kim', '/api/fleet/manage')]).toEqual([404, 200]);
    await role('appointments', 'manager', true);
    expect(await status('kim', calendar)).toBe(200);
    for (const a of areas) for (const r of ['user', 'first-level']) await role(a, r, true);
    for (const m of ['rooms', 'appointments']) await grant(m, false);
    expect(await status('kim', calendar)).toBe(403);
  });

  it('Raumverwalter: Rolle und Zuweisung gehören zusammen', async () => {
    const room = { name: `Raum ${randomUUID().slice(0, 8)}`, seats: 6, needs_approval: true };
    const id = (await call('admin', 'POST', '/api/rooms/list', room)).body['id'] as string;
    const state = async () => (await call('ben', 'GET', '/api/modules')).body['rooms'];
    const assign = (...who: Who[]) => call('admin', 'PUT', `/api/rooms/list/${id}`, { ...room, managers: who.map(sub) });
    const managed = async () => ((await call('ben', 'GET', `/api/rooms?from=${at(1)}&to=${at(2)}`)).body['rooms'] as { id: string; manage: boolean }[]).filter((r) => r.manage).map((r) => r.id);
    // Rolle ohne Raum: Bereich ja, aber kein Raum
    await grant('rooms', true, 'ben');
    expect([(await state()).level, await managed()]).toEqual(['manage', []]);
    await grant('rooms', false, 'ben');
    // Zuweisung bringt die Rolle mit, die letzte nimmt sie wieder
    await assign('ben');
    expect([await state(), await managed()]).toEqual([{ level: 'manage', sidebar: true, manager: true }, [id]]);
    expect((await call('admin', 'GET', '/api/admin/users?role=rooms')).body['items'].find((u: { id: string }) => u.id === sub('ben'))).toMatchObject({ moduleRoles: ['rooms'] });
    await assign();
    expect(await state()).toEqual({ level: 'use', sidebar: false, manager: false });
    // Rolle entziehen hebt auch die Zuweisung auf
    await assign('ben');
    expect((await grant('rooms', false, 'ben')).body).toMatchObject({ changed: true });
    expect([(await state()).level, await managed()]).toEqual(['use', []]);
    // Verwalter aus: auch die eigenen Räume lassen sich nicht mehr verwalten, Anfragen gehen an die Administration
    await assign('ben');
    await call('admin', 'PUT', '/api/admin/modules/rooms', { role: 'manager', on: false });
    expect([(await state()).level, await managed()]).toEqual(['use', []]);
    await call('uhd', 'POST', '/api/rooms/bookings', { room_id: id, title: 'Thema', starts_at: at(70), ends_at: at(71) });
    const asked = async (who: Who) => (await bell(who)).some((n) => n.kind === 'rooms_request' && n.message.includes(room.name));
    expect([await asked('ben'), await asked('admin')]).toEqual([false, true]);
    await call('admin', 'PUT', '/api/admin/modules/rooms', { role: 'manager', on: true });
    expect(await managed()).toEqual([id]);
    // Raum gelöscht: ohne weiteren Raum endet auch die Rolle
    const empty = (await call('admin', 'POST', '/api/rooms/list', { ...room, name: `${room.name} b`, managers: [sub('uhd')] })).body['id'] as string;
    expect((await call('uhd', 'GET', '/api/modules')).body['rooms'].level).toBe('manage');
    await call('admin', 'POST', `/api/rooms/list/${empty}/delete`, {});
    expect((await call('uhd', 'GET', '/api/modules')).body['rooms']).toMatchObject({ manager: false });
  });

  it('Raumverwalter buchen in ihren Räumen auch für andere', async () => {
    const mk = async (who: Who) => (await call('admin', 'POST', '/api/rooms/list', { name: `Raum ${randomUUID().slice(0, 8)}`, seats: 6, needs_approval: true, managers: [sub(who)] })).body['id'] as string;
    const [own, foreign] = [await mk('ben'), await mk('kim')];
    const body = (room_id: string, from: number, over: object = {}) => ({ room_id, title: 'Lagebesprechung', starts_at: at(from), ends_at: at(from + 1), person: 'Eva Extern', ...over });
    for (const [who, room] of [['ben', foreign], ['uhd', own]] as const) expect((await call(who, 'POST', '/api/rooms/bookings', body(room, 100))).status).toBe(403);
    const made = await call('ben', 'POST', '/api/rooms/bookings', body(own, 100));
    expect(made.body['status']).toBe('confirmed');
    const id = made.body['id'] as string;
    const seen = async (who: Who) => (await call(who, 'GET', `/api/rooms?from=${at(99)}&to=${at(105)}`)).body['bookings'].find((x: { id: string }) => x.id === id);
    expect(await seen('ben')).toMatchObject({ mine: false, by_user: false, person: 'Eva Extern', title: 'Lagebesprechung' });
    expect(await seen('uhd')).toMatchObject({ mine: false, by_user: null, person: null, title: null });
    expect((await call('ben', 'GET', '/api/rooms/mine')).body['items'].some((x: { id: string }) => x.id === id)).toBe(false);
    // Ändern samt Name, für Unbeteiligte unsichtbar
    expect((await call('uhd', 'PUT', `/api/rooms/bookings/${id}`, body(own, 102))).status).toBe(404);
    expect((await call('ben', 'PUT', `/api/rooms/bookings/${id}`, body(own, 102, { person: 'Eva Neu' }))).status).toBe(200);
    expect(await seen('ben')).toMatchObject({ person: 'Eva Neu', starts_at: at(102) });
    // Der Name an der eigenen Buchung einer Person lässt sich nicht ändern
    const mine = (await call('uhd', 'POST', '/api/rooms/bookings', { ...body(own, 104), person: null })).body['id'] as string;
    expect((await call('ben', 'PUT', `/api/rooms/bookings/${mine}`, body(own, 104))).status).toBe(200);
    expect((await pool.query('SELECT booked_by_sub, booked_by_name FROM room_bookings WHERE id = $1', [mine])).rows[0]).toEqual({ booked_by_sub: sub('uhd'), booked_by_name: `uhd ${run}` });
    expect((await call('ben', 'POST', `/api/rooms/bookings/${id}/cancel`, {})).status).toBe(200);
  });

  it('Terminverwalter bekommt neue Termine gemeldet und darf absagen', async () => {
    const booking = (await pool.query<{ id: string }>(`INSERT INTO appointments (booked_by_sub, booked_by_name, topic, starts_at, ends_at) VALUES ($1, 'Ben', $2, $3, $4) RETURNING id`,
      [sub('ben'), `Thema ${run}`, at(80), at(81)])).rows[0]!.id;
    const cancel = (who: Who) => call(who, 'POST', `/api/appointments/${booking}/cancel`, {});
    expect((await cancel('kim')).status).toBe(404);
    await grant('appointments', true);
    const other = (await pool.query<{ id: string }>(`INSERT INTO appointments (booked_by_sub, booked_by_name, topic, starts_at, ends_at) VALUES ($1, 'Ben', 'x', $2, $3) RETURNING id`, [sub('ben'), at(90), at(91)])).rows[0]!.id;
    await call('ben', 'POST', `/api/appointments/${other}/cancel`, {});
    expect((await bell('kim')).some((n) => n.kind === 'appointment_cancelled')).toBe(true);
    expect((await cancel('kim')).status).toBe(200);
    expect((await bell('ben'))[0]).toMatchObject({ kind: 'appointment_cancelled' });
    await grant('appointments', false);
  });

  it('Auskunft, Kontolöschung und Aufbewahrungsfrist', async () => {
    const data = await collectPersonalData(pool, { sub: sub('anna'), reason: 'Test', includeInternal: false, kcUser: null, kcCredentials: null, role: 'user' }) as Record<string, any[]>;
    expect(data['fahrauftraege']!.some((t) => t.status === 'abgeschlossen' && t.dokumente === 'Fahrauftrag.pdf')).toBe(true);
    expect(data['raumbuchungen']!.length).toBeGreaterThan(0);

    await cleanupDeletedAccount(pool, sub('anna'));
    const open = await pool.query(`SELECT 1 FROM fleet_trips WHERE driver_sub = $1 AND status IN ('requested', 'planned')
      UNION ALL SELECT 1 FROM room_bookings WHERE booked_by_sub = $1 AND status IN ('requested', 'confirmed') AND ends_at > now()`, [sub('anna')]);
    expect(open.rowCount).toBe(0);

    const done = (await pool.query<{ id: string }>(`SELECT id FROM fleet_trips WHERE driver_sub = $1 AND status = 'done'`, [sub('anna')])).rows[0]!.id;
    await pruneModules(pool, 1095);
    expect((await pool.query('SELECT anonymized FROM fleet_trips WHERE id = $1', [done])).rows[0].anonymized).toBe(false);
    await pool.query(`UPDATE fleet_trips SET returned_at = now() - interval '1200 days' WHERE id = $1`, [done]);
    expect((await pruneModules(pool, 1095)).anonymized_trips).toBe(1);
    expect((await pool.query('SELECT driver_sub, driver_name, dest FROM fleet_trips WHERE id = $1', [done])).rows[0]).toEqual({ driver_sub: null, driver_name: 'anonymisiert', dest: '–' });
    expect((await pool.query('SELECT 1 FROM fleet_files WHERE trip_id = $1', [done])).rowCount).toBe(0);
  });

  // Als letzter Test, weil er absichtlich mehrere Buchungen anlegt (Obergrenze); läuft eigenständig.
  // Obergrenzen werden relativ zum aktuellen Bestand gesetzt, weil ben aus früheren Tests schon offene Buchungen hat.
  it('Obergrenze offener Buchungen je Person (Fahrzeug und Raum)', async () => {
    for (const m of ['fleet', 'rooms'] as const) {
      await call('admin', 'PUT', `/api/admin/modules/${m}`, { enabled: true });
      await call('admin', 'PUT', `/api/admin/modules/${m}`, { role: 'user', on: true });
      await call('admin', 'PUT', `/api/admin/modules/${m}`, { role: 'admin', on: true });
    }
    const openFleet = async () => (await pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM fleet_trips WHERE driver_sub = $1 AND status IN ('requested', 'planned', 'out')`, [sub('ben')])).rows[0]!.n;
    const openRooms = async () => (await pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM room_bookings WHERE booked_by_sub = $1 AND status IN ('requested', 'confirmed') AND ends_at > now()`, [sub('ben')])).rows[0]!.n;

    // Fahrzeug: Obergrenze = aktueller Bestand + 1; die nächste Buchung wird abgewiesen, Stornieren gibt wieder frei.
    const v = await newVehicle();
    const fleetCap = (await openFleet()) + 1;
    expect((await call('admin', 'PUT', '/api/admin/modules/fleet', { maxOpen: fleetCap })).body['fleet'].maxOpen).toBe(fleetCap);
    expect((await call('ben', 'POST', '/api/fleet/requests', request(v, 600, 601))).status).toBe(201);
    const over = await call('ben', 'POST', '/api/fleet/requests', request(v, 602, 603));
    expect(over.status).toBe(409);
    expect(over.body['message']).toMatch(/offene Fahrzeugbuchungen/);
    const openId = (await pool.query<{ id: string }>(`SELECT id FROM fleet_trips WHERE driver_sub = $1 AND status IN ('requested', 'planned') ORDER BY created_at DESC LIMIT 1`, [sub('ben')])).rows[0]!.id;
    expect((await call('ben', 'POST', `/api/fleet/requests/${openId}/withdraw`, {})).status).toBe(200);
    expect((await call('ben', 'POST', '/api/fleet/requests', request(v, 602, 603))).status).toBe(201);

    // Raum: Obergrenze = aktueller Bestand + 1 für Mitarbeitende; die Verwaltung (admin) bleibt unbegrenzt.
    const room = (await call('admin', 'POST', '/api/rooms/list', { name: `Cap ${run}`, seats: 6, needs_approval: false })).body['id'] as string;
    const book = (who: Who, from: number) => call(who, 'POST', '/api/rooms/bookings', { room_id: room, title: 'T', starts_at: at(from), ends_at: at(from + 1) });
    await call('admin', 'PUT', '/api/admin/modules/rooms', { maxOpen: (await openRooms()) + 1 });
    expect((await book('ben', 700)).status).toBe(201); // erreicht genau die Obergrenze
    expect((await book('ben', 702)).status).toBe(409);
    for (const from of [704, 706, 708]) expect((await book('admin', from)).status).toBe(201);
    // 0 = unbegrenzt
    expect((await call('admin', 'PUT', '/api/admin/modules/rooms', { maxOpen: 0 })).body['rooms'].maxOpen).toBe(0);
    expect((await book('ben', 710)).status).toBe(201);
  });
});
