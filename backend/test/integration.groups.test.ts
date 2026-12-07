/**
 * API-Integrationstest gegen eine echte PostgreSQL-Datenbank (CI-Job "Datenbank"):
 * Gruppenantrag mit Freigabe, Benachrichtigungen, Abhaken durch den Support, Sicht der Begünstigten.
 * Läuft nur mit INTEGRATION_PG=1 (Verbindung über die PG*-Umgebungsvariablen als portal_app).
 */
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type JWK } from 'jose';
import pg from 'pg';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';

const enabled = process.env['INTEGRATION_PG'] === '1';
const ISS = 'https://idp.test/realms/itportal';
const AUD = 'portal-api';
const AZP = 'portal-frontend';
const ORIGIN = 'https://portal.test';
const run = randomUUID().slice(0, 8);

interface U { sub: string; name: string; email: string; roles: string[] }
const mk = (n: string, roles = ['user']): U => ({ sub: `${n}-${run}`, name: n, email: `${n}.${run}@firma.de`, roles });
const anna = mk('anna');
const ben = mk('ben');
const mia = mk('mia');
const dave = mk('dave');
const udo = mk('udo', ['first-level']);

describe.skipIf(!enabled)('Gruppenanträge und Benachrichtigungen (API + PostgreSQL)', () => {
  let app: FastifyInstance;
  let pool: pg.Pool;
  let sign: (u: U) => Promise<string>;
  let accessItem: string;
  let noGroupItem: string;
  let ticketId = '';

  const call = async (u: U, method: 'GET' | 'POST' | 'PUT', url: string, body?: unknown) => {
    const res = await app.inject({
      method, url, payload: body as object | undefined,
      headers: { authorization: `Bearer ${await sign(u)}`, origin: ORIGIN },
    });
    return { status: res.statusCode, body: res.json() as Record<string, any> };
  };
  const notes = async (u: U) => (await call(u, 'GET', '/api/notifications')).body as { items: { kind: string; ticket_id: string }[]; unread: number };
  const detail = async (u: U) => (await call(u, 'GET', `/api/tickets/${ticketId}`)).body;

  const formData = {
    personnelNo: '61000100', requesterEmail: anna.email, department: 'Vertrieb',
    needFile: true, drive: 'S:\\Vertrieb', fileRight: 'read',
  };

  beforeAll(async () => {
    const { publicKey, privateKey } = await generateKeyPair('RS256');
    const jwk: JWK = { ...(await exportJWK(publicKey)), kid: 'k1', alg: 'RS256' };
    sign = (u: U) => new SignJWT({
      azp: AZP, preferred_username: u.name, name: u.name, email: u.email, email_verified: false,
      realm_access: { roles: u.roles },
    }).setProtectedHeader({ alg: 'RS256', kid: 'k1' }).setSubject(u.sub).setIssuer(ISS).setAudience(AUD)
      .setIssuedAt().setExpirationTime('5m').sign(privateKey);

    pool = new pg.Pool({ max: 4 });
    app = await buildApp({
      pool, publicOrigin: ORIGIN, logLevel: 'warn', rateLimitMax: 10_000,
      auth: { issuer: ISS, audience: AUD, allowedAzp: AZP, jwks: createLocalJWKSet({ keys: [jwk] }), allowedEmailDomains: ['firma.de'] },
    });
    await app.ready();

    accessItem = (await pool.query<{ id: string }>(
      `SELECT id FROM catalog_items WHERE name = 'Berechtigungen Mail & Fileservice' AND active AND allow_group AND requires_approval`)).rows[0]!.id;
    noGroupItem = (await pool.query<{ id: string }>(
      `INSERT INTO catalog_items (category_id, name, form_schema, allow_group) VALUES ('general', 'Test ohne Gruppe ${run}', '{"fields":[]}', FALSE) RETURNING id`)).rows[0]!.id;
    // Profile anlegen (erste Anmeldung)
    for (const u of [anna, ben, mia, dave, udo]) expect((await call(u, 'GET', '/api/me')).status).toBe(200);
  });

  afterAll(async () => {
    await app?.close();
    await pool?.end();
  });

  it('lehnt Gruppen bei Einträgen ohne Gruppenantrag und fremde Domains ab', async () => {
    const r1 = await call(anna, 'POST', '/api/tickets', {
      catalogItemId: noGroupItem, title: 'Test', formData: {},
      beneficiaries: { mode: 'persons', persons: [{ name: 'Ben', email: ben.email }] },
    });
    expect([r1.status, r1.body['error']]).toEqual([422, 'group_not_allowed']);
    const r2 = await call(anna, 'POST', '/api/tickets', {
      catalogItemId: accessItem, title: 'S: für alle', formData, approverEmail: mia.email,
      beneficiaries: { mode: 'persons', persons: [{ name: 'Extern', email: 'x@gmail.com' }] },
    });
    expect([r2.status, r2.body['error']]).toEqual([422, 'beneficiary_domain']);
  });

  it('legt einen Gruppenantrag an und benachrichtigt Freigabeperson und Begünstigte', async () => {
    const r = await call(anna, 'POST', '/api/tickets', {
      catalogItemId: accessItem, title: 'Lesezugriff S:\\Vertrieb für das Team', formData, approverEmail: mia.email,
      beneficiaries: { mode: 'persons', persons: [{ name: 'Ben B', email: ben.email }, { name: 'Carla C', personnelNo: '91000001' }] },
    });
    expect(r.status).toBe(201);
    ticketId = r.body['id'];

    const m = await notes(mia);
    expect(m.items.map((n) => n.kind)).toEqual(['approval_requested']);
    expect((await notes(ben)).items.map((n) => n.kind)).toEqual(['beneficiary_requested']);
    expect((await notes(anna)).unread).toBe(0);

    const ap = await call(mia, 'GET', '/api/approvals');
    const pending = (ap.body['pending'] as { id: string; beneficiaries: unknown[] }[]).find((p) => p.id === ticketId);
    expect(pending?.beneficiaries).toHaveLength(2);

    const list = await call(anna, 'GET', '/api/tickets?state=open');
    expect((list.body['items'] as { id: string }[]).map((t) => t.id)).toContain(ticketId);
  });

  it('zeigt Begünstigten eine reduzierte Sicht und Fremden nichts', async () => {
    const forMe = await call(ben, 'GET', '/api/tickets?scope=for_me');
    expect((forMe.body['items'] as { id: string; beneficiary_count: number }[]).map((t) => [t.id, t.beneficiary_count])).toEqual([[ticketId, 2]]);
    const d = await detail(ben);
    expect(d['viewer']).toBe('beneficiary');
    expect(d['beneficiaries']).toHaveLength(1);
    expect(d['ticket']['form_data']).toEqual({});
    expect(d['comments']).toEqual([]);
    expect((await call(dave, 'GET', `/api/tickets/${ticketId}`)).status).toBe(404);
    // Begünstigte dürfen nicht kommentieren
    expect((await call(ben, 'POST', `/api/tickets/${ticketId}/comments`, { body: 'Hallo' })).status).toBe(404);
  });

  it('Freigabe, Übernahme und Abhaken je Person mit passenden Benachrichtigungen', async () => {
    const early = await call(udo, 'POST', `/api/support/tickets/${ticketId}/beneficiaries`, { all: true, done: true });
    expect([early.status, early.body['error']]).toEqual([422, 'approval_pending']);

    expect((await call(mia, 'POST', `/api/approvals/${ticketId}/decision`, { decision: 'approve', comment: '' })).status).toBe(200);
    expect((await notes(anna)).items.map((n) => n.kind)).toEqual(['approval_approved']);

    const v = (await detail(udo))['ticket']['version'];
    expect((await call(udo, 'POST', `/api/support/tickets/${ticketId}/assign`, { assigneeSub: udo.sub, version: v })).status).toBe(200);
    expect((await notes(anna)).items[0]!.kind).toBe('taken');

    const rows = (await detail(udo))['beneficiaries'] as { id: string; email: string | null }[];
    expect(rows).toHaveLength(2);
    const benRow = rows.find((b) => b.email === ben.email)!;
    const one = await call(udo, 'POST', `/api/support/tickets/${ticketId}/beneficiaries`, { ids: [benRow.id], done: true });
    expect(one.body).toEqual({ changed: 1, done: 1, total: 2 });
    expect((await notes(ben)).items.map((n) => n.kind)).toContain('beneficiary_done');
    expect((await notes(anna)).items.map((n) => n.kind)).not.toContain('beneficiary_complete');

    const all = await call(udo, 'POST', `/api/support/tickets/${ticketId}/beneficiaries`, { all: true, done: true });
    expect(all.body).toEqual({ changed: 1, done: 2, total: 2 });
    expect((await notes(anna)).items[0]!.kind).toBe('beneficiary_complete');
    // Nutzende dürfen nicht abhaken
    expect((await call(anna, 'POST', `/api/support/tickets/${ticketId}/beneficiaries`, { all: true, done: false })).status).toBe(403);
  });

  it('markiert Benachrichtigungen als gelesen – nur die eigenen', async () => {
    const before = await notes(anna);
    expect(before.unread).toBeGreaterThan(0);
    expect((await call(dave, 'POST', '/api/notifications/read', { ticketId })).body['updated']).toBe(0);
    expect((await call(anna, 'POST', '/api/notifications/read', { ticketId })).body['updated']).toBe(before.unread);
    expect((await notes(anna)).unread).toBe(0);
    expect((await call(anna, 'POST', '/api/notifications/read', { all: true, ticketId })).status).toBe(400);
  });

  it('legt einen Abteilungsantrag an', async () => {
    const r = await call(anna, 'POST', '/api/tickets', {
      catalogItemId: accessItem, title: 'Ganze Abteilung', formData, approverEmail: mia.email,
      beneficiaries: { mode: 'department', department: { name: 'Vertrieb Nord', memberCount: 25, includeFuture: true } },
    });
    expect(r.status).toBe(201);
    const list = await call(anna, 'GET', '/api/tickets?state=open');
    const t = (list.body['items'] as { id: string; beneficiary_mode: string; beneficiary_count: number }[]).find((x) => x.id === r.body['id']);
    expect([t?.beneficiary_mode, t?.beneficiary_count]).toEqual(['department', 1]);
  });

  it('liefert Prognosen: Dauer, Fristrisiko und Aufkommen', async () => {
    const ids: string[] = [];
    for (let i = 0; i < 9; i++) {
      const r = await call(anna, 'POST', '/api/tickets', { catalogItemId: noGroupItem, title: `Prognose ${i}`, formData: {} });
      expect(r.status).toBe(201);
      ids.push(r.body['id']);
    }
    // 8 davon als erledigt nach 1 … 8 Stunden markieren
    for (let i = 0; i < 8; i++) {
      await pool.query(`UPDATE tickets SET created_at = now() - interval '2 days', resolved_at = now() - interval '2 days' + make_interval(hours => $2) WHERE id = $1`, [ids[i], i + 1]);
    }
    const d = await call(anna, 'GET', `/api/catalog/items/${noGroupItem}/duration`);
    expect(d.status).toBe(200);
    expect([d.body['n'], d.body['basis'], (d.body['profile'] as number[]).length]).toEqual([8, 'item', 21]);
    expect((d.body['profile'] as number[])[20]).toBe(8);

    expect((await call(anna, 'GET', '/api/forecast')).status).toBe(403);
    expect((await call(anna, 'GET', '/api/support/sla-risk')).status).toBe(403);
    const risk = await call(udo, 'GET', '/api/support/sla-risk');
    expect(risk.status).toBe(200);
    const mine = risk.body['items'][ids[8]!] as { risk: number; basis: string; n: number } | undefined;
    // Reaktionsphase: die Testtickets haben keine erste Antwort -> nächstgrößere Vergleichsgruppe
    if (mine) expect(mine.n).toBeGreaterThanOrEqual(8);

    const f = await call(udo, 'GET', '/api/forecast');
    expect(f.status).toBe(200);
    expect(f.body['history']).toHaveLength(28);
    expect((f.body['heatmap'] as { cells: number[][] }).cells).toHaveLength(7);
    expect(Array.isArray(f.body['atRisk'])).toBe(true);
  });

  it('sperrt das Portal für Mitarbeitende und gibt es wieder frei', async () => {
    const admin: U = mk('ada', ['admin']);
    expect((await call(udo, 'PUT', '/api/admin/access-lock', { enabled: true })).status).toBe(403);
    const on = await call(admin, 'PUT', '/api/admin/access-lock', { enabled: true, message: 'Wartung bis 18 Uhr' });
    expect([on.status, on.body['enabled'], on.body['byName']]).toEqual([200, true, 'ada']);
    const blocked = await call(anna, 'GET', '/api/me');
    expect([blocked.status, blocked.body['error'], blocked.body['message']]).toEqual([423, 'portal_locked', 'Wartung bis 18 Uhr']);
    expect((await call(udo, 'GET', '/api/support/tickets')).status).toBe(200);
    expect((await call(udo, 'GET', '/api/support/access-lock')).body['enabled']).toBe(true);
    const off = await call(admin, 'PUT', '/api/admin/access-lock', { enabled: false });
    expect([off.status, off.body['enabled']]).toEqual([200, false]);
    expect((await call(anna, 'GET', '/api/me')).status).toBe(200);
    const audit = await pool.query<{ action: string }>(
      `SELECT action FROM audit_log WHERE action LIKE 'admin.access_lock.%' AND actor_name = 'ada' ORDER BY id`);
    expect(audit.rows.map((r) => r.action).slice(-2)).toEqual(['admin.access_lock.enable', 'admin.access_lock.disable']);
  });

  it('Assistent: Anleitungen, Anträge und Ticketstatus', async () => {
    const a = await call(anna, 'GET', '/api/assistant?q=' + encodeURIComponent('Mein Drucker druckt nicht mehr'));
    expect(a.status).toBe(200);
    expect(a.body['articles'][0]?.title).toBe('Drucker druckt nicht');
    const b = await call(anna, 'GET', '/api/assistant?q=' + encodeURIComponent('Ich brauche eine neue Maus'));
    expect((b.body['items'] as { name: string }[]).map((i) => i.name)).toContain('Hardware beantragen');
    const num = (await detail(anna))['ticket']['number'] as string;
    const own = await call(anna, 'GET', '/api/assistant?q=' + encodeURIComponent(`Was ist mit ${num}?`));
    expect(own.body['ticket']?.number).toBe(num);
    const other = await call(dave, 'GET', '/api/assistant?q=' + encodeURIComponent(num));
    expect([other.body['ticket'], other.body['ticketNotFound']]).toEqual([null, true]);
    expect((await call(anna, 'GET', '/api/assistant/articles')).body['items'].length).toBeGreaterThanOrEqual(9);
    // Statusfrage: Stand der eigenen Tickets, keine Antragsvorschläge
    const st = await call(anna, 'GET', '/api/assistant?q=' + encodeURIComponent('Status meiner Anfragen'));
    expect([st.body['statusIntent'], st.body['items'], st.body['articles']]).toEqual([true, [], []]);
    const first = (st.body['mine'] as Record<string, unknown>[])[0]!;
    expect(Object.keys(first)).toEqual(expect.arrayContaining(['status', 'status_label', 'assignee_name', 'due_at', 'lastMessage', 'eta', 'approver']));
  });

  it('erkennt ähnliche Tickets und führt Duplikate zusammen', async () => {
    const first = await call(anna, 'POST', '/api/tickets', { catalogItemId: noGroupItem, title: 'Drucker im 2. OG druckt nicht', formData: {} });
    const dup = await call(ben, 'POST', '/api/tickets', { catalogItemId: noGroupItem, title: 'Drucker 2.OG kein Ausdruck möglich', formData: {} });
    expect([first.status, dup.status]).toEqual([201, 201]);
    const own = await call(anna, 'GET', `/api/tickets/similar?itemId=${noGroupItem}&text=${encodeURIComponent('Drucker druckt nicht')}`);
    expect((own.body['items'] as { id: string }[]).map((i) => i.id)).toContain(first.body['id']);

    expect((await call(anna, 'GET', `/api/support/tickets/${dup.body['id']}/similar`)).status).toBe(403);
    const sim = await call(udo, 'GET', `/api/support/tickets/${dup.body['id']}/similar`);
    expect((sim.body['items'] as { id: string }[]).map((i) => i.id)).toContain(first.body['id']);

    const d = (await call(ben, 'GET', `/api/tickets/${dup.body['id']}`)).body['ticket'];
    const m = await call(udo, 'POST', `/api/support/tickets/${dup.body['id']}/merge`, { targetId: first.body['id'], version: d['version'] });
    expect([m.status, m.body['into']]).toEqual([200, (await call(anna, 'GET', `/api/tickets/${first.body['id']}`)).body['ticket']['number']]);
    const after = (await call(ben, 'GET', `/api/tickets/${dup.body['id']}`)).body;
    expect([after['ticket']['status'], after['ticket']['merged_into']]).toEqual(['closed', first.body['id']]);
    expect((after['comments'] as { body: string }[]).some((c) => c.body.includes('bereits unter'))).toBe(true);
    // interne Notiz nur für den Support sichtbar
    const tgtSupport = (await call(udo, 'GET', `/api/tickets/${first.body['id']}`)).body['comments'] as { body: string; internal: boolean }[];
    expect(tgtSupport.some((c) => c.internal && c.body.startsWith('Duplikat'))).toBe(true);
    const tgtUser = (await call(anna, 'GET', `/api/tickets/${first.body['id']}`)).body['comments'] as { internal: boolean }[];
    expect(tgtUser.some((c) => c.internal)).toBe(false);
    const again = await call(udo, 'POST', `/api/support/tickets/${dup.body['id']}/merge`, { targetId: first.body['id'], version: after['ticket']['version'] });
    expect([again.status, again.body['error']]).toEqual([422, 'ticket_final']);
  });

  it('löscht Kategorien und Katalogeinträge nur ohne Tickets', async () => {
    const admin: U = mk('ada', ['admin']);
    const used = await call(admin, 'POST', `/api/admin/catalog-items/${noGroupItem}/delete`);
    expect([used.status, used.body['error']]).toEqual([409, 'item_in_use']);
    expect((await call(udo, 'POST', `/api/admin/catalog-items/${noGroupItem}/delete`)).status).toBe(403);

    const cat = `tst-${run}`;
    expect((await call(admin, 'PUT', `/api/admin/categories/${cat}`, { id: cat, name: `Test ${run}`, description: '', icon: 'help', sortOrder: 99, active: true })).status).toBe(200);
    const item = await call(admin, 'POST', '/api/admin/catalog-items', { categoryId: cat, name: `Löschbar ${run}`, formSchema: { fields: [] } });
    expect(item.status).toBe(201);
    const usage = await call(admin, 'GET', `/api/admin/categories/${cat}/usage`);
    expect(usage.body).toEqual({ tickets: 0, items: 1, solutions: 0, protected: false });
    const delCat = await call(admin, 'POST', `/api/admin/categories/${cat}/delete`);
    expect([delCat.status, delCat.body['deletedItems']]).toEqual([200, 1]);
    expect((await pool.query('SELECT 1 FROM catalog_items WHERE id = $1', [item.body['id']])).rowCount).toBe(0);
    expect((await call(admin, 'POST', '/api/admin/categories/general/delete')).body['error']).toBe('category_protected');

    const single = await call(admin, 'POST', '/api/admin/catalog-items', { categoryId: 'general', name: `Einzeln ${run}`, formSchema: { fields: [] } });
    expect((await call(admin, 'POST', `/api/admin/catalog-items/${single.body['id']}/delete`)).status).toBe(200);
  });

  it('bildet den Tickettitel ohne Kurzbeschreibung automatisch', async () => {
    const r = await call(anna, 'POST', '/api/tickets', { catalogItemId: noGroupItem, formData: {}, description: 'Monitor flackert\nseit gestern' });
    expect(r.status).toBe(201);
    expect((await call(anna, 'GET', `/api/tickets/${r.body['id']}`)).body['ticket']['title']).toBe(`Test ohne Gruppe ${run}: Monitor flackert`);
    const bare = await call(anna, 'POST', '/api/tickets', { catalogItemId: noGroupItem, formData: {} });
    expect((await call(anna, 'GET', `/api/tickets/${bare.body['id']}`)).body['ticket']['title']).toBe(`Test ohne Gruppe ${run}`);
  });
});
