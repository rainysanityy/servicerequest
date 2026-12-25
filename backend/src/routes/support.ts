import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { z } from 'zod';
import { mustUser, requireRole } from '../auth.js';
import { writeAudit } from '../audit.js';
import { withTx } from '../db.js';
import {
  addEvent, lockTicketForSupport, markFirstResponse, TICKET_LIST_COLUMNS, TICKET_LIST_JOINS,
} from '../ticketService.js';
import { assertAssignable, assertTicketRight, contentSql, requireRight, scopeOf, seesSite, siteIds, siteSql } from '../siteAccess.js';
import { SITES_OFF, unassignHidden } from '../sites.js';
import { sitesOn } from '../siteSwitch.js';
import { conflict, HttpError, likeEscape, notFound, pagination, priority, uuid } from '../util.js';
import { slaFor } from '../workflow.js';
import { applySolution, type Solution } from './qol.js';

const SORTS = {
  newest: 't.created_at DESC',
  oldest: 't.created_at ASC',
  due: 't.due_at ASC NULLS LAST',
  priority: `CASE t.priority WHEN 'critical' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END, t.created_at`,
  updated: 't.updated_at DESC',
} as const;

const QueueQuery = pagination
  .extend({
    view: z.enum(['open', 'all', 'final']).default('open'),
    status: z.string().regex(/^[a-z_]{2,32}$/).optional(),
    priority: priority.optional(),
    category: z.string().regex(/^[a-z0-9-]{2,40}$/).optional(),
    assignee: z.union([z.enum(['me', 'unassigned']), z.string().min(1).max(255)]).optional(),
    overdue: z.enum(['true', 'false']).optional(),
    // Wiedervorlage: zurückgestellte Tickets in der Ansicht „Offen“ standardmäßig ausblenden
    snoozed: z.enum(['hide', 'only', 'all']).default('hide'),
    site: uuid.optional(),
    q: z.string().max(100).optional(),
    sort: z.enum(Object.keys(SORTS) as [keyof typeof SORTS, ...(keyof typeof SORTS)[]]).default('priority'),
  })
  .strict();

const IdParam = z.object({ id: uuid }).strict();
const AssignBody = z.object({ assigneeSub: z.string().min(1).max(255).nullable(), version: z.number().int().min(1) }).strict();
const SiteBody = z.object({ siteId: uuid, version: z.number().int().min(1) }).strict();
const PriorityBody = z.object({ priority, version: z.number().int().min(1) }).strict();
const SolutionBody = z.object({ solutionId: uuid, version: z.number().int().min(1) }).strict();
// Gruppenantrag: Einträge als umgesetzt markieren (oder zurücknehmen); all = alle offenen Einträge
const BeneficiaryDoneBody = z
  .object({ ids: z.array(uuid).min(1).max(500).optional(), all: z.literal(true).optional(), done: z.boolean() })
  .strict()
  .refine((b) => (b.ids ? 1 : 0) + (b.all ? 1 : 0) === 1, 'Entweder ids oder all angeben');

export async function supportRoutes(app: FastifyInstance, { pool }: { pool: pg.Pool }) {
  const support = requireRole(pool, 'first-level', 'admin');

  /** Kennzahlen über der Warteschlange; mit site nur für diese Dienststelle, wie die Liste darunter. */
  app.get('/api/support/stats', { preHandler: support }, async (req) => {
    const user = mustUser(req);
    const { site } = z.object({ site: uuid.optional() }).strict().parse(req.query);
    const { rows } = await pool.query(
      `SELECT count(*) FILTER (WHERE t.status = 'new')                                  AS new,
              count(*) FILTER (WHERE t.status = 'new' AND t.assignee_sub IS NULL)        AS unassigned,
              count(*) FILTER (WHERE NOT s.is_final AND t.assignee_sub = $1)            AS mine,
              count(*) FILTER (WHERE t.status = 'waiting_for_user')                     AS waiting_for_user,
              count(*) FILTER (WHERE NOT s.is_final AND t.status <> 'resolved' AND t.due_at < now()) AS overdue,
              count(*) FILTER (WHERE NOT s.is_final AND t.priority = 'critical')        AS critical,
              count(*) FILTER (WHERE t.resolved_at > now() - interval '7 days')         AS resolved_7d,
              count(*) FILTER (WHERE NOT s.is_final AND t.snoozed_until > now())        AS snoozed
         FROM tickets t JOIN ticket_statuses s ON s.code = t.status
        WHERE ${siteSql(2)} AND ($3::uuid IS NULL OR t.site_id = $3)`,
      [user.sub, siteIds(await scopeOf(pool, user)), site ?? null],
    );
    return rows[0];
  });

  app.get('/api/support/tickets', { preHandler: support }, async (req) => {
    const user = mustUser(req);
    const q = QueueQuery.parse(req.query);
    const params: unknown[] = [siteIds(await scopeOf(pool, user))];
    const where: string[] = [siteSql(1)];
    const add = (sql: string, v: unknown) => {
      params.push(v);
      where.push(sql.replace('?', `$${params.length}`));
    };
    if (q.view === 'open') where.push('NOT s.is_final');
    if (q.view === 'final') where.push('s.is_final');
    if (q.status) add('t.status = ?', q.status);
    if (q.priority) add('t.priority = ?', q.priority);
    if (q.site) add('t.site_id = ?', q.site);
    if (q.category) add('t.category_id = ?', q.category);
    if (q.assignee === 'me') add('t.assignee_sub = ?', user.sub);
    else if (q.assignee === 'unassigned') where.push('t.assignee_sub IS NULL');
    else if (q.assignee) add('t.assignee_sub = ?', q.assignee);
    if (q.snoozed === 'only') where.push('t.snoozed_until > now()');
    else if (q.snoozed === 'hide' && q.view === 'open') where.push('(t.snoozed_until IS NULL OR t.snoozed_until <= now())');
    if (q.overdue === 'true') where.push(`NOT s.is_final AND t.status <> 'resolved' AND t.due_at < now()`);
    if (q.q && q.q.trim()) {
      const term = `%${likeEscape(q.q.trim())}%`;
      params.push(term);
      const i = params.length;
      where.push(`(t.title ILIKE $${i} OR t.number ILIKE $${i} OR rp.display_name ILIKE $${i})`);
    }
    const whereSql = where.join(' AND ');
    const count = await pool.query<{ n: string }>(`SELECT count(*) AS n ${TICKET_LIST_JOINS} WHERE ${whereSql}`, params);
    params.push(q.pageSize, (q.page - 1) * q.pageSize);
    const { rows } = await pool.query(
      `SELECT ${TICKET_LIST_COLUMNS} ${TICKET_LIST_JOINS} WHERE ${whereSql}
        ORDER BY ${SORTS[q.sort]} LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params,
    );
    return { items: rows, total: Number(count.rows[0]?.n ?? 0), page: q.page, pageSize: q.pageSize };
  });

  /** Mögliche Bearbeitende: Konten der sichtbaren Dienststellen (site_ids null = darf Tickets aller Dienststellen übernehmen). */
  app.get('/api/support/agents', { preHandler: support }, async (req) => {
    const user = mustUser(req);
    const { rows } = await pool.query(
      `SELECT p.sub, p.display_name, p.email,
              CASE WHEN 'admin' = ANY(p.roles)
                     OR EXISTS (SELECT 1 FROM staff_sites s WHERE s.sub = p.sub AND s.sees_all) THEN NULL
                   ELSE ARRAY(SELECT s.site_id FROM staff_sites s WHERE s.sub = p.sub UNION SELECT unnest(s.also) FROM staff_sites s WHERE s.sub = p.sub) END AS site_ids
         FROM user_profiles p
        WHERE p.roles && ARRAY['first-level','admin']::text[]
          AND ($1::uuid[] IS NULL OR p.sub = $2
               OR EXISTS (SELECT 1 FROM user_sites us WHERE us.sub = p.sub AND us.site_id = ANY($1)))
        ORDER BY p.display_name`, [siteIds(await scopeOf(pool, user)), user.sub]);
    return rows;
  });

  app.get('/api/support/solutions', { preHandler: support }, async (req) => {
    const { category } = z.object({ category: z.string().regex(/^[a-z0-9-]{2,40}$/).optional() }).parse(req.query);
    const { rows } = await pool.query(
      `SELECT t.id, t.category_id, t.title, t.body, t.site_id FROM standard_solutions t
        WHERE t.active AND ($1::text IS NULL OR t.category_id = $1 OR t.category_id IS NULL) AND ${contentSql(2)} ORDER BY t.title`,
      [category ?? null, siteIds(await scopeOf(pool, mustUser(req)))],
    );
    return rows;
  });

  // ---- Zuweisen / Annehmen -------------------------------------------------
  app.post('/api/support/tickets/:id/assign', { preHandler: support }, async (req) => {
    const user = mustUser(req);
    const { id } = IdParam.parse(req.params);
    const body = AssignBody.parse(req.body);
    return withTx(pool, async (c) => {
      const t = await lockTicketForSupport(c, id, user);
      if (t.version !== body.version) throw conflict();
      if (body.assigneeSub) await assertAssignable(c, body.assigneeSub, t.site_id);
      // Annahme eines neuen Tickets setzt es automatisch auf "In Bearbeitung"
      const autoStart = t.status === 'new' && body.assigneeSub !== null;
      const { rows } = await c.query<{ version: number }>(
        `UPDATE tickets SET assignee_sub = $2,
                status = CASE WHEN $3::boolean THEN 'in_progress' ELSE status END,
                version = version + 1, updated_at = now()
          WHERE id = $1 RETURNING version`,
        [id, body.assigneeSub, autoStart],
      );
      await addEvent(c, id, user.sub, 'assigned', t.assignee_sub, body.assigneeSub);
      if (autoStart) {
        await addEvent(c, id, user.sub, 'status', 'new', 'in_progress');
        await markFirstResponse(c, t, user);           // Übernahme zählt als erste Reaktion
      }
      await writeAudit(c, req, {
        action: 'ticket.assign', entityType: 'ticket', entityId: t.number,
        details: { from: t.assignee_sub, to: body.assigneeSub },
      });
      return { version: rows[0]!.version };
    });
  });

  // ---- An eine andere Dienststelle weitergeben ------------------------------
  app.post('/api/support/tickets/:id/site', { preHandler: requireRight(pool, 'transfer', 'write') }, async (req) => {
    if (!sitesOn()) throw new HttpError(409, SITES_OFF, 'sites_off');
    const user = mustUser(req);
    const { id } = IdParam.parse(req.params);
    const body = SiteBody.parse(req.body);
    return withTx(pool, async (c) => {
      const t = await lockTicketForSupport(c, id, user);
      await assertTicketRight(pool, req, 'transfer', 'write', t.site_id);
      if (t.version !== body.version) throw conflict();
      const st = await c.query<{ is_final: boolean }>('SELECT is_final FROM ticket_statuses WHERE code = $1', [t.status]);
      if (st.rows[0]?.is_final) throw new HttpError(422, 'Das Ticket ist abgeschlossen', 'ticket_final');
      const sites = (await c.query<{ id: string; name: string; active: boolean }>(
        'SELECT id, name, active FROM sites WHERE id = $1 OR id = $2', [body.siteId, t.site_id])).rows;
      const from = sites.find((s) => s.id === t.site_id), to = sites.find((s) => s.id === body.siteId);
      if (!to?.active) throw new HttpError(422, 'Diese Dienststelle gibt es nicht (mehr). Bitte neu laden.', 'invalid_site');
      if (to.id === t.site_id) throw new HttpError(422, 'Das Ticket gehört bereits zu dieser Dienststelle', 'same_site');
      // Fristen nach den Regeln der neuen Dienststelle; Wiedervorlage aufheben, damit sie das Ticket sofort in der Warteschlange hat
      const created = (await c.query<{ created_at: Date }>('SELECT created_at FROM tickets WHERE id = $1', [id])).rows[0]!.created_at;
      const sla = await slaFor(c, t.priority as z.infer<typeof priority>, created, to.id);
      const { rows } = await c.query<{ version: number }>(
        `UPDATE tickets SET site_id = $2, response_due_at = $3, due_at = $4, snoozed_until = NULL, version = version + 1, updated_at = now()
          WHERE id = $1 RETURNING version`, [id, to.id, sla.responseDueAt, sla.dueAt]);
      await addEvent(c, id, user.sub, 'site', from?.name ?? null, to.name);
      const unassigned = await unassignHidden(c, req, { ticketId: id });
      await writeAudit(c, req, {
        action: 'ticket.site', entityType: 'ticket', entityId: t.number,
        details: { from: from?.name ?? null, to: to.name, siteId: to.id, unassigned: unassigned > 0 },
      });
      return { version: rows[0]!.version + unassigned, visible: seesSite(await scopeOf(pool, user), to.id) };
    });
  });

  // ---- Priorität ändern (SLA wird neu berechnet) --------------------------
  app.post('/api/support/tickets/:id/priority', { preHandler: support }, async (req) => {
    const user = mustUser(req);
    const { id } = IdParam.parse(req.params);
    const body = PriorityBody.parse(req.body);
    return withTx(pool, async (c) => {
      const t = await lockTicketForSupport(c, id, user);
      if (t.version !== body.version) throw conflict();
      const created = await c.query<{ created_at: Date }>('SELECT created_at FROM tickets WHERE id = $1', [id]);
      const sla = await slaFor(c, body.priority, created.rows[0]!.created_at, t.site_id);
      const { rows } = await c.query<{ version: number }>(
        `UPDATE tickets SET priority = $2, response_due_at = $3, due_at = $4, version = version + 1, updated_at = now()
          WHERE id = $1 RETURNING version`,
        [id, body.priority, sla.responseDueAt, sla.dueAt],
      );
      await addEvent(c, id, user.sub, 'priority', t.priority, body.priority);
      await writeAudit(c, req, {
        action: 'ticket.priority', entityType: 'ticket', entityId: t.number, details: { from: t.priority, to: body.priority },
      });
      return { version: rows[0]!.version };
    });
  });

  // ---- Gruppenantrag: Umsetzung je Person/Abteilung abhaken -----------------
  app.post('/api/support/tickets/:id/beneficiaries', {
    preHandler: support,
    config: { rateLimit: { max: 120, timeWindow: '1 minute' } },
  }, async (req) => {
    const user = mustUser(req);
    const { id } = IdParam.parse(req.params);
    const body = BeneficiaryDoneBody.parse(req.body);
    return withTx(pool, async (c) => {
      const t = await lockTicketForSupport(c, id, user);
      const st = await c.query<{ is_final: boolean }>('SELECT is_final FROM ticket_statuses WHERE code = $1', [t.status]);
      if (st.rows[0]?.is_final) throw new HttpError(422, 'Das Ticket ist abgeschlossen', 'ticket_final');
      if (t.status === 'waiting_for_approval') {
        throw new HttpError(422, 'Vor der Freigabe kann nichts umgesetzt werden', 'approval_pending');
      }
      const upd = await c.query(
        `UPDATE ticket_beneficiaries
            SET done_at = CASE WHEN $3::boolean THEN now() ELSE NULL END,
                done_by_sub = CASE WHEN $3::boolean THEN $4 ELSE NULL END
          WHERE ticket_id = $1
            AND ($2::uuid[] IS NULL OR id = ANY($2::uuid[]))
            AND (done_at IS NULL) = $3::boolean`,
        [id, body.ids ?? null, body.done, user.sub],
      );
      const changed = upd.rowCount ?? 0;
      const cnt = await c.query<{ done: number; total: number }>(
        'SELECT count(*) FILTER (WHERE done_at IS NOT NULL)::int AS done, count(*)::int AS total FROM ticket_beneficiaries WHERE ticket_id = $1',
        [id],
      );
      const { done, total } = cnt.rows[0] ?? { done: 0, total: 0 };
      if (total === 0) throw notFound();
      if (changed > 0) {
        await addEvent(c, id, user.sub, 'beneficiary', null, `${done} von ${total}`);
        await c.query('UPDATE tickets SET updated_at = now() WHERE id = $1', [id]);
        await writeAudit(c, req, {
          action: 'ticket.beneficiary', entityType: 'ticket', entityId: t.number,
          details: { done: body.done, changed, progress: `${done}/${total}` },
        });
      }
      return { changed, done, total };
    });
  });

  // ---- Standardlösung anwenden --------------------------------------------
  app.post('/api/support/tickets/:id/apply-solution', { preHandler: support }, async (req) => {
    const user = mustUser(req);
    const { id } = IdParam.parse(req.params);
    const body = SolutionBody.parse(req.body);
    return withTx(pool, async (c) => {
      const t = await lockTicketForSupport(c, id, user);
      if (t.version !== body.version) throw conflict();
      const sol = (await c.query<Solution>(
        'SELECT title, body, site_id FROM standard_solutions WHERE id = $1 AND active', [body.solutionId])).rows[0];
      if (!sol) throw notFound();
      return { version: await applySolution(c, req, user, t, sol, body.solutionId) };
    });
  });
}
