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
import { runFrequentJobs } from '../src/scheduler.js';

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

  let callNo = 1;
  const call = async (u: U, method: 'GET' | 'POST' | 'PUT', url: string, body?: unknown) => {
    const res = await app.inject({
      method, url, payload: body as object | undefined,
      // eigene Absenderadresse je Aufruf: die Ratenbegrenzung (je IP) ist hier nicht Gegenstand des Tests
      headers: { authorization: `Bearer ${await sign(u)}`, origin: ORIGIN, 'x-forwarded-for': `10.${(callNo >> 16) & 255}.${(callNo >> 8) & 255}.${callNo++ & 255}` },
    });
    const json = (res.headers['content-type'] ?? '').toString().includes('json');
    return { status: res.statusCode, body: (json ? res.json() : {}) as Record<string, any>, text: res.body, headers: res.headers };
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
      securityAudit: {
        publicOrigin: ORIGIN, proxyAddr: '127.0.0.1:9', hostReportFile: '/nonexistent/report.json', allowedEmailDomains: ['firma.de'],
        lockDays: 90, deleteDays: 180, rateLimitMax: 10_000, retentionTicketDays: 365, retentionAuditDays: 730,
      },
      docsDir: new URL('../../docs', import.meta.url).pathname,
    });
    await app.ready();

    accessItem = (await pool.query<{ id: string }>(
      `SELECT id FROM catalog_items WHERE name = 'Berechtigungen Mail & Fileservice' AND active AND allow_group AND requires_approval`)).rows[0]!.id;
    noGroupItem = (await pool.query<{ id: string }>(
      `INSERT INTO catalog_items (category_id, name, form_schema, allow_group) VALUES ('general', 'Test ohne Gruppe ${run}', '{"fields":[]}', FALSE) RETURNING id`)).rows[0]!.id;
    // Profile anlegen (erste Anmeldung)
    for (const u of [anna, ben, mia, dave, udo]) expect((await call(u, 'GET', '/api/me')).status).toBe(200);
    // mia und dave sind freigeschaltete Abteilungsleitungen (Freischaltung durch UHD)
    await pool.query(
      `INSERT INTO approver_verifications (sub, state, department, decided_by_sub, decided_at)
       VALUES ($1, 'approved', 'Vertrieb', $3, now()), ($2, 'approved', 'Vertrieb', $3, now())`, [mia.sub, dave.sub, udo.sub]);
    await pool.query(`DELETE FROM notifications WHERE kind = 'approver_approved'`); // Vorbereitung, keine Testmeldung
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

  it('Symbol je Katalogeintrag: eigenes im Katalog und in der Ticketliste, leer gilt das der Kategorie', async () => {
    const admin: U = mk('ina', ['admin']);
    const body = { categoryId: 'general', name: `Symbol ${run}`, formSchema: { fields: [] }, active: true };
    for (const icon of ['<svg>', 'Truck', 'a b']) expect((await call(admin, 'POST', '/api/admin/catalog-items', { ...body, icon })).status).toBe(400);
    const id = (await call(admin, 'POST', '/api/admin/catalog-items', { ...body, icon: 'printer2' })).body['id'] as string;
    const ticket = (await call(anna, 'POST', '/api/tickets', { catalogItemId: id, formData: {}, description: 'Symbol' })).body['id'];
    const icons = async () => {
      const cats = (await call(anna, 'GET', '/api/catalog')).body['categories'] as { items: { id: string; icon: string }[] }[];
      const list = (await call(anna, 'GET', '/api/tickets?pageSize=100')).body['items'] as { id: string; icon: string }[];
      return [cats.flatMap((c) => c.items).find((i) => i.id === id)?.icon, list.find((t) => t.id === ticket)?.icon];
    };
    expect(await icons()).toEqual(['printer2', 'printer2']);
    expect((await call(admin, 'PUT', `/api/admin/catalog-items/${id}`, { ...body, icon: '' })).status).toBe(200);
    expect(await icons()).toEqual(['', 'help']);
    // Ausgelieferter Katalog: kein Symbol doppelt
    const { rows } = await pool.query<{ icon: string }>(
      `SELECT coalesce(nullif(ci.icon, ''), c.icon) AS icon FROM catalog_items ci JOIN categories c ON c.id = ci.category_id
        WHERE ci.active AND c.id = ANY($1)`, [['accounts', 'hardware', 'workplace', 'software', 'telephony', 'access', 'vm', 'certificates']]);
    expect(rows.length).toBeGreaterThan(8);
    expect(new Set(rows.map((r) => r.icon)).size).toBe(rows.length);
  });

  it('bildet den Tickettitel ohne Kurzbeschreibung automatisch', async () => {
    const r = await call(anna, 'POST', '/api/tickets', { catalogItemId: noGroupItem, formData: {}, description: 'Monitor flackert\nseit gestern' });
    expect(r.status).toBe(201);
    expect((await call(anna, 'GET', `/api/tickets/${r.body['id']}`)).body['ticket']['title']).toBe(`Test ohne Gruppe ${run}: Monitor flackert`);
    const bare = await call(anna, 'POST', '/api/tickets', { catalogItemId: noGroupItem, formData: {} });
    expect((await call(anna, 'GET', `/api/tickets/${bare.body['id']}`)).body['ticket']['title']).toBe(`Test ohne Gruppe ${run}`);
  });

  it('Zufriedenheit: einmal je Ticket, nur Antragsteller/in, erst nach Lösung', async () => {
    const r = await call(anna, 'POST', '/api/tickets', { catalogItemId: noGroupItem, formData: {}, description: 'Bewertung' });
    const id = r.body['id'] as string;
    expect((await call(anna, 'POST', `/api/tickets/${id}/feedback`, { rating: 5 })).status).toBe(422);
    await pool.query(`UPDATE tickets SET status = 'closed', resolved_at = now(), closed_at = now() WHERE id = $1`, [id]);
    expect((await call(anna, 'GET', `/api/tickets/${id}/feedback`)).body['canRate']).toBe(true);
    expect((await call(ben, 'POST', `/api/tickets/${id}/feedback`, { rating: 1 })).status).toBe(404);
    expect((await call(anna, 'POST', `/api/tickets/${id}/feedback`, { rating: 4, comment: 'Schnell erledigt' })).status).toBe(201);
    expect((await call(anna, 'POST', `/api/tickets/${id}/feedback`, { rating: 1 })).status).toBe(409);
    const fb = await call(udo, 'GET', `/api/tickets/${id}/feedback`);
    expect([fb.body['feedback']['rating'], fb.body['canRate']]).toEqual([4, false]);
  });

  it('Freigabe in Vertretung, Erinnerung und Hinweis an den UHD', async () => {
    expect((await call(mia, 'PUT', '/api/approvals/delegation', { delegateEmail: mia.email })).body['error']).toBe('delegate_self');
    expect((await call(mia, 'PUT', '/api/approvals/delegation', { delegateEmail: dave.email })).status).toBe(200);
    expect((await call(dave, 'GET', '/api/approvals/delegation')).body['forOthers'][0]['approver_email']).toBe(mia.email);
    const r = await call(anna, 'POST', '/api/tickets', { catalogItemId: accessItem, formData, approverEmail: mia.email });
    expect(r.status).toBe(201);
    const id = r.body['id'] as string;
    // Vertretung sieht und entscheidet die Freigabe
    const list = await call(dave, 'GET', '/api/approvals');
    const p = (list.body['pending'] as { id: string; on_behalf_of: string | null }[]).find((x) => x.id === id);
    expect(p?.on_behalf_of).toBe(mia.email);
    expect((await notes(dave)).items.some((n) => n.ticket_id === id && n.kind === 'approval_requested')).toBe(true);

    // Erinnerung/Eskalation (Freigabe künstlich älter machen)
    await pool.query(`UPDATE ticket_approvals SET created_at = now() - interval '6 days' WHERE ticket_id = $1`, [id]);
    const job = await runFrequentJobs(pool, { remindHours: 48, escalateHours: 120 });
    expect(job.reminded).toBeGreaterThanOrEqual(1);
    expect(job.escalated).toBeGreaterThanOrEqual(1);
    expect((await notes(mia)).items.some((n) => n.ticket_id === id && (n.kind as string) === 'approval_reminder')).toBe(true);
    expect((await notes(udo)).items.some((n) => n.ticket_id === id && (n.kind as string) === 'approval_overdue')).toBe(true);
    const again = await runFrequentJobs(pool, { remindHours: 48, escalateHours: 120 });
    expect(again.reminded + again.escalated).toBe(0);

    const d = await call(dave, 'POST', `/api/approvals/${id}/decision`, { decision: 'approve' });
    expect(d.status).toBe(200);
    const comments = (await call(anna, 'GET', `/api/tickets/${id}`)).body['comments'] as { body: string }[];
    expect(comments.some((c) => c.body.includes(`in Vertretung für ${mia.email}`))).toBe(true);
    expect((await call(mia, 'POST', '/api/approvals/delegation/delete')).status).toBe(200);
  });

  it('Warnung vor Fristablauf: einmal je Frist, an die zuständige Person, sonst an den UHD', async () => {
    const create = async (d: string) => (await call(dave, 'POST', '/api/tickets', { catalogItemId: noGroupItem, formData: {}, description: d })).body['id'] as string;
    const [a, b, c, d, e] = [await create('Frist A'), await create('Frist B'), await create('Frist C'), await create('Frist D'), await create('Frist E')];
    const run = () => runFrequentJobs(pool, { remindHours: 0, escalateHours: 0, slaWarnPercent: 80 });
    const warned = async (id: string, who = udo) => (await notes(who)).items.filter((n) => n.ticket_id === id && (n.kind as string) === 'sla_warning');
    // Alter und Restzeit in Minuten
    const due = (id: string, age: number, left: number, extra = '') => pool.query(
      `UPDATE tickets SET created_at = now() - make_interval(mins => $2), response_due_at = now() + make_interval(mins => $3)${extra} WHERE id = $1`, [id, age, left]);
    await due(a, 90, 10);                                                         // 90 % verbraucht, nicht zugewiesen
    await due(b, 50, 50);                                                         // erst 50 %
    await due(c, 90, 10, `, snoozed_until = now() + interval '1 day'`);           // zurückgestellt
    await due(d, 90, -10);                                                        // gerade abgelaufen
    await due(e, 600, -300);                                                      // längst überfällig
    await run();
    expect((await Promise.all([a, b, c, d, e].map((id) => warned(id)))).map((x) => x.length)).toEqual([1, 0, 0, 1, 0]);
    expect(((await warned(a))[0] as unknown as { message: string }).message).toMatch(/^Reaktionsfrist endet bald: .* Uhr$/);
    expect(((await warned(d))[0] as unknown as { message: string }).message).toMatch(/^Reaktionsfrist ist abgelaufen/);
    expect(await warned(a, dave)).toHaveLength(0);
    await run();
    expect(await warned(a)).toHaveLength(1);
    // Nach der ersten Antwort zählt die Lösungsfrist, sie meldet sich noch einmal
    await pool.query(`UPDATE tickets SET first_response_at = now(), due_at = now() + interval '5 minutes' WHERE id = $1`, [a]);
    await run();
    expect((await warned(a)).map((n) => (n as unknown as { message: string }).message).some((m) => m.startsWith('Lösungsfrist'))).toBe(true);
    // ausgeschaltet
    await due(b, 90, 10);
    expect((await runFrequentJobs(pool, { remindHours: 0, escalateHours: 0, slaWarnPercent: 0 })).slaWarned).toBe(0);
  });

  it('Support-Suche findet Angaben und Nachrichten und nennt die Fundstelle', async () => {
    const id = (await call(dave, 'POST', '/api/tickets', { catalogItemId: noGroupItem, formData: {}, description: 'Quietscheentchen im 100%-Modus' })).body['id'] as string;
    await call(udo, 'POST', `/api/tickets/${id}/comments`, { body: 'Seriennummer ZX81-4711', internal: true });
    const find = async (q: string) => ((await call(udo, 'GET', `/api/support/tickets?view=all&q=${encodeURIComponent(q)}`)).body['items'] as { id: string; found_in: string | null }[]).find((x) => x.id === id);
    expect((await find('zx81-4711'))?.found_in).toBe('message');
    expect(await find('100%-Modus')).toBeDefined();
    expect(await find('100x-Modus')).toBeUndefined();
    await pool.query(`UPDATE tickets SET title = 'Anderer Titel', form_data = '{"raum":"Gebäude 7"}' WHERE id = $1`, [id]);
    expect((await find('quietscheentchen'))?.found_in).toBe('text');
    expect((await find('gebäude 7'))?.found_in).toBe('text');
    expect((await find('Anderer'))?.found_in).toBeNull();
    // Mitarbeitende durchsuchen interne Notizen nicht
    const own = (await call(dave, 'GET', '/api/tickets?q=ZX81')).body['items'] as { id: string }[];
    expect(own.some((x) => x.id === id)).toBe(false);
  });

  it('Wiedervorlage, Sammelaktionen und Platzhalter', async () => {
    const a = (await call(dave, 'POST', '/api/tickets', { catalogItemId: noGroupItem, formData: {}, description: 'Wiedervorlage A' })).body['id'] as string;
    const b = (await call(dave, 'POST', '/api/tickets', { catalogItemId: noGroupItem, formData: {}, description: 'Wiedervorlage B' })).body['id'] as string;
    const bulk = await call(udo, 'POST', '/api/support/tickets/bulk', { ids: [a, b], action: 'assign', assigneeSub: udo.sub });
    expect([bulk.status, bulk.body['ok'], bulk.body['failed']], JSON.stringify(bulk.body)).toEqual([200, 2, 0]);
    expect((await call(dave, 'POST', '/api/support/tickets/bulk', { ids: [a], action: 'priority', priority: 'high' })).status).toBe(403);

    const v = (await call(udo, 'GET', `/api/tickets/${a}`)).body['ticket']['version'];
    const until = new Date(Date.now() + 86_400_000).toISOString();
    expect((await call(udo, 'POST', `/api/support/tickets/${a}/snooze`, { until, note: 'Gerät kommt', version: v })).status).toBe(200);
    const ids = async (qs: string) => ((await call(udo, 'GET', `/api/support/tickets?pageSize=100&q=Wiedervorlage${qs}`)).body['items'] as { id: string }[]).map((x) => x.id);
    expect(await ids('')).not.toContain(a);
    expect(await ids('&snoozed=only')).toContain(a);
    // Antwort der anfragenden Person holt das Ticket zurück
    await call(dave, 'POST', `/api/tickets/${a}/comments`, { body: 'Noch eine Info' });
    expect(await ids('')).toContain(a);
    // fällige Wiedervorlage über den Job
    await pool.query(`UPDATE tickets SET snoozed_until = now() - interval '1 minute', snooze_note = 'Test' WHERE id = $1`, [b]);
    expect((await runFrequentJobs(pool, { remindHours: 0, escalateHours: 0 })).woken).toBeGreaterThanOrEqual(1);
    expect((await notes(udo)).items.some((n) => n.ticket_id === b && (n.kind as string) === 'snooze_due')).toBe(true);

    // Standardlösung mit Platzhaltern als Sammelaktion
    const admin: U = mk('ada', ['admin']);
    const sol = await call(admin, 'POST', '/api/admin/solutions', { categoryId: null, title: `Platzhalter ${run}`, body: 'Hallo {Name}, {Ticketnummer} ist erledigt. {Bearbeiter}' });
    const res = await call(udo, 'POST', '/api/support/tickets/bulk', { ids: [a, b], action: 'solution', solutionId: sol.body['id'] });
    expect(res.body['ok']).toBe(2);
    const det = (await call(dave, 'GET', `/api/tickets/${a}`)).body;
    expect((det['comments'] as { body: string }[]).some((c) => c.body === `Hallo dave, ${det['ticket']['number']} ist erledigt. udo`)).toBe(true);

    const tpl = await call(udo, 'GET', '/api/support/reply-templates');
    expect((tpl.body['items'] as unknown[]).length).toBeGreaterThanOrEqual(4);
  });

  it('Wartungsfenster sperrt und gibt automatisch frei', async () => {
    const admin: U = mk('ada', ['admin']);
    const start = new Date(Date.now() + 2 * 86_400_000), end = new Date(start.getTime() + 3600_000);
    const w = await call(admin, 'POST', '/api/admin/maintenance', { startsAt: start.toISOString(), endsAt: end.toISOString(), message: 'Update der Server', announceDays: 3 });
    expect(w.status).toBe(201);
    expect((await call(anna, 'GET', '/api/announcement')).body['maintenance']?.id).toBe(w.body['id']);
    // Beginn simulieren
    await pool.query(`UPDATE maintenance_windows SET starts_at = now() - interval '1 minute', ends_at = now() + interval '1 hour' WHERE id = $1`, [w.body['id']]);
    expect((await runFrequentJobs(pool, { remindHours: 0, escalateHours: 0 })).maintenanceStarted).toBe(1);
    const blocked = await call(anna, 'GET', '/api/me');
    expect([blocked.status, String(blocked.body['message']).startsWith('Update der Server')]).toEqual([423, true]);
    // Ende simulieren
    await pool.query(`UPDATE maintenance_windows SET ends_at = now() - interval '1 second' WHERE id = $1`, [w.body['id']]);
    expect((await runFrequentJobs(pool, { remindHours: 0, escalateHours: 0 })).maintenanceEnded).toBe(1);
    expect((await call(anna, 'GET', '/api/me')).status).toBe(200);
  });

  it('exportiert die Statistik anonymisiert als XML', async () => {
    expect((await call(anna, 'GET', '/api/stats/export.xml?days=30')).status).toBe(403);
    const r = await call(udo, 'GET', '/api/stats/export.xml?days=30');
    expect(r.status).toBe(200);
    expect(String(r.headers['content-type'])).toContain('application/xml');
    expect(String(r.headers['content-disposition'])).toMatch(/attachment; filename="servicerequest-statistik-30d-/);
    expect(r.text).toContain('<servicerequestExport');
    expect(r.text).toMatch(/<ticket seq="1" /);
    // keine Personen, Adressen oder Freitexte
    for (const secret of [anna.email, mia.email, 'Drucker im 2. OG', 'Schnell erledigt', 'Monitor flackert', anna.sub, udo.sub]) {
      expect(r.text).not.toContain(secret);
    }
    const audit = await pool.query(`SELECT 1 FROM audit_log WHERE action = 'stats.export' ORDER BY id DESC LIMIT 1`);
    expect(audit.rowCount).toBe(1);
  });

  it('Statuswechsel und Übernahme gelten als erste Reaktion', async () => {
    const t1 = (await call(ben, 'POST', '/api/tickets', { catalogItemId: noGroupItem, formData: {}, description: 'Reaktion 1' })).body['id'] as string;
    const v1 = (await call(udo, 'GET', `/api/tickets/${t1}`)).body['ticket']['version'];
    expect((await call(udo, 'POST', `/api/tickets/${t1}/transition`, { to: 'in_progress', version: v1 })).status).toBe(200);
    const t2 = (await call(ben, 'POST', '/api/tickets', { catalogItemId: noGroupItem, formData: {}, description: 'Reaktion 2' })).body['id'] as string;
    const v2 = (await call(udo, 'GET', `/api/tickets/${t2}`)).body['ticket']['version'];
    expect((await call(udo, 'POST', `/api/support/tickets/${t2}/assign`, { assigneeSub: udo.sub, version: v2 })).status).toBe(200);
    const { rows } = await pool.query<{ id: string; first_response_at: Date | null }>('SELECT id, first_response_at FROM tickets WHERE id = ANY($1)', [[t1, t2]]);
    expect(rows.every((r) => r.first_response_at !== null)).toBe(true);
    // eigene Statusänderung der anfragenden Person (Zurückziehen) zählt nicht
    const t3 = (await call(ben, 'POST', '/api/tickets', { catalogItemId: noGroupItem, formData: {}, description: 'Reaktion 3' })).body['id'] as string;
    const v3 = (await call(ben, 'GET', `/api/tickets/${t3}`)).body['ticket']['version'];
    await call(ben, 'POST', `/api/tickets/${t3}/transition`, { to: 'withdrawn', version: v3 });
    expect((await pool.query('SELECT first_response_at FROM tickets WHERE id = $1', [t3])).rows[0].first_response_at).toBeNull();
  });

  it('Go-live-Checkliste: Prüfungen und Punkte zum Abhaken', async () => {
    const admin: U = mk('ada', ['admin']);
    expect((await call(udo, 'GET', '/api/admin/golive')).status).toBe(403);
    const g = await call(admin, 'GET', '/api/admin/golive');
    expect(g.status, JSON.stringify(g.body)).toBe(200);
    const ids = (g.body['checks'] as { id: string }[]).map((c) => c.id);
    expect(ids).toEqual(expect.arrayContaining(['reset', 'articles', 'templates', 'hours', 'audit', 'lock']));
    expect((g.body['checks'] as { id: string; status: string }[]).find((c) => c.id === 'articles')?.status).toBe('warn');
    expect((g.body['manual'] as { id: string }[]).map((m) => m.id)).toContain('vm_backup');
    expect((await call(admin, 'PUT', '/api/admin/golive/manual', { id: 'vm_backup', done: true })).status).toBe(200);
    const g2 = await call(admin, 'GET', '/api/admin/golive');
    expect((g2.body['manual'] as { id: string; done: boolean; by: string }[]).find((m) => m.id === 'vm_backup')).toMatchObject({ done: true, by: 'ada' });
    expect(g2.body['open']).toBe(g.body['open'] - 1);
    expect((await call(admin, 'POST', '/api/admin/golive/complete', { done: true })).status).toBe(200);
    expect((await call(admin, 'GET', '/api/admin/golive/status')).body['done']?.by).toBe('ada');
    await call(admin, 'POST', '/api/admin/golive/complete', { done: false });
    expect((await call(admin, 'GET', '/api/admin/golive/status')).body['done']).toBeNull();
  }, 20_000);

  it('Abteilungsleitung: Freigaben erst nach Freischaltung durch UHD/Admin', async () => {
    const r = await call(anna, 'POST', '/api/tickets', { catalogItemId: accessItem, formData, approverEmail: ben.email });
    expect(r.status).toBe(201);
    const id = r.body['id'] as string;
    // nicht freigeschaltet: keine Antragsinhalte, keine Entscheidung, keine Vertretung
    const l = await call(ben, 'GET', '/api/approvals');
    expect([l.body['verified'], l.body['waiting'], l.body['pending']]).toEqual([false, 1, []]);
    expect((await call(ben, 'POST', `/api/approvals/${id}/decision`, { decision: 'approve' })).body['error']).toBe('approver_not_verified');
    expect((await call(ben, 'PUT', '/api/approvals/delegation', { delegateEmail: dave.email })).body['error']).toBe('approver_not_verified');
    expect((await call(mia, 'PUT', '/api/approvals/delegation', { delegateEmail: ben.email })).body['error']).toBe('delegate_not_verified');
    // beantragen → UHD sieht den Antrag, Mitarbeitende nicht
    expect((await call(ben, 'POST', '/api/approvers/request', { department: 'Einkauf', note: 'Leitung seit 1.12.' })).status).toBe(200);
    expect((await call(ben, 'GET', '/api/approvers/me')).body['verification']['state']).toBe('requested');
    expect((await call(anna, 'GET', '/api/support/approvers')).status).toBe(403);
    type N = { kind: string; ticket_id: string | null; link: string | null; message: string };
    const notes = async (u: U) => (await call(u, 'GET', '/api/notifications')).body['items'] as N[];
    expect((await notes(udo)).find((n) => n.kind === 'approver_request')?.link).toBe('/konten');
    expect(Number((await call(udo, 'GET', '/api/tickets/summary')).body['approver_requests'])).toBeGreaterThanOrEqual(1);
    const row = ((await call(udo, 'GET', '/api/support/approvers?state=requested')).body['items'] as { sub: string; pending_approvals: number }[])
      .find((x) => x.sub === ben.sub);
    expect(row?.pending_approvals).toBe(1);
    expect((await call(udo, 'POST', `/api/support/approvers/${ben.sub}/decision`, { decision: 'reject', comment: 'x' })).body['error']).toBe('comment_required');
    expect((await call(anna, 'POST', `/api/support/approvers/${ben.sub}/decision`, { decision: 'approve' })).status).toBe(403);
    expect((await call(udo, 'POST', `/api/support/approvers/${ben.sub}/decision`, { decision: 'approve' })).status).toBe(200);
    expect((await call(udo, 'POST', `/api/support/approvers/${ben.sub}/decision`, { decision: 'approve' })).status).toBe(409);
    const granted = (await notes(ben)).find((n) => n.kind === 'approver_approved');
    expect(granted?.ticket_id).toBeNull();
    expect(granted?.link).toBe('/freigaben');
    expect(((await call(anna, 'GET', '/api/approvers')).body['items'] as { email: string }[]).map((i) => i.email)).toContain(ben.email);
    // jetzt darf ben entscheiden
    expect((await call(ben, 'GET', '/api/approvals')).body['pending']).toHaveLength(1);
    expect((await call(ben, 'POST', `/api/approvals/${id}/decision`, { decision: 'approve' })).status).toBe(200);
    // niemand schaltet sich selbst frei
    expect((await call(udo, 'POST', '/api/approvers/request', { department: 'IT' })).status).toBe(200);
    expect((await call(udo, 'POST', `/api/support/approvers/${udo.sub}/decision`, { decision: 'approve' })).body['error']).toBe('self_decision');
    // die Administration darf sich selbst freischalten
    const ada: U = mk('ada', ['admin']);
    expect((await call(ada, 'GET', '/api/me')).status).toBe(200);
    expect((await call(ada, 'POST', '/api/approvers/request', { department: 'IT-Leitung' })).status).toBe(200);
    expect((await call(ada, 'POST', `/api/support/approvers/${ada.sub}/decision`, { decision: 'approve' })).status).toBe(200);
    expect((await call(ada, 'GET', '/api/approvers/me')).body['verification']['state']).toBe('approved');
    // und auch UHD-Anträge entscheiden
    expect((await call(ada, 'POST', `/api/support/approvers/${udo.sub}/decision`, { decision: 'approve' })).status).toBe(200);
    // Entzug: Vertretungen enden, Freigaben wieder gesperrt
    expect((await call(ben, 'PUT', '/api/approvals/delegation', { delegateEmail: dave.email })).status).toBe(200);
    expect((await notes(dave)).some((n) => n.kind === 'delegation_set')).toBe(true);
    expect((await call(udo, 'POST', `/api/support/approvers/${ben.sub}/decision`, { decision: 'revoke', comment: 'Abteilung gewechselt' })).status).toBe(200);
    expect((await call(ben, 'GET', '/api/approvals')).body['verified']).toBe(false);
    expect((await call(ben, 'GET', '/api/approvals/delegation')).body['mine']).toBeFalsy();
    expect((await notes(ben)).some((n) => n.kind === 'approver_revoked' && n.message.includes('Abteilung gewechselt'))).toBe(true);
    expect((await notes(dave)).some((n) => n.kind === 'delegation_ended')).toBe(true);
    // Liste mit Zählern; Rolle entziehen geht auch ohne Begründung; Einträge lassen sich löschen
    const all = (await call(udo, 'GET', '/api/support/approvers?state=closed')).body;
    expect((all['items'] as { sub: string }[]).some((r) => r.sub === ben.sub)).toBe(true);
    expect(all['counts']['approved']).toBeGreaterThanOrEqual(2);
    expect((await call(udo, 'POST', `/api/support/approvers/${dave.sub}/decision`, { decision: 'revoke' })).status).toBe(200);
    expect((await call(dave, 'GET', '/api/approvers/me')).body['verification']['state']).toBe('revoked');
    expect((await call(anna, 'POST', `/api/support/approvers/${ben.sub}/delete`, {})).status).toBe(403);
    expect((await call(udo, 'POST', `/api/support/approvers/${ben.sub}/delete`, {})).status).toBe(200);
    expect((await call(ben, 'GET', '/api/approvers/me')).body['verification']).toBeNull();
    expect((await call(udo, 'POST', `/api/support/approvers/${ben.sub}/delete`, {})).status).toBe(404);
    // dave für spätere Tests wieder freischalten
    await pool.query(`UPDATE approver_verifications SET state = 'approved' WHERE sub = $1`, [dave.sub]);
    // Meldung ohne Ticket lässt sich als gelesen markieren und löschen
    const nid = ((await call(ben, 'GET', '/api/notifications')).body['items'] as { id: string; ticket_id: string | null }[]).find((n) => !n.ticket_id)!.id;
    expect((await call(ben, 'POST', '/api/notifications/read', { ids: [Number(nid)] })).body['updated']).toBe(1);
    expect((await call(ben, 'POST', '/api/notifications/delete', { ids: [Number(nid)] })).status).toBe(200);
  }, 20_000);

  it('Neuigkeiten: Anzeigezeitraum nur durch die Administration', async () => {
    const ada: U = mk('ada', ['admin']);
    expect((await call(anna, 'GET', '/api/announcement')).body['changelogDays']).toBe(60);
    expect((await call(udo, 'PUT', '/api/admin/changelog', { days: 14 })).status).toBe(403);
    expect((await call(ada, 'PUT', '/api/admin/changelog', { days: 4000 })).status).toBe(400);
    expect((await call(ada, 'PUT', '/api/admin/changelog', { days: 14 })).status).toBe(200);
    expect((await call(anna, 'GET', '/api/announcement')).body['changelogDays']).toBe(14);
    await call(ada, 'PUT', '/api/admin/changelog', { days: 60 });
  });

  it('Gelöste Tickets: keine Bestätigung durch Anfragende, automatischer Abschluss', async () => {
    const r = await call(anna, 'POST', '/api/tickets', { catalogItemId: noGroupItem, formData: {} });
    expect(r.status).toBe(201);
    const id = r.body['id'] as string;
    await pool.query(`UPDATE tickets SET status = 'resolved', resolved_at = now() - interval '8 days' WHERE id = $1`, [id]);
    const d = await call(anna, 'GET', `/api/tickets/${id}`);
    const codes = (d.body['allowedTransitions'] as { code: string }[]).map((t) => t.code);
    expect(codes).not.toContain('closed');
    expect(codes).toContain('in_progress');
    const job = await runFrequentJobs(pool, { remindHours: 0, escalateHours: 0, autoCloseDays: 7 });
    expect(job.autoClosed).toBeGreaterThanOrEqual(1);
    const after = await call(anna, 'GET', `/api/tickets/${id}`);
    expect(after.body['ticket']['status']).toBe('closed');
    expect((await runFrequentJobs(pool, { remindHours: 0, escalateHours: 0, autoCloseDays: 7 })).autoClosed).toBe(0);
  }, 20_000);

  it('Pilotgruppe: bei gesperrtem Zugang kommen nur Pilot-Konten hinein', async () => {
    const ada: U = mk('ada', ['admin']);
    expect((await call(udo, 'POST', '/api/admin/pilot', { usernames: ['anna'] })).status).toBe(403);
    expect((await call(ada, 'POST', '/api/admin/pilot', { usernames: ['an na'] })).status).toBe(400);
    expect((await call(ada, 'POST', '/api/admin/pilot', { usernames: ['Anna', 'anna'], note: 'Pilot Einkauf' })).body['added']).toBe(1);
    const on = await call(ada, 'PUT', '/api/admin/access-lock', { enabled: true, pilot: true });
    expect([on.status, on.body['pilot']]).toEqual([200, true]);
    expect((await call(anna, 'GET', '/api/me')).status).toBe(200);     // Pilotgruppe
    expect((await call(ben, 'GET', '/api/me')).status).toBe(423);      // alle anderen gesperrt
    expect((await call(udo, 'GET', '/api/support/tickets')).status).toBe(200);
    const list = (await call(ada, 'GET', '/api/admin/pilot')).body['items'] as { username: string; name: string | null; note: string }[];
    expect(list.find((r) => r.username === 'anna')).toMatchObject({ name: 'anna', note: 'Pilot Einkauf' });
    // volle Sperre: auch die Pilotgruppe draußen
    await call(ada, 'PUT', '/api/admin/access-lock', { enabled: true, pilot: false });
    expect((await call(anna, 'GET', '/api/me')).status).toBe(423);
    expect((await call(ada, 'POST', '/api/admin/pilot/delete', { usernames: ['anna'] })).body['removed']).toBe(1);
    await call(ada, 'PUT', '/api/admin/access-lock', { enabled: false });
    expect((await call(anna, 'GET', '/api/me')).status).toBe(200);
  });

  it('Feedback zum Portal: senden (auch ohne Namen), Admin sieht und erledigt', async () => {
    const ada: U = mk('ada', ['admin']);
    expect((await call(ada, 'GET', '/api/me')).status).toBe(200);
    expect((await call(anna, 'POST', '/api/portal-feedback', { mood: 'bad', message: 'VPN-Antrag nicht gefunden', page: '/katalog' })).status).toBe(201);
    expect((await call(ben, 'POST', '/api/portal-feedback', { mood: 'good', message: 'Super schnell', anonymous: true })).status).toBe(201);
    expect((await call(anna, 'POST', '/api/portal-feedback', { mood: 'bad', message: 'x' })).status).toBe(400);
    expect((await call(udo, 'GET', '/api/admin/portal-feedback')).status).toBe(403);
    const n = (await call(ada, 'GET', '/api/notifications')).body['items'] as { kind: string; link: string | null }[];
    expect(n.find((x) => x.kind === 'portal_feedback')?.link).toBe('/admin/pilot');
    const fb = (await call(ada, 'GET', '/api/admin/portal-feedback')).body;
    const items = fb['items'] as { id: string; message: string; author_name: string | null; page: string | null }[];
    expect(items.find((i) => i.message === 'VPN-Antrag nicht gefunden')).toMatchObject({ author_name: 'anna', page: '/katalog' });
    expect(items.find((i) => i.message === 'Super schnell')?.author_name).toBeNull();
    const open = fb['counts']['open'] as number;
    expect((await call(ada, 'POST', `/api/admin/portal-feedback/${items[0]!.id}/done`, { done: true })).status).toBe(200);
    expect((await call(ada, 'GET', '/api/admin/portal-feedback')).body['counts']['open']).toBe(open - 1);
  });

  it('UHD legt ein Ticket im Auftrag an', async () => {
    expect((await call(anna, 'GET', '/api/support/people?q=ann')).status).toBe(403);
    const people = (await call(udo, 'GET', `/api/support/people?q=${encodeURIComponent(anna.email)}`)).body['items'] as { sub: string }[];
    expect(people.map((p) => p.sub)).toContain(anna.sub);
    expect((await call(anna, 'POST', '/api/tickets', { catalogItemId: noGroupItem, formData: {}, onBehalfOf: ben.sub })).status).toBe(403);
    expect((await call(udo, 'POST', '/api/tickets', { catalogItemId: noGroupItem, formData: {}, onBehalfOf: 'gibt-es-nicht' })).body['error']).toBe('person_unknown');
    const r = await call(udo, 'POST', '/api/tickets', { catalogItemId: noGroupItem, formData: {}, onBehalfOf: anna.sub });
    expect(r.status).toBe(201);
    const id = r.body['id'] as string;
    const d = await call(anna, 'GET', `/api/tickets/${id}`);
    expect([d.status, d.body['viewer'], d.body['ticket']['created_by_name']]).toEqual([200, 'requester', 'udo']);
    expect(d.body['ticket']['first_response_at']).not.toBeNull();
    const n = (await call(anna, 'GET', '/api/notifications')).body['items'] as { kind: string; ticket_id: string }[];
    expect(n.some((x) => x.kind === 'created_for_you' && x.ticket_id === id)).toBe(true);
  });
  it('Datenschutzerklärung: öffentlich lesbar, Bestätigung je Version, neue Version verlangt erneute Bestätigung', async () => {
    const ada: U = mk('ada', ['admin']);
    const pub = await app.inject({ method: 'GET', url: '/api/public/privacy.txt' });
    expect([pub.statusCode, pub.headers['content-type']]).toEqual([200, 'text/plain; charset=utf-8']);
    expect(pub.body).toContain('Datenschutzerklärung');
    const p0 = (await call(dave, 'GET', '/api/privacy')).body;
    expect(p0['required']).toBe(true);
    expect((await call(dave, 'POST', '/api/privacy/accept', { version: p0['version'] + 1 })).body['error']).toBe('privacy_outdated');
    expect((await call(dave, 'POST', '/api/privacy/accept', { version: p0['version'] })).status).toBe(200);
    expect((await call(dave, 'GET', '/api/privacy')).body['required']).toBe(false);
    expect((await call(udo, 'PUT', '/api/admin/privacy', { body: 'x'.repeat(30), newVersion: true })).status).toBe(403);
    const body = `${p0['body']}\n\nKontakt: datenschutz@firma.de`;
    const same = await call(ada, 'PUT', '/api/admin/privacy', { body, newVersion: false });
    expect(same.body['version']).toBe(p0['version']);
    expect((await call(dave, 'GET', '/api/privacy')).body['required']).toBe(false);
    const next = await call(ada, 'PUT', '/api/admin/privacy', { body, newVersion: true });
    expect(next.body['version']).toBe(p0['version'] + 1);
    expect((await call(dave, 'GET', '/api/privacy')).body['required']).toBe(true);
    const st = (await call(ada, 'GET', '/api/admin/privacy/stats')).body;
    expect(st['version']).toBe(p0['version'] + 1);
    const audit = await pool.query("SELECT count(*)::int AS n FROM audit_log WHERE action = 'user.privacy_accept' AND actor_sub = $1", [dave.sub]);
    expect(audit.rows[0].n).toBe(1);
  });

  it('DSGVO-Auskunft: alle Daten zur Person, nur für Admins, interne Notizen nur auf Wunsch', async () => {
    const ada: U = mk('ada', ['admin']);
    await call(ada, 'GET', '/api/me');
    await pool.query(`INSERT INTO ticket_comments (ticket_id, author_sub, author_role, body, internal) VALUES ($1, $2, 'first-level', $3, TRUE)`,
      [ticketId, udo.sub, `Interne Notiz ${run}`]);
    const url = `/api/admin/users/${anna.sub}/data-export`;
    expect((await call(udo, 'POST', url, { reason: 'DS-1', format: 'json' })).status).toBe(403);
    expect((await call(ada, 'POST', url, { reason: '', format: 'json' })).status).toBe(400);
    const j = await call(ada, 'POST', url, { reason: 'DS-2026-001', format: 'json' });
    expect(j.status, j.text).toBe(200);
    expect(String(j.headers['content-disposition'])).toMatch(/attachment; filename="dsgvo-auskunft-anna-/);
    const data = JSON.parse(j.text) as Record<string, any>;
    expect(data['profil']['e_mail']).toBe(anna.email);
    expect(data['auskunft']['vorgang']).toBe('DS-2026-001');
    expect(data['tickets'].length).toBeGreaterThan(0);
    expect(data['tickets'].some((t: any) => t['nachrichten'].length > 0 || t['verlauf'].length > 0)).toBe(true);
    expect(j.text).not.toContain(`Interne Notiz ${run}`);
    expect(j.text).not.toContain(udo.sub); // Handelnde nur als Rolle, keine Kennungen Dritter
    const withInternal = await call(ada, 'POST', url, { reason: 'DS-2026-001', format: 'json', includeInternal: true });
    expect(withInternal.text).toContain(`Interne Notiz ${run}`);
    const h = await call(ada, 'POST', url, { reason: 'DS-2026-001', format: 'html' });
    expect(h.status).toBe(200);
    expect(String(h.headers['content-type'])).toContain('text/html');
    expect(h.text).toContain('Auskunft nach Art. 15 DSGVO');
    expect(h.text).toContain(anna.email);
    expect(h.text).not.toContain('<script');
    expect((await call(ada, 'POST', '/api/admin/users/unbekannt-123/data-export', { reason: 'DS-3' })).status).toBe(404);
    const audit = await pool.query(`SELECT details FROM audit_log WHERE action = 'admin.user.data_export' AND actor_sub = $1`, [ada.sub]);
    expect(audit.rowCount).toBe(3);
  });

  it('Admin → Dokumente: Liste mit Version, PDF lesen/herunterladen, nur für Admins', async () => {
    const ada: U = mk('ada', ['admin']);
    await call(ada, 'GET', '/api/me');
    expect((await call(udo, 'GET', '/api/admin/documents')).status).toBe(403);
    const list = await call(ada, 'GET', '/api/admin/documents');
    expect(list.status, list.text).toBe(200);
    const items = (JSON.parse(list.text) as { items: { id: string; title: string; version: string | null; available: boolean }[] }).items;
    expect(items.map((i) => i.id)).toEqual(['benutzerhandbuch', 'support-admin', 'infosicherheit', 'datenschutz', 'betrieb', 'installation']);
    expect(items.every((i) => i.available && /^\d+\.\d+$/.test(i.version ?? ''))).toBe(true);
    expect(items.find((i) => i.id === 'datenschutz')!.title).toBe('Datenschutzkonzept');
    const pdf = await app.inject({ method: 'GET', url: '/api/admin/documents/datenschutz', headers: { authorization: `Bearer ${await sign(ada)}`, origin: ORIGIN } });
    expect(pdf.statusCode).toBe(200);
    expect(String(pdf.headers['content-type'])).toBe('application/pdf');
    expect(String(pdf.headers['content-disposition'])).toBe('inline; filename="Datenschutzkonzept.pdf"');
    expect(pdf.rawPayload.subarray(0, 5).toString()).toBe('%PDF-');
    const dl = await app.inject({ method: 'GET', url: '/api/admin/documents/betrieb?download=1', headers: { authorization: `Bearer ${await sign(ada)}`, origin: ORIGIN } });
    expect(String(dl.headers['content-disposition'])).toBe('attachment; filename="Betriebskonzept.pdf"');
    expect((await call(ada, 'GET', '/api/admin/documents/..%2F..%2Fetc%2Fpasswd')).status).toBe(400);
  });
});
