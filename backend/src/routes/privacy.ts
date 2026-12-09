import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { z } from 'zod';
import { mustUser, requireRole } from '../auth.js';
import { writeAudit } from '../audit.js';
import { withTx } from '../db.js';
import { HttpError, text } from '../util.js';

/**
 * Datenschutzerklärung: die Administration pflegt den Text, jede Person bestätigt beim ersten Login
 * (und nach jeder neuen Version), dass sie ihn gelesen hat. Gespeichert werden nur Version und Zeitpunkt.
 * Bestätigung der Kenntnisnahme (Art. 13 DSGVO) – keine Einwilligung als Rechtsgrundlage.
 */
interface Notice { version: number; body: string; updated_at: string }

async function current(db: pg.Pool | pg.PoolClient): Promise<Notice | null> {
  const { rows } = await db.query<Notice>(
    'SELECT version, body, updated_at FROM privacy_notices ORDER BY version DESC LIMIT 1');
  return rows[0] ?? null;
}

const Accept = z.object({ version: z.number().int().positive() }).strict();
const Update = z.object({ body: text(20, 20000), newVersion: z.boolean() }).strict();

export async function privacyRoutes(app: FastifyInstance, { pool }: { pool: pg.Pool }) {
  const anyRole = requireRole(pool, 'user', 'first-level', 'admin');
  const admin = requireRole(pool, 'admin');

  /** Öffentlich (ohne Anmeldung) als Text – für den Link auf der Anmeldeseite. */
  app.get('/api/public/privacy.txt', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (_req, reply) => {
    const n = await current(pool);
    reply.header('content-type', 'text/plain; charset=utf-8').header('cache-control', 'no-store');
    return n ? `${n.body}\n\nStand: Version ${n.version} vom ${new Date(n.updated_at).toLocaleDateString('de-DE', { timeZone: 'Europe/Berlin' })}\n` : 'Keine Datenschutzerklärung hinterlegt.\n';
  });

  app.get('/api/privacy', { preHandler: anyRole }, async (req) => {
    const user = mustUser(req);
    const n = await current(pool);
    const { rows } = await pool.query<{ privacy_version: number | null; privacy_accepted_at: string | null }>(
      'SELECT privacy_version, privacy_accepted_at FROM user_profiles WHERE sub = $1', [user.sub]);
    const accepted = rows[0]?.privacy_version ?? null;
    return {
      version: n?.version ?? 0, body: n?.body ?? '', updatedAt: n?.updated_at ?? null,
      acceptedVersion: accepted, acceptedAt: rows[0]?.privacy_accepted_at ?? null,
      required: !!n && accepted !== n.version,
    };
  });

  app.post('/api/privacy/accept', { preHandler: anyRole, config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req) => {
    const user = mustUser(req);
    const b = Accept.parse(req.body);
    return withTx(pool, async (c) => {
      const n = await current(c);
      if (!n || n.version !== b.version) {
        throw new HttpError(409, 'Die Datenschutzerklärung wurde inzwischen geändert – bitte neu laden.', 'privacy_outdated');
      }
      await c.query(
        'UPDATE user_profiles SET privacy_version = $2, privacy_accepted_at = now() WHERE sub = $1', [user.sub, n.version]);
      await writeAudit(c, req, { action: 'user.privacy_accept', entityType: 'privacy', entityId: String(n.version), details: {} });
      return { acceptedVersion: n.version };
    });
  });

  /** Text ändern; mit newVersion = true müssen alle erneut bestätigen. */
  app.put('/api/admin/privacy', { preHandler: admin, config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (req) => {
    const user = mustUser(req);
    const b = Update.parse(req.body);
    const n = await withTx(pool, async (c) => {
      const cur = await current(c);
      let version: number;
      if (!cur || b.newVersion) {
        version = (cur?.version ?? 0) + 1;
        await c.query('INSERT INTO privacy_notices (version, body, updated_by) VALUES ($1, $2, $3)', [version, b.body, user.sub]);
      } else {
        version = cur.version;
        await c.query('UPDATE privacy_notices SET body = $2, updated_at = now(), updated_by = $3 WHERE version = $1', [version, b.body, user.sub]);
      }
      await writeAudit(c, req, {
        action: b.newVersion ? 'admin.privacy.version' : 'admin.privacy.update', entityType: 'privacy', entityId: String(version),
        details: { length: b.body.length, newVersion: b.newVersion },
      });
      return current(c);
    });
    return { version: n!.version, body: n!.body, updatedAt: n!.updated_at };
  });

  /** Für die Administration: wie viele Konten die aktuelle Version bestätigt haben. */
  app.get('/api/admin/privacy/stats', { preHandler: admin }, async () => {
    const n = await current(pool);
    const { rows } = await pool.query<{ accepted: number; total: number }>(
      `SELECT count(*) FILTER (WHERE privacy_version = $1)::int AS accepted, count(*)::int AS total
         FROM user_profiles WHERE display_name <> 'Ehemalige Person'`, [n?.version ?? 0]);
    return { version: n?.version ?? 0, ...rows[0] };
  });
}
