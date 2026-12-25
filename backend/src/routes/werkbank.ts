import { createPrivateKey, X509Certificate } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { FastifyBaseLogger, FastifyInstance, FastifyRequest } from 'fastify';
import type pg from 'pg';
import { z } from 'zod';
import { mustUser } from '../auth.js';
import { assertTicketRight, mainSite, requireRight, scopeOf, seesSite, siteIds, type Scope } from '../siteAccess.js';
import { sitesOn } from '../siteSwitch.js';
import { writeAudit } from '../audit.js';
import { checkServerCertificate } from '../pkcs12.js';
import { HttpError, line } from '../util.js';
import { withTx } from '../db.js';
import { errorDetail, type WerkbankClient } from '../werkbank.js';
import { installTlsFiles } from './tls.js';

/** Eine Position der Ausgabe. positionId vergibt die Oberfläche und behält sie bei jedem neuen Versuch, daran erkennt die Werkbank Wiederholungen. */
const IssueItem = z.object({
  positionId: z.string().uuid(),
  articleId: z.string().uuid(),
  deviceId: z.string().uuid().optional(),
  quantity: z.number().int().min(1).max(100).default(1),
}).strict();
const unique = (ids: (string | undefined)[]) => { const v = ids.filter(Boolean); return new Set(v).size === v.length; };
const IssueBody = z.object({
  items: z.array(IssueItem).min(1).max(20)
    .refine((l) => unique(l.map((i) => i.positionId)), 'Position doppelt angegeben')
    .refine((l) => unique(l.map((i) => i.deviceId)), 'Ein Gerät ist mehrfach ausgewählt'),
  person: line(1, 160),
  note: line(0, 300).default(''),
}).strict();
type IssueItem = z.infer<typeof IssueItem>;

/**
 * Ergebnis je Position: booked = ausgebucht (auch schon bei einem früheren Versuch), failed = abgelehnt und nicht gebucht,
 * unclear = keine brauchbare Antwort, kann gebucht sein, skipped = nach einer Störung nicht mehr versucht.
 */
interface IssueResult { positionId: string; state: 'booked' | 'failed' | 'unclear' | 'skipped'; text: string; message?: string }
/** Danach beginnt keine neue Position mehr, damit die Antwort vor dem Zeitlimit des Proxys (30 s) ankommt */
const ISSUE_BUDGET_MS = 12_000;

/** Lager der Werkbank im Portal, je Dienststelle getrennt (Administration; UHD nach Rolle der Dienststelle). Ohne Konfiguration: { enabled: false }. */
export async function werkbankRoutes(app: FastifyInstance, opts: { pool: pg.Pool; wb: WerkbankClient | null }) {
  const { pool, wb } = opts;
  const read = requireRight(pool, 'stock', 'read');
  const write = requireRight(pool, 'stock', 'write');

  /** Meldung für die Oberfläche; eine der Werkbank noch unbekannte Dienststelle ist kein Ausfall. */
  const problem = (req: FastifyRequest, e: unknown): string => {
    if (e instanceof HttpError && e.code === 'site_unknown') return 'Die Werkbank kennt diese Dienststelle noch nicht. Der Abgleich läuft alle 15 Minuten.';
    req.log.warn({ err: errorDetail(e) }, 'werkbank stock failed');
    return 'Lager der Werkbank gerade nicht erreichbar.';
  };

  /** Lager zu einem Ticket: das seiner Dienststelle; ohne Dienststellen das des Hauptstandorts, sofern das Konto ihn einsieht. */
  const stockSite = async (scope: Scope, ticketSite: string | null): Promise<string | null> => {
    if (sitesOn()) return ticketSite;
    const { id } = await mainSite(pool);
    return seesSite(scope, id) ? id : ticketSite;
  };

  /** Lager je Dienststelle: mit siteId nur dieses, sonst alle, die das Konto ansehen darf. */
  app.get('/api/support/stock', { preHandler: read }, async (req) => {
    const q = z.object({ siteId: z.string().uuid().optional() }).strict().parse(req.query);
    const siteId = q.siteId || sitesOn() ? q.siteId : await stockSite(await scopeOf(pool, mustUser(req)), null) ?? undefined;
    if (!wb) return { enabled: false, sites: [] };
    const { rows } = await pool.query<{ id: string; name: string }>(
      `SELECT id, name FROM sites WHERE ($1::uuid[] IS NULL OR id = ANY($1)) AND (id = $2 OR ($2::uuid IS NULL AND active)) ORDER BY sort_order, lower(name)`,
      [siteIds(await scopeOf(pool, mustUser(req)), 'stock'), siteId ?? null]);
    return {
      enabled: true,
      sites: await Promise.all(rows.map(async (s) => {
        try { return { ...s, articles: await wb.stock(s.id) }; } catch (e) { return { ...s, articles: [], error: problem(req, e) }; }
      })),
    };
  });

  app.get('/api/support/stock/:id/devices', { preHandler: read }, async (req) => {
    const { siteId } = z.object({ siteId: z.string().uuid() }).strict().parse(req.query);
    if (!wb) throw new HttpError(404, 'Werkbank-Kopplung ist nicht eingerichtet', 'not_configured');
    const visible = siteIds(await scopeOf(pool, mustUser(req)), 'stock');
    if (visible && !visible.includes(siteId)) throw new HttpError(404, 'Lager nicht gefunden', 'not_found');
    return wb.devices(siteId, z.string().uuid().parse((req.params as { id: string }).id));
  });

  // Lager im Ticket: was zu diesem Ticket ausgegeben wurde und was die anfragende Person schon hat
  app.get('/api/support/tickets/:id/stock', { preHandler: read }, async (req) => {
    if (!wb) return { enabled: false, ticket: [], person: [] };
    const id = z.string().uuid().parse((req.params as { id: string }).id);
    const { rows } = await pool.query<{ number: string; requester_sub: string; site_id: string | null }>('SELECT number, requester_sub, site_id FROM tickets WHERE id = $1', [id]);
    const t = rows[0];
    const scope = await scopeOf(pool, mustUser(req));
    if (!t || !seesSite(scope, t.site_id)) throw new HttpError(404, 'Ticket nicht gefunden', 'not_found');
    await assertTicketRight(pool, req, 'stock', 'read', t.site_id);
    // Ticket aus der Zeit vor der Trennung: erst zuordnen, dann ist klar, welches Lager gilt
    const site = await stockSite(scope, t.site_id);
    if (!site) return { enabled: false, ticket: [], person: [] };
    try {
      const sub = /^[A-Za-z0-9._:@-]{1,64}$/.test(t.requester_sub) ? t.requester_sub : undefined;
      return { enabled: true, ...(await wb.issued(site, t.number, sub)) };
    } catch (e) {
      return { enabled: true, ticket: [], person: [], error: problem(req, e) };
    }
  });

  app.post('/api/support/tickets/:id/stock-issue', { preHandler: write, config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (req) => {
    if (!wb) throw new HttpError(404, 'Werkbank-Kopplung ist nicht eingerichtet', 'not_configured');
    const user = mustUser(req);
    const id = z.string().uuid().parse((req.params as { id: string }).id);
    const b = IssueBody.parse(req.body);
    const { rows } = await pool.query<{ number: string; is_final: boolean; site_id: string | null; requester_sub: string; username: string | null; display_name: string | null }>(
      `SELECT t.number, s.is_final, t.site_id, t.requester_sub, p.username, p.display_name FROM tickets t JOIN ticket_statuses s ON s.code = t.status
         LEFT JOIN user_profiles p ON p.sub = t.requester_sub WHERE t.id = $1`, [id]);
    const t = rows[0];
    const scope = await scopeOf(pool, user);
    if (!t || !seesSite(scope, t.site_id)) throw new HttpError(404, 'Ticket nicht gefunden', 'not_found');
    await assertTicketRight(pool, req, 'stock', 'write', t.site_id);
    if (t.is_final) throw new HttpError(409, 'Das Ticket ist bereits abgeschlossen', 'conflict');
    const site = await stockSite(scope, t.site_id);
    if (!site) throw new HttpError(409, 'Ordnen Sie das Ticket zuerst einer Dienststelle zu. Ausgegeben wird aus deren Lager.', 'site_required');
    const started = Date.now();
    // Bezeichnungen für Notiz und Meldungen; ist die Werkbank nicht erreichbar, endet es hier, bevor etwas gebucht ist
    const stock = await wb.stock(site).catch((e: unknown) => { throw new HttpError(503, `${problem(req, e)} Es wurde nichts gebucht.`, 'stock_unavailable'); });
    const names = new Map(stock.map((a) => [a.id, [a.manufacturer, a.name].filter(Boolean).join(' ')]));
    // Geht das Gerät an die anfragende Person, verknüpft die Werkbank es mit deren Keycloak-Konto (Ansicht „Geräte je Person“)
    const toRequester = !!t.display_name && b.person.trim().toLowerCase() === t.display_name.trim().toLowerCase();
    const common = { siteId: site, ticket: t.number, person: b.person, actor: user.username, note: b.note,
      ...(toRequester && /^[A-Za-z0-9._:@-]{1,64}$/.test(t.requester_sub) ? { personSub: t.requester_sub, personUsername: t.username ?? '' } : {}) };
    const issue = (i: IssueItem) => wb.issue({ ...common, ref: `${t.number}:${i.positionId}`, articleId: i.articleId, deviceId: i.deviceId, quantity: i.quantity });

    // Jede Position einzeln: Was nicht mehr da ist, hält den Rest nicht auf.
    const results: IssueResult[] = [];
    const booked: { item: IssueItem; text: string; duplicate: boolean }[] = [];
    let stopped = false;
    for (const item of b.items) {
      const { positionId } = item;
      const name = names.get(item.articleId) ?? 'Artikel';
      if (stopped || Date.now() - started > ISSUE_BUDGET_MS) {
        results.push({ positionId, state: 'skipped', text: name, message: 'Noch nicht gebucht. Bitte erneut ausbuchen.' });
        continue;
      }
      try {
        const r = await issue(item).catch((e: unknown) => {
          // Läuft dieselbe Position gerade in einer zweiten Anfrage, meldet die Werkbank „nicht mehr auf Lager“; die Wiederholung findet deren Buchung.
          if (e instanceof HttpError && e.statusCode === 409) return issue(item);
          throw e;
        });
        const text = r.movement.serial_no ? `${name} ${r.movement.serial_no}` : `${Math.abs(r.movement.quantity)} × ${name}`;
        booked.push({ item, text, duplicate: r.duplicate });
        results.push({ positionId, state: 'booked', text });
      } catch (e) {
        if (e instanceof HttpError && e.statusCode < 500) { results.push({ positionId, state: 'failed', text: name, message: e.message }); continue; }
        req.log.warn({ err: errorDetail(e) }, 'werkbank stock issue failed');
        stopped = true;
        results.push({ positionId, state: 'unclear', text: name, message: 'Die Werkbank hat nicht geantwortet. Ob gebucht wurde, ist offen.' });
      }
    }

    if (booked.length) {
      await withTx(pool, async (c) => {
        // Sperre am Ticket: Zwei gleichzeitige Anfragen vermerken dieselbe Position nur einmal. Ging beim ersten Versuch
        // die Antwort verloren, fehlt der Vermerk noch und wird jetzt nachgeholt.
        await c.query('SELECT 1 FROM tickets WHERE id = $1 FOR UPDATE', [id]);
        const { rows: done } = await c.query<{ position: string }>(
          `SELECT details->>'position' AS position FROM audit_log WHERE action = 'ticket.stock_issue' AND entity_type = 'ticket' AND entity_id = $1`, [t.number]);
        const fresh = booked.filter((x) => !done.some((d) => d.position === x.item.positionId));
        if (!fresh.length) return;
        // Interne Notiz am Ticket, damit die Ausgabe im Verlauf steht
        await c.query('INSERT INTO ticket_comments (ticket_id, author_sub, author_role, body, internal) VALUES ($1,$2,$3,$4,true)',
          [id, user.sub, 'first-level', `Aus dem Lager ausgebucht an ${b.person}${b.note ? ` (${b.note})` : ''}: ${fresh.map((x) => x.text).join(', ')}.`.slice(0, 5000)]);
        for (const x of fresh) {
          await writeAudit(c, req, { action: 'ticket.stock_issue', entityType: 'ticket', entityId: t.number,
            details: { article: x.item.articleId, device: x.item.deviceId ?? null, quantity: x.item.quantity, duplicate: x.duplicate, position: x.item.positionId } });
        }
      });
    }
    return { results };
  });
}

/**
 * TLS-Abgleich mit der Werkbank: neues Zertifikat → gleiche Prüfungen wie beim Upload → Ablage im Volume "tls".
 * Bei jedem Fehler bleibt das aktive Zertifikat unverändert.
 */
export async function syncTlsFromWerkbank(pool: pg.Pool, wb: WerkbankClient, dir: string, hostname: string, log: FastifyBaseLogger): Promise<'unchanged' | 'installed' | 'rejected' | 'none'> {
  const target = wb.o.certTarget;
  if (!target) return 'none';
  let current: string | null = null;
  try { current = (JSON.parse(await readFile(join(dir, 'meta.json'), 'utf8')) as { fingerprint256: string }).fingerprint256; } catch { current = null; }
  let meta;
  try { meta = await wb.certMeta(target); } catch (e) {
    if (e instanceof HttpError && e.statusCode === 404) return 'none';
    throw e;
  }
  if (!meta.sha256 || meta.sha256 === current) return 'unchanged';
  const pkg = await wb.certFetch(target);
  const certs = (pkg.certPem.match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g) ?? []).map((p) => new X509Certificate(p));
  const result = checkServerCertificate({ keys: [createPrivateKey(pkg.keyPem)], certs }, hostname);
  if (!result.ok) {
    await writeAudit(pool, null, { action: 'admin.tls.install', entityType: 'tls', outcome: 'failure', details: { source: 'werkbank', errors: result.errors } });
    log.warn({ errors: result.errors }, 'werkbank tls sync rejected');
    return 'rejected';
  }
  await installTlsFiles(dir, result, 'werkbank-sync');
  await writeAudit(pool, null, { action: 'admin.tls.install', entityType: 'tls', entityId: result.info!.fingerprint256.slice(0, 59),
    details: { source: 'werkbank', subject: result.info!.subject, validTo: result.info!.validTo, warnings: result.warnings.length } });
  log.info({ fingerprint: result.info!.fingerprint256 }, 'werkbank tls sync installed');
  return 'installed';
}
