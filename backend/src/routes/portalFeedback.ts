import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { z } from 'zod';
import { mustUser, requireRole } from '../auth.js';
import { writeAudit } from '../audit.js';
import { withTx } from '../db.js';
import { moduleGate } from '../modules.js';
import { notFound, text } from '../util.js';

/**
 * Feedback zum Portal selbst (nicht zu einem Ticket) – vor allem für den Pilotbetrieb.
 * Senden kann es, wessen Rolle den Bereich „feedback“ sieht, auf Wunsch ohne Namen; die Administration sieht es unter
 * Administration → Pilot & Feedback, wird per Glocke informiert und markiert Erledigtes.
 * Aufbewahrung: erledigtes Feedback wird nach 365 Tagen gelöscht (Hintergrundjob).
 */
const Body = z.object({
  mood: z.enum(['good', 'neutral', 'bad']),
  message: text(3, 2000),
  page: z.string().max(120).regex(/^\/[A-Za-z0-9/_.-]{0,120}$/).optional(),
  anonymous: z.boolean().default(false),
}).strict();
const ListQuery = z.object({ state: z.enum(['open', 'done', 'all']).default('open') }).strict();
const IdParam = z.object({ id: z.coerce.number().int().positive() }).strict();
const Done = z.object({ done: z.boolean() }).strict();

const MOOD_LABEL = { good: 'positiv', neutral: 'neutral', bad: 'negativ' } as const;

export async function portalFeedbackRoutes(app: FastifyInstance, { pool }: { pool: pg.Pool }) {
  const anyRole = requireRole(pool, 'user', 'first-level', 'admin');
  const admin = requireRole(pool, 'admin');

  app.post('/api/portal-feedback', { preHandler: [anyRole, moduleGate(pool, 'feedback')], config: { rateLimit: { max: 5, timeWindow: '1 minute' } } }, async (req, reply) => {
    const user = mustUser(req);
    const b = Body.parse(req.body);
    const id = await withTx(pool, async (c) => {
      const r = await c.query<{ id: string }>(
        `INSERT INTO portal_feedback (author_sub, mood, message, page) VALUES ($1, $2, $3, $4) RETURNING id::text`,
        [b.anonymous ? null : user.sub, b.mood, b.message, b.page ?? null]);
      const preview = b.message.replace(/\s+/g, ' ').slice(0, 120);
      await c.query(
        `SELECT notify_account(u.sub, 'portal_feedback', $1, $2, '/admin/pilot') FROM user_profiles u WHERE u.roles && ARRAY['admin']`,
        [b.anonymous ? null : user.sub, `Feedback zum Portal (${MOOD_LABEL[b.mood]}): „${preview}“`]);
      return r.rows[0]!.id;
    });
    reply.code(201);
    return { id };
  });

  app.get('/api/admin/portal-feedback', { preHandler: admin }, async (req) => {
    const q = ListQuery.parse(req.query);
    const { rows } = await pool.query(
      `SELECT f.id::text AS id, f.mood, f.message, f.page, f.created_at, f.done_at,
              a.display_name AS author_name, a.username AS author_username, d.display_name AS done_by_name
         FROM portal_feedback f
         LEFT JOIN user_profiles a ON a.sub = f.author_sub
         LEFT JOIN user_profiles d ON d.sub = f.done_by_sub
        WHERE ($1 = 'all' OR ($1 = 'open') = (f.done_at IS NULL))
        ORDER BY f.created_at DESC LIMIT 500`, [q.state]);
    const counts = (await pool.query<{ open: number; good: number; neutral: number; bad: number }>(
      `SELECT count(*) FILTER (WHERE done_at IS NULL)::int AS open,
              count(*) FILTER (WHERE mood = 'good')::int AS good, count(*) FILTER (WHERE mood = 'neutral')::int AS neutral,
              count(*) FILTER (WHERE mood = 'bad')::int AS bad FROM portal_feedback`)).rows[0];
    return { items: rows, counts };
  });

  app.post('/api/admin/portal-feedback/:id/done', { preHandler: admin, config: { rateLimit: { max: 60, timeWindow: '1 minute' } } }, async (req) => {
    const user = mustUser(req);
    const { id } = IdParam.parse(req.params);
    const b = Done.parse(req.body);
    return withTx(pool, async (c) => {
      const r = await c.query(
        `UPDATE portal_feedback SET done_at = CASE WHEN $2 THEN now() END, done_by_sub = CASE WHEN $2 THEN $3 END WHERE id = $1`,
        [id, b.done, user.sub]);
      if (!r.rowCount) throw notFound();
      await writeAudit(c, req, { action: b.done ? 'admin.portal_feedback.done' : 'admin.portal_feedback.reopen', entityType: 'portal_feedback', entityId: String(id), details: {} });
      return { done: b.done };
    });
  });
}
