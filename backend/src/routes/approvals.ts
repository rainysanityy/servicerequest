import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { z } from 'zod';
import { mustUser, requireRole } from '../auth.js';
import { writeAudit } from '../audit.js';
import { withTx } from '../db.js';
import { approverEmailsFor } from '../delegation.js';
import { isVerifiedApprover } from './approvers.js';
import { addEvent } from '../ticketService.js';
import { conflict, HttpError, notFound, text, uuid } from '../util.js';
import { statusTimestampsSql } from '../workflow.js';

const IdParam = z.object({ id: uuid }).strict();
const Decision = z.object({
  decision: z.enum(['approve', 'reject']),
  comment: text(0, 1000).default(''),
}).strict();

/**
 * Freigaben durch Vorgesetzte.
 * Zuordnung über die E-Mail-Adresse des angemeldeten Kontos (aus dem geprüften Token). Keycloak lässt
 * jede Adresse nur einmal zu und die Registrierung nur mit dienstlicher Domain; der Support sieht in der
 * Zeitleiste, welches Konto entschieden hat. Eigene Anfragen kann niemand freigeben.
 */
export async function approvalRoutes(app: FastifyInstance, { pool }: { pool: pg.Pool }) {
  const anyRole = requireRole(pool, 'user', 'first-level', 'admin');

  app.get('/api/approvals', { preHandler: anyRole }, async (req) => {
    const user = mustUser(req);
    if (!user.email) return { pending: [], decided: [], verified: false, waiting: 0 };
    const emails = await approverEmailsFor(pool, user.email);
    if (!(await isVerifiedApprover(pool, user.sub))) {
      // Noch nicht als Abteilungsleitung freigeschaltet: keine Antragsinhalte, nur die Anzahl
      const w = await pool.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM ticket_approvals a JOIN tickets t ON t.id = a.ticket_id
          WHERE a.state = 'pending' AND t.status = 'waiting_for_approval' AND a.approver_email = ANY($1::text[]) AND t.requester_sub <> $2`,
        [emails, user.sub]);
      return { pending: [], decided: [], verified: false, waiting: w.rows[0]?.n ?? 0 };
    }
    const pending = await pool.query(
      `SELECT t.id, t.number, t.title, t.description, t.priority, t.created_at, t.form_data, t.beneficiary_mode,
              NULLIF(a.approver_email, $3) AS on_behalf_of,
              ci.name AS item_name, ci.form_schema, c.name AS category_name,
              rp.display_name AS requester_name, rp.email AS requester_email
         FROM ticket_approvals a
         JOIN tickets t ON t.id = a.ticket_id
         JOIN categories c ON c.id = t.category_id
         LEFT JOIN catalog_items ci ON ci.id = t.catalog_item_id
         JOIN user_profiles rp ON rp.sub = t.requester_sub
        WHERE a.state = 'pending' AND t.status = 'waiting_for_approval'
          AND a.approver_email = ANY($1::text[]) AND t.requester_sub <> $2
        ORDER BY t.created_at`,
      [emails, user.sub, emails[0]],
    );
    const decided = await pool.query(
      `SELECT t.id, t.number, t.title, a.state, a.decided_at, a.comment, a.decided_for, rp.display_name AS requester_name
         FROM ticket_approvals a
         JOIN tickets t ON t.id = a.ticket_id
         JOIN user_profiles rp ON rp.sub = t.requester_sub
        WHERE a.decided_by_sub = $1 AND a.decided_via = 'approver' AND a.decided_at > now() - interval '90 days'
        ORDER BY a.decided_at DESC LIMIT 50`,
      [user.sub],
    );
    // Gruppenanträge: Vorgesetzte sehen, für wen genau die Freigabe gilt
    const ids = pending.rows.map((r: { id: string }) => r.id);
    const ben = ids.length
      ? await pool.query<{ ticket_id: string }>(
        `SELECT ticket_id, kind, name, personnel_no, email, member_count, include_future, note
           FROM ticket_beneficiaries WHERE ticket_id = ANY($1::uuid[]) ORDER BY ticket_id, position`,
        [ids],
      )
      : { rows: [] as { ticket_id: string }[] };
    const items = pending.rows.map((r: { id: string }) => ({
      ...r,
      beneficiaries: ben.rows.filter((b) => b.ticket_id === r.id),
    }));
    return { pending: items, decided: decided.rows, verified: true, waiting: items.length };
  });

  app.post('/api/approvals/:id/decision', { preHandler: anyRole, config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (req) => {
    const user = mustUser(req);
    const { id } = IdParam.parse(req.params);
    const body = Decision.parse(req.body);
    if (body.decision === 'reject' && body.comment.length < 3) {
      throw new HttpError(422, 'Bitte begründen Sie die Ablehnung', 'comment_required');
    }
    const email = (user.email ?? '').toLowerCase();

    return withTx(pool, async (c) => {
      const emails = await approverEmailsFor(c, email);
      const t = (await c.query<{ id: string; number: string; status: string; requester_sub: string }>(
        'SELECT id, number, status, requester_sub FROM tickets WHERE id = $1 FOR UPDATE', [id])).rows[0];
      const a = (await c.query<{ state: string; approver_email: string }>(
        'SELECT state, approver_email FROM ticket_approvals WHERE ticket_id = $1 FOR UPDATE', [id])).rows[0];
      // Fremde Freigaben nicht offenlegen (404 statt 403)
      if (!t || !a || !email || !emails.includes(a.approver_email)) throw notFound();
      const onBehalf = a.approver_email !== email ? a.approver_email : null;
      if (t.requester_sub === user.sub) throw new HttpError(403, 'Eigene Anfragen können Sie nicht freigeben', 'forbidden');
      if (!(await isVerifiedApprover(c, user.sub))) {
        throw new HttpError(403, 'Sie sind noch nicht als Abteilungsleitung freigeschaltet – bitte unter „Freigaben“ beantragen', 'approver_not_verified');
      }
      if (a.state !== 'pending' || t.status !== 'waiting_for_approval') throw conflict();

      const approved = body.decision === 'approve';
      const to = approved ? 'new' : 'rejected';
      // Zuerst die Freigabe entscheiden – der Status-Trigger vermerkt sonst "durch Support"
      await c.query(
        `UPDATE ticket_approvals SET state = $2, decided_by_sub = $3, decided_via = 'approver', comment = NULLIF($4, ''), decided_at = now(),
                decided_for = $5
          WHERE ticket_id = $1`,
        [id, approved ? 'approved' : 'rejected', user.sub, body.comment, onBehalf],
      );
      await c.query(
        `UPDATE tickets SET status = $2, ${statusTimestampsSql('$2')}, version = version + 1, updated_at = now() WHERE id = $1`,
        [id, to],
      );
      await addEvent(c, id, user.sub, 'approval', 'pending', approved ? 'approved' : 'rejected');
      await addEvent(c, id, user.sub, 'status', 'waiting_for_approval', to);
      const vertretung = onBehalf ? ` (in Vertretung für ${onBehalf})` : '';
      const note = approved
        ? `Freigabe erteilt${vertretung}.${body.comment ? ` ${body.comment}` : ''}`
        : `Freigabe abgelehnt${vertretung}: ${body.comment}`;
      await c.query(
        `INSERT INTO ticket_comments (ticket_id, author_sub, author_role, body, internal) VALUES ($1, $2, 'user', $3, false)`,
        [id, user.sub, note],
      );
      await writeAudit(c, req, {
        action: 'ticket.approval', entityType: 'ticket', entityId: t.number,
        details: { decision: body.decision, withComment: !!body.comment, onBehalfOf: onBehalf },
      });
      return { status: to };
    });
  });
}
