import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { z } from 'zod';
import { mustUser, requireRole } from '../auth.js';
import { writeAudit } from '../audit.js';
import { withTx } from '../db.js';
import { conflict, HttpError, line, notFound, text } from '../util.js';

type Db = pg.Pool | pg.PoolClient;

/**
 * Abteilungsleitung (Freigabeberechtigung) erst nach Freischaltung.
 * Wer Anträge freigeben will – auch in Vertretung –, beantragt die Freischaltung mit Angabe der Abteilung;
 * UHD oder Administration prüfen (z. B. Organigramm, Rückruf) und schalten frei. Der UHD entscheidet nicht über sich selbst,
 * die Administration darf alle freischalten – auch sich selbst (im Audit-Log als self vermerkt).
 * Bis dahin bleiben an die Person gerichtete Freigaben offen; der Support kann sie wie bisher stellvertretend entscheiden.
 */
export async function isVerifiedApprover(db: Db, sub: string): Promise<boolean> {
  const r = await db.query(`SELECT 1 FROM approver_verifications WHERE sub = $1 AND state = 'approved'`, [sub]);
  return (r.rowCount ?? 0) > 0;
}

export async function isVerifiedApproverEmail(db: Db, email: string): Promise<boolean> {
  const r = await db.query(
    `SELECT 1 FROM approver_verifications v JOIN user_profiles u ON u.sub = v.sub
      WHERE lower(u.email) = lower($1) AND v.state = 'approved'`, [email]);
  return (r.rowCount ?? 0) > 0;
}

const RequestBody = z.object({
  department: line(2, 120),
  note: text(0, 500).default(''),
}).strict();
const SubParam = z.object({ sub: z.string().min(1).max(255) }).strict();
const Decision = z.object({
  decision: z.enum(['approve', 'reject', 'revoke']),
  comment: text(0, 500).default(''),
}).strict();
const ListQuery = z.object({ state: z.enum(['requested', 'approved', 'rejected', 'revoked', 'all']).default('all') }).strict();

export async function approverRoutes(app: FastifyInstance, { pool }: { pool: pg.Pool }) {
  const anyRole = requireRole(pool, 'user', 'first-level', 'admin');
  const support = requireRole(pool, 'first-level', 'admin');

  /** Freigeschaltete Abteilungsleitungen – Vorschläge im Antragsformular. */
  app.get('/api/approvers', { preHandler: anyRole }, async () => {
    const { rows } = await pool.query(
      `SELECT u.display_name AS name, lower(u.email) AS email, v.department
         FROM approver_verifications v JOIN user_profiles u ON u.sub = v.sub
        WHERE v.state = 'approved' AND u.email IS NOT NULL
        ORDER BY u.display_name LIMIT 2000`);
    return { items: rows };
  });

  /** Eigener Stand der Freischaltung. */
  app.get('/api/approvers/me', { preHandler: anyRole }, async (req) => {
    const user = mustUser(req);
    const { rows } = await pool.query(
      `SELECT v.state, v.department, v.note, v.requested_at, v.decided_at, v.decision_comment, d.display_name AS decided_by_name
         FROM approver_verifications v LEFT JOIN user_profiles d ON d.sub = v.decided_by_sub WHERE v.sub = $1`, [user.sub]);
    return { verification: rows[0] ?? null };
  });

  app.post('/api/approvers/request', { preHandler: anyRole, config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req) => {
    const user = mustUser(req);
    const b = RequestBody.parse(req.body);
    if (!user.email) throw new HttpError(422, 'Ihr Konto hat keine E-Mail-Adresse – Freigaben laufen über die E-Mail-Adresse', 'email_required');
    return withTx(pool, async (c) => {
      const cur = (await c.query<{ state: string }>('SELECT state FROM approver_verifications WHERE sub = $1 FOR UPDATE', [user.sub])).rows[0];
      if (cur?.state === 'approved') throw new HttpError(409, 'Sie sind bereits als Abteilungsleitung freigeschaltet', 'already_verified');
      await c.query(
        `INSERT INTO approver_verifications (sub, state, department, note) VALUES ($1, 'requested', $2, NULLIF($3, ''))
         ON CONFLICT (sub) DO UPDATE SET state = 'requested', department = EXCLUDED.department, note = EXCLUDED.note,
           requested_at = now(), decided_by_sub = NULL, decided_at = NULL, decision_comment = NULL`,
        [user.sub, b.department, b.note]);
      await writeAudit(c, req, { action: 'approver.request', entityType: 'user', entityId: user.username, details: { department: b.department } });
      return { state: 'requested' };
    });
  });

  /* ------------------------------------------------------------ UHD / Administration */
  app.get('/api/support/approvers', { preHandler: support }, async (req) => {
    const q = ListQuery.parse(req.query);
    const { rows } = await pool.query(
      `SELECT v.sub, u.display_name AS name, u.username, lower(u.email) AS email, u.roles, v.state, v.department, v.note,
              v.requested_at, v.decided_at, v.decision_comment, d.display_name AS decided_by_name,
              (SELECT count(*)::int FROM ticket_approvals a JOIN tickets t ON t.id = a.ticket_id
                WHERE a.state = 'pending' AND t.status = 'waiting_for_approval' AND a.approver_email = lower(u.email)) AS pending_approvals
         FROM approver_verifications v
         JOIN user_profiles u ON u.sub = v.sub
         LEFT JOIN user_profiles d ON d.sub = v.decided_by_sub
        WHERE ($1 = 'all' OR v.state = $1)
        ORDER BY (v.state = 'requested') DESC, v.requested_at DESC LIMIT 500`, [q.state]);
    return { items: rows };
  });

  app.post('/api/support/approvers/:sub/decision', { preHandler: support, config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (req) => {
    const user = mustUser(req);
    const { sub } = SubParam.parse(req.params);
    const b = Decision.parse(req.body);
    // Administration darf alle freischalten, auch sich selbst; der UHD nicht über sich selbst
    if (sub === user.sub && !user.roles.includes('admin')) {
      throw new HttpError(403, 'Über die eigene Freischaltung entscheidet eine andere Person aus UHD oder Administration', 'self_decision');
    }
    if (b.decision !== 'approve' && b.comment.length < 3) throw new HttpError(422, 'Bitte begründen Sie die Entscheidung', 'comment_required');
    return withTx(pool, async (c) => {
      const v = (await c.query<{ state: string; email: string | null; username: string }>(
        `SELECT v.state, lower(u.email) AS email, u.username FROM approver_verifications v JOIN user_profiles u ON u.sub = v.sub
          WHERE v.sub = $1 FOR UPDATE OF v`, [sub])).rows[0];
      if (!v) throw notFound();
      const allowed = { approve: ['requested'], reject: ['requested'], revoke: ['approved'] }[b.decision];
      if (!allowed.includes(v.state)) throw conflict();
      const state = { approve: 'approved', reject: 'rejected', revoke: 'revoked' }[b.decision];
      await c.query(
        `UPDATE approver_verifications SET state = $2, decided_by_sub = $3, decided_at = now(), decision_comment = NULLIF($4, '') WHERE sub = $1`,
        [sub, state, user.sub, b.comment]);
      let delegations = 0;
      if (b.decision === 'revoke' && v.email) {
        // eigene Vertretungsregelung und Vertretungen für andere enden mit dem Entzug
        delegations = (await c.query('DELETE FROM approval_delegations WHERE approver_email = $1 OR delegate_email = $1', [v.email])).rowCount ?? 0;
      }
      await writeAudit(c, req, {
        action: `approver.${b.decision}`, entityType: 'user', entityId: v.username,
        details: { withComment: !!b.comment, delegationsRemoved: delegations, self: sub === user.sub },
      });
      return { state };
    });
  });
}
