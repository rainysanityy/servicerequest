import { readFile } from 'node:fs/promises';
import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { requireRole } from '../auth.js';
import { writeAudit } from '../audit.js';
import type { KeycloakAdmin } from '../keycloakAdmin.js';
import { runSecurityAudit, type AuditOptions } from '../securityAudit.js';

/** Administration → Sicherheit: Sicherheits-Audit (nur lesend, nur Administration). */
export async function securityRoutes(app: FastifyInstance, { pool, kc, options }: { pool: pg.Pool; kc: KeycloakAdmin | null; options: AuditOptions }) {
  const admin = requireRole(pool, 'admin');
  app.get('/api/admin/security-audit', { preHandler: admin, config: { rateLimit: { max: 6, timeWindow: '1 minute' } } }, async (req) => {
    const result = await runSecurityAudit(pool, kc, options);
    await writeAudit(pool, req, { action: 'admin.security_audit', entityType: 'system', entityId: 'security', details: result.summary });
    return result;
  });

  /** Update-Hinweis: vom Server-Timer ermittelter Abstand zum GitHub-Stand (nur Anzeige, kein Einspielen). */
  app.get('/api/admin/update-status', { preHandler: admin }, async () => {
    try {
      const rep = JSON.parse(await readFile(options.hostReportFile, 'utf8')) as { update?: unknown };
      return { available: true, update: sanitizeUpdate(rep.update) };
    } catch {
      return { available: false, update: null };
    }
  });
}

export interface UpdateInfo {
  checkedAt: string; branch: string; current: string; currentDate: string; remote: string; behind: number;
  hostScripts: boolean; fetchError: string; commits: { hash: string; date: string; subject: string }[];
}

/** Bericht stammt vom Host – Felder auf erwartete Typen/Längen begrenzen. */
export function sanitizeUpdate(u: unknown): UpdateInfo | null {
  if (!u || typeof u !== 'object') return null;
  const o = u as Record<string, unknown>;
  const str = (v: unknown, n = 200) => (typeof v === 'string' ? v.slice(0, n) : '');
  const commits = Array.isArray(o['commits']) ? o['commits'].slice(0, 20) : [];
  return {
    checkedAt: str(o['checkedAt'], 40), branch: str(o['branch'], 100), current: str(o['current'], 40), currentDate: str(o['currentDate'], 40),
    remote: str(o['remote'], 40), behind: Math.max(0, Math.min(100_000, Number(o['behind']) || 0)),
    hostScripts: o['hostScripts'] === true, fetchError: str(o['fetchError']),
    commits: commits.map((c) => {
      const x = (c ?? {}) as Record<string, unknown>;
      return { hash: str(x['hash'], 40), date: str(x['date'], 40), subject: str(x['subject']) };
    }),
  };
}
