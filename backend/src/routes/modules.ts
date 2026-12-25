/** Schalter und Menüpunkte für Fahrzeugbuchung und Raumbuchung (Admin → Buchungen). Bleibt erreichbar, wenn ein Bereich aus ist. Die Rollen dazu vergibt routes/users.ts. */
import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { z } from 'zod';
import { writeAudit } from '../audit.js';
import { mustUser, requireRole } from '../auth.js';
import { enabledModules, isRoleModule, moduleStates, MODULES, perModule, sidebarModules } from '../modules.js';

const Body = z.object({ enabled: z.boolean() }).strict().or(z.object({ sidebar: z.boolean() }).strict());
const Params = z.object({ module: z.enum(MODULES) }).strict();

export async function moduleRoutes(app: FastifyInstance, { pool }: { pool: pg.Pool }) {
  const admin = requireRole(pool, 'admin');
  const write = { preHandler: admin, config: { rateLimit: { max: 60, timeWindow: '1 minute' } } };

  /** Aktueller Stand für die Oberfläche; ausgeschaltet und nicht vorhanden sehen für Mitarbeitende gleich aus. */
  app.get('/api/modules', { preHandler: requireRole(pool, 'user', 'first-level', 'admin') }, async (req) => moduleStates(pool, mustUser(req)));

  const overview = async () => {
    const [on, sidebar] = [await enabledModules(pool), await sidebarModules(pool)];
    const { rows } = await pool.query<{ module: string; sub: string; name: string; username: string }>(
      `SELECT m.module, m.sub, coalesce(p.display_name, m.name) AS name, coalesce(p.username, m.username) AS username
         FROM module_managers m LEFT JOIN user_profiles p ON p.sub = m.sub ORDER BY lower(coalesce(p.display_name, m.name))`);
    return perModule((id) => ({
      enabled: on[id], sidebar: sidebar[id], 
      ...(isRoleModule(id) ? { managers: rows.filter((r) => r.module === id).map(({ sub, name, username }) => ({ sub, name, username })) } : {}),
    }));
  };
  app.get('/api/admin/modules', { preHandler: admin }, overview);

  app.put('/api/admin/modules/:module', write, async (req) => {
    const { module } = Params.parse(req.params);
    const body = Body.parse(req.body);
    const [key, on] = 'enabled' in body ? [`module.${module}`, body.enabled] : [`module.${module}.sidebar`, body.sidebar];
    await pool.query(
      `INSERT INTO portal_settings (key, value) VALUES ($1, $2)
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`, [key, on ? 'on' : 'off']);
    await writeAudit(pool, req, { action: 'enabled' in body ? 'admin.module.switch' : 'admin.module.sidebar', entityType: 'settings', entityId: key, details: body });
    return overview();
  });
}
