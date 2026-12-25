/** Dienststellen: Anlegen, Zuordnung der Konten und was daran hängt. Zugriffsregel und Rechte: siteAccess.ts. */
import type { FastifyRequest } from 'fastify';
import type pg from 'pg';
import { z } from 'zod';
import { effectiveRoles, type Role } from './auth.js';
import { writeAudit } from './audit.js';
import type { DbClient } from './db.js';
import { mainSite } from './siteAccess.js';
import { sitesOn } from './siteSwitch.js';
import { addEvent } from './ticketService.js';
import { conflict, HttpError, notFound, uuid } from './util.js';

export const MAX_SITES = 50;
/** Einsicht in weitere Dienststellen; null = alle, auch künftige */
export const UserViews = z.array(uuid).max(MAX_SITES).nullable();

export const SITES_OFF = 'Mehrere Dienststellen sind im Portal ausgeschaltet (SITES_ENABLED).';

/** Ausgeschaltet: was noch an anderen Dienststellen hängt und deshalb nicht alle erreicht. Gelöscht wird davon nichts. */
export interface SiteLeftovers { tickets: number; content: number; accounts: string[] }
export async function siteLeftovers(db: DbClient): Promise<SiteLeftovers> {
  const main = (await mainSite(db)).id;
  const { rows } = await db.query<SiteLeftovers>(
    `SELECT (SELECT count(*)::int FROM tickets t JOIN ticket_statuses s ON s.code = t.status WHERE t.site_id <> $1 AND NOT s.is_final) AS tickets,
            (SELECT count(*)::int FROM (SELECT site_id FROM standard_solutions WHERE active UNION ALL SELECT site_id FROM reply_templates WHERE active
                                        UNION ALL SELECT site_id FROM links) x WHERE site_id <> $1) AS content,
            ARRAY(SELECT p.display_name FROM user_profiles p WHERE p.roles && ARRAY['first-level','site-admin','admin']
                    AND EXISTS (SELECT 1 FROM user_sites us WHERE us.sub = p.sub)
                    AND NOT EXISTS (SELECT 1 FROM staff_sites x WHERE x.sub = p.sub AND x.sees_all) ORDER BY 1 LIMIT 50) AS accounts`, [main]);
  return rows[0]!;
}

export const nameTaken = (err: unknown): never => {
  if ((err as { code?: string }).code === '23505') throw conflict('Eine Dienststelle mit diesem Namen gibt es schon.');
  throw err;
};

/**
 * Legt eine Dienststelle mit allem an, was dazugehört. Warteschlange und Auswahl beim Antrag ergeben sich aus dem Eintrag,
 * die UHD-Rolle aus dem Vorgabewert von sites.uhd_rights. Weitere Bestandteile je Dienststelle (z. B. ein eigenes Lager)
 * gehören ebenfalls hierher, damit sie in derselben Transaktion entstehen.
 * from: von der Werkbank angelegt, mit der Kennung, unter der sie die Dienststelle schon führt.
 */
export async function createSite(c: pg.PoolClient, req: FastifyRequest, name: string, from?: { id: string; actor: string }): Promise<string> {
  await c.query(`SELECT pg_advisory_xact_lock(hashtext('portal.sites'))`);
  const n = (await c.query<{ n: number }>('SELECT count(*)::int AS n FROM sites')).rows[0]!.n;
  if (n >= MAX_SITES) throw new HttpError(400, `Höchstens ${MAX_SITES} Dienststellen`, 'too_many');
  const first = (await c.query<{ id: string }>('SELECT id FROM sites ORDER BY sort_order, lower(name) LIMIT 1')).rows[0]?.id ?? null;
  const { rows } = await c.query<{ id: string }>(
    `INSERT INTO sites (id, name, sort_order, holidays)
     SELECT coalesce($3::uuid, gen_random_uuid()), $1, coalesce(max(sort_order), 0) + 1, coalesce((SELECT holidays FROM sites WHERE id = $2), TRUE) FROM sites RETURNING id`,
    [name, first, from?.id ?? null]).catch(nameTaken);
  const id = rows[0]!.id;
  // Servicezeiten, Schließtage und Fristen der ersten Dienststelle als Startwerte
  await c.query(`INSERT INTO service_hour_ranges (site_id, weekday, open_time, close_time)
                 SELECT $1, weekday, open_time, close_time FROM service_hour_ranges WHERE site_id = $2`, [id, first]);
  await c.query('INSERT INTO service_closures (site_id, day, label) SELECT $1, day, label FROM service_closures WHERE site_id = $2', [id, first]);
  await c.query(`INSERT INTO sla_policies (site_id, priority, name, response_minutes, resolution_minutes, business_hours_only)
                 SELECT $1, priority, name, response_minutes, resolution_minutes, business_hours_only FROM sla_policies WHERE site_id = $2`, [id, first]);
  await writeAudit(c, req, { action: 'admin.site.create', entityType: 'site', entityId: id, details: { name, ...(from ? { source: 'werkbank', actor: from.actor } : {}) } });
  return id;
}

/** Ohne wählbare Dienststelle könnte niemand einen zuständigen UHD angeben. */
export async function keepOneActive(c: pg.PoolClient, id: string): Promise<void> {
  await c.query(`SELECT pg_advisory_xact_lock(hashtext('portal.sites'))`);
  const r = await c.query('SELECT 1 FROM sites WHERE active AND id <> $1 LIMIT 1', [id]);
  if (!r.rowCount) throw new HttpError(422, 'Mindestens eine Dienststelle muss wählbar bleiben', 'last_site');
}

/**
 * Löscht eine Dienststelle ohne Tickets. Zeiten, Fristen, Lösungen, Vorlagen und Links gehen mit (ON DELETE CASCADE).
 * Gibt die Konten zurück, die dort zugeordnet waren: ihre wirksamen Rollen muss der Aufrufer nachziehen (syncAccess).
 */
export async function deleteSite(c: pg.PoolClient, id: string): Promise<{ name: string; staff: string[] }> {
  const s = (await c.query<{ name: string; sees_all: boolean }>('SELECT name, sees_all FROM sites WHERE id = $1 FOR UPDATE', [id])).rows[0];
  if (!s) throw notFound();
  if (s.sees_all) throw new HttpError(422, 'Der Hauptstandort verwaltet das Portal und lässt sich nicht löschen', 'main_site');
  if ((await c.query('SELECT 1 FROM tickets WHERE site_id = $1 LIMIT 1', [id])).rowCount) {
    throw new HttpError(409, 'Zu dieser Dienststelle gibt es Tickets. Nehmen Sie sie stattdessen aus der Auswahl.', 'site_in_use');
  }
  await keepOneActive(c, id);
  const staff = (await c.query<{ sub: string }>('SELECT sub FROM user_sites WHERE site_id = $1', [id])).rows.map((r) => r.sub);
  await c.query('DELETE FROM sites WHERE id = $1', [id]);
  return { name: s.name, staff };
}

/** Dienststelle eines Eintrags (Lösung, Vorlage, Link) prüfen; null = für alle. */
export async function assertSite(c: DbClient, id: string | null): Promise<void> {
  if (id && !(await c.query('SELECT 1 FROM sites WHERE id = $1', [id])).rowCount) {
    throw new HttpError(422, 'Diese Dienststelle gibt es nicht (mehr). Bitte neu laden.', 'invalid_site');
  }
}

/** Dienststelle eines neuen Tickets prüfen. Bei genau einer wählbaren Dienststelle ist keine Angabe nötig. */
export async function siteForNewTicket(c: DbClient, siteId: string | undefined): Promise<string | null> {
  if (!sitesOn()) return (await mainSite(c)).id;
  const { rows } = await c.query<{ id: string }>('SELECT id FROM sites WHERE active');
  if (!siteId) {
    if (rows.length > 1) throw new HttpError(422, 'Bitte wählen Sie die Dienststelle', 'site_required');
    return rows[0]?.id ?? null;
  }
  if (!rows.some((s) => s.id === siteId)) throw new HttpError(422, 'Diese Dienststelle steht nicht mehr zur Auswahl. Bitte neu laden.', 'invalid_site');
  return siteId;
}

/**
 * Hebt Zuweisungen offener Tickets auf, die die bearbeitende Person nicht mehr sieht (Ticket weitergegeben bzw.
 * Person aus der Dienststelle genommen). Sonst bliebe das Ticket unbemerkt bei jemandem ohne Zugriff liegen.
 */
export async function unassignHidden(c: pg.PoolClient, req: FastifyRequest, of: { ticketId: string } | { sub: string }): Promise<number> {
  const [col, value] = 'ticketId' in of ? ['t.id::text', of.ticketId] : ['t.assignee_sub', of.sub];
  const { rows } = await c.query<{ id: string; sub: string }>(
    `UPDATE tickets t SET assignee_sub = NULL, version = t.version + 1, updated_at = now()
       FROM user_profiles p, ticket_statuses s
      WHERE ${col} = $1 AND p.sub = t.assignee_sub AND s.code = t.status AND NOT s.is_final
        AND NOT support_sees_site(p.sub, p.roles, t.site_id)
      RETURNING t.id, p.sub`, [value]);
  for (const r of rows) await addEvent(c, r.id, req.user?.sub ?? null, 'assigned', r.sub, null);
  return rows.length;
}

/**
 * Nach Änderungen an Dienststellen oder Zuordnungen: Die handelnde Person muss das Portal weiter ganz verwalten dürfen.
 * So bleibt immer mindestens ein solches Konto übrig.
 */
export async function assertStillAdmin(c: DbClient, sub: string): Promise<void> {
  if (!(await effectiveRoles(c, sub, ['admin', 'first-level', 'user'])).includes('admin')) {
    throw new HttpError(422, 'Damit würden Sie sich selbst den Zugriff auf das ganze Portal nehmen. Mindestens ein Admin muss alle Dienststellen einsehen, und das sind hier Sie.', 'self_lockout');
  }
}

/** Zieht nach, was an den Dienststellen eines Kontos hängt: wirksame Rolle im Profil und Zuweisungen offener Tickets. */
export async function syncAccess(c: pg.PoolClient, req: FastifyRequest, sub: string): Promise<number> {
  const p = (await c.query<{ roles: Role[] }>('SELECT roles FROM user_profiles WHERE sub = $1', [sub])).rows[0];
  if (p?.roles.some((r) => r === 'admin' || r === 'site-admin')) {
    await c.query('UPDATE user_profiles SET roles = $2 WHERE sub = $1', [sub, await effectiveRoles(c, sub, ['admin', 'first-level', 'user'])]);
  }
  return unassignHidden(c, req, { sub });
}

export interface StaffAccess {
  /** Dienststellen, zu denen das Konto gehört */
  siteIds?: string[] | undefined;
  /**
   * Einsicht, falls eine davon alle anderen einsieht: null = alle, auch künftige; sonst nur die eigenen und diese. Bleibt
   * gespeichert, wenn das Konto die Dienststelle wechselt, und gilt nach einer Rückkehr wieder.
   */
  views?: string[] | null | undefined;
}
export interface StaffAccessResult { sites?: string[]; views?: string[] | null; unassigned: number }

/** Prüft, dass es alle gibt, und liefert ihre Namen. */
export async function assertSites(db: DbClient, ids: string[]): Promise<string[]> {
  const { rows } = await db.query<{ name: string }>('SELECT name FROM sites WHERE id = ANY($1::uuid[]) ORDER BY sort_order', [ids]);
  if (rows.length !== new Set(ids).size) throw new HttpError(422, 'Eine der Dienststellen gibt es nicht mehr. Bitte neu laden.', 'invalid_site');
  return rows.map((r) => r.name);
}

/** Ersetzt Dienststellen und Einsicht eines UHD- oder Admin-Kontos; was fehlt, bleibt unverändert. */
export async function setStaffAccess(c: pg.PoolClient, req: FastifyRequest, sub: string, { siteIds, views }: StaffAccess): Promise<StaffAccessResult> {
  // Nacheinander: Zwei Admins könnten sich sonst gleichzeitig gegenseitig beschränken, und niemand verwaltete mehr das Portal
  await c.query(`SELECT pg_advisory_xact_lock(hashtext('portal.sites'))`);
  const done: Omit<StaffAccessResult, 'unassigned'> = {};
  if (siteIds) {
    done.sites = await assertSites(c, siteIds);
    await c.query('DELETE FROM user_sites WHERE sub = $1 AND NOT site_id = ANY($2::uuid[])', [sub, siteIds]);
    await c.query('INSERT INTO user_sites (sub, site_id) SELECT $1, unnest($2::uuid[]) ON CONFLICT DO NOTHING', [sub, siteIds]);
  }
  if (views !== undefined) {
    done.views = views && await assertSites(c, views);
    await c.query('DELETE FROM user_view_limits WHERE sub = $1', [sub]);
    if (views) {
      await c.query('INSERT INTO user_view_limits (sub) VALUES ($1)', [sub]);
      await c.query('INSERT INTO user_site_views (sub, site_id) SELECT DISTINCT $1, unnest($2::uuid[])', [sub, views]);
    }
  }
  // Erst wenn beides steht: sonst verlöre das Konto Zuweisungen, die es am Ende doch sieht
  return { ...done, unassigned: await syncAccess(c, req, sub) };
}
