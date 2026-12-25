/**
 * Links für Mitarbeitende gegen eine echte PostgreSQL-Datenbank (CI-Job "Datenbank", INTEGRATION_PG=1):
 * Rechte je Rolle, Pflege durch UHD/Administration, Kategorien, Adressprüfung.
 */
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type JWK } from 'jose';
import pg from 'pg';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';

const enabled = process.env['INTEGRATION_PG'] === '1';
const ISS = 'https://idp.test/realms/itportal';
const ORIGIN = 'https://portal.test';
const run = randomUUID().slice(0, 8);
type Who = 'user' | 'first-level' | 'admin';

describe.skipIf(!enabled)('Links (API + PostgreSQL)', () => {
  let app: FastifyInstance;
  let pool: pg.Pool;
  let sign: (role: Who) => Promise<string>;
  let callNo = 1;
  let site: string;
  const uhdLinks = async (links: string) => {
    const rights = (await call('admin', 'GET', '/api/admin/sites')).body['items'].find((s: { id: string }) => s.id === site).rights;
    return call('admin', 'PUT', `/api/admin/sites/${site}/rights`, { ...rights, links });
  };
  const call = async (role: Who, method: 'GET' | 'POST' | 'PUT', url: string, body?: unknown) => {
    const res = await app.inject({
      method, url, payload: body as object | undefined,
      headers: { authorization: `Bearer ${await sign(role)}`, origin: ORIGIN, 'x-forwarded-for': `10.1.0.${callNo++ % 250}` },
    });
    return { status: res.statusCode, body: res.json() as Record<string, any> };
  };
  const link = (over: object = {}) => ({ title: `Reisen ${run}`, url: 'https://reisen.example.local/start', ...over });
  const find = async (id: string) => (await call('admin', 'GET', '/api/links')).body['links'].find((l: { id: string }) => l.id === id);

  beforeAll(async () => {
    const { publicKey, privateKey } = await generateKeyPair('RS256');
    const jwk: JWK = { ...(await exportJWK(publicKey)), kid: 'k1', alg: 'RS256' };
    sign = (role) => new SignJWT({ azp: 'portal-frontend', preferred_username: `${role}-${run}`, name: role, email: `${role}.${run}@firma.de`, realm_access: { roles: [role] } })
      .setProtectedHeader({ alg: 'RS256', kid: 'k1' }).setSubject(`${role}-${run}`).setIssuer(ISS).setAudience('portal-api')
      .setIssuedAt().setExpirationTime('5m').sign(privateKey);
    pool = new pg.Pool({ max: 4 });
    app = await buildApp({
      pool, publicOrigin: ORIGIN, logLevel: 'warn', rateLimitMax: 10_000, sites: true,
      auth: { issuer: ISS, audience: 'portal-api', allowedAzp: 'portal-frontend', jwks: createLocalJWKSet({ keys: [jwk] }) },
    });
    await app.ready();
    // UHD-Konto einer eigenen Dienststelle zuordnen; deren Rolle steuert das Recht auf die Links
    site = (await call('admin', 'POST', '/api/admin/sites', { name: `Links ${run}` })).body['id'] as string;
    await pool.query('INSERT INTO user_sites (sub, site_id) VALUES ($1, $2)', [`first-level-${run}`, site]);
  });
  afterAll(async () => {
    await call('admin', 'PUT', '/api/admin/links-access', { user: 'read' });
    await call('admin', 'POST', `/api/admin/sites/${site}/delete`, {});
    await app?.close();
    await pool?.end();
  });

  it('Standard: Mitarbeitende sehen, UHD pflegt die eigene Dienststelle, Administration alles', async () => {
    expect((await call('user', 'GET', '/api/me')).body['links']).toBe('read');
    expect((await call('first-level', 'GET', '/api/me')).body['links']).toBe('write');
    // gemeinsame Links gehören der Administration
    expect((await call('first-level', 'POST', '/api/links', link())).body['error']).toBe('other_site');
    const made = await call('first-level', 'POST', '/api/links', link({ site_id: site }));
    expect(made.status).toBe(201);
    const id = made.body['id'] as string;

    // Mitarbeitende sehen Gemeinsames und die eigene Dienststelle
    expect((await call('user', 'GET', '/api/links')).body['links'].some((l: { id: string }) => l.id === id)).toBe(false);
    await call('user', 'PUT', '/api/me/site', { siteId: site });
    const seen = await call('user', 'GET', '/api/links');
    expect(seen.body['canEdit']).toBe(false);
    expect(seen.body['links'].some((l: { id: string }) => l.id === id)).toBe(true);
    for (const [method, url, body] of [
      ['POST', '/api/links', link()], ['PUT', `/api/links/${id}`, link()], ['POST', `/api/links/${id}/delete`, {}],
      ['POST', '/api/links/categories', { name: 'X' }], ['PUT', '/api/links/categories/order', { ids: [id] }],
      ['PUT', `/api/links/categories/${id}`, { name: 'X' }], ['POST', `/api/links/categories/${id}/delete`, {}],
    ] as const) expect((await call('user', method, url, body)).status, `${method} ${url}`).toBe(403);

    expect((await call('admin', 'PUT', `/api/links/${id}`, link({ title: 'Neu' }))).status).toBe(200);   // jetzt gemeinsam
    for (const [method, url, body] of [['PUT', `/api/links/${id}`, link({ site_id: site })], ['POST', `/api/links/${id}/delete`, {}]] as const) {
      expect((await call('first-level', method, url, body)).body['error']).toBe('other_site');
    }
    expect((await find(id)).title).toBe('Neu');
    expect((await call('admin', 'POST', `/api/links/${id}/delete`, {})).status).toBe(200);
    expect(await find(id)).toBeUndefined();
    const audit = await pool.query(`SELECT action FROM audit_log WHERE entity_type = 'link' AND entity_id = $1 ORDER BY id`, [id]);
    expect(audit.rows.map((r) => r.action)).toEqual(['link.create', 'link.update', 'link.delete']);
  });

  it('nur https-Adressen ohne Zugangsdaten', async () => {
    for (const url of ['http://intranet.example', 'javascript:alert(1)', 'data:text/html,x', 'ftp://x.example', 'https://u:p@x.example', 'intranet', 'https:x.example']) {
      expect((await call('admin', 'POST', '/api/links', link({ url }))).status, url).toBe(400);
    }
  });

  it('Rechte ändert nur die Administration, sie wirken sofort', async () => {
    for (const r of ['user', 'first-level'] as const) {
      expect((await call(r, 'GET', '/api/admin/links-access')).status).toBe(403);
      expect((await call(r, 'PUT', '/api/admin/links-access', { user: 'none' })).status).toBe(403);
    }
    expect((await call('admin', 'PUT', '/api/admin/links-access', { user: 'write' })).status).toBe(400);
    expect((await call('admin', 'PUT', '/api/admin/links-access', { user: 'none' })).status).toBe(200);
    expect((await uhdLinks('read')).status).toBe(200);
    expect((await call('user', 'GET', '/api/me')).body['links']).toBe('none');
    expect((await call('user', 'GET', '/api/links')).status).toBe(403);
    expect((await call('first-level', 'GET', '/api/links')).body['canEdit']).toBe(false);
    expect((await call('first-level', 'POST', '/api/links', link())).status).toBe(403);
    expect((await call('admin', 'GET', '/api/links')).body['canEdit']).toBe(true);
    await call('admin', 'PUT', '/api/admin/links-access', { user: 'read' });
    await uhdLinks('write');
    expect((await call('first-level', 'GET', '/api/links')).body['canEdit']).toBe(true);
  });

  it('Kategorien: zwei Ebenen, eindeutige Namen, Reihenfolge; Löschen behält die Links', async () => {
    const cat = async (body: object) => call('first-level', 'POST', '/api/links/categories', body);
    // ändern wirkt auf alle Dienststellen, deshalb nur die Administration
    const top = (await cat({ name: `Personal ${run}`, color: 'success' })).body['id'] as string;
    const other = (await cat({ name: `IT ${run}` })).body['id'] as string;
    const sub = (await cat({ name: 'Reisen', parent_id: top })).body['id'] as string;
    expect((await cat({ name: 'zu tief', parent_id: sub })).status).toBe(400);
    expect((await cat({ name: `personal ${run}` })).status).toBe(409);
    expect((await call('first-level', 'PUT', `/api/links/categories/${top}`, { name: 'x' })).status).toBe(403);
    expect((await call('admin', 'PUT', `/api/links/categories/${top}`, { name: 'x', parent_id: other })).status).toBe(400);

    expect((await call('admin', 'PUT', '/api/links/categories/order', { ids: [other, top] })).status).toBe(200);
    const ids = (await call('user', 'GET', '/api/links')).body['categories'].map((c: { id: string }) => c.id) as string[];
    expect(ids.indexOf(other)).toBeLessThan(ids.indexOf(top));

    const id = (await call('first-level', 'POST', '/api/links', link({ category_id: sub, site_id: site }))).body['id'] as string;
    await call('admin', 'POST', `/api/links/categories/${sub}/delete`, {});
    expect((await find(id)).category_id).toBe(top);
    await call('admin', 'POST', `/api/links/categories/${top}/delete`, {});
    expect((await find(id)).category_id).toBeNull();
    expect((await call('admin', 'POST', '/api/links', link({ category_id: top }))).status).toBe(400);
    await call('admin', 'POST', `/api/links/${id}/delete`, {});
    await call('admin', 'POST', `/api/links/categories/${other}/delete`, {});
  });
});
