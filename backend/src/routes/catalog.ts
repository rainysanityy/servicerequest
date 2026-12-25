import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { z } from 'zod';
import { APP_VERSION } from '../config.js';
import { mustUser, requireRole } from '../auth.js';
import { linkLevel } from '../linkAccess.js';
import { homeSite, rightsOf, scopeOf, siteIds, type Scope } from '../siteAccess.js';
import { HttpError, notFound, uuid } from '../util.js';
import { writeAudit } from '../audit.js';
import { withTx, type DbClient } from '../db.js';

/**
 * Dienststellen, die jemand als eigene wählen kann. UHD- und Admin-Konten einer abgeschotteten Dienststelle nur deren,
 * sonst bekämen sie über die Auswahl Hinweise und Anleitungen einer anderen.
 */
async function homeChoices(db: DbClient, scope: Scope): Promise<{ id: string; name: string }[]> {
  const only = scope.support ? siteIds(scope) : null;
  return (await db.query<{ id: string; name: string }>(
    'SELECT id, name FROM sites WHERE active AND ($1::uuid[] IS NULL OR id = ANY($1::uuid[])) ORDER BY sort_order, lower(name)',
    [only?.length ? only : null])).rows;
}

export async function catalogRoutes(app: FastifyInstance, { pool }: { pool: pg.Pool }) {
  const anyRole = requireRole(pool, 'user', 'first-level', 'admin');

  app.get('/api/me', { preHandler: anyRole }, async (req) => {
    const u = mustUser(req);
    const scope = await scopeOf(pool, u);
    const choices = await homeChoices(pool, scope);
    let home = await homeSite(pool, u.sub);
    // Nur eine Möglichkeit: gleich eintragen statt fragen
    if (!choices.some((x) => x.id === home?.id) && choices.length === 1) {
      await pool.query('UPDATE user_profiles SET home_site_id = $2 WHERE sub = $1', [u.sub, choices[0]!.id]);
      home = { ...choices[0]!, active: true };
    }
    const visible = siteIds(scope);
    const viewSites = visible ? (await pool.query('SELECT id, name FROM sites WHERE id = ANY($1) ORDER BY sort_order, lower(name)', [visible])).rows : [];
    return {
      sub: u.sub, username: u.username, name: u.name, email: u.email, roles: u.roles, links: await linkLevel(pool, u),
      // UHD: eigene Dienststellen und Rechte (Administration: alle Dienststellen, daher leer)
      sites: scope.sites.map(({ id, name }) => ({ id, name })), rights: rightsOf(scope),
      // alle sichtbaren Dienststellen, eigene und freigegebene; leer, wenn seesAllSites
      viewSites,
      // feste Dienststelle der Person; chooseSite: vor der Nutzung auswählen
      homeSite: home && { id: home.id, name: home.name }, chooseSite: choices.length > 1 && !choices.some((x) => x.id === home?.id),
      homeChoices: choices, seesAllSites: visible === null && scope.support,
    };
  });

  app.put('/api/me/site', { preHandler: anyRole, config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req) => {
    const u = mustUser(req);
    const { siteId } = z.object({ siteId: uuid }).strict().parse(req.body);
    return withTx(pool, async (c) => {
      const site = (await homeChoices(c, await scopeOf(c, u))).find((x) => x.id === siteId);
      if (!site) throw new HttpError(422, 'Diese Dienststelle steht nicht mehr zur Auswahl. Bitte neu laden.', 'invalid_site');
      const before = await homeSite(c, u.sub);
      if (before?.id !== site.id) {
        await c.query('UPDATE user_profiles SET home_site_id = $2 WHERE sub = $1', [u.sub, site.id]);
        await writeAudit(c, req, { action: 'user.site', entityType: 'user', entityId: u.username, details: { from: before?.name ?? null, to: site.name } });
      }
      return { homeSite: site };
    });
  });

  /** Dienststellen zur Auswahl beim Antrag und bei der Weitergabe. */
  app.get('/api/sites', { preHandler: anyRole }, async () => ({
    items: (await pool.query('SELECT id, name FROM sites WHERE active ORDER BY sort_order, lower(name)')).rows,
  }));

  /** Kleine Systeminfo für die Fußzeile der Startseite (Version, Code-Stand, Laufzeit). */
  app.get('/api/system/info', { preHandler: anyRole }, async () => ({
    version: APP_VERSION,
    commit: /^[0-9a-f]{7,40}$/.test(process.env['PORTAL_COMMIT'] ?? '') ? process.env['PORTAL_COMMIT'] : null,
    commitDate: /^\d{4}-\d{2}-\d{2}T/.test(process.env['PORTAL_COMMIT_DATE'] ?? '') ? process.env['PORTAL_COMMIT_DATE'] : null,
    startedAt: new Date(Date.now() - process.uptime() * 1000).toISOString(),
    uptimeSeconds: Math.round(process.uptime()),
  }));

  app.get('/api/catalog', { preHandler: anyRole }, async () => {
    const cats = await pool.query(
      'SELECT id, name, description, icon FROM categories WHERE active ORDER BY sort_order, name',
    );
    const items = await pool.query(
      `SELECT ci.id, ci.category_id, ci.name, ci.description, ci.requires_approval, ci.allow_group, ci.popular, ci.keywords
         FROM catalog_items ci JOIN categories c ON c.id = ci.category_id
        WHERE ci.active AND c.active ORDER BY ci.sort_order, ci.name`,
    );
    return {
      categories: cats.rows.map((c: { id: string }) => ({
        ...c,
        items: items.rows.filter((i: { category_id: string }) => i.category_id === c.id),
      })),
    };
  });

  app.get('/api/catalog/items/:id', { preHandler: anyRole }, async (req) => {
    const { id } = z.object({ id: uuid }).strict().parse(req.params);
    const { rows } = await pool.query(
      `SELECT ci.id, ci.category_id, c.name AS category_name, ci.name, ci.description, ci.form_schema,
              ci.requires_approval, ci.allow_group, ci.default_priority
         FROM catalog_items ci JOIN categories c ON c.id = ci.category_id
        WHERE ci.id = $1 AND ci.active AND c.active`,
      [id],
    );
    if (!rows[0]) throw notFound();
    return rows[0];
  });

  app.get('/api/statuses', { preHandler: anyRole }, async () => {
    const { rows } = await pool.query(
      'SELECT code, label, description, color_role, is_final FROM ticket_statuses ORDER BY sort_order',
    );
    return rows;
  });
}
