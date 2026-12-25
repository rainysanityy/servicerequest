/**
 * Rechte auf die Seite „Links“ (Administration → Dienststellen & UHD-Rechte).
 * Administration darf immer alles; der UHD, was in den Rollen seiner Dienststellen steht; Mitarbeitende sehen die Liste oder nicht.
 */
import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { AuthUser } from './auth.js';
import { writeAudit } from './audit.js';
import type { Db, DbClient } from './db.js';
import { allows, levelOf, scopeOf, type Level } from './siteAccess.js';
import { forbidden, HttpError } from './util.js';

/** Mitarbeitende können die Liste nur sehen, nie ändern. */
export const LinkAccessBody = z.object({ user: z.enum(['none', 'read']) }).strict();
export type LinkAccess = z.infer<typeof LinkAccessBody>;

export async function getLinkAccess(db: DbClient): Promise<LinkAccess> {
  const { rows } = await db.query<{ value: string }>(`SELECT value FROM portal_settings WHERE key = 'links.access.user'`);
  // Unlesbare Einstellung: für Mitarbeitende ausgeblendet
  return { user: LinkAccessBody.shape.user.catch('none').parse(rows[0]?.value ?? 'read') };
}

export async function linkLevel(db: DbClient, user: AuthUser): Promise<Level> {
  const scope = await scopeOf(db, user);
  // UHD-Konten ohne Dienststelle haben keine UHD-Rolle und sehen dasselbe wie Mitarbeitende
  return scope.admin || scope.sites.length ? levelOf(scope, 'links') : (await getLinkAccess(db)).user;
}

/** preHandler: verlangt mindestens Lesen bzw. Bearbeiten; protokolliert Ablehnungen wie requireRole. */
export function requireLinks(pool: Db, need: 'read' | 'write') {
  return async (req: FastifyRequest) => {
    if (!req.user) throw new HttpError(401, 'Anmeldung erforderlich', 'unauthenticated');
    if (allows(await linkLevel(pool, req.user), need)) return;
    await writeAudit(pool, req, {
      action: 'authz.denied', entityType: 'route', entityId: `${req.method} ${req.routeOptions.url ?? ''}`,
      outcome: 'denied', details: { required: `links:${need}` },
    });
    throw forbidden();
  };
}
