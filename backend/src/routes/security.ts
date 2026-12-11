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
}

