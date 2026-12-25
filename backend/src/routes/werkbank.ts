import { createPrivateKey, X509Certificate } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { FastifyBaseLogger, FastifyInstance, FastifyRequest } from 'fastify';
import type pg from 'pg';
import { z } from 'zod';
import { mustUser, requireRole } from '../auth.js';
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

/** Lager der Werkbank im Portal (nur UHD/Admin). Ohne Konfiguration: { enabled: false }. */
export async function werkbankRoutes(app: FastifyInstance, opts: { pool: pg.Pool; wb: WerkbankClient | null }) {
  const { pool, wb } = opts;
  const support = requireRole(pool, 'first-level', 'admin');

  const problem = (req: FastifyRequest, e: unknown): string => {
    req.log.warn({ err: errorDetail(e) }, 'werkbank stock failed');
    return 'Lager der Werkbank gerade nicht erreichbar.';
  };

  app.get('/api/support/stock', { preHandler: support }, async (req) => {
    if (!wb) return { enabled: false, articles: [] };
    try { return { enabled: true, articles: await wb.stock() }; } catch (e) { return { enabled: true, articles: [], error: problem(req, e) }; }
  });

  app.get('/api/support/stock/:id/devices', { preHandler: support }, async (req) => {
    if (!wb) throw new HttpError(404, 'Werkbank-Kopplung ist nicht eingerichtet', 'not_configured');
    return wb.devices(z.string().uuid().parse((req.params as { id: string }).id));
  });

  // Lager im Ticket: was zu diesem Ticket ausgegeben wurde und was die anfragende Person schon hat
  app.get('/api/support/tickets/:id/stock', { preHandler: support }, async (req) => {
    if (!wb) return { enabled: false, ticket: [], person: [] };
    const id = z.string().uuid().parse((req.params as { id: string }).id);
    const { rows } = await pool.query<{ number: string; requester_sub: string }>('SELECT number, requester_sub FROM tickets WHERE id = $1', [id]);
    const t = rows[0];
    if (!t) throw new HttpError(404, 'Ticket nicht gefunden', 'not_found');
    try {
      const sub = /^[A-Za-z0-9._:@-]{1,64}$/.test(t.requester_sub) ? t.requester_sub : undefined;
      return { enabled: true, ...(await wb.issued(t.number, sub)) };
    } catch (e) {
      return { enabled: true, ticket: [], person: [], error: problem(req, e) };
    }
  });

  app.post('/api/support/tickets/:id/stock-issue', { preHandler: support, config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (req) => {
    if (!wb) throw new HttpError(404, 'Werkbank-Kopplung ist nicht eingerichtet', 'not_configured');
    const user = mustUser(req);
    const id = z.string().uuid().parse((req.params as { id: string }).id);
    const b = IssueBody.parse(req.body);
    const { rows } = await pool.query<{ number: string; is_final: boolean; requester_sub: string; username: string | null; display_name: string | null }>(
      `SELECT t.number, s.is_final, t.requester_sub, p.username, p.display_name FROM tickets t JOIN ticket_statuses s ON s.code = t.status
         LEFT JOIN user_profiles p ON p.sub = t.requester_sub WHERE t.id = $1`, [id]);
    const t = rows[0];
    if (!t) throw new HttpError(404, 'Ticket nicht gefunden', 'not_found');
    if (t.is_final) throw new HttpError(409, 'Das Ticket ist bereits abgeschlossen', 'conflict');
    const started = Date.now();
    // Bezeichnungen für Notiz und Meldungen; ist die Werkbank nicht erreichbar, endet es hier, bevor etwas gebucht ist
    const stock = await wb.stock().catch((e: unknown) => { throw new HttpError(503, `${problem(req, e)} Es wurde nichts gebucht.`, 'stock_unavailable'); });
    const names = new Map(stock.map((a) => [a.id, [a.manufacturer, a.name].filter(Boolean).join(' ')]));
    // Geht das Gerät an die anfragende Person, verknüpft die Werkbank es mit deren Keycloak-Konto (Ansicht „Geräte je Person“)
    const toRequester = !!t.display_name && b.person.trim().toLowerCase() === t.display_name.trim().toLowerCase();
    const common = { ticket: t.number, person: b.person, actor: user.username, note: b.note,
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
