/**
 * Zertifikats-Push der Admin-Werkbank: nur mit Token ihres Keycloak-Clients, nur von ihrer IP,
 * gleiche Prüfungen wie beim Upload, Ablage im Volume „tls“. Ohne Einstellung 404 (Werkbank wartet dann).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import Fastify, { type FastifyInstance } from 'fastify';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type JWK, type KeyLike } from 'jose';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type pg from 'pg';
import { parsePkcs12 } from '../src/pkcs12.js';
import { HttpError } from '../src/util.js';
import { werkbankPushRoutes } from '../src/routes/werkbankPush.js';

const ISS = 'https://idp.test/realms/itportal';
const p12 = (f: string, pw: string) => parsePkcs12(readFileSync(new URL(`./fixtures/${f}`, import.meta.url)), pw);
const pemOf = (f: string, pw: string) => {
  const c = p12(f, pw);
  return { certPem: c.certs.map((x) => x.toString()).join('\n'), keyPem: String(c.keys[0]!.export({ type: 'pkcs8', format: 'pem' })) };
};

describe('Zertifikat von der Werkbank (Push)', () => {
  const audit: string[] = [];
  const pool = { query: async (_sql: string, params: unknown[]) => { audit.push(`${params[4]}:${params[7]}`); return { rows: [], rowCount: 1 }; } } as unknown as pg.Pool;
  let key: KeyLike;
  let jwks: ReturnType<typeof createLocalJWKSet>;
  const dir = mkdtempSync(join(tmpdir(), 'srp-tls-'));
  const apps: FastifyInstance[] = [];
  const make = async (clientId: string, allowCidr = '') => {
    const app = Fastify({ trustProxy: true });
    app.setErrorHandler((e, _req, reply) => {
      if (e instanceof HttpError) return reply.code(e.statusCode).send({ error: e.code, message: e.message });
      return reply.code((e as { statusCode?: number }).statusCode ?? 500).send({ error: 'error', message: e.message });
    });
    await app.register(werkbankPushRoutes, { pool, clientId, allowCidr, issuer: ISS, jwks, dir, hostname: 'portal.firma.de', sendSites: async () => undefined });
    apps.push(app);
    return app;
  };
  const tok = (azp = 'werkbank-admin-api', iss = ISS) => new SignJWT({ azp, typ: 'Bearer', preferred_username: 'service-account-werkbank-admin-api' })
    .setProtectedHeader({ alg: 'RS256', kid: 'k1' }).setIssuer(iss).setSubject('sa').setIssuedAt().setExpirationTime('5m').sign(key);
  const push = async (app: FastifyInstance, body: unknown, t?: string, ip = '191.0.2.50') =>
    app.inject({ method: 'POST', url: '/api/integration/werkbank/tls', payload: body as object,
      headers: { ...(t ? { authorization: `Bearer ${t}` } : {}), 'x-forwarded-for': ip } });

  beforeAll(async () => {
    const kp = await generateKeyPair('RS256');
    key = kp.privateKey;
    const jwk: JWK = { ...(await exportJWK(kp.publicKey)), kid: 'k1', alg: 'RS256' };
    jwks = createLocalJWKSet({ keys: [jwk] });
  });
  afterAll(async () => { for (const a of apps) await a.close(); });

  it('aus (ohne WERKBANK_PUSH_CLIENT_ID): 404', async () => {
    const app = await make('');
    expect((await push(app, pemOf('ec-aes.p12', 'Geheim123!'), await tok())).statusCode).toBe(404);
  });

  it('nimmt nur den Client der Werkbank von ihrer IP an und legt das Zertifikat ab', async () => {
    const app = await make('werkbank-admin-api', '191.0.2.50/32');
    const body = pemOf('ec-aes.p12', 'Geheim123!');
    expect((await push(app, body)).statusCode).toBe(401);
    expect((await push(app, body, await tok('portal-frontend'))).statusCode).toBe(401);
    expect((await push(app, body, await tok('werkbank-admin-api', 'https://fremd/realms/x'))).statusCode).toBe(401);
    expect((await push(app, body, await tok(), '10.1.2.3')).statusCode).toBe(403);
    // Antworten an Unangemeldete verraten weder das erlaubte Netz noch Client oder Aussteller
    const denied = [await push(app, body), await push(app, body, await tok('portal-frontend')), await push(app, body, await tok(), '10.1.2.3')];
    for (const r of denied) expect(r.body).not.toMatch(/10\.0\.|werkbank-admin-api|idp\.test|WERKBANK_PUSH/);
    expect(existsSync(join(dir, 'tls.key'))).toBe(false);

    const ok = await push(app, body, await tok());
    expect(ok.statusCode).toBe(200);
    expect(ok.json().fingerprint256).toMatch(/^[0-9A-F:]{95}$/);
    expect(readFileSync(join(dir, 'tls.key'), 'utf8')).toContain('PRIVATE KEY');
    expect(JSON.parse(readFileSync(join(dir, 'meta.json'), 'utf8')).uploadedBy).toContain('Werkbank');
    expect(audit.join()).toContain('admin.tls.install:success');
  });

  it('lehnt falschen Hostnamen ab', async () => {
    const app = await make('werkbank-admin-api');
    const r = await push(app, pemOf('wronghost.p12', 'x'), await tok());
    expect(r.statusCode).toBe(422);
    expect(r.json().message).toMatch(/portal\.firma\.de/);
  });
});
