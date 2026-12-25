/**
 * Lager der Werkbank gegen eine echte PostgreSQL-Datenbank (CI-Job "Datenbank", INTEGRATION_PG=1):
 * Bestand und Ausgabe nur für UHD und Administration, jede Position genau einmal gebucht und vermerkt.
 */
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type JWK } from 'jose';
import pg from 'pg';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { HttpError } from '../src/util.js';
import type { WerkbankClient } from '../src/werkbank.js';

const enabled = process.env['INTEGRATION_PG'] === '1';
const ISS = 'https://idp.test/realms/itportal';
const ORIGIN = 'https://portal.test';
const run = randomUUID().slice(0, 8);
interface U { sub: string; name: string; email: string; roles: string[] }
const mk = (n: string, roles = ['user']): U => ({ sub: randomUUID(), name: `${n}-${run}`, email: `${n}.${run}@firma.de`, roles });
const anna = mk('anna'), hugo = mk('hugo', ['first-level']);

describe.skipIf(!enabled)('Lager der Werkbank (API + PostgreSQL)', () => {
  let app: FastifyInstance;
  let pool: pg.Pool;
  let sign: (u: U) => Promise<string>;
  let catalogItem: string;
  let stockDown = false;
  /** Buchungen der nachgestellten Werkbank (Schlüssel = ref) und je Artikel ein Fehler */
  const bookings = new Map<string, number>();
  const issueFails = new Map<string, 'gone' | 'lost'>();
  let callNo = 0;
  const call = async (u: U, method: 'GET' | 'POST' | 'PUT', url: string, body?: unknown) => {
    const res = await app.inject({
      method, url, payload: body as object | undefined,
      headers: { authorization: `Bearer ${await sign(u)}`, origin: ORIGIN, 'x-forwarded-for': `10.4.0.${callNo++ & 255}` },
    });
    return { status: res.statusCode, body: res.json() as Record<string, any>, text: res.body };
  };
  const create = async (description: string) => {
    const r = await call(anna, 'POST', '/api/tickets', { catalogItemId: catalogItem, formData: {}, description });
    expect(r.status, r.text).toBe(201);
    return r.body as { id: string; number: string };
  };

  beforeAll(async () => {
    const { publicKey, privateKey } = await generateKeyPair('RS256');
    const jwk: JWK = { ...(await exportJWK(publicKey)), kid: 'k1', alg: 'RS256' };
    sign = (u) => new SignJWT({ azp: 'portal-frontend', preferred_username: u.name, name: u.name, email: u.email, realm_access: { roles: u.roles } })
      .setProtectedHeader({ alg: 'RS256', kid: 'k1' }).setSubject(u.sub).setIssuer(ISS).setAudience('portal-api')
      .setIssuedAt().setExpirationTime('5m').sign(privateKey);
    pool = new pg.Pool({ max: 4 });
    const werkbank = {
      o: {},
      stock: async () => { if (stockDown) throw new HttpError(502, 'Werkbank nicht erreichbar', 'werkbank_unavailable'); return [{ id: 'a', name: 'Dock' }]; },
      devices: async () => [],
      issued: async () => ({ ticket: [], person: [] }),
      issue: async (b: { ref: string; articleId: string; quantity: number }) => {
        const fail = issueFails.get(b.articleId), duplicate = bookings.has(b.ref);
        if (fail === 'gone' && !duplicate) throw new HttpError(409, 'Das Gerät ist nicht mehr auf Lager', 'stock_status');
        if (!duplicate) bookings.set(b.ref, b.quantity);
        if (fail === 'lost') throw new HttpError(502, 'Werkbank nicht erreichbar', 'werkbank_unavailable'); // gebucht, aber Antwort verloren
        return { duplicate, movement: { serial_no: '', quantity: -bookings.get(b.ref)! } };
      },
    } as unknown as WerkbankClient;
    app = await buildApp({
      pool, publicOrigin: ORIGIN, logLevel: 'warn', rateLimitMax: 10_000, werkbank,
      auth: { issuer: ISS, audience: 'portal-api', allowedAzp: 'portal-frontend', jwks: createLocalJWKSet({ keys: [jwk] }) },
    });
    await app.ready();
    for (const u of [anna, hugo]) expect((await call(u, 'GET', '/api/me')).status).toBe(200);
    catalogItem = (await pool.query<{ id: string }>(
      `INSERT INTO catalog_items (category_id, name, form_schema) VALUES ('general', 'Lagertest ${run}', '{"fields":[]}') RETURNING id`)).rows[0]!.id;
  });
  afterAll(async () => { await app?.close(); await pool?.end(); });

  it('Bestand: nur UHD und Administration, ein Ausfall ist kein Fehler', async () => {
    expect((await call(anna, 'GET', '/api/support/stock')).status).toBe(403);
    expect((await call(hugo, 'GET', '/api/support/stock')).body).toEqual({ enabled: true, articles: [{ id: 'a', name: 'Dock' }] });
    stockDown = true;
    expect((await call(hugo, 'GET', '/api/support/stock')).body).toMatchObject({ enabled: true, articles: [], error: 'Lager der Werkbank gerade nicht erreichbar.' });
    stockDown = false;
  });

  it('Lager: mehrere Artikel auf einmal, jede Position genau einmal', async () => {
    const t = await create('Ausstattung');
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
    stockDown = true;
    expect((await send([item(maus)])).body['error']).toBe('stock_unavailable');
    stockDown = false;
    const deviceId = randomUUID();
    expect((await send([{ ...item(laptop), deviceId }, { ...item(laptop), deviceId }])).status).toBe(400);
    expect(bookings.size).toBe(before + 3);
  });
});
