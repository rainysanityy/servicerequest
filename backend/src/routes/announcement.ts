import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { z } from 'zod';
import { requireRole } from '../auth.js';
import { writeAudit } from '../audit.js';
import { withTx } from '../db.js';
import { text } from '../util.js';

/** Hinweis-/Wartungsbanner für alle angemeldeten Personen (Administration → Hinweisbanner). */
const Body = z.object({
  text: text(0, 500),
  level: z.enum(['info', 'warning', 'critical']).default('info'),
  until: z.string().datetime({ offset: true }).nullable().default(null),
}).strict();

export interface Announcement { text: string; level: 'info' | 'warning' | 'critical'; until: string | null; updatedAt: string }

async function read(db: pg.Pool | pg.PoolClient): Promise<Announcement | null> {
  const { rows } = await db.query<{ value: string; updated_at: Date }>(
    `SELECT value, updated_at FROM portal_settings WHERE key = 'announcement'`);
  const row = rows[0];
  if (!row) return null;
  try {
    const v = JSON.parse(row.value) as Omit<Announcement, 'updatedAt'>;
    return v.text ? { ...v, updatedAt: row.updated_at.toISOString() } : null;
  } catch { return null; }
}

/** Sichtbar, solange Text gesetzt und das Ablaufdatum nicht erreicht ist. */
export function isActive(a: Announcement | null, now = new Date()): a is Announcement {
  return !!a && !!a.text && (!a.until || new Date(a.until).getTime() > now.getTime());
}

export async function announcementRoutes(app: FastifyInstance, { pool }: { pool: pg.Pool }) {
  const anyRole = requireRole(pool, 'user', 'first-level', 'admin');
  const admin = requireRole(pool, 'admin');

  app.get('/api/announcement', { preHandler: anyRole }, async () => {
    const a = await read(pool);
    return { announcement: isActive(a) ? a : null };
  });

  app.get('/api/admin/announcement', { preHandler: admin }, async () => {
    const a = await read(pool);
    return { announcement: a, active: isActive(a) };
  });

  app.put('/api/admin/announcement', { preHandler: admin, config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (req) => {
    const body = Body.parse(req.body);
    const value = JSON.stringify(body.text ? body : { text: '', level: 'info', until: null });
    const a = await withTx(pool, async (c) => {
      await c.query(
        `INSERT INTO portal_settings (key, value) VALUES ('announcement', $1)
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`, [value]);
      await writeAudit(c, req, {
        action: body.text ? 'admin.announcement.update' : 'admin.announcement.clear', entityType: 'settings', entityId: 'announcement',
        details: body.text ? { level: body.level, until: body.until, length: body.text.length } : {},
      });
      return read(c);
    });
    return { announcement: a, active: isActive(a) };
  });
}
