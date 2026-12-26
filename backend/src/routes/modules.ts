/**
 * Admin → Bereiche je Rolle: Bereiche für alle oder je Rolle ein- und ausschalten. Hängt nur an der Rolle Administration und an
 * keinem der Schalter, niemand kann sich hier also aussperren. Verwalterrollen vergibt routes/users.ts.
 */
import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { z } from 'zod';
import { writeAudit } from '../audit.js';
import { mustUser, requireRole, ROLES, type Role } from '../auth.js';
import { AREAS, isModule, LINKS_UHD_KEY, loadAreas, loadHiddenNav, maxOpenBookings, maxOpenKey, moduleStates, NAV_IDS, NAV_ITEMS, navKey, perArea, roleKey, type AreaId, type CappedModule } from '../modules.js';
import { HttpError } from '../util.js';

const CAPPED: readonly CappedModule[] = ['fleet', 'rooms'];
const isCapped = (a: AreaId): a is CappedModule => (CAPPED as readonly string[]).includes(a);

const Body = z.object({ enabled: z.boolean() }).strict()
  .or(z.object({ role: z.enum([...ROLES, 'manager']), on: z.boolean() }).strict())
  .or(z.object({ uhdEdits: z.boolean() }).strict())
  .or(z.object({ maxOpen: z.number().int().min(0).max(50) }).strict());
const Params = z.object({ area: z.enum(AREAS) }).strict();
const NavParams = z.object({ item: z.enum(NAV_IDS) }).strict();
const NavBody = z.object({ role: z.enum(ROLES), on: z.boolean() }).strict();

/** Welche Einstellung eine Änderung trifft */
function target(area: AreaId, b: z.infer<typeof Body>): { key: string; value: string; action: string } {
  const flag = (on: boolean) => (on ? 'on' : 'off');
  if ('enabled' in b) return { key: `module.${area}`, value: flag(b.enabled), action: 'admin.module.switch' };
  if ('role' in b && (b.role !== 'manager' || isModule(area))) return { key: roleKey(area, b.role), value: flag(b.on), action: 'admin.module.role' };
  if ('uhdEdits' in b && area === 'links') return { key: LINKS_UHD_KEY, value: b.uhdEdits ? 'write' : 'read', action: 'admin.links.access' };
  if ('maxOpen' in b && isCapped(area)) return { key: maxOpenKey(area), value: String(b.maxOpen), action: 'admin.module.maxopen' };
  throw new HttpError(400, 'Diese Einstellung gibt es für den Bereich nicht', 'bad_setting');
}

export async function moduleRoutes(app: FastifyInstance, { pool }: { pool: pg.Pool }) {
  const admin = requireRole(pool, 'admin');
  const write = { preHandler: admin, config: { rateLimit: { max: 60, timeWindow: '1 minute' } } };

  /** Aktueller Stand für die Oberfläche; ausgeschaltet und nicht vorhanden sehen für die Betroffenen gleich aus. */
  app.get('/api/modules', { preHandler: requireRole(pool, 'user', 'first-level', 'admin') }, async (req) => moduleStates(pool, mustUser(req)));

  const save = (key: string, value: string) => pool.query(
    `INSERT INTO portal_settings (key, value) VALUES ($1, $2)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`, [key, value]);

  const overview = async () => {
    const { areas, uhdEditsLinks } = await loadAreas(pool);
    const { rows } = await pool.query<{ module: string; sub: string; name: string; username: string }>(
      `SELECT m.module, m.sub, coalesce(p.display_name, m.name) AS name, coalesce(p.username, m.username) AS username
         FROM module_managers m LEFT JOIN user_profiles p ON p.sub = m.sub ORDER BY lower(coalesce(p.display_name, m.name))`);
    const caps = Object.fromEntries(await Promise.all(CAPPED.map(async (m) => [m, await maxOpenBookings(pool, m)] as const)));
    return { hiddenNav: await loadHiddenNav(pool), ...perArea((id) => ({
      enabled: areas[id].enabled, roles: areas[id].roles,
      ...(isModule(id) ? {
        manager: areas[id].manager,
        managers: rows.filter((r) => r.module === id).map(({ sub, name, username }) => ({ sub, name, username })),
      } : {}),
      ...(isCapped(id) ? { maxOpen: caps[id] } : {}),
      ...(id === 'links' ? { uhdEdits: uhdEditsLinks } : {}),
    })) };
  };
  app.get('/api/admin/modules', { preHandler: admin }, overview);

  app.put('/api/admin/modules/:area', write, async (req) => {
    const { area } = Params.parse(req.params);
    const body = Body.parse(req.body);
    const { key, value, action } = target(area, body);
    await save(key, value);
    await writeAudit(pool, req, { action, entityType: 'settings', entityId: key, details: body });
    return overview();
  });

  /** Menüpunkte je Rolle: nur Anzeige, keine Rechte */
  app.put('/api/admin/navigation/:item', write, async (req) => {
    const { item } = NavParams.parse(req.params);
    const body = NavBody.parse(req.body);
    if (!(NAV_ITEMS[item] as readonly Role[]).includes(body.role)) throw new HttpError(400, 'Diese Rolle hat den Menüpunkt nicht', 'bad_setting');
    const key = navKey(item, body.role);
    await save(key, body.on ? 'on' : 'off');
    await writeAudit(pool, req, { action: 'admin.module.sidebar', entityType: 'settings', entityId: key, details: body });
    return overview();
  });
}
