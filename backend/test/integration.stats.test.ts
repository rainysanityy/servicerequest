/**
 * Statistik gegen eine echte PostgreSQL-Datenbank (CI-Job "Datenbank", INTEGRATION_PG=1):
 * Offen = ungelöst, SLA je Priorität auf dieselben Tickets bezogen, Tagesgrenze nach deutscher Zeit.
 */
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type JWK } from 'jose';
import pg from 'pg';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';

const enabled = process.env['INTEGRATION_PG'] === '1';
const ISS = 'https://idp.test/realms/itportal';
const uhd = { sub: randomUUID(), name: `uhd-${randomUUID().slice(0, 8)}` };

describe.skipIf(!enabled)('Statistik (API + PostgreSQL)', () => {
  let app: FastifyInstance;
  let pool: pg.Pool;
  let token: string;
  const stats = async () => (await app.inject({ method: 'GET', url: '/api/stats?days=30', headers: { authorization: `Bearer ${token}` } })).json() as Record<string, any>;
  const ticket = (status: string, created: string, resolved: string | null) => pool.query(
    `INSERT INTO tickets (requester_sub, category_id, title, status, priority, created_at, resolved_at, due_at)
     VALUES ($1, 'general', 'Statistik-Test', $2, 'high', ${created}, ${resolved}, now())`, [uhd.sub, status]);

  beforeAll(async () => {
    const { publicKey, privateKey } = await generateKeyPair('RS256');
    const jwk: JWK = { ...(await exportJWK(publicKey)), kid: 'k1', alg: 'RS256' };
    token = await new SignJWT({ azp: 'portal-frontend', preferred_username: uhd.name, name: uhd.name, email: `${uhd.name}@firma.de`, realm_access: { roles: ['first-level'] } })
      .setProtectedHeader({ alg: 'RS256', kid: 'k1' }).setSubject(uhd.sub).setIssuer(ISS).setAudience('portal-api').setIssuedAt().setExpirationTime('5m').sign(privateKey);
    pool = new pg.Pool({ max: 4 });
    app = await buildApp({
      pool, publicOrigin: 'https://portal.test', logLevel: 'warn', rateLimitMax: 10_000,
      auth: { issuer: ISS, audience: 'portal-api', allowedAzp: 'portal-frontend', jwks: createLocalJWKSet({ keys: [jwk] }) },
    });
    await app.ready();
    await stats();
  });
  afterAll(async () => {
    await app?.close();
    await pool?.end();
  });

  it('gelöste, noch nicht bestätigte Tickets zählen nicht als offen', async () => {
    const before = await stats();
    await ticket('resolved', "now() - interval '2 days'", "now() - interval '1 day'");
    await ticket('new', 'now()', null);
    const after = await stats();
    expect(after['general'].openNow - before['general'].openNow).toBe(1);
    expect(after['general'].resolved - before['general'].resolved).toBe(1);
    expect(after['support'].openByStatus.map((x: { code: string }) => x.code)).not.toContain('resolved');
  });

  it('SLA je Priorität zählt dieselben Tickets wie die SLA-Erfüllung insgesamt', async () => {
    await ticket('resolved', "now() - interval '60 days'", "now() - interval '3 days'");   // vor dem Zeitraum eingegangen, darin gelöst
    const s = await stats();
    expect(s['support'].slaByPriority.reduce((n: number, p: { resolved: number }) => n + p.resolved, 0)).toBe(s['general'].resolved);
  });

  it('Tage beginnen um Mitternacht deutscher Zeit', async () => {
    const day = "((now() AT TIME ZONE 'Europe/Berlin')::date - 10)";
    const label = (await pool.query<{ d: string }>(`SELECT to_char(${day}, 'DD.MM.') AS d`)).rows[0]!.d;
    const count = async () => ((await stats())['support'].flow as { label: string; created: number }[]).find((f) => f.label === label)!.created;
    const before = await count();
    for (const time of ['00:10', '23:50']) await ticket('new', `(${day} + time '${time}') AT TIME ZONE 'Europe/Berlin'`, null);
    expect(await count() - before).toBe(2);
    expect((await stats())['support'].flow).toHaveLength(30);
  });
});
