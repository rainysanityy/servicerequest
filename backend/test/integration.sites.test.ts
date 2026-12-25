/**
 * Dienststellen gegen eine echte PostgreSQL-Datenbank (CI-Job "Datenbank", INTEGRATION_PG=1):
 * Jeder UHD sieht nur die Tickets seiner Dienststellen, auf allen Wegen; Rechte je UHD-Rolle; Pflege durch die Administration.
 */
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type JWK } from 'jose';
import pg from 'pg';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { PORTAL_GROUPS, type KeycloakAdmin } from '../src/keycloakAdmin.js';
import { runFrequentJobs } from '../src/scheduler.js';
import type { UhdRights } from '../src/siteAccess.js';
import { HttpError } from '../src/util.js';
import type { WerkbankClient } from '../src/werkbank.js';

const enabled = process.env['INTEGRATION_PG'] === '1';
const ISS = 'https://idp.test/realms/itportal';
const ORIGIN = 'https://portal.test';
const run = randomUUID().slice(0, 8);
interface U { sub: string; name: string; email: string; roles: string[] }
const mk = (n: string, roles = ['user']): U => ({ sub: randomUUID(), name: `${n}-${run}`, email: `${n}.${run}@firma.de`, roles });
const anna = mk('anna'), nina = mk('nina'), hugo = mk('hugo', ['first-level']), nele = mk('nele', ['first-level']), otto = mk('otto', ['first-level']), ada = mk('ada', ['admin']);
const oneItem = (articleId: string = randomUUID()) => ({ items: [{ positionId: randomUUID(), articleId }], person: 'X' });
const FULL: UhdRights = { accounts: 'write', approvers: 'write', stats: 'write', stock: 'write', onbehalf: 'write', transfer: 'write', links: 'write' };

describe.skipIf(!enabled)('Dienststellen (API + PostgreSQL)', () => {
  let app: FastifyInstance;
  let pool: pg.Pool;
  let sign: (u: U) => Promise<string>;
  /** Anfrage der Admin-Werkbank mit dem Token ihres Dienstkontos */
  let push: (url: string, body: object, azp?: string) => Promise<{ status: number; body: Record<string, any> }>;
  let haupt: string, neben: string, item: string;
  let sentViews: unknown;
  // bei der Registrierung in Keycloak gewählte Dienststelle
  const registered = new Map<string, string>();
  let unknownSite = '';
  const issuedFrom: string[] = [];
  /** Buchungen der nachgestellten Werkbank (Schlüssel = ref) und je Artikel ein Fehler */
  const bookings = new Map<string, number>();
  const issueFails = new Map<string, 'gone' | 'lost'>();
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
    push = async (url, body, azp = 'werkbank-admin-api') => {
      const token = await new SignJWT({ azp, typ: 'Bearer', preferred_username: `service-account-${azp}` })
        .setProtectedHeader({ alg: 'RS256', kid: 'k1' }).setSubject('sa').setIssuer(ISS).setIssuedAt().setExpirationTime('5m').sign(privateKey);
      const res = await app.inject({ method: 'POST', url: `/api/integration/werkbank/sites${url}`, payload: body,
        headers: { authorization: `Bearer ${token}`, 'x-forwarded-for': `10.3.0.${callNo++ & 255}` } });
      return { status: res.statusCode, body: res.json() };
    };
    pool = new pg.Pool({ max: 4 });
    const kc = {
      groupMemberIds: async (g: string) => new Set(groups.get(g)),
      addToGroup: async (id: string, g: string) => { groups.get(g)!.add(id); },
      removeFromGroup: async (id: string, g: string) => { groups.get(g)!.delete(id); },
      getUser: async (id: string) => ({ id, username: `kc-${id.slice(0, 4)}`, enabled: true, ...(registered.has(id) ? { attributes: { dienststelle: [registered.get(id)] } } : {}) }),
      searchUsers: async () => ({ users: [], total: 0 }),
      credentials: async () => [], requireOtpSetup: async () => false, logout: async () => undefined,
      effectiveAdminIds: async () => new Set([ada.sub, 'x']),
    } as unknown as KeycloakAdmin;
    const werkbank = {
      o: {}, sendSites: async (_s: unknown, views: unknown) => { sentViews = views; return { changed: 0 }; },
      stock: async (site: string) => { if (site === unknownSite) throw new HttpError(404, 'x', 'site_unknown'); return [{ id: 'a', name: `Artikel ${site}` }]; },
      devices: async (site: string) => [{ id: site }],
      issued: async (site: string) => ({ ticket: [], person: [{ article_name: site }] }),
      issue: async (b: { siteId: string; ref: string; articleId: string; quantity: number }) => {
        issuedFrom.push(b.siteId);
        const fail = issueFails.get(b.articleId), duplicate = bookings.has(b.ref);
        if (fail === 'gone' && !duplicate) throw new HttpError(409, 'Das Gerät ist nicht mehr auf Lager', 'stock_status');
        if (!duplicate) bookings.set(b.ref, b.quantity);
        if (fail === 'lost') throw new HttpError(502, 'Werkbank nicht erreichbar', 'werkbank_unavailable'); // gebucht, aber Antwort verloren
        return { duplicate, movement: { serial_no: '', quantity: -bookings.get(b.ref)! } };
      },
    } as unknown as WerkbankClient;
    app = await buildApp({
      pool, publicOrigin: ORIGIN, logLevel: 'warn', rateLimitMax: 10_000, sites: true, kc, werkbank, werkbankPush: { clientId: 'werkbank-admin-api', allowCidr: '' },
      auth: { issuer: ISS, audience: 'portal-api', allowedAzp: 'portal-frontend', jwks: createLocalJWKSet({ keys: [jwk] }) },
    });
    await app.ready();
    for (const u of [anna, nina, hugo, nele, otto, ada]) expect((await call(u, 'GET', '/api/me')).status).toBe(200);
    // eigene Dienststellen je Testlauf, angelegt wie in der Oberfläche
    haupt = (await call(ada, 'POST', '/api/admin/sites', { name: `Haupt ${run}` })).body['id'];
    neben = (await call(ada, 'POST', '/api/admin/sites', { name: `Neben ${run}` })).body['id'];
    expect((await call(ada, 'PUT', `/api/admin/uhd-sites/${hugo.sub}`, { siteIds: [haupt] })).status).toBe(200);
    expect((await call(ada, 'PUT', `/api/admin/uhd-sites/${nele.sub}`, { siteIds: [neben] })).status).toBe(200);
    expect((await call(anna, 'PUT', '/api/me/site', { siteId: haupt })).status).toBe(200);
    expect((await call(nina, 'PUT', '/api/me/site', { siteId: neben })).status).toBe(200);
    item = (await pool.query<{ id: string }>(
      `INSERT INTO catalog_items (category_id, name, form_schema) VALUES ('general', 'Dienststellentest ${run}', '{"fields":[]}') RETURNING id`)).rows[0]!.id;
  });
  afterAll(async () => {
    // andere Testdateien arbeiten mit Admin-Konten ohne Dienststelle weiter (siehe effectiveRoles)
    await pool?.query('DELETE FROM user_sites');
    await pool?.query('UPDATE sites SET active = FALSE WHERE id = ANY($1)', [[haupt, neben]]);
    await app?.close();
    await pool?.end();
  });
  beforeEach(async () => { await rights(haupt); await rights(neben); });

  it('die Werkbank legt eine Dienststelle mit Ticketsystem an, ändert und löscht sie', async () => {
    const id = randomUUID(), actor = `max-${run}`;
    const body = { id, name: `Push ${run}`, active: true, phone: '030 55', startValues: true, actor };
    const row = async () => (await pool.query('SELECT name, active, phone, hours_checked, sla_checked, sees_all FROM sites WHERE id = $1', [id])).rows[0];
    // Nur das Dienstkonto der Werkbank, auch keine angemeldete Admin-Person
    expect((await push('', body, 'portal-frontend')).status).toBe(401);
    expect((await call(ada, 'POST', '/api/integration/werkbank/sites', body)).status).toBe(401);
    expect(await row()).toBeUndefined();

    expect((await push('', body)).status).toBe(201);
    expect(await row()).toEqual({ name: `Push ${run}`, active: true, phone: '030 55', hours_checked: true, sla_checked: true, sees_all: false });
    expect((await pool.query('SELECT 1 FROM sla_policies WHERE site_id = $1', [id])).rowCount).toBeGreaterThan(0);
    // Wiederholung nach verlorener Antwort legt nichts doppelt an; ein vergebener Name wird abgelehnt
    expect((await push('', body)).status).toBe(201);
    expect((await push('', { ...body, name: 'Anders' })).status).toBe(409);
    const taken = await push('', { ...body, id: randomUUID() });
    expect([taken.status, taken.body['message']]).toEqual([409, 'Eine Dienststelle mit diesem Namen gibt es schon.']);
    const log = (await pool.query(`SELECT details FROM audit_log WHERE action = 'admin.site.create' AND entity_id = $1`, [id])).rows;
    expect(log.map((l) => l.details)).toEqual([{ name: `Push ${run}`, source: 'werkbank', actor }]);

    expect((await push(`/${id}`, { name: `Push2 ${run}`, active: false, actor })).status).toBe(200);
    expect(await row()).toMatchObject({ name: `Push2 ${run}`, active: false, phone: '030 55' });
    expect((await push(`/${id}`, { name: `Haupt ${run}`, active: true, actor })).status).toBe(409);
    expect((await push(`/${randomUUID()}`, { name: 'x', active: true, actor })).status).toBe(404);

    // Löschen: nicht, wenn sie alle einsieht oder Tickets hat; zweimal löschen ist kein Fehler
    const main = (await pool.query<{ id: string }>('SELECT id FROM sites WHERE sees_all')).rows[0]!.id;
    expect((await push(`/${main}/delete`, { actor })).body['error']).toBe('site_sees_all');
    await create(neben, 'Belegt');
    expect((await push(`/${neben}/delete`, { actor })).body['error']).toBe('site_in_use');
    expect((await push(`/${id}/delete`, { actor })).status).toBe(200);
    expect(await row()).toBeUndefined();
    expect((await push(`/${id}/delete`, { actor })).status).toBe(200);
  });

  it('beim Antrag ist die Dienststelle Pflicht und muss wählbar sein', async () => {
    const sites = (await call(anna, 'GET', '/api/sites')).body['items'] as { id: string; name: string }[];
    expect(sites.map((s) => s.name)).toEqual(expect.arrayContaining(['Hauptstandort', 'Nebenstandort', `Haupt ${run}`]));
    const base = { catalogItemId: item, formData: {} };
    expect((await call(anna, 'POST', '/api/tickets', base)).body['error']).toBe('site_required');
    expect((await call(anna, 'POST', '/api/tickets', { ...base, siteId: randomUUID() })).body['error']).toBe('invalid_site');
  });

  it('der UHD einer anderen Dienststelle sieht das Ticket auf keinem Weg', async () => {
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
      ['merge', { targetId: twin.id, version: v }], ['stock-issue', oneItem()],
    ] as const) expect((await call(nele, 'POST', `/api/support/tickets/${t.id}/${path}`, body)).status, path).toBe(404);
    expect((await call(nele, 'POST', `/api/tickets/${t.id}/comments`, { body: 'Hallo' })).status).toBe(404);
    expect((await call(nele, 'POST', `/api/tickets/${t.id}/transition`, { to: 'in_progress', version: v })).status).toBe(404);
    expect((await call(nele, 'POST', '/api/support/tickets/bulk', { ids: [t.id], action: 'priority', priority: 'low' })).body).toMatchObject({ ok: 0, failed: 1 });
    // Zusammenführen in ein Ticket einer anderen Dienststelle
    expect((await call(hugo, 'POST', `/api/support/tickets/${t.id}/merge`, { targetId: twin.id, version: v })).status).toBe(404);
    expect(await version(t.id)).toBe(v);
  });

  it('Zuweisung nur an den UHD der Dienststelle oder die Administration', async () => {
    const t = await create(haupt, 'Zuweisung');
    expect((await call(hugo, 'POST', `/api/support/tickets/${t.id}/assign`, { assigneeSub: nele.sub, version: 1 })).body['error']).toBe('assignee_other_site');
    expect((await call(hugo, 'POST', `/api/support/tickets/${t.id}/assign`, { assigneeSub: anna.sub, version: 1 })).body['error']).toBe('invalid_assignee');
    expect((await call(hugo, 'POST', '/api/support/tickets/bulk', { ids: [t.id], action: 'assign', assigneeSub: nele.sub })).body['failed']).toBe(1);
    expect((await call(hugo, 'POST', `/api/support/tickets/${t.id}/assign`, { assigneeSub: ada.sub, version: 1 })).status).toBe(200);
    const agents = (await call(hugo, 'GET', '/api/support/agents')).body as unknown as { sub: string; site_ids: string[] | null }[];
    expect(agents.find((a) => a.sub === hugo.sub)?.site_ids).toEqual([haupt]);
    // Admins, die alles sehen, gehören nicht zur eigenen Dienststelle
    expect(agents.some((a) => a.sub === ada.sub)).toBe(false);
    expect(((await call(ada, 'GET', '/api/support/agents')).body as unknown as { sub: string; site_ids: string[] | null }[]).find((a) => a.sub === ada.sub)?.site_ids).toBeNull();
    expect(agents.some((a) => a.sub === nele.sub)).toBe(false);
  });

  it('eigenes Ticket an einer anderen Dienststelle: nur anfragende Person', async () => {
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
    expect(await kindsFor(ada, t.id)).toEqual([]);   // sieht es, ist aber nicht zuständig
    expect(await kindsFor(nele, t.id)).toEqual([]);

    // überfällige Freigabe
    await pool.query(`UPDATE tickets SET status = 'waiting_for_approval' WHERE id = $1`, [t.id]);
    await pool.query(`INSERT INTO ticket_approvals (ticket_id, approver_email, created_at) VALUES ($1, 'chef@firma.de', now() - interval '10 days')`, [t.id]);
    await runFrequentJobs(pool, { remindHours: 0, escalateHours: 72 });
    expect(await kindsFor(hugo, t.id)).toContain('approval_overdue');
    expect(await kindsFor(nele, t.id)).toEqual([]);
  });

  it('Weitergabe: die neue Dienststelle übernimmt, die alte verliert den Zugriff', async () => {
    const t = await create(haupt, 'Falsche Dienststelle');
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

  it('Tickets ohne Dienststelle sieht nur, wer alle sieht', async () => {
    const id = (await pool.query<{ id: string }>(
      `INSERT INTO tickets (requester_sub, category_id, title) VALUES ($1, 'general', 'Alt ${run}') RETURNING id`, [anna.sub])).rows[0]!.id;
    for (const u of [hugo, nele, otto]) expect((await call(u, 'GET', `/api/tickets/${id}`)).status).toBe(404);
    expect((await call(nele, 'GET', `/api/support/tickets?view=all&q=${encodeURIComponent(`Alt ${run}`)}`)).body['total']).toBe(0);
    expect((await call(ada, 'GET', '/api/admin/sites')).body['openWithoutSite']).toBeGreaterThan(0);
    expect((await call(ada, 'POST', `/api/support/tickets/${id}/site`, { siteId: haupt, version: 1 })).status).toBe(200);
    expect((await call(hugo, 'GET', `/api/tickets/${id}`)).status).toBe(200);
  });

  it('Lager: mehrere Artikel auf einmal, jede Position genau einmal', async () => {
    const t = await create(haupt, 'Ausstattung');
    const [laptop, headset, dock, maus] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
    const item = (articleId: string, quantity = 1) => ({ positionId: randomUUID(), articleId, quantity });
    const send = async (items: object[]) => call(hugo, 'POST', `/api/support/tickets/${t.id}/stock-issue`, { items, person: 'Anna', note: 'Neu' });
    const states = async (items: object[]) => (await send(items)).body['results'].map((r: { state: string }) => r.state) as string[];
    const notes = async () => (await pool.query<{ body: string }>('SELECT body FROM ticket_comments WHERE ticket_id = $1 AND internal ORDER BY created_at', [t.id])).rows.map((r) => r.body);

    // Ein vergriffener Artikel hält den Rest nicht auf; die Notiz nennt nur Gebuchtes
    const all = [item(laptop), item(headset, 2), item(dock)];
    issueFails.set(headset, 'gone');
    const first = await send(all);
    expect(first.body['results']).toMatchObject([{ state: 'booked' }, { state: 'failed', message: 'Das Gerät ist nicht mehr auf Lager' }, { state: 'booked' }]);
    expect(await notes()).toEqual(['Aus dem Lager ausgebucht an Anna (Neu): 1 × Artikel, 1 × Artikel.']);

    // Alles noch einmal, auch gleichzeitig: nur das Fehlende kommt dazu
    issueFails.clear();
    const before = bookings.size;
    expect(await Promise.all([states(all), states(all)])).toEqual([Array(3).fill('booked'), Array(3).fill('booked')]);
    expect(bookings.size).toBe(before + 1);
    expect((await notes()).slice(1)).toEqual(['Aus dem Lager ausgebucht an Anna (Neu): 2 × Artikel.']);

    // Antwort verloren: Ergebnis offen, der Rest wird nicht mehr versucht; der neue Versuch holt den Vermerk nach
    const late = [item(maus), item(dock)];
    issueFails.set(maus, 'lost');
    expect(await states(late)).toEqual(['unclear', 'skipped']);
    expect(await notes()).toHaveLength(2);
    issueFails.clear();
    expect(await states(late)).toEqual(['booked', 'booked']);
    expect(bookings.size).toBe(before + 3);
    expect((await notes())[2]).toBe('Aus dem Lager ausgebucht an Anna (Neu): 1 × Artikel, 1 × Artikel.');
    expect((await pool.query(`SELECT 1 FROM audit_log WHERE action = 'ticket.stock_issue' AND entity_id = $1`, [t.number])).rowCount).toBe(5);

    // Lager nicht abrufbar: gar nichts gebucht. Doppelt gewähltes Gerät: abgelehnt.
    unknownSite = haupt;
    expect((await send([item(maus)])).body['error']).toBe('stock_unavailable');
    unknownSite = '';
    const deviceId = randomUUID();
    expect((await send([{ ...item(laptop), deviceId }, { ...item(laptop), deviceId }])).status).toBe(400);
    expect(bookings.size).toBe(before + 3);
    issuedFrom.length = 0;
  });

  it('Lager: jede Dienststelle nur ihres, im Ticket das der Dienststelle', async () => {
    const names = async (u: U, q = '') => (await call(u, 'GET', `/api/support/stock${q}`)).body['sites'].map((s: { name: string }) => s.name) as string[];
    expect(await names(nele)).toEqual([`Neben ${run}`]);
    expect(await names(nele, `?siteId=${haupt}`)).toEqual([]);
    expect(await names(ada)).toEqual(expect.arrayContaining([`Haupt ${run}`, `Neben ${run}`]));
    expect(await names(ada, `?siteId=${neben}`)).toEqual([`Neben ${run}`]);
    const article = randomUUID();
    expect((await call(nele, 'GET', `/api/support/stock/${article}/devices?siteId=${neben}`)).status).toBe(200);
    expect((await call(nele, 'GET', `/api/support/stock/${article}/devices?siteId=${haupt}`)).status).toBe(404);

    const t = await create(neben, 'Lager');
    expect((await call(ada, 'GET', `/api/support/tickets/${t.id}/stock`)).body['person'][0].article_name).toBe(neben);
    expect((await call(ada, 'POST', `/api/support/tickets/${t.id}/stock-issue`, oneItem(article))).body['results'][0].state).toBe('booked');
    expect(issuedFrom).toEqual([neben]);
    // ohne Dienststelle ist kein Lager zuständig
    await pool.query('UPDATE tickets SET site_id = NULL WHERE id = $1', [t.id]);
    expect((await call(ada, 'POST', `/api/support/tickets/${t.id}/stock-issue`, oneItem(article))).body['error']).toBe('site_required');
    expect((await call(ada, 'GET', `/api/support/tickets/${t.id}/stock`)).body['enabled']).toBe(false);
    unknownSite = neben;
    expect((await call(nele, 'GET', '/api/support/stock')).body['sites'][0]).toMatchObject({ articles: [], error: expect.stringContaining('noch nicht') });
    unknownSite = '';
  });

  it('Rechte gelten je Dienststellen-Rolle und sofort', async () => {
    const mine = await create(haupt, 'Rechte');
    await rights(haupt, { accounts: 'read', approvers: 'none', stats: 'none', stock: 'read', onbehalf: 'none', transfer: 'none', links: 'read' });
    const me = (await call(hugo, 'GET', '/api/me')).body;
    expect(me['sites']).toEqual([{ id: haupt, name: `Haupt ${run}` }]);
    expect(me['rights']).toMatchObject({ accounts: 'read', approvers: 'none', transfer: 'none' });
    expect(me['links']).toBe('read');
    const reset = { reason: 'Rückruf' };
    const checks: [string, 'GET' | 'POST', string, unknown, number, number][] = [
      ['Konten ansehen', 'GET', '/api/support/users', undefined, 200, 200],
      ['Passwort zurücksetzen', 'POST', `/api/support/users/${nina.sub}/otp-reset`, reset, 403, 500],
      ['Abteilungsleitungen', 'GET', '/api/support/approvers', undefined, 403, 200],
      ['Prognose', 'GET', '/api/forecast', undefined, 403, 200],
      ['XML-Export', 'GET', '/api/stats/export.xml?days=30', undefined, 403, 200],
      ['Lager ansehen', 'GET', '/api/support/stock', undefined, 200, 200],
      ['Personensuche', 'GET', '/api/support/people?q=anna', undefined, 403, 200],
      ['Im Auftrag', 'POST', '/api/tickets', { catalogItemId: item, formData: {}, siteId: neben, onBehalfOf: nina.sub }, 403, 201],
      ['Link anlegen', 'POST', '/api/links', { title: `Dienststellentest ${run}`, url: 'https://x.example', site_id: neben }, 403, 201],
    ];
    for (const [name, method, url, body, hugoStatus, neleStatus] of checks) {
      expect((await call(hugo, method, url, body)).status, `${name} (eingeschränkt)`).toBe(hugoStatus);
      const n = (await call(nele, method, url, body)).status;
      if (neleStatus !== 500) expect(n, `${name} (erlaubt)`).toBe(neleStatus); else expect(n).not.toBe(403);
    }
    expect((await call(hugo, 'POST', '/api/links', { title: 'x', url: 'https://x.example' })).status).toBe(403);
    expect((await call(hugo, 'POST', `/api/support/tickets/${mine.id}/stock-issue`, oneItem())).status).toBe(403);
    expect((await call(hugo, 'POST', `/api/support/tickets/${mine.id}/site`, { siteId: neben, version: 1 })).status).toBe(403);
    expect((await call(hugo, 'GET', '/api/stats?days=30')).body).toMatchObject({ scope: 'user' });
    expect((await call(hugo, 'GET', '/api/stats?days=30')).body['support']).toBeUndefined();
    expect((await call(hugo, 'GET', '/api/tickets/summary')).body['approver_requests']).toBeUndefined();
    const denied = await pool.query(`SELECT details FROM audit_log WHERE action = 'authz.denied' AND actor_sub = $1`, [hugo.sub]);
    expect(denied.rows.map((r) => r.details.required)).toContain('uhd:stats:read');

    // zwei Dienststellen: allgemeine Rechte höchste Stufe, am Ticket die der Dienststelle
    await call(ada, 'PUT', `/api/admin/uhd-sites/${hugo.sub}`, { siteIds: [haupt, neben] });
    expect((await call(hugo, 'GET', '/api/support/approvers')).status).toBe(200);
    expect((await call(hugo, 'POST', `/api/support/tickets/${mine.id}/site`, { siteId: neben, version: 1 })).status).toBe(403);
    await call(ada, 'PUT', `/api/admin/uhd-sites/${hugo.sub}`, { siteIds: [haupt] });
  });

  it('Anträge auf Freischaltung erfährt nur, wer darüber entscheiden darf', async () => {
    await rights(haupt, { approvers: 'read' });
    const chef = mk('chef');
    await call(chef, 'GET', '/api/me');
    await call(chef, 'PUT', '/api/me/site', { siteId: neben });
    await call(chef, 'POST', '/api/approvers/request', { department: `Abt ${run}` });
    const got = async (u: U) => (await call(u, 'GET', '/api/notifications?limit=100')).body['items'].some((n: { message: string }) => n.message.includes(`Abt ${run}`));
    expect([await got(hugo), await got(nele), await got(ada)]).toEqual([false, true, true]);
    await rights(haupt);
    const listed = async (u: U) => (await call(u, 'GET', '/api/support/approvers')).body['items'].some((x: { sub: string }) => x.sub === chef.sub);
    expect([await listed(hugo), await listed(nele), await listed(ada)]).toEqual([false, true, true]);
    expect((await call(hugo, 'POST', `/api/support/approvers/${chef.sub}/decision`, { decision: 'approve' })).status).toBe(404);
    expect((await call(hugo, 'POST', `/api/support/approvers/${chef.sub}/delete`, {})).status).toBe(404);
    expect((await call(nele, 'POST', `/api/support/approvers/${chef.sub}/decision`, { decision: 'approve' })).status).toBe(200);
    // Vorschläge im Antrag
    const offered = async (u: U) => (await call(u, 'GET', '/api/approvers')).body['items'].some((x: { email: string }) => x.email === chef.email);
    expect([await offered(anna), await offered(nina)]).toEqual([false, true]);
  });

  it('Statistik und Export zählen nur eigene Dienststellen', async () => {
    const open = async (u: U) => (await call(u, 'GET', '/api/stats?days=30')).body['support'].openByStatus.reduce((n: number, s: { value: number }) => n + s.value, 0) as number;
    const exported = async (u: U) => Number(/ tickets="(\d+)"/.exec((await call(u, 'GET', '/api/stats/export.xml?days=30')).text)![1]);
    const queue = async (u: U) => Number((await call(u, 'GET', '/api/support/stats')).body['unassigned']);
    const read = async () => Promise.all([hugo, nele, ada].map(async (u) => [await open(u), await exported(u), await queue(u)]));
    const before = await read();
    await create(haupt, 'Zählt nur am Hauptstandort');
    const after = await read();
    expect(after.map((r, i) => r.map((v, j) => v - before[i]![j]!))).toEqual([[1, 1, 1], [0, 0, 0], [1, 1, 1]]);
    // Kennzahlen über der Warteschlange folgen dem Filter, ohne fremde Dienststellen zu öffnen
    const filtered = async (u: U, site: string) => Number((await call(u, 'GET', `/api/support/stats?site=${site}`)).body['unassigned']);
    expect(await filtered(ada, haupt)).toBeGreaterThan(0);
    expect((await filtered(ada, haupt)) + (await filtered(ada, neben))).toBeLessThanOrEqual(await queue(ada));
    expect(await filtered(nele, haupt)).toBe(0);
  });

  it('im Auftrag für eine andere Dienststelle: angelegt, aber nicht einsehbar', async () => {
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
    // neue Dienststelle: sofort wählbar, mit eigener UHD-Rolle und Warteschlange
    const id = (await call(ada, 'POST', '/api/admin/sites', { name: `Neu ${run}` })).body['id'] as string;
    expect((await call(ada, 'POST', '/api/admin/sites', { name: `neu ${run}` })).status).toBe(409);
    const get = async () => (await call(ada, 'GET', '/api/admin/sites')).body;
    const site = async () => (await get())['items'].find((s: { id: string }) => s.id === id);
    expect(await site()).toMatchObject({ active: true, rights: FULL, tickets: 0, hours_checked: false, sla_checked: false, announcement: false });
    // Startwerte: bestätigen oder durch Speichern festlegen
    expect((await call(hugo, 'POST', `/api/admin/sites/${id}/confirm`, { part: 'sla' })).status).toBe(403);
    expect((await call(ada, 'POST', `/api/admin/sites/${id}/confirm`, { part: 'sla' })).status).toBe(200);
    const days = [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ weekday, ranges: weekday === 1 ? [{ open: '09:00', close: '12:00' }] : [] }));
    expect((await call(ada, 'PUT', '/api/admin/service-hours', { siteId: id, phone: '4711', days })).status).toBe(200);
    expect(await site()).toMatchObject({ hours_checked: true, sla_checked: true, phone: '4711', hours: 'Mo 09:00–12:00' });
    await call(ada, 'PUT', `/api/admin/uhd-sites/${otto.sub}`, { siteIds: [id] });
    expect((await get())['accounts'].find((a: { sub: string }) => a.sub === otto.sub).siteIds).toEqual([id]);
    const t = await create(id, 'An der neuen Dienststelle');
    expect((await call(otto, 'GET', `/api/support/tickets?site=${id}`)).body['total']).toBe(1);
    expect((await call(hugo, 'GET', `/api/tickets/${t.id}`)).status).toBe(404);
    // Zahlen der Übersicht: offene Arbeit, gelöste Tickets zählen nicht
    expect(await site()).toMatchObject({ tickets: 1, open_tickets: 1, unassigned: 1, overdue: 0 });
    await pool.query("UPDATE tickets SET due_at = now() - interval '1 hour' WHERE id = $1", [t.id]);
    expect(await site()).toMatchObject({ overdue: 1 });
    await pool.query("UPDATE tickets SET status = 'resolved' WHERE id = $1", [t.id]);
    expect(await site()).toMatchObject({ tickets: 1, open_tickets: 0, unassigned: 0, overdue: 0 });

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

  it('Konto aus der Dienststelle nehmen gibt offene Tickets frei; Rolle UHD bekommt und verliert Dienststellen', async () => {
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
    // UHD und Admin nie ohne Dienststelle; bei einem Fehler bleibt die alte Rolle
    await role({ role: 'user' });
    expect((await role({ role: 'first-level' })).body['error']).toBe('site_required');
    expect((await role({ role: 'admin', siteIds: [randomUUID()] })).body['error']).toBe('invalid_site');
    expect(await siteIds()).toBeUndefined();
    // Rolle, Dienststelle und Einsicht in einem Schritt; ohne UHD-Rolle bleibt nichts davon
    const views = async () => (await call(ada, 'GET', '/api/admin/sites')).body['accounts'].find((a: { sub: string }) => a.sub === neu)?.views;
    await role({ role: 'user' });
    expect((await role({ role: 'first-level', siteIds: [haupt], views: [neben] })).status).toBe(200);
    expect([await siteIds(), await views()]).toEqual([[haupt], [neben]]);
    await role({ role: 'user' });
    await role({ role: 'first-level', siteIds: [haupt] });
    expect([await siteIds(), await views()]).toEqual([[haupt], null]);
    await role({ role: 'user' });
  });

  it('bei der Registrierung gewählte Dienststelle gilt ab der ersten Anmeldung, ungültige fragt das Portal ab', async () => {
    // Liste für das Registrierungsformular: ohne Anmeldung, nur Kennung und Name der wählbaren
    const list = await app.inject({ url: '/api/public/sites' });
    expect(list.statusCode).toBe(200);
    expect(list.json().items).toContainEqual({ id: neben, name: expect.any(String) });
    expect((await app.inject({ url: '/api/sites' })).statusCode).toBe(401);

    const neu = mk('neu', ['user']), falsch = mk('falsch', ['user']), alt = mk('alt', ['user']);
    registered.set(neu.sub, neben).set(falsch.sub, randomUUID());
    const me = async (u: U) => (await call(u, 'GET', '/api/me')).body;
    expect(await me(neu)).toMatchObject({ homeSite: { id: neben }, chooseSite: false, roles: ['user'], sites: [], seesAllSites: false });
    expect(await me(falsch)).toMatchObject({ homeSite: null, chooseSite: true });
    // Änderung im Portal gilt; ein älteres Konto übernimmt nichts mehr
    expect((await call(neu, 'PUT', '/api/me/site', { siteId: haupt })).status).toBe(200);
    expect((await me(neu))['homeSite'].id).toBe(haupt);
    expect(await me(alt)).toMatchObject({ chooseSite: true });
    await pool.query("UPDATE user_profiles SET first_seen = now() - interval '2 days' WHERE sub = $1", [alt.sub]);
    registered.set(alt.sub, neben);
    expect(await me(alt)).toMatchObject({ homeSite: null, chooseSite: true });
  });

  describe('Nebenstandort sieht nichts vom Hauptstandort, umgekehrt schon', () => {
    const lena = mk('lena', ['admin']), hana = mk('hana', ['first-level']), xaver = mk('xaver', ['admin']);
    let top: string;
    beforeAll(async () => {
      top = (await pool.query<{ id: string }>('SELECT id FROM sites WHERE sees_all')).rows[0]!.id;
      for (const u of [lena, hana, xaver]) await call(u, 'GET', '/api/me');
      // zuerst sich selbst: sonst verlöre ada mit der ersten Zuordnung den Zugriff
      expect((await call(ada, 'PUT', `/api/admin/uhd-sites/${ada.sub}`, { siteIds: [top] })).status).toBe(200);
      expect((await call(ada, 'PUT', `/api/admin/uhd-sites/${lena.sub}`, { siteIds: [neben] })).status).toBe(200);
      expect((await call(ada, 'PUT', `/api/admin/uhd-sites/${hana.sub}`, { siteIds: [top] })).status).toBe(200);
    });

    it('Tickets, Suche und Bearbeiten', async () => {
      const t = await create(top, `Oben ${run}`), u = await create(neben, `Unten ${run}`);
      expect((await call(lena, 'GET', `/api/tickets/${t.id}`)).status).toBe(404);
      expect((await call(lena, 'GET', `/api/tickets/${u.id}`)).status).toBe(200);
      for (const who of [hana, ada]) for (const x of [t, u]) expect((await call(who, 'GET', `/api/tickets/${x.id}`)).status).toBe(200);
      const list = (await call(lena, 'GET', `/api/support/tickets?view=all&pageSize=100&q=${encodeURIComponent(run)}`)).body['items'].map((x: { id: string }) => x.id);
      expect(list).toContain(u.id);
      expect(list).not.toContain(t.id);
      expect((await call(hana, 'POST', `/api/support/tickets/${u.id}/assign`, { assigneeSub: hana.sub, version: 1 })).status).toBe(200);
      expect((await call(lena, 'POST', `/api/support/tickets/${t.id}/assign`, { assigneeSub: lena.sub, version: 1 })).status).toBe(404);
      const agents = (await call(lena, 'GET', '/api/support/agents')).body as unknown as { sub: string }[];
      expect(agents.some((a) => a.sub === hana.sub || a.sub === ada.sub)).toBe(false);
    });

    it('Personen und Freischaltungen', async () => {
      const find = async (u: U, n: string) => (await call(u, 'GET', `/api/support/people?q=${n}-${run}`)).body['items'].length;
      expect([await find(lena, 'anna'), await find(lena, 'nina'), await find(hana, 'anna'), await find(hana, 'nina')]).toEqual([0, 1, 1, 1]);
      expect((await call(lena, 'POST', '/api/tickets', { catalogItemId: item, formData: {}, siteId: neben, onBehalfOf: anna.sub })).body['error']).toBe('person_unknown');
      // Kennwort einer Person einer anderen Dienststelle
      for (const path of ['password-reset', 'otp-reset']) {
        expect((await call(lena, 'POST', `/api/support/users/${anna.sub}/${path}`, { reason: 'Rückruf' })).body['error'], path).toBe('other_site');
      }
      expect((await call(lena, 'GET', `/api/support/users/${anna.sub}/credentials`)).body['error']).toBe('other_site');
      expect((await call(lena, 'GET', `/api/support/users/${nina.sub}/credentials`)).status).toBe(200);
      // eigene Dienststelle nicht auf eine fremde stellen, um deren Hinweise zu lesen
      expect((await call(lena, 'PUT', '/api/me/site', { siteId: top })).status).toBe(422);
      expect((await call(nele, 'PUT', '/api/me/site', { siteId: top })).status).toBe(422);
    });

    it('portalweite Verwaltung bleibt der Administration des ganzen Portals', async () => {
      const me = (await call(lena, 'GET', '/api/me')).body;
      expect(me['roles']).toEqual(['site-admin', 'first-level', 'user']);
      expect(me['seesAllSites']).toBe(false);
      for (const url of ['/api/admin/sites', '/api/admin/users', '/api/admin/audit', '/api/admin/roles', '/api/admin/categories', '/api/admin/workflow',
        '/api/admin/maintenance', '/api/admin/pilot', '/api/admin/portal-feedback', '/api/admin/system', '/api/admin/security-audit', '/api/admin/tls', '/api/admin/golive', '/api/admin/links-access']) {
        expect([403, 404], url).toContain((await call(lena, 'GET', url)).status);
      }
      expect((await call(lena, 'PUT', `/api/admin/uhd-sites/${lena.sub}`, { siteIds: [top] })).status).toBe(403);
      expect((await call(lena, 'PUT', `/api/admin/sites/${neben}`, { name: 'X', active: true })).status).toBe(403);
      expect((await call(lena, 'PUT', `/api/admin/users/${lena.sub}/role`, { role: 'admin', siteIds: [top] })).status).toBe(403);
      expect((await call(lena, 'POST', `/api/admin/users/${anna.sub}/data-export`, { reason: 'Auskunft' })).status).toBe(403);
    });

    it('eigene Einstellungen ja, fremde und gemeinsame nein', async () => {
      const days = [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ weekday, ranges: weekday === 1 ? [{ open: '10:00', close: '11:00' }] : [] }));
      const hours = (siteId: string) => ({ siteId, days, phone: '030 1234', note: '', holidays: false, closures: [] });
      const sla = (siteId: string) => ({ siteId, name: 'Normal', responseMinutes: 30, resolutionMinutes: 60, businessHoursOnly: true });
      const ann = (siteId: string | null) => ({ siteId, text: `Hinweis ${run}`, level: 'info' });
      const sol = (siteId: string | null) => ({ siteId, categoryId: null, title: `Lösung ${run}`, body: 'Text', selfService: true, keywords: `zz${run}` });
      const tpl = (siteId: string | null) => ({ siteId, title: `Vorlage ${run}`, body: 'Text' });
      for (const siteId of [top, null]) {
        if (siteId) {
          expect((await call(lena, 'GET', `/api/admin/service-hours?siteId=${siteId}`)).status).toBe(403);
          expect((await call(lena, 'PUT', '/api/admin/service-hours', hours(siteId))).status).toBe(403);
          expect((await call(lena, 'GET', `/api/admin/sla?siteId=${siteId}`)).status).toBe(403);
          expect((await call(lena, 'PUT', '/api/admin/sla/medium', sla(siteId))).status).toBe(403);
          expect((await call(lena, 'GET', `/api/admin/announcement?siteId=${siteId}`)).status).toBe(403);
        }
        expect((await call(lena, 'PUT', '/api/admin/announcement', ann(siteId))).status).toBe(403);
        expect((await call(lena, 'POST', '/api/admin/solutions', sol(siteId))).status).toBe(403);
        expect((await call(lena, 'POST', '/api/admin/reply-templates', tpl(siteId))).status).toBe(403);
      }
      expect((await call(nele, 'PUT', '/api/admin/service-hours', hours(neben))).status).toBe(403);   // UHD ist keine Administration

      expect((await call(lena, 'PUT', '/api/admin/service-hours', hours(neben))).status).toBe(200);
      expect((await call(lena, 'PUT', '/api/admin/sla/medium', sla(neben))).status).toBe(200);
      expect((await call(lena, 'PUT', '/api/admin/announcement', ann(neben))).status).toBe(200);
      const solId = (await call(lena, 'POST', '/api/admin/solutions', sol(neben))).body['id'];
      const tplId = (await call(lena, 'POST', '/api/admin/reply-templates', tpl(neben))).body['id'];

      // Mitarbeitende: Zeiten, Hinweis und Anleitung der eigenen Dienststelle
      expect((await call(nina, 'GET', '/api/service-hours')).body).toMatchObject({ summary: 'Mo 10:00–11:00', phone: '030 1234', site: { id: neben } });
      expect((await call(anna, 'GET', '/api/service-hours')).body['summary']).not.toBe('Mo 10:00–11:00');
      const banner = async (u: U) => (await call(u, 'GET', '/api/announcement')).body['siteAnnouncements'].map((x: { site: string }) => x.site);
      expect([await banner(nina), await banner(anna), await banner(hana)]).toEqual([[`Neben ${run}`], [], []]);
      const article = async (u: U) => (await call(u, 'GET', '/api/assistant/articles')).body['items'].some((x: { id: string }) => x.id === solId);
      expect([await article(nina), await article(anna)]).toEqual([true, false]);
      const has = async (u: U, url: string, id: string) => { const b = (await call(u, 'GET', url)).body as any; return (b.items ?? b).some((x: { id: string }) => x.id === id); };
      expect([await has(nele, '/api/support/solutions', solId), await has(hugo, '/api/support/solutions', solId)]).toEqual([true, false]);
      expect([await has(nele, '/api/support/reply-templates', tplId), await has(hugo, '/api/support/reply-templates', tplId)]).toEqual([true, false]);

      // Fristen nach den Regeln der Dienststelle, auch nach der Weitergabe
      const due = async (id: string) => new Date((await call(ada, 'GET', `/api/tickets/${id}`)).body['ticket'].due_at);
      const t = await create(neben, 'Frist');
      const d = await due(t.id);
      expect([d.getDay(), d.getHours()]).toEqual([1, 11]);
      const moved = await create(haupt, 'Frist');
      const before = await due(moved.id);
      await call(ada, 'POST', `/api/support/tickets/${moved.id}/site`, { siteId: neben, version: 1 });
      expect((await due(moved.id)).getHours()).toBe(11);
      expect(before.getTime()).not.toBe((await due(moved.id)).getTime());
      // Lösung einer anderen Dienststelle passt nicht zum Ticket
      const other = await create(haupt, 'Fremde Lösung');
      expect((await call(ada, 'POST', `/api/support/tickets/${other.id}/apply-solution`, { solutionId: solId, version: 1 })).body['error']).toBe('solution_other_site');

      // gemeinsame und fremde Einträge weder ändern noch übernehmen
      const common = (await call(ada, 'POST', '/api/admin/reply-templates', tpl(null))).body['id'];
      expect((await call(lena, 'PUT', `/api/admin/reply-templates/${common}`, tpl(neben))).status).toBe(403);
      expect((await call(lena, 'POST', `/api/admin/reply-templates/${common}/delete`, {})).status).toBe(403);
      const commonSol = (await call(ada, 'POST', '/api/admin/solutions', { ...sol(null), active: false })).body['id'];
      expect((await call(lena, 'PUT', `/api/admin/solutions/${commonSol}`, sol(neben))).status).toBe(403);
      await call(ada, 'POST', `/api/admin/reply-templates/${common}/delete`, {});
      await pool.query('UPDATE standard_solutions SET active = FALSE WHERE id = ANY($1)', [[solId, commonSol]]);
    });

    it('niemand sperrt sich aus; Admin-Konten ohne Dienststelle haben keinen Zugriff', async () => {
      expect((await call(ada, 'PUT', `/api/admin/uhd-sites/${ada.sub}`, { siteIds: [neben] })).body['error']).toBe('self_lockout');
      expect((await call(ada, 'GET', '/api/admin/sites')).status).toBe(200);
      expect((await call(xaver, 'GET', '/api/me')).body['roles']).toEqual(['first-level', 'user']);
      expect((await call(xaver, 'GET', '/api/admin/sites')).status).toBe(403);
      // Nur der Hauptstandort sieht andere: nicht einstellbar, nicht löschbar, in der Datenbank eindeutig
      expect((await call(ada, 'PUT', `/api/admin/sites/${neben}`, { name: `Neben ${run}`, active: true, seesAll: true })).status).toBe(400);
      expect((await call(ada, 'POST', `/api/admin/sites/${top}/delete`, {})).body['error']).toBe('main_site');
      await expect(pool.query('UPDATE sites SET sees_all = TRUE WHERE id = $1', [neben])).rejects.toThrow(/sites_one_main_idx/);
      // Wechsel zum Hauptstandort wirkt sofort in beide Richtungen
      const t = await create(haupt, 'Sicht');
      expect((await call(lena, 'GET', `/api/tickets/${t.id}`)).status).toBe(404);
      await call(ada, 'PUT', `/api/admin/uhd-sites/${lena.sub}`, { siteIds: [neben, top] });
      expect((await call(lena, 'GET', `/api/tickets/${t.id}`)).status).toBe(200);
      await call(ada, 'PUT', `/api/admin/uhd-sites/${lena.sub}`, { siteIds: [neben] });
      expect((await call(lena, 'GET', `/api/tickets/${t.id}`)).status).toBe(404);
    });

    it('Dienststelle und Einsicht zusammen ändern: Zuweisungen, die am Ende sichtbar sind, bleiben', async () => {
      const otti = mk('otti', ['first-level']);
      await call(otti, 'GET', '/api/me');
      await call(ada, 'PUT', `/api/admin/uhd-sites/${otti.sub}`, { siteIds: [neben] });
      const t = await create(neben, 'Bleibt zugewiesen');
      expect((await call(ada, 'POST', `/api/support/tickets/${t.id}/assign`, { assigneeSub: otti.sub, version: 1 })).status).toBe(200);
      const r = await call(ada, 'PUT', `/api/admin/uhd-sites/${otti.sub}`, { siteIds: [top], views: [neben] });
      expect(r.body).toMatchObject({ unassigned: 0 });
      expect((await call(ada, 'GET', `/api/tickets/${t.id}`)).body['ticket'].assignee_sub).toBe(otti.sub);
      await call(ada, 'PUT', `/api/admin/uhd-sites/${otti.sub}`, { siteIds: [], views: null });
    });

    it('Einsicht je Person: beschränkte Konten sehen nur Eigenes und Freigegebenes', async () => {
      const view = (by: U, u: U, siteIds: string[] | null) => call(by, 'PUT', `/api/admin/site-views/${u.sub}`, { siteIds });
      const sees = async (u: U, id: string) => (await call(u, 'GET', `/api/tickets/${id}`)).status === 200;
      const own = await create(top, `Eigenes ${run}`), low = await create(neben, `Neben ${run}`), old = await create(top, `Ohne ${run}`);
      await pool.query('UPDATE tickets SET site_id = NULL WHERE id = $1', [old.id]);
      // ohne Eintrag wie bisher: alles
      expect([await sees(hana, own.id), await sees(hana, low.id), await sees(hana, old.id)]).toEqual([true, true, true]);

      const mine = (await call(ada, 'GET', `/api/tickets/${low.id}`)).body['ticket'];
      expect((await call(ada, 'POST', `/api/support/tickets/${low.id}/assign`, { assigneeSub: hana.sub, version: mine.version })).status).toBe(200);
      const r = await view(ada, hana, []);
      expect(r.body).toEqual({ views: [], unassigned: expect.any(Number) });
      expect(r.body['unassigned']).toBeGreaterThan(0);
      expect((await call(ada, 'GET', `/api/tickets/${low.id}`)).body['ticket'].assignee_sub).toBeNull();
      expect([await sees(hana, own.id), await sees(hana, low.id), await sees(hana, old.id)]).toEqual([true, false, false]);
      expect((await call(hana, 'GET', '/api/me')).body).toMatchObject({ seesAllSites: false, viewSites: [{ id: top }] });
      const list = (await call(hana, 'GET', `/api/support/tickets?view=all&pageSize=100&q=${encodeURIComponent(run)}`)).body['items'] as { id: string }[];
      expect(list.some((t) => t.id === own.id)).toBe(true);
      expect(list.some((t) => t.id === low.id || t.id === old.id)).toBe(false);
      expect((await call(hana, 'GET', `/api/support/people?q=nina-${run}`)).body['items']).toEqual([]);
      expect((await call(hana, 'GET', `/api/support/users/${nina.sub}/credentials`)).body['error']).toBe('other_site');
      expect((await call(hana, 'GET', '/api/support/stock')).body['sites'].map((x: { id: string }) => x.id)).toEqual([top]);
      expect((await call(hana, 'GET', '/api/stats')).body['sites'].map((x: { id: string }) => x.id)).toEqual([top]);
      expect((await call(hana, 'GET', `/api/stats?site=${neben}`)).status).toBe(403);
      // nicht zuweisbar, wo sie nichts sieht
      const now = (await call(ada, 'GET', `/api/tickets/${low.id}`)).body['ticket'];
      expect((await call(ada, 'POST', `/api/support/tickets/${low.id}/assign`, { assigneeSub: hana.sub, version: now.version })).body['error']).toBe('assignee_other_site');

      // einzeln freigegeben: diese ja, neue und Tickets ohne Dienststelle nicht
      expect((await view(ada, hana, [neben])).status).toBe(200);
      const fresh = (await call(ada, 'POST', '/api/admin/sites', { name: `Dritte ${run}` })).body['id'] as string;
      const third = await create(fresh, `Dritte ${run}`);
      expect([await sees(hana, own.id), await sees(hana, low.id), await sees(hana, third.id), await sees(hana, old.id)]).toEqual([true, true, false, false]);
      const agent = ((await call(ada, 'GET', '/api/support/agents')).body as unknown as { sub: string; site_ids: string[] }[]).find((a) => a.sub === hana.sub)!;
      expect(new Set(agent.site_ids)).toEqual(new Set([top, neben]));
      expect(((await call(ada, 'GET', '/api/admin/sites')).body['accounts'] as { sub: string; views: string[] | null }[]).find((a) => a.sub === hana.sub)!.views).toEqual([neben]);
      await vi.waitFor(() => expect(sentViews).toContainEqual({ sub: hana.sub, sites: [neben] }));
      // umgekehrt bleibt es gesperrt
      expect(await sees(lena, own.id)).toBe(false);
      await view(ada, hana, null);
      expect(await sees(hana, third.id)).toBe(true);
    });

    it('Einsicht je Person: beschränkte Admins verwalten nur die eigene Dienststelle und heben es nicht selbst auf', async () => {
      const view = (by: U, u: U, siteIds: string[] | null) => call(by, 'PUT', `/api/admin/site-views/${u.sub}`, { siteIds });
      expect((await view(ada, ada, [])).body['error']).toBe('self_lockout');
      await call(ada, 'PUT', `/api/admin/uhd-sites/${xaver.sub}`, { siteIds: [top] });
      expect((await call(xaver, 'GET', '/api/admin/sites')).status).toBe(200);
      expect((await view(ada, xaver, [neben])).status).toBe(200);
      expect((await call(xaver, 'GET', '/api/me')).body['roles']).toEqual(['site-admin', 'first-level', 'user']);
      for (const url of ['/api/admin/sites', '/api/admin/audit', '/api/admin/users', '/api/admin/system']) expect((await call(xaver, 'GET', url)).status, url).toBe(403);
      expect((await view(xaver, xaver, null)).status).toBe(403);
      expect((await call(xaver, 'PUT', `/api/admin/uhd-sites/${xaver.sub}`, { siteIds: [top, neben] })).status).toBe(403);
      expect((await call(xaver, 'GET', `/api/admin/sla?siteId=${top}`)).status).toBe(200);
      expect((await call(xaver, 'GET', `/api/admin/sla?siteId=${neben}`)).status).toBe(403);
      for (const u of [hana, nele]) expect((await view(u, hana, null)).status).toBe(403);
      // zwei Admins beschränken sich gleichzeitig gegenseitig: Einer bleibt übrig
      await view(ada, xaver, null);
      const both = await Promise.all([view(ada, xaver, []), view(xaver, ada, [])]);
      expect(both.filter((r) => r.status === 200)).toHaveLength(1);
      await pool.query('DELETE FROM user_view_limits');
    });
  });
});
