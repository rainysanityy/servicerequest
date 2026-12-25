import type { FastifyInstance, FastifyRequest } from 'fastify';
import type pg from 'pg';
import { z } from 'zod';
import { APP_VERSION } from '../config.js';
import { mustUser, requireRole } from '../auth.js';
import { linkLevel } from '../linkAccess.js';
import { homeSite, mainSite, rightsOf, scopeOf, siteIds, type Scope } from '../siteAccess.js';
import { sitesOn } from '../siteSwitch.js';
import { HttpError, notFound, uuid } from '../util.js';
import { writeAudit } from '../audit.js';
import { withTx, type DbClient } from '../db.js';
import type { KeycloakAdmin } from '../keycloakAdmin.js';

/**
 * Dienststellen, die jemand als eigene wählen kann. UHD- und Admin-Konten einer abgeschotteten Dienststelle nur deren,
 * sonst bekämen sie über die Auswahl Hinweise und Anleitungen einer anderen.
 */
async function homeChoices(db: DbClient, scope: Scope): Promise<{ id: string; name: string }[]> {
  return activeSites(db, scope.support ? siteIds(scope) : null);
}

async function activeSites(db: DbClient, only: string[] | null = null): Promise<{ id: string; name: string }[]> {
  if (!sitesOn()) {
    const { id, name } = await mainSite(db);
    return [{ id, name }];
  }
  return (await db.query<{ id: string; name: string }>(
    'SELECT id, name FROM sites WHERE active AND ($1::uuid[] IS NULL OR id = ANY($1::uuid[])) ORDER BY sort_order, lower(name)',
    [only?.length ? only : null])).rows;
}

/**
 * Bei der Registrierung gewählte Dienststelle (Attribut in Keycloak, siehe scripts/keycloak-setup.mjs), noch ungeprüft. Nur
 * am ersten Tag: Danach gilt allein, was im Portal steht, auch wenn dort die Dienststelle inzwischen gelöscht ist.
 */
async function registeredSite(pool: pg.Pool, kc: KeycloakAdmin | null, req: FastifyRequest, sub: string): Promise<string | null> {
  if (!kc) return null;
  const fresh = await pool.query("SELECT 1 FROM user_profiles WHERE sub = $1 AND home_site_id IS NULL AND first_seen > now() - interval '1 day'", [sub]);
  if (!fresh.rowCount) return null;
  try {
    return (await kc.getUser(sub)).attributes?.['dienststelle']?.[0] ?? null;
  } catch (err) {
    req.log.warn({ err: (err as Error).message }, 'registered site not readable');   // dann fragt das Portal selbst
    return null;
  }
}

export async function catalogRoutes(app: FastifyInstance, { pool, kc }: { pool: pg.Pool; kc: KeycloakAdmin | null }) {
  const anyRole = requireRole(pool, 'user', 'first-level', 'admin');

  app.get('/api/me', { preHandler: anyRole }, async (req) => {
    const u = mustUser(req);
    const scope = await scopeOf(pool, u);
    const choices = await homeChoices(pool, scope);
    let home = await homeSite(pool, u.sub);
    // Nur eine Möglichkeit oder schon bei der Registrierung gewählt: gleich eintragen statt fragen
    if (sitesOn() && !choices.some((x) => x.id === home?.id)) {
      const registered = choices.length > 1 ? await registeredSite(pool, kc, req, u.sub) : null;
      const site = choices.length === 1 ? choices[0] : choices.find((x) => x.id === registered);
      if (site) {
        await pool.query('UPDATE user_profiles SET home_site_id = $2 WHERE sub = $1', [u.sub, site.id]);
        if (registered) await writeAudit(pool, req, { action: 'user.site', entityType: 'user', entityId: u.username, details: { from: null, to: site.name, source: 'registration' } });
        home = { ...site, active: true };
      }
    }
    const visible = siteIds(scope);
    const viewSites = visible ? (await pool.query('SELECT id, name FROM sites WHERE id = ANY($1) ORDER BY sort_order, lower(name)', [visible])).rows : [];
    return {
      // false: Das Portal zeigt nirgends Dienststellen
      multiSite: sitesOn(),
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
    if (!sitesOn()) throw notFound();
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

  /** Öffentlich: wählbare Dienststellen für das Registrierungsformular (Keycloak-Theme, js/look.js). Nur Kennung und Name. */
  app.get('/api/public/sites', { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } }, async (_req, reply) => {
    reply.header('cache-control', 'no-store');
    return { items: await activeSites(pool) };
  });

  /** Dienststellen zur Auswahl beim Antrag und bei der Weitergabe. */
  app.get('/api/sites', { preHandler: anyRole }, async () => ({
    items: await activeSites(pool),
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
