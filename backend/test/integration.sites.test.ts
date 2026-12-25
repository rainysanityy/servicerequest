/**
 * Standorte gegen eine echte PostgreSQL-Datenbank (CI-Job "Datenbank", INTEGRATION_PG=1):
 * Jeder UHD sieht nur die Tickets seiner Standorte, auf allen Wegen; Rechte je UHD-Rolle; Pflege durch die Administration.
 */
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type JWK } from 'jose';
import pg from 'pg';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { PORTAL_GROUPS, type KeycloakAdmin } from '../src/keycloakAdmin.js';
import { runFrequentJobs } from '../src/scheduler.js';
import type { UhdRights } from '../src/siteAccess.js';
import type { WerkbankClient } from '../src/werkbank.js';

const enabled = process.env['INTEGRATION_PG'] === '1';
const ISS = 'https://idp.test/realms/itportal';
const ORIGIN = 'https://portal.test';
const run = randomUUID().slice(0, 8);
interface U { sub: string; name: string; email: string; roles: string[] }
const mk = (n: string, roles = ['user']): U => ({ sub: randomUUID(), name: `${n}-${run}`, email: `${n}.${run}@firma.de`, roles });
const anna = mk('anna'), hugo = mk('hugo', ['first-level']), nele = mk('nele', ['first-level']), otto = mk('otto', ['first-level']), ada = mk('ada', ['admin']);
const FULL: UhdRights = { accounts: 'write', approvers: 'write', stats: 'write', stock: 'write', onbehalf: 'write', transfer: 'write', links: 'write' };

describe.skipIf(!enabled)('Standorte (API + PostgreSQL)', () => {
  let app: FastifyInstance;
  let pool: pg.Pool;
  let sign: (u: U) => Promise<string>;
  let haupt: string, neben: string, item: string;
  let callNo = 0;
  const groups = new Map<string, Set<string>>(Object.values(PORTAL_GROUPS).map((g) => [g, new Set<string>()]));
  const call = async (u: U, method: 'GET' | 'POST' | 'PUT', url: string, body?: unknown) => {
    const res = await app.inject({
      method, url, payload: body as object | undefined,
      headers: { authorization: `Bearer ${await sign(u)}`, origin: ORIGIN, 'x-forwarded-for': `10.2.${(callNo >> 8) & 255}.${callNo++ & 255}` },
    });
    const json = String(res.headers['content-type'] ?? '').includes('json');
    return { status: res.statusCode, body: (json ? res.json() : {}) as Record<string, any>, text: res.body };
  };
  const create = async (siteId: string, description: string, over: object = {}, who = anna) => {
    const r = await call(who, 'POST', '/api/tickets', { catalogItemId: item, formData: {}, description, siteId, ...over });
    expect(r.status, r.text).toBe(201);
    return r.body as { id: string; number: string; visible: boolean };
  };
  const rights = (site: string, over: Partial<UhdRights> = {}) => call(ada, 'PUT', `/api/admin/sites/${site}/rights`, { ...FULL, ...over });
  const version = async (id: string) => (await call(ada, 'GET', `/api/tickets/${id}`)).body['ticket'].version as number;
  const kindsFor = async (u: U, ticketId: string) => (await call(u, 'GET', '/api/notifications?limit=100')).body['items']
    .filter((n: { ticket_id: string }) => n.ticket_id === ticketId).map((n: { kind: string }) => n.kind) as string[];

  beforeAll(async () => {
    const { publicKey, privateKey } = await generateKeyPair('RS256');
    const jwk: JWK = { ...(await exportJWK(publicKey)), kid: 'k1', alg: 'RS256' };
    sign = (u) => new SignJWT({ azp: 'portal-frontend', preferred_username: u.name, name: u.name, email: u.email, realm_access: { roles: u.roles } })
      .setProtectedHeader({ alg: 'RS256', kid: 'k1' }).setSubject(u.sub).setIssuer(ISS).setAudience('portal-api')
      .setIssuedAt().setExpirationTime('5m').sign(privateKey);
    pool = new pg.Pool({ max: 4 });
    const kc = {
      groupMemberIds: async (g: string) => new Set(groups.get(g)),
      addToGroup: async (id: string, g: string) => { groups.get(g)!.add(id); },
      removeFromGroup: async (id: string, g: string) => { groups.get(g)!.delete(id); },
      getUser: async (id: string) => ({ id, username: `kc-${id.slice(0, 4)}`, enabled: true }),
      searchUsers: async () => ({ users: [], total: 0 }),
      credentials: async () => [], requireOtpSetup: async () => false, logout: async () => undefined,
      effectiveAdminIds: async () => new Set([ada.sub, 'x']),
    } as unknown as KeycloakAdmin;
    const werkbank = {
      o: {}, stock: async () => [], devices: async () => [], issued: async () => ({ ticket: [], person: [] }),
      issue: async () => ({ duplicate: false, movement: { serial_no: 'SN1', quantity: -1 } }),
    } as unknown as WerkbankClient;
    app = await buildApp({
      pool, publicOrigin: ORIGIN, logLevel: 'warn', rateLimitMax: 10_000, kc, werkbank,
      auth: { issuer: ISS, audience: 'portal-api', allowedAzp: 'portal-frontend', jwks: createLocalJWKSet({ keys: [jwk] }) },
    });
    await app.ready();
    for (const u of [anna, hugo, nele, otto, ada]) expect((await call(u, 'GET', '/api/me')).status).toBe(200);
    // eigene Standorte je Testlauf, angelegt wie in der Oberfläche
    haupt = (await call(ada, 'POST', '/api/admin/sites', { name: `Haupt ${run}` })).body['id'];
    neben = (await call(ada, 'POST', '/api/admin/sites', { name: `Neben ${run}` })).body['id'];
    expect((await call(ada, 'PUT', `/api/admin/uhd-sites/${hugo.sub}`, { siteIds: [haupt] })).status).toBe(200);
    expect((await call(ada, 'PUT', `/api/admin/uhd-sites/${nele.sub}`, { siteIds: [neben] })).status).toBe(200);
    item = (await pool.query<{ id: string }>(
      `INSERT INTO catalog_items (category_id, name, form_schema) VALUES ('general', 'Standorttest ${run}', '{"fields":[]}') RETURNING id`)).rows[0]!.id;
  });
  afterAll(async () => {
    await pool?.query('UPDATE sites SET active = FALSE WHERE id = ANY($1)', [[haupt, neben]]);
    await app?.close();
    await pool?.end();
  });
  beforeEach(async () => { await rights(haupt); await rights(neben); });

  it('beim Antrag ist der Standort Pflicht und muss wählbar sein', async () => {
    const sites = (await call(anna, 'GET', '/api/sites')).body['items'] as { id: string; name: string }[];
    expect(sites.map((s) => s.name)).toEqual(expect.arrayContaining(['Hauptstandort', 'Nebenstandort', `Haupt ${run}`]));
    const base = { catalogItemId: item, formData: {} };
    expect((await call(anna, 'POST', '/api/tickets', base)).body['error']).toBe('site_required');
    expect((await call(anna, 'POST', '/api/tickets', { ...base, siteId: randomUUID() })).body['error']).toBe('invalid_site');
  });

  it('der UHD eines anderen Standorts sieht das Ticket auf keinem Weg', async () => {
    const t = await create(haupt, `Einzigartig ${run} Beamer flackert`);
    const twin = await create(neben, `Einzigartig ${run} Beamer flackert`);
    // eigener UHD und Administration
    for (const u of [hugo, ada]) {
      const d = await call(u, 'GET', `/api/tickets/${t.id}`);
      expect(d.body['ticket'].site_name).toBe(`Haupt ${run}`);
      expect(d.body['support']).toEqual({ stock: 'write', transfer: 'write' });
    }
    const list = async (u: U, q = '') => (await call(u, 'GET', `/api/support/tickets?view=all&pageSize=100&q=${encodeURIComponent(run)}${q}`)).body['items'].map((x: { id: string }) => x.id) as string[];
    expect(await list(hugo)).toContain(t.id);
    expect(await list(hugo)).not.toContain(twin.id);
    expect(await list(ada)).toEqual(expect.arrayContaining([t.id, twin.id]));
    expect(await list(ada, `&site=${haupt}`)).not.toContain(twin.id);
    expect(await list(nele, `&site=${haupt}`)).toEqual([]);

    // Lesen: Detail, Bewertung, Assistent, Duplikate, Lager, Risiko
    expect((await call(nele, 'GET', `/api/tickets/${t.id}`)).status).toBe(404);
    expect((await call(nele, 'GET', `/api/tickets/${t.id}/feedback`)).status).toBe(404);
    expect((await call(nele, 'GET', `/api/assistant?q=${t.number}`)).body['ticketNotFound']).toBe(true);
    expect((await call(hugo, 'GET', `/api/assistant?q=${t.number}`)).body['ticket'].id).toBe(t.id);
    expect((await call(nele, 'GET', `/api/support/tickets/${t.id}/similar`)).status).toBe(404);
    expect((await call(hugo, 'GET', `/api/support/tickets/${t.id}/similar`)).body['items'].map((x: { id: string }) => x.id)).not.toContain(twin.id);
    expect((await call(ada, 'GET', `/api/support/tickets/${t.id}/similar`)).body['items'].map((x: { id: string }) => x.id)).toContain(twin.id);
    expect((await call(nele, 'GET', `/api/support/tickets/${t.id}/stock`)).status).toBe(404);

    // Ändern: jede Support-Aktion
    const v = await version(t.id);
    for (const [path, body] of [
      ['assign', { assigneeSub: nele.sub, version: v }], ['priority', { priority: 'low', version: v }], ['beneficiaries', { all: true, done: true }],
      ['apply-solution', { solutionId: randomUUID(), version: v }], ['snooze', { until: null, version: v }], ['site', { siteId: neben, version: v }],
      ['merge', { targetId: twin.id, version: v }], ['stock-issue', { articleId: randomUUID(), person: 'X' }],
    ] as const) expect((await call(nele, 'POST', `/api/support/tickets/${t.id}/${path}`, body)).status, path).toBe(404);
    expect((await call(nele, 'POST', `/api/tickets/${t.id}/comments`, { body: 'Hallo' })).status).toBe(404);
    expect((await call(nele, 'POST', `/api/tickets/${t.id}/transition`, { to: 'in_progress', version: v })).status).toBe(404);
    expect((await call(nele, 'POST', '/api/support/tickets/bulk', { ids: [t.id], action: 'priority', priority: 'low' })).body).toMatchObject({ ok: 0, failed: 1 });
    // Zusammenführen in ein Ticket eines anderen Standorts
    expect((await call(hugo, 'POST', `/api/support/tickets/${t.id}/merge`, { targetId: twin.id, version: v })).status).toBe(404);
    expect(await version(t.id)).toBe(v);
  });

  it('Zuweisung nur an den UHD des Standorts oder die Administration', async () => {
    const t = await create(haupt, 'Zuweisung');
    expect((await call(hugo, 'POST', `/api/support/tickets/${t.id}/assign`, { assigneeSub: nele.sub, version: 1 })).body['error']).toBe('assignee_other_site');
    expect((await call(hugo, 'POST', `/api/support/tickets/${t.id}/assign`, { assigneeSub: anna.sub, version: 1 })).body['error']).toBe('invalid_assignee');
    expect((await call(hugo, 'POST', '/api/support/tickets/bulk', { ids: [t.id], action: 'assign', assigneeSub: nele.sub })).body['failed']).toBe(1);
    expect((await call(hugo, 'POST', `/api/support/tickets/${t.id}/assign`, { assigneeSub: ada.sub, version: 1 })).status).toBe(200);
    const agents = (await call(hugo, 'GET', '/api/support/agents')).body as unknown as { sub: string; site_ids: string[] | null }[];
    expect(agents.find((a) => a.sub === hugo.sub)?.site_ids).toEqual([haupt]);
    expect(agents.find((a) => a.sub === ada.sub)?.site_ids).toBeNull();
    expect(agents.some((a) => a.sub === nele.sub)).toBe(false);
  });

  it('eigenes Ticket an einem anderen Standort: nur anfragende Person', async () => {
    const t = await create(neben, 'Hugo braucht Hilfe', {}, hugo);
    await call(nele, 'POST', `/api/tickets/${t.id}/comments`, { body: 'Nur intern', internal: true });
    const d = (await call(hugo, 'GET', `/api/tickets/${t.id}`)).body;
    expect(d).toMatchObject({ viewer: 'requester', support: null, canInternalComment: false, comments: [] });
    expect((await call(hugo, 'POST', `/api/tickets/${t.id}/comments`, { body: 'x', internal: true })).status).toBe(403);
    expect((await call(hugo, 'POST', `/api/tickets/${t.id}/transition`, { to: 'in_progress', version: await version(t.id) })).status).toBe(422);
    expect((await call(hugo, 'POST', `/api/support/tickets/${t.id}/assign`, { assigneeSub: hugo.sub, version: await version(t.id) })).status).toBe(404);
    expect((await call(hugo, 'POST', `/api/tickets/${t.id}/comments`, { body: 'Danke' })).status).toBe(201);
    const c = (await call(nele, 'GET', `/api/tickets/${t.id}`)).body['comments'];
    expect(c.at(-1).author_role).toBe('user');
  });

  it('Benachrichtigungen gehen nur an den zuständigen UHD', async () => {
    const urgent = (await pool.query<{ id: string }>(
      `INSERT INTO catalog_items (category_id, name, form_schema, default_priority) VALUES ('general', 'Dringend ${run}', '{"fields":[]}', 'high') RETURNING id`)).rows[0]!.id;
    const t = await create(haupt, 'Dringend', { catalogItemId: urgent });
    expect(await kindsFor(hugo, t.id)).toEqual(['new_urgent']);
    expect(await kindsFor(ada, t.id)).toEqual(['new_urgent']);
    expect(await kindsFor(nele, t.id)).toEqual([]);

    // überfällige Freigabe
    await pool.query(`UPDATE tickets SET status = 'waiting_for_approval' WHERE id = $1`, [t.id]);
    await pool.query(`INSERT INTO ticket_approvals (ticket_id, approver_email, created_at) VALUES ($1, 'chef@firma.de', now() - interval '10 days')`, [t.id]);
    await runFrequentJobs(pool, { remindHours: 0, escalateHours: 72 });
    expect(await kindsFor(hugo, t.id)).toContain('approval_overdue');
    expect(await kindsFor(nele, t.id)).toEqual([]);
  });

  it('Weitergabe: der neue Standort übernimmt, der alte verliert den Zugriff', async () => {
    const t = await create(haupt, 'Falscher Standort');
    await call(hugo, 'POST', `/api/support/tickets/${t.id}/assign`, { assigneeSub: hugo.sub, version: 1 });
    const v = await version(t.id);
    expect((await call(anna, 'POST', `/api/support/tickets/${t.id}/site`, { siteId: neben, version: v })).status).toBe(403);
    expect((await call(hugo, 'POST', `/api/support/tickets/${t.id}/site`, { siteId: haupt, version: v })).body['error']).toBe('same_site');
    expect((await call(hugo, 'POST', `/api/support/tickets/${t.id}/site`, { siteId: neben, version: v - 1 })).status).toBe(409);
    const r = await call(hugo, 'POST', `/api/support/tickets/${t.id}/site`, { siteId: neben, version: v });
    expect(r.body).toEqual({ version: await version(t.id), visible: false });
    expect((await call(hugo, 'GET', `/api/tickets/${t.id}`)).status).toBe(404);
    expect(await kindsFor(hugo, t.id)).toEqual([]);
    const d = (await call(nele, 'GET', `/api/tickets/${t.id}`)).body;
    expect(d['ticket']).toMatchObject({ site_id: neben, assignee_sub: null });
    expect(d['events'].find((e: { event_type: string }) => e.event_type === 'site')).toMatchObject({ from_value: `Haupt ${run}`, to_value: `Neben ${run}` });
    expect(await kindsFor(nele, t.id)).toEqual(['site']);
    expect(await kindsFor(anna, t.id)).toContain('site');
    // die Administration behält den Zugriff
    expect((await call(ada, 'POST', `/api/support/tickets/${t.id}/site`, { siteId: haupt, version: await version(t.id) })).body['visible']).toBe(true);
  });

  it('Tickets ohne Standort sieht jeder UHD und kann sie zuordnen', async () => {
    const id = (await pool.query<{ id: string }>(
      `INSERT INTO tickets (requester_sub, category_id, title) VALUES ($1, 'general', 'Alt ${run}') RETURNING id`, [anna.sub])).rows[0]!.id;
    for (const u of [hugo, nele, otto]) expect((await call(u, 'GET', `/api/tickets/${id}`)).status).toBe(200);
    expect((await call(ada, 'GET', '/api/admin/sites')).body['openWithoutSite']).toBeGreaterThan(0);
    expect((await call(otto, 'POST', `/api/support/tickets/${id}/site`, { siteId: haupt, version: 1 })).status).toBe(403); // ohne Standort keine Rechte
    expect((await call(nele, 'POST', `/api/support/tickets/${id}/site`, { siteId: haupt, version: 1 })).status).toBe(200);
    expect((await call(nele, 'GET', `/api/tickets/${id}`)).status).toBe(404);
  });

  it('Rechte gelten je Standort-Rolle und sofort', async () => {
    const mine = await create(haupt, 'Rechte');
    await rights(haupt, { accounts: 'read', approvers: 'none', stats: 'none', stock: 'read', onbehalf: 'none', transfer: 'none', links: 'read' });
    const me = (await call(hugo, 'GET', '/api/me')).body;
    expect(me['sites']).toEqual([{ id: haupt, name: `Haupt ${run}` }]);
    expect(me['rights']).toMatchObject({ accounts: 'read', approvers: 'none', transfer: 'none' });
    expect(me['links']).toBe('read');
    const reset = { reason: 'Rückruf' };
    const checks: [string, 'GET' | 'POST', string, unknown, number, number][] = [
      ['Konten ansehen', 'GET', '/api/support/users', undefined, 200, 200],
      ['Passwort zurücksetzen', 'POST', `/api/support/users/${randomUUID()}/otp-reset`, reset, 403, 500],
      ['Abteilungsleitungen', 'GET', '/api/support/approvers', undefined, 403, 200],
      ['Prognose', 'GET', '/api/forecast', undefined, 403, 200],
      ['XML-Export', 'GET', '/api/stats/export.xml?days=30', undefined, 403, 200],
      ['Lager ansehen', 'GET', '/api/support/stock', undefined, 200, 200],
      ['Personensuche', 'GET', '/api/support/people?q=anna', undefined, 403, 200],
      ['Im Auftrag', 'POST', '/api/tickets', { catalogItemId: item, formData: {}, siteId: neben, onBehalfOf: anna.sub }, 403, 201],
      ['Link anlegen', 'POST', '/api/links', { title: `Standorttest ${run}`, url: 'https://x.example' }, 403, 201],
    ];
    for (const [name, method, url, body, hugoStatus, neleStatus] of checks) {
      expect((await call(hugo, method, url, body)).status, `${name} (eingeschränkt)`).toBe(hugoStatus);
      const n = (await call(nele, method, url, body)).status;
      if (neleStatus !== 500) expect(n, `${name} (erlaubt)`).toBe(neleStatus); else expect(n).not.toBe(403);
    }
    expect((await call(hugo, 'POST', '/api/links', { title: 'x', url: 'https://x.example' })).status).toBe(403);
    expect((await call(hugo, 'POST', `/api/support/tickets/${mine.id}/stock-issue`, { articleId: randomUUID(), person: 'X' })).status).toBe(403);
    expect((await call(hugo, 'POST', `/api/support/tickets/${mine.id}/site`, { siteId: neben, version: 1 })).status).toBe(403);
    expect((await call(hugo, 'GET', '/api/stats?days=30')).body).toMatchObject({ scope: 'user' });
    expect((await call(hugo, 'GET', '/api/stats?days=30')).body['support']).toBeUndefined();
    expect((await call(hugo, 'GET', '/api/tickets/summary')).body['approver_requests']).toBeUndefined();
    const denied = await pool.query(`SELECT details FROM audit_log WHERE action = 'authz.denied' AND actor_sub = $1`, [hugo.sub]);
    expect(denied.rows.map((r) => r.details.required)).toContain('uhd:stats:read');

    // zwei Standorte: allgemeine Rechte höchste Stufe, am Ticket die des Standorts
    await call(ada, 'PUT', `/api/admin/uhd-sites/${hugo.sub}`, { siteIds: [haupt, neben] });
    expect((await call(hugo, 'GET', '/api/support/approvers')).status).toBe(200);
    expect((await call(hugo, 'POST', `/api/support/tickets/${mine.id}/site`, { siteId: neben, version: 1 })).status).toBe(403);
    await call(ada, 'PUT', `/api/admin/uhd-sites/${hugo.sub}`, { siteIds: [haupt] });
  });

  it('Anträge auf Freischaltung erfährt nur, wer darüber entscheiden darf', async () => {
    await rights(haupt, { approvers: 'read' });
    const chef = mk('chef');
    await call(chef, 'GET', '/api/me');
    await call(chef, 'POST', '/api/approvers/request', { department: `Abt ${run}` });
    const got = async (u: U) => (await call(u, 'GET', '/api/notifications?limit=100')).body['items'].some((n: { message: string }) => n.message.includes(`Abt ${run}`));
    expect([await got(hugo), await got(nele), await got(ada)]).toEqual([false, true, true]);
  });

  it('Statistik und Export zählen nur eigene Standorte', async () => {
    const open = async (u: U) => (await call(u, 'GET', '/api/stats?days=30')).body['support'].openByStatus.reduce((n: number, s: { value: number }) => n + s.value, 0) as number;
    const exported = async (u: U) => Number(/ tickets="(\d+)"/.exec((await call(u, 'GET', '/api/stats/export.xml?days=30')).text)![1]);
    const queue = async (u: U) => Number((await call(u, 'GET', '/api/support/stats')).body['unassigned']);
    const read = async () => Promise.all([hugo, nele, ada].map(async (u) => [await open(u), await exported(u), await queue(u)]));
    const before = await read();
    await create(haupt, 'Zählt nur am Hauptstandort');
    const after = await read();
    expect(after.map((r, i) => r.map((v, j) => v - before[i]![j]!))).toEqual([[1, 1, 1], [0, 0, 0], [1, 1, 1]]);
  });

  it('im Auftrag für einen anderen Standort: angelegt, aber nicht einsehbar', async () => {
    const t = await create(neben, 'Anruf', { onBehalfOf: anna.sub }, hugo);
    expect(t.visible).toBe(false);
    expect((await call(hugo, 'GET', `/api/tickets/${t.id}`)).status).toBe(404);
    expect((await create(haupt, 'Anruf', { onBehalfOf: anna.sub }, hugo)).visible).toBe(true);
  });

  it('Pflege: nur Administration; anlegen, umbenennen, aus der Auswahl nehmen, löschen', async () => {
    for (const u of [anna, hugo]) {
      expect((await call(u, 'GET', '/api/admin/sites')).status).toBe(403);
      expect((await call(u, 'POST', '/api/admin/sites', { name: 'X' })).status).toBe(403);
      expect((await call(u, 'PUT', `/api/admin/sites/${haupt}/rights`, FULL)).status).toBe(403);
      expect((await call(u, 'PUT', `/api/admin/uhd-sites/${hugo.sub}`, { siteIds: [neben] })).status).toBe(403);
    }
    // neuer Standort: sofort wählbar, mit eigener UHD-Rolle und Warteschlange
    const id = (await call(ada, 'POST', '/api/admin/sites', { name: `Neu ${run}` })).body['id'] as string;
    expect((await call(ada, 'POST', '/api/admin/sites', { name: `neu ${run}` })).status).toBe(409);
    const get = async () => (await call(ada, 'GET', '/api/admin/sites')).body;
    const site = async () => (await get())['items'].find((s: { id: string }) => s.id === id);
    expect(await site()).toMatchObject({ active: true, rights: FULL, tickets: 0 });
    await call(ada, 'PUT', `/api/admin/uhd-sites/${otto.sub}`, { siteIds: [id] });
    expect((await get())['accounts'].find((a: { sub: string }) => a.sub === otto.sub).siteIds).toEqual([id]);
    const t = await create(id, 'Am neuen Standort');
    expect((await call(otto, 'GET', `/api/support/tickets?site=${id}`)).body['total']).toBe(1);
    expect((await call(hugo, 'GET', `/api/tickets/${t.id}`)).status).toBe(404);

    expect((await call(ada, 'PUT', `/api/admin/sites/${id}`, { name: `Umbenannt ${run}`, active: false })).status).toBe(200);
    expect((await call(otto, 'GET', `/api/tickets/${t.id}`)).body['ticket'].site_name).toBe(`Umbenannt ${run}`);
    expect((await call(anna, 'POST', '/api/tickets', { catalogItemId: item, formData: {}, siteId: id })).body['error']).toBe('invalid_site');
    expect((await call(ada, 'POST', `/api/admin/sites/${id}/delete`, {})).body['error']).toBe('site_in_use');
    await pool.query('UPDATE tickets SET site_id = $2 WHERE site_id = $1', [id, haupt]);
    expect((await call(ada, 'POST', `/api/admin/sites/${id}/delete`, {})).status).toBe(200);
    expect(await site()).toBeUndefined();
    expect((await call(ada, 'PUT', `/api/admin/sites/${haupt}/rights`, { ...FULL, transfer: 'read' })).status).toBe(400);
    expect((await call(ada, 'PUT', `/api/admin/uhd-sites/${anna.sub}`, { siteIds: [haupt] })).status).toBe(404);
    const ids = (await get())['items'].map((s: { id: string }) => s.id).reverse();
    await call(ada, 'PUT', '/api/admin/sites/order', { ids });
    expect((await get())['items'].map((s: { id: string }) => s.id)).toEqual(ids);
    await call(ada, 'PUT', '/api/admin/sites/order', { ids: ids.reverse() });
  });

  it('Konto aus dem Standort nehmen gibt offene Tickets frei; Rolle UHD bekommt und verliert Standorte', async () => {
    const t = await create(haupt, 'Bleibt nicht liegen');
    await call(hugo, 'POST', `/api/support/tickets/${t.id}/assign`, { assigneeSub: hugo.sub, version: 1 });
    expect((await call(ada, 'PUT', `/api/admin/uhd-sites/${hugo.sub}`, { siteIds: [neben] })).body['unassigned']).toBeGreaterThan(0);
    expect((await call(ada, 'GET', `/api/tickets/${t.id}`)).body['ticket'].assignee_sub).toBeNull();
    await call(ada, 'PUT', `/api/admin/uhd-sites/${hugo.sub}`, { siteIds: [haupt] });

    const neu = randomUUID(); // noch nie angemeldet
    const role = (body: object) => call(ada, 'PUT', `/api/admin/users/${neu}/role`, body);
    expect((await role({ role: 'first-level', siteIds: [neben] })).status).toBe(200);
    const siteIds = async () => (await call(ada, 'GET', '/api/admin/sites')).body['accounts'].find((a: { sub: string }) => a.sub === neu)?.siteIds;
    expect(await siteIds()).toEqual([neben]);
    await role({ role: 'user' });
    await role({ role: 'first-level' });
    expect(await siteIds()).toEqual([]);
    await role({ role: 'user' });
  });
});
