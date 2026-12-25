/** Administration → Dienststellen: Übersicht und Pflege der Dienststellen, Rechte der UHD-Rollen, Zuordnung der Konten. */
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type pg from 'pg';
import { z } from 'zod';
import { mustUser, requireRole } from '../auth.js';
import { writeAudit } from '../audit.js';
import { withTx } from '../db.js';
import { PORTAL_GROUPS, type KeycloakAdmin } from '../keycloakAdmin.js';
import { getLinkAccess } from '../linkAccess.js';
import { readRights, UhdRightsBody } from '../siteAccess.js';
import { assertStillAdmin, createSite, MAX_SITES, nameTaken, setUserSites, setUserViews, syncAccess } from '../sites.js';
import { HttpError, line, notFound, uuid } from '../util.js';
import { viewLimits } from '../werkbank.js';
import { invalidateSchedule } from '../workflow.js';
import { isActive, type Announcement } from './announcement.js';
import { invalidateAssistant } from './assistant.js';
import { summarize } from './serviceHours.js';

const IdParam = z.object({ id: uuid }).strict();
const SubParam = z.object({ sub: z.string().min(1).max(255) }).strict();
const CreateBody = z.object({ name: line(1, 60) }).strict();
const UpdateBody = z.object({ name: line(1, 60), active: z.boolean(), seesAll: z.boolean() }).strict();
const OrderBody = z.object({ ids: z.array(uuid).min(1).max(MAX_SITES) }).strict();
const ConfirmBody = z.object({ part: z.enum(['hours', 'sla']) }).strict();
/** null = alle Dienststellen, auch künftige */
const UserViewsBody = z.object({ siteIds: z.array(uuid).max(MAX_SITES).nullable() }).strict();
const UserSitesBody = z.object({ siteIds: z.array(uuid).max(MAX_SITES) }).strict();

interface SiteFacts {
  id: string; name: string; active: boolean; sees_all: boolean; phone: string; hours_checked: boolean; sla_checked: boolean;
  tickets: number; open_tickets: number; unassigned: number; overdue: number; people: number; approvals: number;
  solutions: number; templates: number; links: number;
}
/** views: null = nicht beschränkt, sonst weitere sichtbare Dienststellen; wirkt nur bei Dienststellen mit sees_all */
interface StaffAccount { sub: string; name: string; username: string; admin: boolean; siteIds: string[]; views: string[] | null }

/** UHD- und Admin-Konten, auch solche, die sich noch nie im Portal angemeldet haben (nur mit Benutzerverwaltung). */
async function staffAccounts(pool: pg.Pool, kc: KeycloakAdmin | null): Promise<StaffAccount[]> {
  let known = (await pool.query<{ sub: string; name: string; username: string; admin: boolean }>(
    `SELECT sub, display_name AS name, username, roles && ARRAY['admin','site-admin'] AS admin FROM user_profiles
      WHERE roles && ARRAY['first-level','admin','site-admin']`)).rows;
  if (kc) {
    try {
      const [uhd, admins] = await Promise.all([kc.groupMemberIds(PORTAL_GROUPS['first-level']), kc.groupMemberIds(PORTAL_GROUPS.admin)]);
      // Ein Admin-Konto ohne Dienststelle steht im Profil als UHD (effectiveRoles in auth.ts)
      known = known.map((k) => ({ ...k, admin: k.admin || admins.has(k.sub) }));
      const have = new Set(known.map((k) => k.sub));
      const missing = [...new Set([...uhd, ...admins])].filter((id) => !have.has(id)).slice(0, 200);
      known.push(...(await Promise.all(missing.map((id) => kc.getUser(id)
        .then((u) => [{ sub: u.id, name: [u.firstName, u.lastName].filter(Boolean).join(' ') || u.username, username: u.username, admin: admins.has(id) }])
        .catch(() => [])))).flat());
    } catch { /* Keycloak nicht erreichbar: nur die im Portal bekannten Konten */ }
  }
  const bySub = new Map<string, string[]>();
  for (const r of (await pool.query<{ sub: string; site_id: string }>('SELECT sub, site_id FROM user_sites WHERE sub = ANY($1)', [known.map((k) => k.sub)])).rows) {
    bySub.set(r.sub, [...(bySub.get(r.sub) ?? []), r.site_id]);
  }
  const views = new Map((await viewLimits(pool)).map((v) => [v.sub, v.sites]));
  return known.map((k) => ({ ...k, siteIds: bySub.get(k.sub) ?? [], views: views.get(k.sub) ?? null })).sort((a, b) => a.name.localeCompare(b.name, 'de'));
}

interface Options { pool: pg.Pool; kc: KeycloakAdmin | null; werkbankUrl: string | null; sendSites: () => Promise<void> }

export async function siteRoutes(app: FastifyInstance, { pool, kc, werkbankUrl, sendSites }: Options) {
  const read = { preHandler: requireRole(pool, 'admin') };
  const write = { ...read, config: { rateLimit: { max: 60, timeWindow: '1 minute' } } };

  /**
   * Übersicht aller Dienststellen. Tickets: nur offene Arbeit (ohne gelöste, wie in der Statistik), keine Auswertung gelöster Tickets
   * (Leistungswerte kleiner Teams zeigt nur die Statistik, mit Mindestzahl an Personen).
   */
  app.get('/api/admin/sites', read, async () => {
    const [sites, ranges, accounts, links, open] = await Promise.all([
      pool.query<SiteFacts & { uhd_rights: unknown; announcement: Announcement | null }>(
        `SELECT s.id, s.name, s.active, s.sees_all, s.uhd_rights, s.phone, s.hours_checked, s.sla_checked, s.announcement,
                coalesce(t.tickets, 0) AS tickets, coalesce(t.open_tickets, 0) AS open_tickets,
                coalesce(t.unassigned, 0) AS unassigned, coalesce(t.overdue, 0) AS overdue,
                (SELECT count(*)::int FROM user_profiles p WHERE p.home_site_id = s.id) AS people,
                (SELECT count(*)::int FROM approver_verifications v JOIN user_profiles p ON p.sub = v.sub
                  WHERE v.state = 'requested' AND p.home_site_id = s.id) AS approvals,
                (SELECT count(*)::int FROM standard_solutions x WHERE x.site_id = s.id) AS solutions,
                (SELECT count(*)::int FROM reply_templates x WHERE x.site_id = s.id) AS templates,
                (SELECT count(*)::int FROM links x WHERE x.site_id = s.id) AS links
           FROM sites s
           LEFT JOIN (SELECT t.site_id, count(*)::int AS tickets,
                             (count(*) FILTER (WHERE NOT st.is_final AND t.status <> 'resolved'))::int AS open_tickets,
                             (count(*) FILTER (WHERE NOT st.is_final AND t.status <> 'resolved' AND t.assignee_sub IS NULL))::int AS unassigned,
                             (count(*) FILTER (WHERE NOT st.is_final AND t.status <> 'resolved' AND t.due_at < now()))::int AS overdue
                        FROM tickets t JOIN ticket_statuses st ON st.code = t.status GROUP BY t.site_id) t ON t.site_id = s.id
          ORDER BY s.sort_order, lower(s.name)`),
      pool.query<{ site_id: string; weekday: number; open: string; close: string }>(
        `SELECT site_id, weekday, to_char(open_time, 'HH24:MI') AS open, to_char(close_time, 'HH24:MI') AS close
           FROM service_hour_ranges ORDER BY weekday, open_time`),
      staffAccounts(pool, kc),
      getLinkAccess(pool),
      pool.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM tickets t JOIN ticket_statuses s ON s.code = t.status WHERE t.site_id IS NULL AND NOT s.is_final`),
    ]);
    return {
      items: sites.rows.map(({ uhd_rights, announcement, ...s }) => {
        const own = ranges.rows.filter((r) => r.site_id === s.id);
        return {
          ...s, rights: readRights(uhd_rights), announcement: isActive(announcement),
          hours: own.length ? summarize([1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ weekday, ranges: own.filter((r) => r.weekday === weekday) }))) : null,
        };
      }),
      accounts, linksForUsers: links.user, openWithoutSite: open.rows[0]!.n,
      // Lager und Dienststellen ohne Ticketsystem verwaltet die Werkbank
      werkbankUrl: werkbankUrl && new URL('/einstellungen/standorte', werkbankUrl).href,
    };
  });

  app.post('/api/admin/sites', write, async (req, reply) => {
    const b = CreateBody.parse(req.body);
    const id = await withTx(pool, (c) => createSite(c, req, b.name));
    void sendSites();
    reply.code(201);
    return { id };
  });

  app.put('/api/admin/sites/order', write, async (req) => {
    const { ids } = OrderBody.parse(req.body);
    await withTx(pool, async (c) => {
      await c.query(
        `UPDATE sites s SET sort_order = o.pos, updated_at = now() FROM unnest($1::uuid[]) WITH ORDINALITY AS o(id, pos) WHERE s.id = o.id`, [ids]);
      await writeAudit(c, req, { action: 'admin.site.order', entityType: 'site', details: { count: ids.length } });
    });
    void sendSites();
    return { ok: true };
  });

  /** Sicht einer Dienststelle geändert: wirksame Rollen der Konten dort und Zuweisungen nachziehen. */
  const scopeChanged = async (c: pg.PoolClient, req: FastifyRequest, of: string | string[]) => {
    const subs = typeof of === 'string' ? (await c.query<{ sub: string }>('SELECT sub FROM user_sites WHERE site_id = $1', [of])).rows.map((r) => r.sub) : of;
    for (const sub of subs) await syncAccess(c, req, sub);
    await assertStillAdmin(c, mustUser(req).sub);
  };

  /** Ohne wählbare Dienststelle könnte niemand einen zuständigen UHD angeben. */
  const keepOneActive = async (c: pg.PoolClient, id: string) => {
    await c.query(`SELECT pg_advisory_xact_lock(hashtext('portal.sites'))`);
    const r = await c.query('SELECT 1 FROM sites WHERE active AND id <> $1 LIMIT 1', [id]);
    if (!r.rowCount) throw new HttpError(422, 'Mindestens eine Dienststelle muss wählbar bleiben', 'last_site');
  };

  app.put('/api/admin/sites/:id', write, async (req) => {
    const { id } = IdParam.parse(req.params);
    const b = UpdateBody.parse(req.body);
    await withTx(pool, async (c) => {
      if (!b.active) await keepOneActive(c, id);
      const before = (await c.query<{ name: string; active: boolean; sees_all: boolean }>('SELECT name, active, sees_all FROM sites WHERE id = $1 FOR UPDATE', [id])).rows[0];
      if (!before) throw notFound();
      await c.query('UPDATE sites SET name = $2, active = $3, sees_all = $4, updated_at = now() WHERE id = $1', [id, b.name, b.active, b.seesAll]).catch(nameTaken);
      if (before.sees_all !== b.seesAll) await scopeChanged(c, req, id);
      await writeAudit(c, req, { action: 'admin.site.update', entityType: 'site', entityId: id, details: { before, after: b } });
    });
    void sendSites();
    return { ok: true };
  });

  app.put('/api/admin/sites/:id/rights', write, async (req) => {
    const { id } = IdParam.parse(req.params);
    const rights = UhdRightsBody.parse(req.body);
    await withTx(pool, async (c) => {
      const s = (await c.query<{ name: string; uhd_rights: unknown }>('SELECT name, uhd_rights FROM sites WHERE id = $1 FOR UPDATE', [id])).rows[0];
      if (!s) throw notFound();
      await c.query('UPDATE sites SET uhd_rights = $2, updated_at = now() WHERE id = $1', [id, JSON.stringify(rights)]);
      await writeAudit(c, req, { action: 'admin.site.rights', entityType: 'site', entityId: id, details: { site: s.name, before: readRights(s.uhd_rights), after: rights } });
    });
    return rights;
  });

  /** Startwerte unverändert übernehmen; Speichern der Zeiten bzw. Fristen bestätigt sie ebenfalls. */
  app.post('/api/admin/sites/:id/confirm', write, async (req) => {
    const { id } = IdParam.parse(req.params);
    const { part } = ConfirmBody.parse(req.body);
    await withTx(pool, async (c) => {
      const s = (await c.query<{ name: string }>(
        `UPDATE sites SET ${part === 'hours' ? 'hours_checked' : 'sla_checked'} = TRUE, updated_at = now() WHERE id = $1 RETURNING name`, [id])).rows[0];
      if (!s) throw notFound();
      await writeAudit(c, req, { action: 'admin.site.confirm', entityType: 'site', entityId: id, details: { site: s.name, part } });
    });
    return { ok: true };
  });

  app.post('/api/admin/sites/:id/delete', write, async (req) => {
    const { id } = IdParam.parse(req.params);
    await withTx(pool, async (c) => {
      const s = (await c.query<{ name: string }>('SELECT name FROM sites WHERE id = $1 FOR UPDATE', [id])).rows[0];
      if (!s) throw notFound();
      if ((await c.query('SELECT 1 FROM tickets WHERE site_id = $1 LIMIT 1', [id])).rowCount) {
        throw new HttpError(409, 'Zu dieser Dienststelle gibt es Tickets. Nehmen Sie sie stattdessen aus der Auswahl.', 'site_in_use');
      }
      await keepOneActive(c, id);
      // Zeiten, Fristen, Lösungen, Vorlagen und Links der Dienststelle gehen mit (ON DELETE CASCADE)
      const staff = (await c.query<{ sub: string }>('SELECT sub FROM user_sites WHERE site_id = $1', [id])).rows.map((r) => r.sub);
      await c.query('DELETE FROM sites WHERE id = $1', [id]);
      await scopeChanged(c, req, staff);
      await writeAudit(c, req, { action: 'admin.site.delete', entityType: 'site', entityId: id, details: { name: s.name } });
    });
    invalidateAssistant();
    invalidateSchedule();
    void sendSites();
    return { ok: true };
  });

  app.put('/api/admin/uhd-sites/:sub', write, async (req) => {
    const { sub } = SubParam.parse(req.params);
    const { siteIds } = UserSitesBody.parse(req.body);
    const account = (await staffAccounts(pool, kc)).find((a) => a.sub === sub);
    if (!account) throw new HttpError(404, 'Dieses Konto gehört nicht (mehr) zu UHD oder Administration', 'not_found');
    return withTx(pool, async (c) => {
      const r = await setUserSites(c, req, sub, siteIds);
      await assertStillAdmin(c, mustUser(req).sub);
      await writeAudit(c, req, { action: 'admin.user.sites', entityType: 'user', entityId: account.username, details: r });
      return r;
    });
  });

  /** Welche Dienststellen sieht ein Konto des Hauptstandorts? Sich selbst kann niemand beschränken (assertStillAdmin). */
  app.put('/api/admin/site-views/:sub', write, async (req) => {
    const { sub } = SubParam.parse(req.params);
    const { siteIds } = UserViewsBody.parse(req.body);
    const account = (await staffAccounts(pool, kc)).find((a) => a.sub === sub);
    if (!account) throw new HttpError(404, 'Dieses Konto gehört nicht (mehr) zu UHD oder Administration', 'not_found');
    const r = await withTx(pool, async (c) => {
      const done = await setUserViews(c, req, sub, siteIds);
      await assertStillAdmin(c, mustUser(req).sub);
      await writeAudit(c, req, { action: 'admin.user.views', entityType: 'user', entityId: account.username, details: { ...done, views: done.views ?? 'alle' } });
      return done;
    });
    void sendSites();
    return r;
  });
}
