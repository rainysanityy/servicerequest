/**
 * Links für Mitarbeitende: gemeinsame Liste mit Kategorien und höchstens einer Ebene Unterkategorien
 * (Aufbau wie die Abteilungs-Links der Admin-Werkbank). Lesen/Bearbeiten je Rolle: siehe linkAccess.ts.
 */
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type pg from 'pg';
import { z } from 'zod';
import { writeAudit } from '../audit.js';
import { mustUser, requireRole } from '../auth.js';
import { withTx, type DbClient } from '../db.js';
import { getLinkAccess, LinkAccessBody, linkLevel, requireLinks } from '../linkAccess.js';
import { contentSites, contentSql, scopeOf, siteIds } from '../siteAccess.js';
import { assertSite } from '../sites.js';
import { conflict, HttpError, line, notFound, uuid } from '../util.js';

const MAX_LINKS = 500;
const MAX_CATEGORIES = 100;

/** Nur https – kein javascript: o. Ä. und keine unverschlüsselten Ziele für alle Mitarbeitenden. */
function isWebUrl(v: string): boolean {
  try {
    const u = new URL(v);
    return /^https:\/\//i.test(v) && u.protocol === 'https:' && !u.username && !u.password;
  } catch { return false; }
}

const LinkBody = z.object({
  title: line(1, 80),
  url: z.string().trim().max(1000).refine(isWebUrl, 'Bitte eine Adresse mit https:// angeben (ohne Zugangsdaten)'),
  category_id: uuid.nullable().default(null),
  note: line(0, 200).default(''),
  icon: z.string().regex(/^[a-z0-9_]{0,40}$/).default(''),
  site_id: uuid.nullable().default(null),   // null = für alle Dienststellen
}).strict();

const CategoryBody = z.object({
  name: line(1, 60),
  color: z.string().trim().toLowerCase().regex(/^(|primary|secondary|tertiary|success|warning|error|#[0-9a-f]{6})$/, 'Ungültige Farbe').default(''),
  parent_id: uuid.nullable().default(null),
}).strict();

const IdParams = z.object({ id: uuid }).strict();

const nameTaken = (err: unknown): never => {
  if ((err as { code?: string }).code === '23505') throw conflict('Eine Kategorie mit diesem Namen gibt es hier schon.');
  throw err;
};

async function checkCategory(c: DbClient, id: string | null): Promise<void> {
  if (!id) return;
  const r = await c.query('SELECT 1 FROM link_categories WHERE id = $1', [id]);
  if (!r.rowCount) throw new HttpError(400, 'Diese Kategorie gibt es nicht (mehr). Bitte neu laden.', 'bad_category');
}

/** Oberkategorie muss selbst oberste Ebene sein (nur zwei Ebenen). */
async function checkParent(c: DbClient, parentId: string | null, selfId?: string): Promise<void> {
  if (!parentId) return;
  if (parentId === selfId) throw new HttpError(400, 'Eine Kategorie kann nicht in sich selbst liegen.', 'bad_parent');
  const parent = (await c.query<{ parent_id: string | null }>('SELECT parent_id FROM link_categories WHERE id = $1', [parentId])).rows[0];
  if (!parent) throw new HttpError(400, 'Die übergeordnete Kategorie gibt es nicht (mehr).', 'bad_parent');
  if (parent.parent_id) throw new HttpError(400, 'Unterkategorien können keine weiteren Unterkategorien haben.', 'bad_parent');
  if (selfId && (await c.query('SELECT 1 FROM link_categories WHERE parent_id = $1 LIMIT 1', [selfId])).rowCount) {
    throw new HttpError(400, 'Diese Kategorie hat selbst Unterkategorien und kann deshalb keine Unterkategorie werden.', 'bad_parent');
  }
}

export async function linkRoutes(app: FastifyInstance, { pool }: { pool: pg.Pool }) {
  const admin = requireRole(pool, 'admin');
  const write = { preHandler: requireLinks(pool, 'write'), config: { rateLimit: { max: 60, timeWindow: '1 minute' } } };
  /** Änderungen an der Liste nacheinander ausführen, damit Obergrenzen und die zwei Ebenen auch bei gleichzeitigen Änderungen gelten. */
  const change = <T>(fn: (c: pg.PoolClient) => Promise<T>) => withTx(pool, async (c) => {
    await c.query(`SELECT pg_advisory_xact_lock(hashtext('portal.links'))`);
    return fn(c);
  });

  app.get('/api/links', { preHandler: requireLinks(pool, 'read') }, async (req) => {
    const user = mustUser(req);
    const scope = await scopeOf(pool, user);
    const editable = siteIds(scope, 'links', 'write');
    // UHD und Administration: was ihre Rollen zeigen; Mitarbeitende: die eigene Dienststelle
    const visible = scope.admin || scope.sites.length ? siteIds(scope, 'links') : await contentSites(pool, user);
    const [level, links, categories] = await Promise.all([
      linkLevel(pool, user),
      pool.query<{ site_id: string | null }>(
        `SELECT t.id, t.category_id, t.title, t.url, t.note, t.icon, t.site_id, s.name AS site_name FROM links t LEFT JOIN sites s ON s.id = t.site_id
          WHERE ${contentSql(1)} ORDER BY t.sort_order, lower(t.title)`, [visible]),
      pool.query('SELECT id, parent_id, name, color FROM link_categories ORDER BY sort_order, lower(name)'),
    ]);
    // editSites: Dienststellen, für die die Person Links pflegt; null = alle und die gemeinsamen
    return {
      canEdit: level === 'write', editSites: level === 'write' ? editable : [],
      links: links.rows.map((l) => ({ ...l, can_edit: level === 'write' && (!editable || (!!l.site_id && editable.includes(l.site_id))) })),
      categories: categories.rows,
    };
  });

  /** Eigene Dienststellen darf pflegen, wer dort das Recht hat; Gemeinsames nur, wer es für alle Dienststellen hat. */
  const assertEditable = async (req: FastifyRequest, ...sites: (string | null)[]) => {
    const editable = siteIds(await scopeOf(pool, mustUser(req)), 'links', 'write');
    if (editable && !sites.every((id) => id !== null && editable.includes(id))) {
      throw new HttpError(403, 'Sie können nur Links Ihrer eigenen Dienststelle pflegen', 'other_site');
    }
  };
  /** Kategorien gelten für alle Dienststellen: anlegen darf jeder mit Bearbeitungsrecht, ändern nur mit dem Recht für alle. */
  const manage = { ...write, preHandler: [write.preHandler, (req: FastifyRequest) => assertEditable(req, null)] };

  /* ------------------------------------------------------------ Links */
  app.post('/api/links', write, async (req, reply) => {
    const b = LinkBody.parse(req.body);
    await assertEditable(req, b.site_id);
    const id = await change(async (c) => {
      await assertSite(c, b.site_id);
      await checkCategory(c, b.category_id);
      const n = (await c.query<{ n: number }>('SELECT count(*)::int AS n FROM links')).rows[0]!.n;
      if (n >= MAX_LINKS) throw new HttpError(400, `Höchstens ${MAX_LINKS} Links`, 'too_many');
      const { rows } = await c.query<{ id: string }>(
        `INSERT INTO links (title, url, category_id, note, icon, site_id, sort_order)
         SELECT $1, $2, $3, $4, $5, $6, coalesce(max(sort_order), 0) + 1 FROM links WHERE category_id IS NOT DISTINCT FROM $3 RETURNING id`,
        [b.title, b.url, b.category_id, b.note, b.icon, b.site_id]);
      await writeAudit(c, req, { action: 'link.create', entityType: 'link', entityId: rows[0]!.id, details: { title: b.title, url: b.url } });
      return rows[0]!.id;
    });
    reply.code(201);
    return { id };
  });

  app.put('/api/links/:id', write, async (req) => {
    const { id } = IdParams.parse(req.params);
    const b = LinkBody.parse(req.body);
    await change(async (c) => {
      await checkCategory(c, b.category_id);
      const before = (await c.query<{ title: string; url: string; site_id: string | null }>('SELECT title, url, site_id FROM links WHERE id = $1 FOR UPDATE', [id])).rows[0];
      if (!before) throw notFound();
      await assertEditable(req, b.site_id, before.site_id);
      await assertSite(c, b.site_id);
      await c.query('UPDATE links SET title = $2, url = $3, category_id = $4, note = $5, icon = $6, site_id = $7, updated_at = now() WHERE id = $1',
        [id, b.title, b.url, b.category_id, b.note, b.icon, b.site_id]);
      await writeAudit(c, req, { action: 'link.update', entityType: 'link', entityId: id, details: { title: b.title, url: b.url, before } });
    });
    return { ok: true };
  });

  app.post('/api/links/:id/delete', write, async (req) => {
    const { id } = IdParams.parse(req.params);
    await change(async (c) => {
      const { rows } = await c.query<{ title: string; url: string; site_id: string | null }>('DELETE FROM links WHERE id = $1 RETURNING title, url, site_id', [id]);
      if (!rows[0]) throw notFound();
      await assertEditable(req, rows[0].site_id);
      await writeAudit(c, req, { action: 'link.delete', entityType: 'link', entityId: id, details: rows[0] });
    });
    return { ok: true };
  });

  /* ------------------------------------------------------------ Kategorien */
  app.post('/api/links/categories', write, async (req, reply) => {
    const b = CategoryBody.parse(req.body);
    const id = await change(async (c) => {
      await checkParent(c, b.parent_id);
      const n = (await c.query<{ n: number }>('SELECT count(*)::int AS n FROM link_categories')).rows[0]!.n;
      if (n >= MAX_CATEGORIES) throw new HttpError(400, `Höchstens ${MAX_CATEGORIES} Kategorien`, 'too_many');
      const { rows } = await c.query<{ id: string }>(
        `INSERT INTO link_categories (parent_id, name, color, sort_order)
         SELECT $1, $2, $3, coalesce(max(sort_order), 0) + 1 FROM link_categories WHERE parent_id IS NOT DISTINCT FROM $1 RETURNING id`,
        [b.parent_id, b.name, b.color]).catch(nameTaken);
      await writeAudit(c, req, { action: 'link.category.create', entityType: 'link_category', entityId: rows[0]!.id, details: { name: b.name } });
      return rows[0]!.id;
    });
    reply.code(201);
    return { id };
  });

  /** Reihenfolge einer Ebene: IDs in neuer Reihenfolge */
  app.put('/api/links/categories/order', manage, async (req) => {
    const { ids } = z.object({ ids: z.array(uuid).min(1).max(MAX_CATEGORIES) }).strict().parse(req.body);
    await change(async (c) => {
      await c.query(
        `UPDATE link_categories c SET sort_order = o.pos, updated_at = now()
           FROM unnest($1::uuid[]) WITH ORDINALITY AS o(id, pos) WHERE c.id = o.id`, [ids]);
      await writeAudit(c, req, { action: 'link.category.order', entityType: 'link_category', details: { count: ids.length } });
    });
    return { ok: true };
  });

  app.put('/api/links/categories/:id', manage, async (req) => {
    const { id } = IdParams.parse(req.params);
    const b = CategoryBody.parse(req.body);
    await change(async (c) => {
      await checkParent(c, b.parent_id, id);
      const r = await c.query(
        `UPDATE link_categories SET name = $2, color = $3,
                sort_order = CASE WHEN parent_id IS NOT DISTINCT FROM $4 THEN sort_order
                  ELSE (SELECT coalesce(max(sort_order), 0) + 1 FROM link_categories WHERE parent_id IS NOT DISTINCT FROM $4) END,
                parent_id = $4, updated_at = now()
          WHERE id = $1`, [id, b.name, b.color, b.parent_id]).catch(nameTaken);
      if (!r.rowCount) throw notFound();
      await writeAudit(c, req, { action: 'link.category.update', entityType: 'link_category', entityId: id, details: { name: b.name } });
    });
    return { ok: true };
  });

  /** Löscht nie einen Link: Links wandern in die Oberkategorie bzw. nach „Ohne Kategorie“ (ON DELETE SET NULL). */
  app.post('/api/links/categories/:id/delete', manage, async (req) => {
    const { id } = IdParams.parse(req.params);
    await change(async (c) => {
      const cat = (await c.query<{ name: string; parent_id: string | null }>('SELECT name, parent_id FROM link_categories WHERE id = $1', [id])).rows[0];
      if (!cat) throw notFound();
      if (cat.parent_id) await c.query('UPDATE links SET category_id = $2 WHERE category_id = $1', [id, cat.parent_id]);
      await c.query('DELETE FROM link_categories WHERE id = $1', [id]);
      await writeAudit(c, req, { action: 'link.category.delete', entityType: 'link_category', entityId: id, details: { name: cat.name } });
    });
    return { ok: true };
  });

  /* ------------------------------------------------------------ Sicht der Mitarbeitenden (UHD: Rechte je Dienststelle) */
  app.get('/api/admin/links-access', { preHandler: admin }, async () => getLinkAccess(pool));

  app.put('/api/admin/links-access', { preHandler: admin, config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (req) => {
    const b = LinkAccessBody.parse(req.body);
    await withTx(pool, async (c) => {
      const before = await getLinkAccess(c);
      await c.query(
        `INSERT INTO portal_settings (key, value) VALUES ('links.access.user', $1)
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`, [b.user]);
      await writeAudit(c, req, { action: 'admin.links.access', entityType: 'settings', entityId: 'links.access', details: { before, after: b } });
    });
    return b;
  });
}
