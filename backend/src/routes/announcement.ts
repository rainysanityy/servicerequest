import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { z } from 'zod';
import { DEFAULT_LOCK_MESSAGE, getAccessLock, invalidatePilot, saveAccessLock } from '../accessLock.js';
import { mustUser, requireRole } from '../auth.js';
import { writeAudit } from '../audit.js';
import { withTx, type DbClient } from '../db.js';
import { assertManages, contentSites, mainSite } from '../siteAccess.js';
import { sitesOn } from '../siteSwitch.js';
import { notFound, text, uuid } from '../util.js';

/** Hinweisbanner: eines für alle (portal_settings 'announcement') und je Dienststelle eines (sites.announcement). */
const Body = z.object({
  text: text(0, 500),
  level: z.enum(['info', 'warning', 'critical']).default('info'),
  until: z.string().datetime({ offset: true }).nullable().default(null),
  siteId: uuid.nullable().default(null),   // null = für alle
}).strict();

export interface Announcement { text: string; level: 'info' | 'warning' | 'critical'; until: string | null; updatedAt: string }

async function read(db: pg.Pool | pg.PoolClient): Promise<Announcement | null> {
  const { rows } = await db.query<{ value: string; updated_at: Date }>(
    `SELECT value, updated_at FROM portal_settings WHERE key = 'announcement'`);
  const row = rows[0];
  if (!row) return null;
  try {
    const v = JSON.parse(row.value) as Omit<Announcement, 'updatedAt'>;
    return v.text ? { ...v, updatedAt: row.updated_at.toISOString() } : null;
  } catch { return null; }
}

/** Banner dieser Dienststellen */
async function readSites(db: DbClient, sites: string[]): Promise<(Announcement & { site: string })[]> {
  const { rows } = await db.query<{ name: string; announcement: Announcement }>(
    `SELECT name, announcement FROM sites WHERE announcement IS NOT NULL AND id = ANY($1::uuid[])
      ORDER BY sort_order, lower(name)`, [sites]);
  return rows.map((r) => ({ ...r.announcement, site: sitesOn() ? r.name : '' }));
}

/** Neuigkeiten (Knopf „Neuigkeiten“): nur Einträge der letzten N Tage anzeigen, 0 = alle. */
const CHANGELOG_DEFAULT_DAYS = 60;
async function readChangelogDays(db: pg.Pool | pg.PoolClient): Promise<number> {
  const { rows } = await db.query<{ value: string }>(`SELECT value FROM portal_settings WHERE key = 'changelog.days'`);
  const n = Number(rows[0]?.value ?? CHANGELOG_DEFAULT_DAYS);
  return Number.isInteger(n) && n >= 0 && n <= 3650 ? n : CHANGELOG_DEFAULT_DAYS;
}
const ChangelogBody = z.object({ days: z.number().int().min(0).max(3650) }).strict();

/** Sichtbar, solange Text gesetzt und das Ablaufdatum nicht erreicht ist. */
export function isActive(a: Announcement | null, now = new Date()): a is Announcement {
  return !!a && !!a.text && (!a.until || new Date(a.until).getTime() > now.getTime());
}

const LockBody = z.object({ enabled: z.boolean(), message: text(0, 500).default(''), pilot: z.boolean().default(false) }).strict();
const PilotName = z.string().trim().toLowerCase().regex(/^[a-z0-9._@-]{2,64}$/, 'Personalnummer bzw. Benutzername ungültig');
const PilotAdd = z.object({ usernames: z.array(PilotName).min(1).max(300), note: text(0, 200).default('') }).strict();
const PilotRemove = z.object({ usernames: z.array(PilotName).min(1).max(300) }).strict();

export async function announcementRoutes(app: FastifyInstance, { pool }: { pool: pg.Pool }) {
  const anyRole = requireRole(pool, 'user', 'first-level', 'admin');
  const admin = requireRole(pool, 'admin');
  const siteAdmin = requireRole(pool, 'admin', 'site-admin');
  const support = requireRole(pool, 'first-level', 'admin');

  /* ------------------------------------------------ Zugangssperre für Mitarbeitende */
  app.get('/api/support/access-lock', { preHandler: support }, async () => {
    const l = await getAccessLock(pool, true);
    return { ...l, defaultMessage: DEFAULT_LOCK_MESSAGE };
  });

  app.put('/api/admin/access-lock', { preHandler: admin, config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (req) => {
    const body = LockBody.parse(req.body);
    const user = mustUser(req);
    const before = await getAccessLock(pool, true);
    const next = body.enabled
      ? { enabled: true, message: body.message.trim(), since: before.enabled ? before.since : new Date().toISOString(), byName: before.enabled ? before.byName : user.name || user.username, pilot: body.pilot }
      : { enabled: false, message: body.message.trim(), since: null, byName: null, pilot: false };
    await withTx(pool, async (c) => {
      await saveAccessLock(c, next);
      // Während der Sperre konnte sich niemand anmelden – Inaktivitätsfrist beginnt nach Freigabe neu
      if (before.enabled && !next.enabled) await c.query('UPDATE account_lifecycle SET tracked_since = now() WHERE locked_at IS NULL');
      if (before.enabled !== next.enabled || before.message !== next.message || !!before.pilot !== !!next.pilot) {
        await writeAudit(c, req, {
          action: next.enabled ? (before.enabled ? 'admin.access_lock.update' : 'admin.access_lock.enable') : 'admin.access_lock.disable',
          entityType: 'settings', entityId: 'access.lock',
          details: next.enabled ? { message: next.message || '(Standardtext)', pilot: next.pilot } : { lockedSince: before.since },
        });
      }
    });
    return { ...(await getAccessLock(pool, true)), defaultMessage: DEFAULT_LOCK_MESSAGE };
  });

  /* ---------------------------------------------------------- Pilotgruppe */
  app.get('/api/admin/pilot', { preHandler: admin }, async () => {
    const { rows } = await pool.query(
      `SELECT p.username, p.note, p.added_at, a.display_name AS added_by_name,
              u.display_name AS name, lower(u.email) AS email, u.last_seen
         FROM pilot_users p
         LEFT JOIN user_profiles u ON lower(u.username) = p.username
         LEFT JOIN user_profiles a ON a.sub = p.added_by_sub
        ORDER BY p.added_at DESC, p.username`);
    return { items: rows };
  });

  app.post('/api/admin/pilot', { preHandler: admin, config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (req) => {
    const user = mustUser(req);
    const b = PilotAdd.parse(req.body);
    const names = [...new Set(b.usernames)];
    const added = await withTx(pool, async (c) => {
      const r = await c.query(
        `INSERT INTO pilot_users (username, note, added_by_sub) SELECT u, NULLIF($2, ''), $3 FROM unnest($1::text[]) u
         ON CONFLICT (username) DO NOTHING`, [names, b.note, user.sub]);
      await writeAudit(c, req, { action: 'admin.pilot.add', entityType: 'settings', entityId: 'pilot', details: { count: r.rowCount ?? 0, usernames: names.slice(0, 50) } });
      return r.rowCount ?? 0;
    });
    invalidatePilot();
    return { added };
  });

  app.post('/api/admin/pilot/delete', { preHandler: admin, config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (req) => {
    const b = PilotRemove.parse(req.body);
    const removed = await withTx(pool, async (c) => {
      const r = await c.query('DELETE FROM pilot_users WHERE username = ANY($1::text[])', [b.usernames]);
      await writeAudit(c, req, { action: 'admin.pilot.remove', entityType: 'settings', entityId: 'pilot', details: { count: r.rowCount ?? 0, usernames: b.usernames.slice(0, 50) } });
      return r.rowCount ?? 0;
    });
    invalidatePilot();
    return { removed };
  });

  app.get('/api/announcement', { preHandler: anyRole }, async (req) => {
    const a = await read(pool);
    const bySite = await readSites(pool, await contentSites(pool, mustUser(req)));
    // nächstes angekündigtes bzw. laufendes Wartungsfenster
    const m = (await pool.query<{ id: string; starts_at: Date; ends_at: Date; message: string; state: string; lock_access: boolean }>(
      `SELECT id, starts_at, ends_at, message, state, lock_access FROM maintenance_windows
        WHERE (state = 'active' AND ends_at > now())
           OR (state = 'planned' AND ends_at > now() AND starts_at <= now() + make_interval(days => announce_days))
        ORDER BY starts_at LIMIT 1`)).rows[0];
    return {
      announcement: isActive(a) ? a : null,
      siteAnnouncements: bySite.filter((x) => isActive(x)),
      maintenance: m ? { id: m.id, startsAt: m.starts_at.toISOString(), endsAt: m.ends_at.toISOString(), message: m.message, active: m.state === 'active', lockAccess: m.lock_access } : null,
      changelogDays: await readChangelogDays(pool),
    };
  });

  const readFor = async (db: DbClient, siteId: string | null): Promise<Announcement | null> => {
    // Ohne Dienststellen gibt es ein Hinweisbanner; ein vorher nur für den Hauptstandort gesetztes bleibt so änderbar
    if (!siteId) {
      const a = await read(db);
      return sitesOn() || isActive(a) ? a : readFor(db, (await mainSite(db)).id);
    }
    const row = (await db.query<{ announcement: Announcement | null }>('SELECT announcement FROM sites WHERE id = $1', [siteId])).rows[0];
    if (!row) throw notFound();
    return row.announcement;
  };

  app.get('/api/admin/announcement', { preHandler: siteAdmin }, async (req) => {
    const siteId = z.object({ siteId: uuid.optional() }).strict().parse(req.query).siteId ?? null;
    await assertManages(pool, req, siteId);
    const a = await readFor(pool, siteId);
    return { announcement: a, active: isActive(a) };
  });

  app.put('/api/admin/announcement', { preHandler: siteAdmin, config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (req) => {
    const { siteId, ...body } = Body.parse(req.body);
    await assertManages(pool, req, siteId);
    const a = await withTx(pool, async (c) => {
      let site: string | null = null;
      if (siteId) {
        const r = await c.query<{ name: string }>('UPDATE sites SET announcement = $2, updated_at = now() WHERE id = $1 RETURNING name',
          [siteId, body.text ? JSON.stringify({ ...body, updatedAt: new Date().toISOString() }) : null]);
        if (!r.rows[0]) throw notFound();
        site = r.rows[0].name;
      } else {
        await c.query(
          `INSERT INTO portal_settings (key, value) VALUES ('announcement', $1)
           ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
          [JSON.stringify(body.text ? body : { text: '', level: 'info', until: null })]);
        if (!sitesOn()) await c.query('UPDATE sites SET announcement = NULL WHERE id = $1', [(await mainSite(c)).id]);
      }
      await writeAudit(c, req, {
        action: body.text ? 'admin.announcement.update' : 'admin.announcement.clear', entityType: 'settings', entityId: 'announcement',
        details: { ...(site ? { site } : {}), ...(body.text ? { level: body.level, until: body.until, length: body.text.length } : {}) },
      });
      return readFor(c, siteId);
    });
    return { announcement: a, active: isActive(a) };
  });

  app.put('/api/admin/changelog', { preHandler: admin, config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (req) => {
    const b = ChangelogBody.parse(req.body);
    await withTx(pool, async (c) => {
      await c.query(
        `INSERT INTO portal_settings (key, value) VALUES ('changelog.days', $1)
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`, [String(b.days)]);
      await writeAudit(c, req, { action: 'admin.changelog.days', entityType: 'settings', entityId: 'changelog.days', details: { days: b.days } });
    });
    return { changelogDays: b.days };
  });
}
