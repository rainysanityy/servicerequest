/**
 * Statistik je Dienststelle gegen eine echte PostgreSQL-Datenbank (CI-Job "Datenbank", INTEGRATION_PG=1):
 * Auswahl nur im Rahmen der eigenen Sicht, keine fremden Gesamtzahlen, Schutz kleiner Dienststellen, Zugang zu Grafana.
 */
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type JWK } from 'jose';
import pg from 'pg';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';

const enabled = process.env['INTEGRATION_PG'] === '1';
const ISS = 'https://idp.test/realms/itportal';
const run = randomUUID().slice(0, 8);
interface U { sub: string; name: string; roles: string[] }
const mk = (n: string, roles = ['user']): U => ({ sub: randomUUID(), name: `${n}-${run}`, roles });
const anna = mk('anna'), nele = mk('nele', ['first-level']), otto = mk('otto', ['first-level']), ada = mk('ada', ['admin']), nora = mk('nora', ['admin']);
const agents = Array.from({ length: 6 }, (_, i) => mk(`agent${i}`, ['first-level']));

describe.skipIf(!enabled)('Statistik je Dienststelle (API + PostgreSQL)', () => {
  let app: FastifyInstance;
  let pool: pg.Pool;
  let token: (u: U, azp?: string) => Promise<string>;
  let gross: string, klein: string;
  const get = async (u: U, url: string, azp?: string) => {
    const res = await app.inject({ method: 'GET', url, headers: { authorization: `Bearer ${await token(u, azp)}` } });
    const json = String(res.headers['content-type'] ?? '').includes('json');
    return { status: res.statusCode, text: res.body, body: (json ? res.json() : {}) as Record<string, any> };
  };
  const stats = async (u: U, site = 'all') => (await get(u, `/api/stats?days=30&site=${site}`)).body;
  /** Ticket direkt anlegen; mit Bearbeitung gilt es als gestern gelöst */
  const ticket = (site: string | null, by?: U) => pool.query(
    `INSERT INTO tickets (requester_sub, category_id, title, site_id, assignee_sub, status, created_at, first_response_at, resolved_at, due_at)
     VALUES ($1, 'general', 'Statistik ${run}', $2, $3, CASE WHEN $3::text IS NULL THEN 'new' ELSE 'resolved' END, now() - interval '2 days',
             CASE WHEN $3::text IS NOT NULL THEN now() - interval '47 hours' END, CASE WHEN $3::text IS NOT NULL THEN now() - interval '1 day' END, now())`,
    [anna.sub, site, by?.sub ?? null]);

  beforeAll(async () => {
    const { publicKey, privateKey } = await generateKeyPair('RS256');
    const jwk: JWK = { ...(await exportJWK(publicKey)), kid: 'k1', alg: 'RS256' };
    token = (u, azp = 'portal-frontend') => new SignJWT({
      azp, preferred_username: u.name, name: u.name, email: `${u.name}@firma.de`,
      ...(azp === 'grafana' ? { portal_roles: u.roles } : { realm_access: { roles: u.roles } }),
    }).setProtectedHeader({ alg: 'RS256', kid: 'k1' }).setSubject(u.sub).setIssuer(ISS)
      .setAudience(azp === 'grafana' ? 'account' : 'portal-api').setIssuedAt().setExpirationTime('5m').sign(privateKey);
    pool = new pg.Pool({ max: 4 });
    const site = async (name: string) => (await pool.query<{ id: string }>('INSERT INTO sites (name, sort_order) VALUES ($1, 900) RETURNING id', [`${name} ${run}`])).rows[0]!.id;
    gross = await site('Gross');
    klein = await site('Klein');
    // ada sieht alles; nele (UHD) und nora (Administration) gehören nur zur kleinen Dienststelle
    await pool.query('INSERT INTO user_sites (sub, site_id) SELECT $1, id FROM sites WHERE sees_all', [ada.sub]);
    await pool.query('INSERT INTO user_sites (sub, site_id) VALUES ($1, $3), ($2, $3)', [nele.sub, nora.sub, klein]);
    app = await buildApp({
      pool, publicOrigin: 'https://portal.test', logLevel: 'warn', rateLimitMax: 10_000, sites: true,
      auth: { issuer: ISS, audience: 'portal-api', allowedAzp: 'portal-frontend', jwks: createLocalJWKSet({ keys: [jwk] }) },
    });
    await app.ready();
    for (const u of [anna, nele, otto, ada, nora, ...agents]) expect((await get(u, '/api/me')).status).toBe(200);
    // Gelöste Tickets anderer Testdateien aus dem Zeitraum nehmen, sie zählen sonst beim Schutz kleiner Dienststellen mit
    await pool.query(`UPDATE tickets SET resolved_at = resolved_at - interval '60 days' WHERE resolved_at > now() - interval '60 days'`);
    for (const a of agents.slice(0, 4)) await ticket(gross, a);
    for (let i = 0; i < 3; i++) await ticket(klein, agents[4]);
    await ticket(gross);
    await ticket(klein);
    await ticket(klein);
    await ticket(null);
  });
  afterAll(async () => {
    // andere Testdateien arbeiten mit Admin-Konten ohne Dienststelle
    await pool?.query('DELETE FROM user_sites');
    await pool?.query(`UPDATE sites SET active = FALSE WHERE id = ANY($1)`, [[gross, klein]]);
    await app?.close();
    await pool?.end();
  });

  it('ohne Sicht auf alles: nur die eigene Dienststelle, keine Summe über andere', async () => {
    const s = await stats(nele);
    expect(s).toMatchObject({ site: klein, siteName: `Klein ${run}`, sites: [{ id: klein }] });
    expect(s['general'].openNow).toBe(2); // die 3 gelösten ohne Bestätigung zählen nicht mit
    expect(s['support'].openByStatus.map((x: { code: string }) => x.code)).not.toContain('resolved');
    expect(s['support'].unassigned).toBe(2);
    for (const other of [gross, 'none', randomUUID()]) {
      for (const path of ['/api/stats?days=30', '/api/stats/export.xml?days=30', '/api/forecast?']) {
        expect((await get(nele, `${path}&site=${other}`)).status, `${path} ${other}`).toBe(403);
      }
    }
    expect((await get(nele, '/api/stats?days=30&site=x')).status).toBe(400);
  });

  it('Administration einer Dienststelle: Katalog und Abschlüsse nur ihrer Tickets, keine Zahlen des Portals', async () => {
    const s = await stats(nora);
    expect(s).toMatchObject({ scope: 'admin', site: klein, sites: [{ id: klein }], general: { openNow: 2 } });
    expect(s['admin'].users).toBeUndefined();
    expect(s['admin'].topActions).toBeUndefined();
    expect((await get(nora, `/api/stats?days=30&site=${gross}`)).status).toBe(403);
    expect((await get(nora, '/api/stats?days=30&site=none')).status).toBe(403);
  });

  it('ohne Zuordnung bleibt die Statistik leer', async () => {
    expect(await stats(otto)).toMatchObject({ siteName: null, sites: [], general: { openNow: 0, resolved: 0 } });
    expect((await stats(otto))['support']).toBeUndefined();
  });

  it('Mitarbeitende sehen nur ihre fest gewählte Dienststelle', async () => {
    expect(await stats(anna)).toMatchObject({ scope: 'user', siteName: null, general: { openNow: 0 } });
    await pool.query('UPDATE user_profiles SET home_site_id = $2 WHERE sub = $1', [anna.sub, gross]);
    expect(await stats(anna)).toMatchObject({ scope: 'user', site: gross, general: { openNow: 1 } });
    expect((await get(anna, `/api/stats?days=30&site=${klein}`)).status).toBe(403);
  });

  it('mit Sicht auf alles: Summe, einzelne Dienststellen und „Ohne Dienststelle“ ergeben zusammen alles', async () => {
    const all = await stats(ada);
    expect(all).toMatchObject({ site: 'all', siteName: 'Alle Dienststellen', hidden: false });
    expect(all['admin'].users.total).toBeGreaterThan(0);
    const parts = await Promise.all(all['sites'].slice(1).map((o: { id: string }) => stats(ada, o.id)));
    expect(all['sites'].at(-1).id).toBe('none');
    expect(parts.reduce((n, p) => n + p['general'].openNow, 0)).toBe(all['general'].openNow);
    expect(parts[0]['admin'].users).toBeUndefined();
  });

  it('kleine Dienststelle: Leistungswerte fehlen überall, Bestand bleibt sichtbar', async () => {
    const s = await stats(nele);
    expect(s['hidden']).toBe(true);
    expect(s['general']).toMatchObject({ resolved: null, slaPct: null, avgResolutionHours: null, medianFirstResponseHours: null, resolvedWeekly: [], resolutionByCategory: [] });
    expect(s['support'].flow.every((f: { resolved: unknown }) => f.resolved === null)).toBe(true);
    expect(s['support'].slaByPriority.every((p: { resolved: unknown; sla_pct: unknown }) => p.resolved === null && p.sla_pct === null)).toBe(true);
    const xml = (await get(nele, '/api/stats/export.xml?days=30')).text;
    expect(xml).toContain(`site="Klein ${run}"`);
    expect(xml).toContain('tickets="5"');
    expect(xml).not.toMatch(/<ticket [^>]*(firstResponseMin|resolutionMin|SlaMet|rating)=/);
  });

  it('kleine Dienststelle lässt sich nicht als Differenz errechnen', async () => {
    const vis = async (ids: string[]) => (await pool.query<{ v: boolean }>(`SELECT stats_sites_visible($1::uuid[], now() - interval '30 days') AS v`, [ids])).rows[0]!.v;
    const prot = (await pool.query<{ p: string[] }>(`SELECT stats_protected_sites(now() - interval '30 days') AS p`)).rows[0]!.p;
    expect(prot).toContain(klein);
    // die geschützten Dienststellen haben zusammen mindestens drei Bearbeitende
    const n = (await pool.query<{ n: number }>(
      `SELECT count(DISTINCT assignee_sub)::int AS n FROM tickets WHERE resolved_at >= now() - interval '30 days' AND stats_site_key(site_id) = ANY($1)`, [prot])).rows[0]!.n;
    expect(n).toBeGreaterThanOrEqual(3);
    expect(await vis([klein])).toBe(false);
    expect(await vis(prot)).toBe(true);
    // im Export mit allen Dienststellen fehlt der Name der geschützten
    const xml = (await get(ada, '/api/stats/export.xml?days=30')).text;
    expect(xml).not.toContain(`site="Klein ${run}"`);
    expect(xml).toMatch(/resolutionMin="\d+"/);
  });

  it('ab drei Bearbeitenden erscheinen die Leistungswerte', async () => {
    await ticket(klein, agents[2]);
    await ticket(klein, agents[3]);
    expect(await stats(nele)).toMatchObject({ hidden: false, general: { resolved: 5, slaPct: 100, avgResolutionHours: 24 } });
    expect(await stats(ada, gross)).toMatchObject({ hidden: false, general: { resolved: 4 } });
    // SLA je Priorität zählt dieselben Tickets wie die SLA-Erfüllung insgesamt
    for (const s of [await stats(nele), await stats(ada)]) {
      expect(s['support'].slaByPriority.reduce((n: number, p: { resolved: number }) => n + p.resolved, 0)).toBe(s['general'].resolved);
    }
  });

  it('Tage beginnen um Mitternacht deutscher Zeit', async () => {
    const flow = async () => (await stats(nele))['support'].flow as { label: string; created: number }[];
    const at = (time: string) => pool.query(
      `INSERT INTO tickets (requester_sub, category_id, title, site_id, created_at)
       VALUES ($1, 'general', 'Tagesgrenze ${run}', $2, (((now() AT TIME ZONE 'Europe/Berlin')::date - 10) + $3::time) AT TIME ZONE 'Europe/Berlin')`, [anna.sub, klein, time]);
    const label = (await pool.query<{ d: string }>(`SELECT to_char((now() AT TIME ZONE 'Europe/Berlin')::date - 10, 'DD.MM.') AS d`)).rows[0]!.d;
    await at('00:10');
    await at('23:50');
    expect((await flow()).filter((f) => f.created > 0).map((f) => [f.label, f.created])).toContainEqual([label, 2]);
    expect(await flow()).toHaveLength(30);
  });

  it('Prognose zählt nur die gewählte Dienststelle', async () => {
    const sum = async (u: U, site: string) => (await get(u, `/api/forecast?site=${site}`)).body['history'].reduce((n: number, h: { actual: number | null }) => n + (h.actual ?? 0), 0);
    expect(await sum(ada, klein)).toBe(9);
    expect(await sum(nele, 'all')).toBe(9);
  });

  it('Grafana: Rolle nur mit Sicht auf alle Dienststellen, nur mit Token des Grafana-Clients', async () => {
    const info = (u: U, azp = 'grafana') => get(u, '/api/grafana/userinfo', azp);
    expect((await info(ada)).body).toMatchObject({ sub: ada.sub, preferred_username: ada.name, grafana_role: 'Editor' });
    for (const u of [nele, nora, otto, anna]) expect((await info(u)).body).not.toHaveProperty('grafana_role');
    expect((await info(ada, 'portal-frontend')).status).toBe(401);
    expect((await get(ada, '/api/me', 'grafana')).status).toBe(401);
    expect((await app.inject({ method: 'GET', url: '/api/grafana/userinfo' })).statusCode).toBe(401);
  });
});
