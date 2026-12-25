/**
 * Rechte auf die Seite „Links“ je Rolle (Administration → Rechte: Links).
 * Administration darf immer alles; UHD und Mitarbeitende nur, was eingestellt ist.
 */
import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { AuthUser } from './auth.js';
import { writeAudit } from './audit.js';
import type { Db, DbClient } from './db.js';
import { forbidden, HttpError } from './util.js';

export type LinkLevel = 'none' | 'read' | 'write';

/** Mitarbeitende können die Liste nur sehen, nie ändern. */
export const LinkAccessBody = z.object({
  user: z.enum(['none', 'read']),
  'first-level': z.enum(['none', 'read', 'write']),
}).strict();
export type LinkAccess = z.infer<typeof LinkAccessBody>;

const DEFAULTS: LinkAccess = { user: 'read', 'first-level': 'write' };

export async function getLinkAccess(db: DbClient): Promise<LinkAccess> {
  const { rows } = await db.query<{ key: string; value: string }>(
    `SELECT key, value FROM portal_settings WHERE key IN ('links.access.user', 'links.access.first-level')`);
  const stored = Object.fromEntries(rows.map((r) => [r.key.slice('links.access.'.length), r.value]));
  const parsed = LinkAccessBody.safeParse({ ...DEFAULTS, ...stored });
  // Unlesbare Einstellung: niemand außer der Administration
  return parsed.success ? parsed.data : { user: 'none', 'first-level': 'none' };
}

export async function linkLevel(db: DbClient, user: AuthUser): Promise<LinkLevel> {
  if (user.roles.includes('admin')) return 'write';
  const access = await getLinkAccess(db);
  return user.roles.includes('first-level') ? access['first-level'] : access.user;
}

/** preHandler: verlangt mindestens Lesen bzw. Bearbeiten; protokolliert Ablehnungen wie requireRole. */
export function requireLinks(pool: Db, need: 'read' | 'write') {
  return async (req: FastifyRequest) => {
    if (!req.user) throw new HttpError(401, 'Anmeldung erforderlich', 'unauthenticated');
    const level = await linkLevel(pool, req.user);
    if (level === 'write' || level === need) return;
    await writeAudit(pool, req, {
      action: 'authz.denied', entityType: 'route', entityId: `${req.method} ${req.routeOptions.url ?? ''}`,
      outcome: 'denied', details: { required: `links:${need}` },
    });
    throw forbidden();
  };
}
