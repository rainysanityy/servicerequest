/** Schalter für Fahrzeugbuchung und Raumbuchung (Admin → Buchungen). Bleibt erreichbar, wenn ein Bereich aus ist. Die Rollen dazu vergibt routes/users.ts. */
import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { z } from 'zod';
import { writeAudit } from '../audit.js';
import { mustUser, requireRole } from '../auth.js';
import { enabledModules, moduleLevels, MODULES } from '../modules.js';

const Params = z.object({ module: z.enum(MODULES) }).strict();

export async function moduleRoutes(app: FastifyInstance, { pool }: { pool: pg.Pool }) {
  const admin = requireRole(pool, 'admin');
  const write = { preHandler: admin, config: { rateLimit: { max: 60, timeWindow: '1 minute' } } };

  /** Aktueller Stand für die Oberfläche; ausgeschaltet und nicht vorhanden sehen für Mitarbeitende gleich aus. */
  app.get('/api/modules', { preHandler: requireRole(pool, 'user', 'first-level', 'admin') }, async (req) => moduleLevels(pool, mustUser(req)));

  const overview = async () => {
    const on = await enabledModules(pool);
    const { rows } = await pool.query<{ module: string; sub: string; name: string; username: string }>(
      `SELECT m.module, m.sub, coalesce(p.display_name, m.name) AS name, coalesce(p.username, m.username) AS username
         FROM module_managers m LEFT JOIN user_profiles p ON p.sub = m.sub ORDER BY lower(coalesce(p.display_name, m.name))`);
    const of = (id: (typeof MODULES)[number]) => ({
      enabled: on[id], managers: rows.filter((r) => r.module === id).map(({ sub, name, username }) => ({ sub, name, username })),
    });
    return { fleet: of('fleet'), rooms: of('rooms') };
  };
  app.get('/api/admin/modules', { preHandler: admin }, overview);

  app.put('/api/admin/modules/:module', write, async (req) => {
    const { module } = Params.parse(req.params);
    const { enabled } = z.object({ enabled: z.boolean() }).strict().parse(req.body);
    await pool.query(
      `INSERT INTO portal_settings (key, value) VALUES ($1, $2)
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`, [`module.${module}`, enabled ? 'on' : 'off']);
    await writeAudit(pool, req, { action: 'admin.module.switch', entityType: 'settings', entityId: `module.${module}`, details: { enabled } });
    return overview();
  });

}
