/**
 * SITES_ENABLED aus (Vorgabe): Das Portal verhält sich wie mit einer einzigen Dienststelle. Vorhandene Zuordnungen bleiben
 * wirksam, damit durch das Ausschalten niemand mehr sieht als vorher. Gegen PostgreSQL (INTEGRATION_PG=1).
 */
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type JWK } from 'jose';
import pg from 'pg';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { PORTAL_GROUPS, type KeycloakAdmin } from '../src/keycloakAdmin.js';
import type { WerkbankClient } from '../src/werkbank.js';

const enabled = process.env['INTEGRATION_PG'] === '1';
const ISS = 'https://idp.test/realms/itportal';
const ORIGIN = 'https://portal.test';
const run = randomUUID().slice(0, 8);
interface U { sub: string; name: string; email: string; roles: string[] }
const mk = (n: string, roles = ['user']): U => ({ sub: randomUUID(), name: `${n}-${run}`, email: `${n}.${run}@firma.de`, roles });
const anna = mk('anna'), bert = mk('bert'), uwe = mk('uwe', ['first-level']), nele = mk('nele', ['first-level']), ada = mk('ada', ['admin']);

describe.skipIf(!enabled)('ohne Dienststellen (API + PostgreSQL)', () => {
  let app: FastifyInstance, pool: pg.Pool;
  let sign: (u: U) => Promise<string>;
  let push: (url: string, body: object) => Promise<number>;
  let main: string, neben: string, item: string, oldTicket: string;
  const stockAsked: string[] = [];
  let n = 0;
  const call = async (u: U, method: 'GET' | 'POST' | 'PUT', url: string, body?: unknown) => {
    const res = await app.inject({ method, url, payload: body as object | undefined,
      headers: { authorization: `Bearer ${await sign(u)}`, origin: ORIGIN, 'x-forwarded-for': `10.4.${(n >> 8) & 255}.${n++ & 255}` } });
    const json = String(res.headers['content-type'] ?? '').includes('json');
    return { status: res.statusCode, body: (json ? res.json() : {}) as Record<string, any> };
  };
  const queue = async (u: U) => ((await call(u, 'GET', `/api/support/tickets?q=${run}&view=all`)).body['items'] as { id: string }[]).map((t) => t.id);

  beforeAll(async () => {
    const { publicKey, privateKey } = await generateKeyPair('RS256');
    const jwk: JWK = { ...(await exportJWK(publicKey)), kid: 'k1', alg: 'RS256' };
    sign = (u) => new SignJWT({ azp: 'portal-frontend', preferred_username: u.name, name: u.name, email: u.email, realm_access: { roles: u.roles } })
      .setProtectedHeader({ alg: 'RS256', kid: 'k1' }).setSubject(u.sub).setIssuer(ISS).setAudience('portal-api').setIssuedAt().setExpirationTime('5m').sign(privateKey);
    push = async (url, body) => {
      const t = await new SignJWT({ azp: 'werkbank-admin-api', typ: 'Bearer' }).setProtectedHeader({ alg: 'RS256', kid: 'k1' }).setSubject('sa').setIssuer(ISS).setIssuedAt().setExpirationTime('5m').sign(privateKey);
      return (await app.inject({ method: 'POST', url: `/api/integration/werkbank/sites${url}`, payload: body, headers: { authorization: `Bearer ${t}` } })).statusCode;
    };
    pool = new pg.Pool({ max: 4 });
    const q1 = async (sql: string, p: unknown[] = []) => (await pool.query<{ id: string }>(sql, p)).rows[0]!.id;
    main = await q1('SELECT id FROM sites WHERE sees_all');
    neben = await q1(`INSERT INTO sites (name, sort_order) VALUES ($1, 950) RETURNING id`, [`Neben ${run}`]);
    const groups = new Map<string, Set<string>>(Object.values(PORTAL_GROUPS).map((g) => [g, new Set<string>()]));
    const kc = {
      groupMemberIds: async (g: string) => new Set(groups.get(g)),
      addToGroup: async (id: string, g: string) => { groups.get(g)!.add(id); }, removeFromGroup: async (id: string, g: string) => { groups.get(g)!.delete(id); },
      getUser: async (id: string) => ({ id, username: `kc-${id.slice(0, 4)}`, enabled: true }), searchUsers: async () => ({ users: [], total: 0 }),
      credentials: async () => [], requireOtpSetup: async () => false, logout: async () => undefined, effectiveAdminIds: async () => new Set([ada.sub, 'x']),
    } as unknown as KeycloakAdmin;
    const werkbank = { o: {}, sendSites: async () => ({ changed: 0 }), stock: async (s: string) => { stockAsked.push(s); return []; },
      issued: async (s: string) => { stockAsked.push(s); return { ticket: [], person: [] }; } } as unknown as WerkbankClient;
    // nele gehörte schon vor dem Ausschalten nur zur anderen Dienststelle
    await pool.query('INSERT INTO user_sites (sub, site_id) VALUES ($1, $2)', [nele.sub, neben]);
    app = await buildApp({
      pool, publicOrigin: ORIGIN, logLevel: 'error', rateLimitMax: 10_000, kc, werkbank, werkbankPush: { clientId: 'werkbank-admin-api', allowCidr: '' },
      auth: { issuer: ISS, audience: 'portal-api', allowedAzp: 'portal-frontend', jwks: createLocalJWKSet({ keys: [jwk] }) },
    });
    await app.ready();
    for (const u of [ada, anna, bert, uwe, nele]) expect((await call(u, 'GET', '/api/me')).status).toBe(200);
    item = await q1(`INSERT INTO catalog_items (category_id, name, form_schema) VALUES ('general', 'Ohne Dienststellen ${run}', '{"fields":[]}') RETURNING id`);
    oldTicket = await q1(`INSERT INTO tickets (requester_sub, category_id, title, site_id) VALUES ($1, 'general', $2, $3) RETURNING id`, [anna.sub, `Alt ${run}`, neben]);
  });
  afterAll(async () => {
    await pool?.query('DELETE FROM user_sites');
    await pool?.query('UPDATE sites SET active = FALSE WHERE id = $1', [neben]);
    await app?.close();
    await pool?.end();
  });

  it('niemand wird nach einer Dienststelle gefragt, Neues gehört zum Hauptstandort', async () => {
    const me = (await call(anna, 'GET', '/api/me')).body;
    expect(me).toMatchObject({ multiSite: false, chooseSite: false, homeSite: { id: main }, homeChoices: [{ id: main }] });
    // nichts eintragen, was beim späteren Einschalten als eigene Wahl gälte
    expect((await pool.query('SELECT home_site_id FROM user_profiles WHERE sub = $1', [anna.sub])).rows[0].home_site_id).toBeNull();
    expect((await call(anna, 'GET', '/api/sites')).body['items']).toHaveLength(1);
    expect((await app.inject({ url: '/api/public/sites' })).json().items).toHaveLength(1);
    const r = await call(anna, 'POST', '/api/tickets', { catalogItemId: item, formData: {}, description: `neu ${run}` });
    expect(r.status).toBe(201);
    expect((await pool.query('SELECT site_id FROM tickets WHERE id = $1', [r.body['id']])).rows[0].site_id).toBe(main);
    expect((await call(anna, 'PUT', '/api/me/site', { siteId: neben })).status).toBe(404);
  });

  it('die Rolle genügt: UHD und Admin sehen alle Tickets, auch die der anderen Dienststelle', async () => {
    expect((await call(uwe, 'GET', '/api/me')).body).toMatchObject({ seesAllSites: true, roles: ['first-level', 'user'] });
    expect((await call(ada, 'GET', '/api/me')).body['roles']).toContain('admin');
    for (const u of [uwe, ada]) expect(await queue(u)).toContain(oldTicket);
  });

  it('wer auf eine andere Dienststelle beschränkt war, sieht durch das Ausschalten nicht mehr', async () => {
    expect(await queue(nele)).toEqual([oldTicket]);
    const { leftovers, items, accounts } = (await call(ada, 'GET', '/api/admin/sites')).body;
    expect(items.map((s: { id: string }) => s.id)).toEqual([main]);
    expect(leftovers.accounts).toEqual([nele.name]);
    expect(leftovers.tickets).toBeGreaterThan(0);
    expect(accounts.find((a: { sub: string }) => a.sub === uwe.sub).siteIds).toEqual([main]);
  });

  it('Rolle vergeben ohne Dienststelle; eine vorhandene Zuordnung bleibt', async () => {
    const put = (u: U, role: string) => call(ada, 'PUT', `/api/admin/users/${u.sub}/role`, { role, reason: 'Test' });
    const sites = async (u: U) => (await pool.query<{ site_id: string }>('SELECT site_id FROM user_sites WHERE sub = $1', [u.sub])).rows.map((r) => r.site_id);
    expect((await put(bert, 'first-level')).status).toBe(200);
    expect(await sites(bert)).toEqual([main]);
    expect((await put(nele, 'admin')).status).toBe(200);
    expect(await sites(nele)).toEqual([neben]);
  });

  it('die Verwaltung der Dienststellen ruht, die Rechte des UHD nicht', async () => {
    const full = { accounts: 'write', approvers: 'write', stats: 'write', stock: 'write', onbehalf: 'write', transfer: 'write', links: 'write' };
    expect((await call(ada, 'POST', '/api/admin/sites', { name: 'X' })).body['error']).toBe('sites_off');
    expect((await call(ada, 'PUT', `/api/admin/uhd-sites/${uwe.sub}`, { siteIds: [neben] })).status).toBe(409);
    expect((await call(ada, 'POST', `/api/support/tickets/${oldTicket}/site`, { siteId: main, version: 1 })).status).toBe(409);
    expect(await push('', { id: randomUUID(), name: 'X', active: true, phone: '', actor: 'x' })).toBe(409);
    expect((await call(ada, 'PUT', `/api/admin/sites/${main}/rights`, full)).status).toBe(200);
    expect((await call(anna, 'PUT', `/api/admin/sites/${main}/rights`, full)).status).toBe(403);
  });

  it('Hinweis, Lager und Statistik gelten für alles zusammen', async () => {
    // Ein vorher nur für den Hauptstandort gesetzter Hinweis bleibt sichtbar und lässt sich entfernen
    await pool.query('UPDATE sites SET announcement = $2 WHERE id = $1', [main, JSON.stringify({ text: `Hinweis ${run}`, level: 'info', until: null, updatedAt: new Date().toISOString() })]);
    expect((await call(anna, 'GET', '/api/announcement')).body['siteAnnouncements']).toMatchObject([{ text: `Hinweis ${run}`, site: '' }]);
    expect((await call(ada, 'GET', '/api/admin/announcement')).body['announcement'].text).toBe(`Hinweis ${run}`);
    await call(ada, 'PUT', '/api/admin/announcement', { text: '', level: 'info', until: null });
    expect((await call(anna, 'GET', '/api/announcement')).body['siteAnnouncements']).toEqual([]);

    stockAsked.length = 0;
    await call(uwe, 'GET', '/api/support/stock');
    await call(uwe, 'GET', `/api/support/tickets/${oldTicket}/stock`);
    expect(stockAsked).toEqual([main, main]);
    for (const u of [ada, uwe, anna]) expect((await call(u, 'GET', '/api/stats?days=30')).body).toMatchObject({ site: 'all', sites: [], hidden: false });
    expect((await call(anna, 'GET', `/api/stats?days=30&site=${neben}`)).status).toBe(403);
  });
});
