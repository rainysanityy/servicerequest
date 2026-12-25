import type { FastifyInstance, FastifyRequest } from 'fastify';
import type pg from 'pg';
import { z } from 'zod';
import { getAccessLock, saveAccessLock } from '../accessLock.js';
import { mustUser, requireRole, type AuthUser } from '../auth.js';
import { writeAudit } from '../audit.js';
import { withTx } from '../db.js';
import { ACTIVE_DELEGATION, todayBerlin } from '../delegation.js';
import { fillPlaceholders } from '../placeholders.js';
import { addEvent, lockTicketForSupport, markFirstResponse, primaryRole, type TicketRow } from '../ticketService.js';
import { assertAssignable, scopeOf, seesSite, siteIds, assertManages, contentSql } from '../siteAccess.js';
import { assertSite } from '../sites.js';
import { conflict, HttpError, line, notFound, priority, text, uuid } from '../util.js';
import { isVerifiedApprover, isVerifiedApproverEmail } from './approvers.js';
import { allowedTargets, loadTransitions, slaFor, statusTimestampsSql } from '../workflow.js';

/**
 * Komfortfunktionen: Zufriedenheit, Vertretung bei Freigaben, Wiedervorlage, Antwortvorlagen,
 * Sammelaktionen und geplante Wartungsfenster. Hintergrundteil in scheduler.ts.
 */
const IdParam = z.object({ id: uuid }).strict();
const email = z.string().trim().toLowerCase().max(254).email();
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

const Feedback = z.object({ rating: z.number().int().min(1).max(5), comment: text(0, 1000).default('') }).strict();
const Delegation = z.object({ delegateEmail: email, fromDate: isoDate.optional(), untilDate: isoDate.nullable().default(null) }).strict();
const Snooze = z.object({
  until: z.string().datetime({ offset: true }).nullable(),
  note: text(0, 300).default(''),
  version: z.number().int().min(1),
}).strict();
const Bulk = z.object({
  ids: z.array(uuid).min(1).max(100),
  action: z.enum(['assign', 'priority', 'solution', 'snooze']),
  assigneeSub: z.string().min(1).max(255).nullable().optional(),
  priority: priority.optional(),
  solutionId: uuid.optional(),
  until: z.string().datetime({ offset: true }).nullable().optional(),
  note: text(0, 300).default(''),
}).strict();
const Template = z.object({ title: line(1, 120), body: text(1, 5000), active: z.boolean().default(true), sortOrder: z.number().int().min(0).max(10_000).default(0), siteId: uuid.nullable().default(null) }).strict();
const Maintenance = z.object({
  startsAt: z.string().datetime({ offset: true }),
  endsAt: z.string().datetime({ offset: true }),
  message: text(1, 500),
  announceDays: z.number().int().min(0).max(30).default(3),
  lockAccess: z.boolean().default(true),
}).strict();

export async function qolRoutes(app: FastifyInstance, { pool, allowedEmailDomains }: { pool: pg.Pool; allowedEmailDomains: string[] }) {
  const anyRole = requireRole(pool, 'user', 'first-level', 'admin');
  const support = requireRole(pool, 'first-level', 'admin');
  const admin = requireRole(pool, 'admin');
  const siteAdmin = requireRole(pool, 'admin', 'site-admin');

  /* ======================================================== Zufriedenheit */
  app.post('/api/tickets/:id/feedback', { preHandler: anyRole, config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (req, reply) => {
    const user = mustUser(req);
    const { id } = IdParam.parse(req.params);
    const body = Feedback.parse(req.body);
    await withTx(pool, async (c) => {
      const t = (await c.query<{ number: string; requester_sub: string; status: string; merged_into: string | null; anonymized: boolean }>(
        'SELECT number, requester_sub, status, merged_into, anonymized FROM tickets WHERE id = $1 FOR UPDATE', [id])).rows[0];
      if (!t || t.requester_sub !== user.sub || t.anonymized) throw notFound();
      if (!['resolved', 'closed'].includes(t.status) || t.merged_into) {
        throw new HttpError(422, 'Eine Bewertung ist erst nach der Lösung möglich', 'feedback_not_allowed');
      }
      const ins = await c.query(
        'INSERT INTO ticket_feedback (ticket_id, rating, comment) VALUES ($1, $2, NULLIF($3, \'\')) ON CONFLICT (ticket_id) DO NOTHING', [id, body.rating, body.comment.trim()]);
      if (!ins.rowCount) throw new HttpError(409, 'Für dieses Ticket gibt es bereits eine Bewertung', 'feedback_exists');
      await writeAudit(c, req, { action: 'ticket.feedback', entityType: 'ticket', entityId: t.number, details: { rating: body.rating, withComment: !!body.comment.trim() } });
    });
    reply.code(201);
    return { ok: true };
  });

  app.get('/api/tickets/:id/feedback', { preHandler: anyRole }, async (req) => {
    const user = mustUser(req);
    const { id } = IdParam.parse(req.params);
    const t = (await pool.query<{ requester_sub: string; status: string; merged_into: string | null; site_id: string | null }>(
      'SELECT requester_sub, status, merged_into, site_id FROM tickets WHERE id = $1', [id])).rows[0];
    if (!t || (t.requester_sub !== user.sub && !seesSite(await scopeOf(pool, user), t.site_id))) throw notFound();
    const f = (await pool.query<{ rating: number; comment: string | null; created_at: Date }>(
      'SELECT rating, comment, created_at FROM ticket_feedback WHERE ticket_id = $1', [id])).rows[0] ?? null;
    return {
      feedback: f,
      canRate: !f && t.requester_sub === user.sub && ['resolved', 'closed'].includes(t.status) && !t.merged_into,
    };
  });

  /* ======================================================== Vertretung */
  app.get('/api/approvals/delegation', { preHandler: anyRole }, async (req) => {
    const user = mustUser(req);
    const me = (user.email ?? '').toLowerCase();
    if (!me) return { mine: null, forOthers: [] };
    const mine = (await pool.query(
      `SELECT d.delegate_email, to_char(d.from_date, 'YYYY-MM-DD') AS from_date, to_char(d.until_date, 'YYYY-MM-DD') AS until_date,
              (${ACTIVE_DELEGATION}) AS active, p.display_name AS delegate_name
         FROM approval_delegations d LEFT JOIN user_profiles p ON lower(p.email) = d.delegate_email
        WHERE d.approver_email = $1`, [me])).rows[0] ?? null;
    const forOthers = (await pool.query(
      `SELECT d.approver_email, to_char(d.from_date, 'YYYY-MM-DD') AS from_date, to_char(d.until_date, 'YYYY-MM-DD') AS until_date,
              (${ACTIVE_DELEGATION}) AS active, p.display_name AS approver_name
         FROM approval_delegations d LEFT JOIN user_profiles p ON lower(p.email) = d.approver_email
        WHERE d.delegate_email = $1 ORDER BY d.from_date`, [me])).rows;
    return { mine, forOthers };
  });

  app.put('/api/approvals/delegation', { preHandler: anyRole, config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (req) => {
    const user = mustUser(req);
    const me = (user.email ?? '').toLowerCase();
    if (!me) throw new HttpError(422, 'Ihr Konto hat keine E-Mail-Adresse', 'no_email');
    const b = Delegation.parse(req.body);
    if (b.delegateEmail === me) throw new HttpError(422, 'Sie können sich nicht selbst als Vertretung eintragen', 'delegate_self');
    const domain = b.delegateEmail.split('@')[1] ?? '';
    if (allowedEmailDomains.length && !allowedEmailDomains.some((d) => domain === d || domain.endsWith(`.${d}`))) {
      throw new HttpError(422, `Vertretung nur mit dienstlicher Adresse (${allowedEmailDomains.map((d) => `@${d}`).join(', ')})`, 'delegate_domain');
    }
    const today = todayBerlin();
    const from = b.fromDate ?? today;
    if (b.untilDate && b.untilDate < from) throw new HttpError(422, '„Bis“ liegt vor „Ab“', 'delegate_dates');
    if (b.untilDate && b.untilDate < today) throw new HttpError(422, '„Bis“ liegt in der Vergangenheit', 'delegate_dates');
    if (!(await isVerifiedApprover(pool, user.sub))) {
      throw new HttpError(403, 'Eine Vertretung können nur freigeschaltete Abteilungsleitungen eintragen', 'approver_not_verified');
    }
    if (!(await isVerifiedApproverEmail(pool, b.delegateEmail))) {
      throw new HttpError(422, 'Die Vertretung muss selbst als Abteilungsleitung freigeschaltet sein', 'delegate_not_verified');
    }
    // Ketten vermeiden: wer selbst gerade vertreten wird, kann nicht vertreten
    const chain = await pool.query(`SELECT 1 FROM approval_delegations d WHERE d.approver_email = $1 AND ${ACTIVE_DELEGATION}`, [b.delegateEmail]);
    if (chain.rowCount) throw new HttpError(422, 'Diese Person hat selbst gerade eine Vertretung eingetragen – bitte jemand anderen wählen', 'delegate_chain');
    await withTx(pool, async (c) => {
      await c.query(
        `INSERT INTO approval_delegations (approver_email, delegate_email, from_date, until_date) VALUES ($1, $2, $3, $4)
         ON CONFLICT (approver_email) DO UPDATE SET delegate_email = EXCLUDED.delegate_email, from_date = EXCLUDED.from_date,
                                                   until_date = EXCLUDED.until_date, created_at = now()`,
        [me, b.delegateEmail, from, b.untilDate]);
      // Bereits offene Freigaben der Vertretung melden, wenn die Vertretung heute gilt
      if (from <= today) {
        await c.query(
          `SELECT notify_user(u.sub, a.ticket_id, 'approval_requested', $3, 'Freigabe in Vertretung für ' || $4 || ' offen')
             FROM ticket_approvals a JOIN tickets t ON t.id = a.ticket_id JOIN user_profiles u ON lower(u.email) = $2
            WHERE a.approver_email = $1 AND a.state = 'pending' AND t.status = 'waiting_for_approval' AND t.requester_sub <> u.sub`,
          [me, b.delegateEmail, user.sub, user.name || me]);
      }
      await writeAudit(c, req, { action: 'approval.delegation.set', entityType: 'user', entityId: user.username, details: { delegate: b.delegateEmail, from, until: b.untilDate } });
    });
    return { ok: true };
  });

  app.post('/api/approvals/delegation/delete', { preHandler: anyRole }, async (req) => {
    const user = mustUser(req);
    const me = (user.email ?? '').toLowerCase();
    const r = await pool.query('DELETE FROM approval_delegations WHERE approver_email = $1', [me]);
    if (r.rowCount) await writeAudit(pool, req, { action: 'approval.delegation.clear', entityType: 'user', entityId: user.username, details: {} });
    return { ok: true };
  });

  /* ======================================================== Wiedervorlage */
  app.post('/api/support/tickets/:id/snooze', { preHandler: support }, async (req) => {
    const user = mustUser(req);
    const { id } = IdParam.parse(req.params);
    const b = Snooze.parse(req.body);
    return withTx(pool, async (c) => {
      const t = await lockTicketForSupport(c, id, user);
      if (t.version !== b.version) throw conflict();
      return { version: await snooze(c, req, user, t, b.until, b.note) };
    });
  });

  /* ======================================================== Sammelaktionen */
  app.post('/api/support/tickets/bulk', { preHandler: support, config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (req) => {
    const user = mustUser(req);
    const b = Bulk.parse(req.body);
    if (b.action === 'assign' && b.assigneeSub === undefined) throw new HttpError(400, 'assigneeSub fehlt', 'bad_request');
    if (b.action === 'priority' && !b.priority) throw new HttpError(400, 'priority fehlt', 'bad_request');
    if (b.action === 'solution' && !b.solutionId) throw new HttpError(400, 'solutionId fehlt', 'bad_request');
    if (b.action === 'snooze' && b.until === undefined) throw new HttpError(400, 'until fehlt', 'bad_request');
    const sol = b.solutionId
      ? (await pool.query<Solution>('SELECT title, body, site_id FROM standard_solutions WHERE id = $1 AND active', [b.solutionId])).rows[0]
      : undefined;
    if (b.action === 'solution' && !sol) throw notFound();

    const results: { id: string; number?: string; ok: boolean; error?: string }[] = [];
    for (const id of [...new Set(b.ids)]) {
      try {
        const number = await withTx(pool, async (c) => {
          const t = await lockTicketForSupport(c, id, user);
          const st = (await c.query<{ is_final: boolean }>('SELECT is_final FROM ticket_statuses WHERE code = $1', [t.status])).rows[0];
          if (st?.is_final) throw new HttpError(422, 'abgeschlossen', 'ticket_final');
          if (b.action === 'assign') {
            if (b.assigneeSub) await assertAssignable(c, b.assigneeSub, t.site_id);
            const autoStart = t.status === 'new' && b.assigneeSub !== null;
            await c.query(
              `UPDATE tickets SET assignee_sub = $2, status = CASE WHEN $3::boolean THEN 'in_progress' ELSE status END,
                      version = version + 1, updated_at = now() WHERE id = $1`, [id, b.assigneeSub ?? null, autoStart]);
            if (t.assignee_sub !== (b.assigneeSub ?? null)) await addEvent(c, id, user.sub, 'assigned', t.assignee_sub, b.assigneeSub ?? null);
            if (autoStart) { await addEvent(c, id, user.sub, 'status', 'new', 'in_progress'); await markFirstResponse(c, t, user); }
            await writeAudit(c, req, { action: 'ticket.assign', entityType: 'ticket', entityId: t.number, details: { from: t.assignee_sub, to: b.assigneeSub ?? null, bulk: true } });
          } else if (b.action === 'priority') {
            const created = (await c.query<{ created_at: Date }>('SELECT created_at FROM tickets WHERE id = $1', [id])).rows[0]!.created_at;
            const sla = await slaFor(c, b.priority!, created, t.site_id);
            await c.query(`UPDATE tickets SET priority = $2, response_due_at = $3, due_at = $4, version = version + 1, updated_at = now() WHERE id = $1`,
              [id, b.priority, sla.responseDueAt, sla.dueAt]);
            if (t.priority !== b.priority) await addEvent(c, id, user.sub, 'priority', t.priority, b.priority!);
            await writeAudit(c, req, { action: 'ticket.priority', entityType: 'ticket', entityId: t.number, details: { from: t.priority, to: b.priority, bulk: true } });
          } else if (b.action === 'solution') {
            await applySolution(c, req, user, t, sol!, b.solutionId!);
          } else {
            await snooze(c, req, user, t, b.until ?? null, b.note);
          }
          return t.number;
        });
        results.push({ id, number, ok: true });
      } catch (e) {
        results.push({ id, ok: false, error: e instanceof HttpError ? e.message : 'Fehler' });
      }
    }
    return { results, ok: results.filter((r) => r.ok).length, failed: results.filter((r) => !r.ok).length };
  });

  /* ======================================================== Antwortvorlagen */
  app.get('/api/support/reply-templates', { preHandler: support }, async (req) =>
    ({ items: (await pool.query(`SELECT t.id, t.title, t.body, t.site_id FROM reply_templates t WHERE t.active AND ${contentSql(1)} ORDER BY t.sort_order, t.title`,
      [siteIds(await scopeOf(pool, mustUser(req)))])).rows }));
  const templateSite = async (id: string) => {
    const r = (await pool.query<{ site_id: string | null }>('SELECT site_id FROM reply_templates WHERE id = $1', [id])).rows[0];
    if (!r) throw notFound();
    return r.site_id;
  };
  app.get('/api/admin/reply-templates', { preHandler: siteAdmin }, async (req) =>
    ({ items: (await pool.query(`SELECT t.id, t.title, t.body, t.active, t.sort_order, t.site_id, t.updated_at FROM reply_templates t WHERE ${contentSql(1)} ORDER BY t.sort_order, t.title`,
      [siteIds(await scopeOf(pool, mustUser(req)))])).rows }));
  app.post('/api/admin/reply-templates', { preHandler: siteAdmin }, async (req, reply) => {
    const b = Template.parse(req.body);
    await assertManages(pool, req, b.siteId);
    const id = await withTx(pool, async (c) => {
      await assertSite(c, b.siteId);
      const r = await c.query<{ id: string }>('INSERT INTO reply_templates (title, body, active, sort_order, site_id) VALUES ($1,$2,$3,$4,$5) RETURNING id', [b.title, b.body, b.active, b.sortOrder, b.siteId]);
      await writeAudit(c, req, { action: 'admin.reply_template.create', entityType: 'reply_template', entityId: r.rows[0]!.id, details: { title: b.title } });
      return r.rows[0]!.id;
    });
    reply.code(201);
    return { id };
  });
  app.put('/api/admin/reply-templates/:id', { preHandler: siteAdmin }, async (req) => {
    const { id } = IdParam.parse(req.params);
    const b = Template.parse(req.body);
    await assertManages(pool, req, b.siteId, await templateSite(id));
    return withTx(pool, async (c) => {
      await assertSite(c, b.siteId);
      const r = await c.query('UPDATE reply_templates SET title=$2, body=$3, active=$4, sort_order=$5, site_id=$6, updated_at=now() WHERE id=$1', [id, b.title, b.body, b.active, b.sortOrder, b.siteId]);
      if (!r.rowCount) throw notFound();
      await writeAudit(c, req, { action: 'admin.reply_template.update', entityType: 'reply_template', entityId: id, details: { title: b.title, active: b.active } });
      return { ok: true };
    });
  });
  app.post('/api/admin/reply-templates/:id/delete', { preHandler: siteAdmin }, async (req) => {
    const { id } = IdParam.parse(req.params);
    await assertManages(pool, req, await templateSite(id));
    return withTx(pool, async (c) => {
      const r = await c.query<{ title: string }>('DELETE FROM reply_templates WHERE id = $1 RETURNING title', [id]);
      if (!r.rowCount) throw notFound();
      await writeAudit(c, req, { action: 'admin.reply_template.delete', entityType: 'reply_template', entityId: id, details: { title: r.rows[0]!.title } });
      return { ok: true };
    });
  });

  /* ======================================================== Wartungsfenster */
  app.get('/api/admin/maintenance', { preHandler: admin }, async () => ({
    items: (await pool.query(
      `SELECT id, starts_at, ends_at, message, announce_days, lock_access, state, locked_by_window, created_by, created_at
         FROM maintenance_windows WHERE state IN ('planned', 'active') OR ends_at > now() - interval '30 days'
        ORDER BY starts_at DESC LIMIT 50`)).rows,
  }));
  app.post('/api/admin/maintenance', { preHandler: admin, config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (req, reply) => {
    const user = mustUser(req);
    const b = Maintenance.parse(req.body);
    const s = new Date(b.startsAt), e = new Date(b.endsAt);
    if (e <= s) throw new HttpError(422, 'Das Ende muss nach dem Beginn liegen', 'maintenance_dates');
    if (e.getTime() <= Date.now()) throw new HttpError(422, 'Das Ende liegt in der Vergangenheit', 'maintenance_dates');
    if (e.getTime() - s.getTime() > 7 * 86_400_000) throw new HttpError(422, 'Ein Wartungsfenster darf höchstens 7 Tage dauern', 'maintenance_dates');
    const overlap = await pool.query(`SELECT 1 FROM maintenance_windows WHERE state IN ('planned','active') AND starts_at < $2 AND ends_at > $1`, [s, e]);
    if (overlap.rowCount) throw new HttpError(422, 'Es gibt bereits ein Wartungsfenster in diesem Zeitraum', 'maintenance_overlap');
    const id = await withTx(pool, async (c) => {
      const r = await c.query<{ id: string }>(
        `INSERT INTO maintenance_windows (starts_at, ends_at, message, announce_days, lock_access, created_by) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
        [s, e, b.message, b.announceDays, b.lockAccess, user.name || user.username]);
      await writeAudit(c, req, { action: 'admin.maintenance.plan', entityType: 'maintenance', entityId: r.rows[0]!.id, details: { startsAt: b.startsAt, endsAt: b.endsAt, lockAccess: b.lockAccess } });
      return r.rows[0]!.id;
    });
    reply.code(201);
    return { id };
  });
  /** Absagen (geplant) bzw. vorzeitig beenden (aktiv) – eine vom Fenster gesetzte Sperre wird aufgehoben. */
  app.post('/api/admin/maintenance/:id/cancel', { preHandler: admin }, async (req) => {
    const { id } = IdParam.parse(req.params);
    return withTx(pool, async (c) => {
      const w = (await c.query<{ state: string; locked_by_window: boolean }>('SELECT state, locked_by_window FROM maintenance_windows WHERE id = $1 FOR UPDATE', [id])).rows[0];
      if (!w) throw notFound();
      if (!['planned', 'active'].includes(w.state)) throw new HttpError(422, 'Dieses Wartungsfenster ist bereits beendet', 'maintenance_done');
      await c.query(`UPDATE maintenance_windows SET state = $2 WHERE id = $1`, [id, w.state === 'active' ? 'done' : 'cancelled']);
      if (w.state === 'active' && w.locked_by_window) {
        const lock = await getAccessLock(c, true);
        if (lock.enabled && lock.byName === 'Wartungsfenster') {
          await saveAccessLock(c, lock.resume ?? { enabled: false, message: '', since: null, byName: null });
          await c.query('UPDATE account_lifecycle SET tracked_since = now() WHERE locked_at IS NULL');
        }
      }
      await writeAudit(c, req, { action: w.state === 'active' ? 'admin.maintenance.end' : 'admin.maintenance.cancel', entityType: 'maintenance', entityId: id, details: {} });
      return { ok: true };
    });
  });
}

/** Wiedervorlage setzen (until) oder aufheben (null). */
async function snooze(c: pg.PoolClient, req: FastifyRequest, user: AuthUser, t: { id: string; number: string }, until: string | null, note: string): Promise<number> {
  if (until) {
    const d = new Date(until);
    if (d.getTime() <= Date.now() + 60_000) throw new HttpError(422, 'Die Wiedervorlage muss in der Zukunft liegen', 'snooze_past');
    if (d.getTime() > Date.now() + 180 * 86_400_000) throw new HttpError(422, 'Höchstens 180 Tage zurückstellen', 'snooze_far');
  }
  const r = await c.query<{ version: number }>(
    `UPDATE tickets SET snoozed_until = $2, snooze_note = NULLIF($3, ''), version = version + 1, updated_at = now() WHERE id = $1 RETURNING version`,
    [t.id, until, until ? note.trim() : '']);
  await addEvent(c, t.id, user.sub, 'snoozed', null, until);
  await writeAudit(c, req, { action: until ? 'ticket.snooze' : 'ticket.unsnooze', entityType: 'ticket', entityId: t.number, details: { until } });
  return r.rows[0]!.version;
}

export interface Solution { title: string; body: string; /** null = für alle Dienststellen */ site_id: string | null }

/** Standardlösung anwenden (mit Platzhaltern) und auf „Gelöst“ setzen – auch für Sammelaktionen. */
export async function applySolution(
  c: pg.PoolClient, req: FastifyRequest, user: AuthUser,
  t: TicketRow,
  sol: Solution, solutionId: string,
): Promise<number> {
  if (sol.site_id && sol.site_id !== t.site_id) throw new HttpError(422, 'Diese Lösung gehört zu einer anderen Dienststelle', 'solution_other_site');
  const targets = allowedTargets(await loadTransitions(c), t.status, user, false);
  if (!targets.includes('resolved')) throw new HttpError(422, 'Aus dem aktuellen Status kann nicht auf „Gelöst“ gewechselt werden', 'invalid_transition');
  const ctx = (await c.query<{ requester_name: string | null; title: string; due_at: Date | null; item_name: string | null }>(
    `SELECT rp.display_name AS requester_name, t.title, t.due_at, ci.name AS item_name
       FROM tickets t LEFT JOIN user_profiles rp ON rp.sub = t.requester_sub LEFT JOIN catalog_items ci ON ci.id = t.catalog_item_id
      WHERE t.id = $1`, [t.id])).rows[0];
  const body = fillPlaceholders(sol.body, {
    name: ctx?.requester_name, number: t.number, title: ctx?.title, dueAt: ctx?.due_at, status: 'Gelöst', agent: user.name || user.username, item: ctx?.item_name,
  });
  await c.query('INSERT INTO ticket_comments (ticket_id, author_sub, author_role, body, internal) VALUES ($1,$2,$3,$4,false)',
    [t.id, user.sub, primaryRole(user), body]);
  await markFirstResponse(c, t, user);
  const { rows } = await c.query<{ version: number }>(
    `UPDATE tickets SET status = $2, ${statusTimestampsSql('$2')}, assignee_sub = COALESCE(assignee_sub, $3),
            snoozed_until = NULL, version = version + 1, updated_at = now()
      WHERE id = $1 RETURNING version`, [t.id, 'resolved', user.sub]);
  await addEvent(c, t.id, user.sub, 'solution', null, sol.title);
  await addEvent(c, t.id, user.sub, 'status', t.status, 'resolved');
  await writeAudit(c, req, { action: 'ticket.solution', entityType: 'ticket', entityId: t.number, details: { solution: solutionId, from: t.status } });
  return rows[0]!.version;
}
