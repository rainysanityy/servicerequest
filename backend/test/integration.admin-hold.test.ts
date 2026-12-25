/**
 * Zurückgestellte Dienststellen (Migration 029) gegen eine echte PostgreSQL-Datenbank (CI-Job "Datenbank", INTEGRATION_PG=1):
 * Wer vorher nur seine Dienststelle verwalten durfte, verwaltet nicht plötzlich das ganze Portal.
 */
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type JWK } from 'jose';
import pg from 'pg';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { PORTAL_GROUPS, type KeycloakAdmin } from '../src/keycloakAdmin.js';

const enabled = process.env['INTEGRATION_PG'] === '1';
const ISS = 'https://idp.test/realms/itportal';
const ORIGIN = 'https://portal.test';

describe.skipIf(!enabled)('Angehaltene Admin-Konten (API + PostgreSQL)', () => {
  const ada = randomUUID(), petra = randomUUID();
  let app: FastifyInstance;
  let pool: pg.Pool;
  let sign: (sub: string) => Promise<string>;
  let callNo = 0;
  const groups = new Map<string, Set<string>>(Object.values(PORTAL_GROUPS).map((g) => [g, new Set<string>()]));
  const call = async (sub: string, method: 'GET' | 'PUT', url: string, body?: object) => {
    const res = await app.inject({ method, url, payload: body, headers: { authorization: `Bearer ${await sign(sub)}`, origin: ORIGIN, 'x-forwarded-for': `10.5.0.${callNo++ & 255}` } });
    return { status: res.statusCode, body: res.json() as Record<string, any> };
  };
  const role = async (sub: string) => (await call(ada, 'GET', '/api/admin/users')).body['items'].find((u: { id: string }) => u.id === sub).role as string;

  beforeAll(async () => {
    const { publicKey, privateKey } = await generateKeyPair('RS256');
    const jwk: JWK = { ...(await exportJWK(publicKey)), kid: 'k1', alg: 'RS256' };
    // In Keycloak sind beide Admin
    sign = (sub) => new SignJWT({ azp: 'portal-frontend', preferred_username: sub, name: sub, email: `${sub}@firma.de`, realm_access: { roles: ['admin'] } })
      .setProtectedHeader({ alg: 'RS256', kid: 'k1' }).setSubject(sub).setIssuer(ISS).setAudience('portal-api').setIssuedAt().setExpirationTime('5m').sign(privateKey);
    const user = (id: string) => ({ id, username: id, enabled: true });
    for (const sub of [ada, petra]) groups.get(PORTAL_GROUPS.admin)!.add(sub);
    const kc = {
      groupMemberIds: async (g: string) => new Set(groups.get(g)),
      addToGroup: async (id: string, g: string) => { groups.get(g)!.add(id); },
      removeFromGroup: async (id: string, g: string) => { groups.get(g)!.delete(id); },
      getUser: async (id: string) => user(id), searchUsers: async () => ({ users: [user(ada), user(petra)], total: 2 }),
      credentials: async () => [{ type: 'otp' }], requireOtpSetup: async () => false, logout: async () => undefined,
      effectiveAdminIds: async () => new Set([ada, petra]),
    } as unknown as KeycloakAdmin;
    pool = new pg.Pool({ max: 4 });
    app = await buildApp({
      pool, publicOrigin: ORIGIN, logLevel: 'warn', rateLimitMax: 10_000, kc,
      auth: { issuer: ISS, audience: 'portal-api', allowedAzp: 'portal-frontend', jwks: createLocalJWKSet({ keys: [jwk] }) },
    });
    await app.ready();
    await pool.query('INSERT INTO admins_on_hold (sub) VALUES ($1)', [petra]);
  });
  afterAll(async () => { await app?.close(); await pool?.end(); });

  it('gilt als UHD, auch in Benutzer & Rollen; die übrigen Admins bleiben Admin', async () => {
    expect((await call(petra, 'GET', '/api/me')).body['roles']).toEqual(['first-level', 'user']);
    expect((await call(petra, 'GET', '/api/admin/users')).status).toBe(403);
    expect((await call(petra, 'GET', '/api/support/tickets')).status).toBe(200);
    expect((await call(ada, 'GET', '/api/me')).body['roles']).toContain('admin');
    expect(await Promise.all([role(petra), role(ada)])).toEqual(['first-level', 'admin']);
  });

  it('neu vergebene Rolle hebt das auf', async () => {
    expect((await call(ada, 'PUT', `/api/admin/users/${petra}/role`, { role: 'first-level' })).body).toMatchObject({ role: 'first-level', changed: true });
    expect(groups.get(PORTAL_GROUPS.admin)!.has(petra)).toBe(false);
    await pool.query('INSERT INTO admins_on_hold (sub) VALUES ($1)', [petra]);
    expect((await call(ada, 'PUT', `/api/admin/users/${petra}/role`, { role: 'admin' })).status).toBe(200);
    expect((await call(petra, 'GET', '/api/me')).body['roles']).toContain('admin');
    expect(await role(petra)).toBe('admin');
  });
});
