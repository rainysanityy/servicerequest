import { createPrivateKey, randomUUID, X509Certificate } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { FastifyBaseLogger, FastifyInstance, FastifyRequest } from 'fastify';
import type pg from 'pg';
import { z } from 'zod';
import { mustUser } from '../auth.js';
import { assertTicketRight, requireRight, scopeOf, seesSite, siteIds } from '../siteAccess.js';
import { writeAudit } from '../audit.js';
import { checkServerCertificate } from '../pkcs12.js';
import { HttpError, line } from '../util.js';
import { errorDetail, type WerkbankClient } from '../werkbank.js';
import { installTlsFiles } from './tls.js';

const IssueBody = z.object({
  articleId: z.string().uuid(),
  deviceId: z.string().uuid().optional(),
  quantity: z.number().int().min(1).max(100).default(1),
  person: line(1, 160),
  note: line(0, 300).default(''),
  // je Klick neu erzeugt; Wiederholungen derselben Position bucht die Werkbank nicht doppelt
  positionId: z.string().uuid().default(() => randomUUID()),
}).strict();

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

  /** Lager je Dienststelle: mit siteId nur dieses, sonst alle, die das Konto ansehen darf. */
  app.get('/api/support/stock', { preHandler: read }, async (req) => {
    const { siteId } = z.object({ siteId: z.string().uuid().optional() }).strict().parse(req.query);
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
    if (!t || !seesSite(await scopeOf(pool, mustUser(req)), t.site_id)) throw new HttpError(404, 'Ticket nicht gefunden', 'not_found');
    await assertTicketRight(pool, req, 'stock', 'read', t.site_id);
    // Ticket aus der Zeit vor der Trennung: erst zuordnen, dann ist klar, welches Lager gilt
    if (!t.site_id) return { enabled: false, ticket: [], person: [] };
    try {
      const sub = /^[A-Za-z0-9._:@-]{1,64}$/.test(t.requester_sub) ? t.requester_sub : undefined;
      return { enabled: true, ...(await wb.issued(t.site_id, t.number, sub)) };
    } catch (e) {
      return { enabled: true, ticket: [], person: [], error: problem(req, e) };
    }
  });

  app.post('/api/support/tickets/:id/stock-issue', { preHandler: write, config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (req, reply) => {
    if (!wb) throw new HttpError(404, 'Werkbank-Kopplung ist nicht eingerichtet', 'not_configured');
    const user = mustUser(req);
    const id = z.string().uuid().parse((req.params as { id: string }).id);
    const b = IssueBody.parse(req.body);
    const { rows } = await pool.query<{ number: string; is_final: boolean; site_id: string | null; requester_sub: string; username: string | null; display_name: string | null }>(
      `SELECT t.number, s.is_final, t.site_id, t.requester_sub, p.username, p.display_name FROM tickets t JOIN ticket_statuses s ON s.code = t.status
         LEFT JOIN user_profiles p ON p.sub = t.requester_sub WHERE t.id = $1`, [id]);
    const t = rows[0];
    if (!t || !seesSite(await scopeOf(pool, user), t.site_id)) throw new HttpError(404, 'Ticket nicht gefunden', 'not_found');
    await assertTicketRight(pool, req, 'stock', 'write', t.site_id);
    if (t.is_final) throw new HttpError(409, 'Das Ticket ist bereits abgeschlossen', 'conflict');
    if (!t.site_id) throw new HttpError(409, 'Ordnen Sie das Ticket zuerst einer Dienststelle zu. Ausgegeben wird aus deren Lager.', 'site_required');
    // Geht das Gerät an die anfragende Person, verknüpft die Werkbank es mit deren Keycloak-Konto (Ansicht „Geräte je Person“)
    const toRequester = !!t.display_name && b.person.trim().toLowerCase() === t.display_name.trim().toLowerCase();
    const r = await wb.issue({ siteId: t.site_id, ref: `${t.number}:${b.positionId}`, ticket: t.number, person: b.person, actor: user.username,
      ...(toRequester && /^[A-Za-z0-9._:@-]{1,64}$/.test(t.requester_sub) ? { personSub: t.requester_sub, personUsername: t.username ?? '' } : {}),
      articleId: b.articleId, deviceId: b.deviceId, quantity: b.quantity, note: b.note });
    const what = r.movement.serial_no ? `Gerät ${r.movement.serial_no}` : `${Math.abs(r.movement.quantity)} Stück`;
    if (!r.duplicate) {
      // Interne Notiz am Ticket, damit die Ausgabe im Verlauf steht
      await pool.query('INSERT INTO ticket_comments (ticket_id, author_sub, author_role, body, internal) VALUES ($1,$2,$3,$4,true)',
        [id, user.sub, 'first-level', `Aus dem Lager ausgebucht: ${what} an ${b.person}${b.note ? ` (${b.note})` : ''}.`]);
    }
    await writeAudit(pool, req, { action: 'ticket.stock_issue', entityType: 'ticket', entityId: t.number,
      details: { article: b.articleId, device: b.deviceId ?? null, quantity: b.quantity, duplicate: r.duplicate } });
    reply.code(r.duplicate ? 200 : 201);
    return { ok: true, duplicate: r.duplicate, text: what };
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
