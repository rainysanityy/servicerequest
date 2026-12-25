import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { z } from 'zod';
import { mustUser, requireRole } from '../auth.js';
import { writeAudit } from '../audit.js';
import { withTx } from '../db.js';
import { personSql, requireRight, scopeOf, siteIds } from '../siteAccess.js';
import { sitesOn } from '../siteSwitch.js';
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
const ListQuery = z.object({ state: z.enum(['requested', 'approved', 'rejected', 'revoked', 'closed', 'all']).default('all') }).strict();

export async function approverRoutes(app: FastifyInstance, { pool }: { pool: pg.Pool }) {
  const anyRole = requireRole(pool, 'user', 'first-level', 'admin');
  const read = requireRight(pool, 'approvers', 'read');
  const write = requireRight(pool, 'approvers', 'write');

  /** Freigeschaltete Abteilungsleitungen – Vorschläge im Antragsformular: die der eigenen Dienststelle bzw. alle, wenn sie alle einsieht. */
  app.get('/api/approvers', { preHandler: anyRole }, async (req) => {
    const user = mustUser(req);
    const scope = await scopeOf(pool, user);
    const { rows } = await pool.query(
      `SELECT u.display_name AS name, lower(u.email) AS email, v.department
         FROM approver_verifications v JOIN user_profiles u ON u.sub = v.sub
          JOIN user_profiles me ON me.sub = $1 LEFT JOIN sites s ON s.id = me.home_site_id
        WHERE v.state = 'approved' AND u.email IS NOT NULL AND ${personSql(2)} AND (NOT $3 OR s.sees_all OR s.id = u.home_site_id)
        ORDER BY u.display_name LIMIT 2000`, [user.sub, scope.support && scope.sites.length ? siteIds(scope) : null, sitesOn()]);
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
  app.get('/api/support/approvers', { preHandler: read }, async (req) => {
    const q = ListQuery.parse(req.query);
    const sites = siteIds(await scopeOf(pool, mustUser(req)), 'approvers');
    const { rows } = await pool.query(
      `SELECT v.sub, u.display_name AS name, u.username, lower(u.email) AS email, u.roles, v.state, v.department, v.note,
              v.requested_at, v.decided_at, v.decision_comment, d.display_name AS decided_by_name,
              (SELECT s.name FROM sites s WHERE s.id = u.home_site_id) AS site_name,
              (SELECT count(*)::int FROM ticket_approvals a JOIN tickets t ON t.id = a.ticket_id
                WHERE a.state = 'pending' AND t.status = 'waiting_for_approval' AND a.approver_email = lower(u.email)) AS pending_approvals
         FROM approver_verifications v
         JOIN user_profiles u ON u.sub = v.sub
         LEFT JOIN user_profiles d ON d.sub = v.decided_by_sub
        WHERE ($1 = 'all' OR v.state = $1 OR ($1 = 'closed' AND v.state IN ('rejected', 'revoked'))) AND ${personSql(2)}
        ORDER BY (v.state = 'requested') DESC, u.display_name LIMIT 1000`, [q.state, sites]);
    const counts = (await pool.query<{ requested: number; approved: number; closed: number }>(
      `SELECT count(*) FILTER (WHERE v.state = 'requested')::int AS requested, count(*) FILTER (WHERE v.state = 'approved')::int AS approved,
              count(*) FILTER (WHERE v.state IN ('rejected', 'revoked'))::int AS closed
         FROM approver_verifications v JOIN user_profiles u ON u.sub = v.sub WHERE ${personSql(1)}`, [sites])).rows[0];
    return { items: rows, counts };
  });

  app.post('/api/support/approvers/:sub/decision', { preHandler: write, config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (req) => {
    const user = mustUser(req);
    const { sub } = SubParam.parse(req.params);
    const b = Decision.parse(req.body);
    // Administration darf alle freischalten, auch sich selbst; der UHD nicht über sich selbst
    if (sub === user.sub && !user.roles.includes('admin')) {
      throw new HttpError(403, 'Über die eigene Freischaltung entscheidet eine andere Person aus UHD oder Administration', 'self_decision');
    }
    // Ablehnung braucht eine Begründung (die Person sieht sie); Entfernen geht auch ohne
    if (b.decision === 'reject' && b.comment.length < 3) throw new HttpError(422, 'Bitte begründen Sie die Entscheidung', 'comment_required');
    const sites = siteIds(await scopeOf(pool, user), 'approvers', 'write');
    return withTx(pool, async (c) => {
      const v = (await c.query<{ state: string; email: string | null; username: string }>(
        `SELECT v.state, lower(u.email) AS email, u.username FROM approver_verifications v JOIN user_profiles u ON u.sub = v.sub
          WHERE v.sub = $1 AND ${personSql(2)} FOR UPDATE OF v`, [sub, sites])).rows[0];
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

  /** Eintrag ganz löschen (z. B. alte abgelehnte/entzogene Einträge oder versehentlich Freigeschaltete). */
  app.post('/api/support/approvers/:sub/delete', { preHandler: write, config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (req) => {
    const user = mustUser(req);
    const { sub } = SubParam.parse(req.params);
    if (sub === user.sub && !user.roles.includes('admin')) {
      throw new HttpError(403, 'Über die eigene Freischaltung entscheidet eine andere Person aus UHD oder Administration', 'self_decision');
    }
    const sites = siteIds(await scopeOf(pool, user), 'approvers', 'write');
    return withTx(pool, async (c) => {
      const v = (await c.query<{ state: string; email: string | null; username: string; department: string }>(
        `DELETE FROM approver_verifications v USING user_profiles u WHERE v.sub = $1 AND u.sub = v.sub AND ${personSql(2)}
         RETURNING v.state, lower(u.email) AS email, u.username, v.department`, [sub, sites])).rows[0];
      if (!v) throw notFound();
      let delegations = 0;
      if (v.state === 'approved') {
        if (v.email) delegations = (await c.query('DELETE FROM approval_delegations WHERE approver_email = $1 OR delegate_email = $1', [v.email])).rowCount ?? 0;
        await c.query(`SELECT notify_account($1, 'approver_revoked', $2, $3, '/freigaben')`,
          [sub, user.sub, `Ihre Freischaltung als Abteilungsleitung (${v.department}) wurde entfernt`]);
      }
      await writeAudit(c, req, { action: 'approver.delete', entityType: 'user', entityId: v.username, details: { previousState: v.state, delegationsRemoved: delegations, self: sub === user.sub } });
      return { deleted: true };
    });
  });
}
