/** Schalter und Zuständige für Fahrzeugbuchung und Raumbuchung (Admin → Fahrzeug- & Raumbuchung). Bleibt erreichbar, wenn ein Bereich aus ist. */
import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { z } from 'zod';
import { writeAudit } from '../audit.js';
import { mustUser, requireRole } from '../auth.js';
import { enabledModules, moduleLevels, MODULES } from '../modules.js';
import { HttpError, likeEscape, line } from '../util.js';

const Params = z.object({ module: z.enum(MODULES) }).strict();
const Person = z.object({ sub: z.string().min(1).max(64) }).strict();
const MAX_MANAGERS = 50;

export async function moduleRoutes(app: FastifyInstance, { pool }: { pool: pg.Pool }) {
  const admin = requireRole(pool, 'admin');
  const write = { preHandler: admin, config: { rateLimit: { max: 60, timeWindow: '1 minute' } } };

  /** Aktueller Stand für die Oberfläche; ausgeschaltet und nicht vorhanden sehen für Mitarbeitende gleich aus. */
  app.get('/api/modules', { preHandler: requireRole(pool, 'user', 'first-level', 'admin') }, async (req) => moduleLevels(pool, mustUser(req)));

  const overview = async () => {
    const on = await enabledModules(pool);
    const { rows } = await pool.query<{ module: string; sub: string; name: string; username: string }>(
      `SELECT m.module, m.sub, coalesce(p.display_name, 'Unbekannt') AS name, coalesce(p.username, '') AS username
         FROM module_managers m LEFT JOIN user_profiles p ON p.sub = m.sub ORDER BY lower(p.display_name)`);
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

  /** Personen, die sich schon einmal angemeldet haben. */
  app.get('/api/admin/modules/people', { preHandler: admin }, async (req) => {
    const { q } = z.object({ q: line(2, 100) }).strict().parse(req.query);
    const { rows } = await pool.query(
      `SELECT sub, display_name AS name, username FROM user_profiles
        WHERE cardinality(roles) > 0 AND (display_name ILIKE $1 OR username ILIKE $1 OR email ILIKE $1)
        ORDER BY lower(display_name) LIMIT 8`, [`%${likeEscape(q)}%`]);
    return { items: rows };
  });

  app.post('/api/admin/modules/:module/managers', write, async (req) => {
    const { module } = Params.parse(req.params);
    const { sub } = Person.parse(req.body);
    const who = (await pool.query<{ username: string }>('SELECT username FROM user_profiles WHERE sub = $1 AND cardinality(roles) > 0', [sub])).rows[0];
    if (!who) throw new HttpError(400, 'Diese Person gibt es im Portal nicht (mehr).', 'bad_person');
    const n = (await pool.query<{ n: number }>('SELECT count(*)::int AS n FROM module_managers WHERE module = $1', [module])).rows[0]!.n;
    if (n >= MAX_MANAGERS) throw new HttpError(400, `Höchstens ${MAX_MANAGERS} Personen je Bereich`, 'too_many');
    await pool.query('INSERT INTO module_managers (module, sub) VALUES ($1, $2) ON CONFLICT DO NOTHING', [module, sub]);
    await writeAudit(pool, req, { action: 'admin.module.manager_add', entityType: 'user', entityId: sub, details: { module, username: who.username } });
    return overview();
  });

  app.post('/api/admin/modules/:module/managers/delete', write, async (req) => {
    const { module } = Params.parse(req.params);
    const { sub } = Person.parse(req.body);
    const r = await pool.query('DELETE FROM module_managers WHERE module = $1 AND sub = $2', [module, sub]);
    if (r.rowCount) await writeAudit(pool, req, { action: 'admin.module.manager_remove', entityType: 'user', entityId: sub, details: { module } });
    return overview();
  });
}
