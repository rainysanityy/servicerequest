/**
 * Abschaltbare Bereiche: Fahrzeugbuchung ("fleet") und Raumbuchung ("rooms").
 * Ausgeschaltet sieht sie niemand: Die API antwortet auch der Administration mit 404, als gäbe es den Bereich nicht, und Glocke,
 * Navigation und Statistik lassen ihn weg. Der Schalter (routes/modules.ts) bleibt erreichbar, die Daten bleiben gespeichert.
 */
import type { FastifyRequest } from 'fastify';
import type pg from 'pg';
import { writeAudit } from './audit.js';
import { hasRole, type AuthUser } from './auth.js';
import type { Db, DbClient } from './db.js';
import { forbidden, HttpError, notFound } from './util.js';

export const MODULES = ['fleet', 'rooms'] as const;
export type ModuleId = (typeof MODULES)[number];
/** off = ausgeschaltet, use = buchen, manage = zusätzlich verwalten */
export type ModuleLevel = 'off' | 'use' | 'manage';

/** Nur ein ausdrückliches „on“ schaltet ein: Bei einer unlesbaren Einstellung bleibt der Bereich verborgen. */
export async function enabledModules(db: DbClient): Promise<Record<ModuleId, boolean>> {
  const { rows } = await db.query<{ key: string }>(`SELECT key FROM portal_settings WHERE key IN ('module.fleet', 'module.rooms') AND value = 'on'`);
  const on = new Set(rows.map((r) => r.key));
  return { fleet: on.has('module.fleet'), rooms: on.has('module.rooms') };
}

export async function moduleLevels(db: DbClient, user: AuthUser): Promise<Record<ModuleId, ModuleLevel>> {
  const on = await enabledModules(db);
  const managed = hasRole(user, 'admin')
    ? new Set<string>(MODULES)
    : new Set((await db.query<{ module: string }>('SELECT module FROM module_managers WHERE sub = $1', [user.sub])).rows.map((r) => r.module));
  const level = (m: ModuleId): ModuleLevel => (!on[m] ? 'off' : managed.has(m) ? 'manage' : 'use');
  return { fleet: level('fleet'), rooms: level('rooms') };
}

/** onRequest-Hook für alle Routen eines Bereichs (nach der Anmeldung, vor dem Lesen des Inhalts). */
export function moduleGate(pool: Db, module: ModuleId) {
  return async () => {
    if (!(await enabledModules(pool))[module]) throw notFound();
  };
}

export async function isManager(db: DbClient, module: ModuleId, user: AuthUser): Promise<boolean> {
  return (await moduleLevels(db, user))[module] === 'manage';
}

/** preHandler: nur Verwaltung des Bereichs; protokolliert Ablehnungen wie requireRole. */
export function requireManager(pool: Db, module: ModuleId) {
  return async (req: FastifyRequest) => {
    if (!req.user) throw new HttpError(401, 'Anmeldung erforderlich', 'unauthenticated');
    if (await isManager(pool, module, req.user)) return;
    await writeAudit(pool, req, {
      action: 'authz.denied', entityType: 'route', entityId: `${req.method} ${req.routeOptions.url ?? ''}`,
      outcome: 'denied', details: { required: `${module}:manage` },
    });
    throw forbidden();
  };
}

/** Konten mit der Rolle Fahrzeug- bzw. Raumverwaltung (vergeben unter Benutzer & Rollen) */
export async function managersByModule(db: DbClient): Promise<Record<ModuleId, Set<string>>> {
  const { rows } = await db.query<{ module: ModuleId; sub: string }>('SELECT module, sub FROM module_managers');
  const of = (m: ModuleId) => new Set(rows.filter((r) => r.module === m).map((r) => r.sub));
  return { fleet: of('fleet'), rooms: of('rooms') };
}

/** Wer Meldungen des Bereichs bekommt: Konten mit der Rolle, sonst die Administration. */
export async function managerSubs(db: DbClient, module: ModuleId): Promise<string[]> {
  const named = (await db.query<{ sub: string }>('SELECT sub FROM module_managers WHERE module = $1', [module])).rows;
  const rows = named.length ? named : (await db.query<{ sub: string }>(`SELECT sub FROM user_profiles WHERE 'admin' = ANY(roles)`)).rows;
  return rows.map((r) => r.sub);
}

/** Meldung in der Glocke; wer die Aktion selbst ausgelöst hat, bekommt keine. */
export async function notifyModule(db: DbClient, module: ModuleId, n: { to: (string | null)[]; actor: string; kind: string; message: string; link: string }): Promise<void> {
  const to = [...new Set(n.to)].filter((s): s is string => !!s && s !== n.actor);
  if (!to.length) return;
  await db.query(
    `INSERT INTO notifications (recipient_sub, kind, actor_sub, message, link, module)
     SELECT p.sub, $2, $3, left($4, 300), $5, $6 FROM user_profiles p WHERE p.sub = ANY($1::text[])`,
    [to, n.kind, n.actor, n.message, n.link, module]);
}

/** SQL-Bedingung: Meldung n gehört zu keinem ausgeschalteten Bereich. */
export const NOTIFICATION_VISIBLE =
  `(n.module IS NULL OR EXISTS (SELECT 1 FROM portal_settings ps WHERE ps.key = 'module.' || n.module AND ps.value = 'on'))`;

/** SQL-Bedingung für Auswertungen: Protokolleinträge ausgeschalteter Bereiche nicht mitzählen (das Audit-Log selbst bleibt vollständig). */
export const AUDIT_ACTION_VISIBLE =
  `NOT EXISTS (SELECT 1 FROM (VALUES ('fleet'), ('rooms')) AS m(id)
                WHERE audit_log.action LIKE m.id || '.%'
                  AND NOT EXISTS (SELECT 1 FROM portal_settings ps WHERE ps.key = 'module.' || m.id AND ps.value = 'on'))`;

/** Zeitraum in deutscher Ortszeit, für Meldungstexte. */
export function rangeText(from: Date, to: Date): string {
  const o = { timeZone: 'Europe/Berlin' } as const;
  const day = (d: Date) => d.toLocaleDateString('de-DE', { ...o, day: '2-digit', month: '2-digit', year: 'numeric' });
  const time = (d: Date) => d.toLocaleTimeString('de-DE', { ...o, hour: '2-digit', minute: '2-digit' });
  return day(from) === day(to) ? `${day(from)}, ${time(from)}–${time(to)}` : `${day(from)}, ${time(from)} bis ${day(to)}, ${time(to)}`;
}

/**
 * Konto gelöscht: Verwaltung entziehen, offene Anfragen und künftige Buchungen freigeben. Ausgegebene Fahrzeuge bleiben als
 * unterwegs stehen, bis die KFZ-Stelle die Rückgabe erfasst.
 */
export async function cleanupModules(db: Db, sub: string): Promise<{ trips: number; rooms: number }> {
  await db.query('DELETE FROM module_managers WHERE sub = $1', [sub]);
  const why = 'Konto gelöscht';
  const trips = await db.query(
    `UPDATE fleet_trips SET status = 'cancelled', decision_note = $2, updated_at = now() WHERE driver_sub = $1 AND status IN ('requested', 'planned')`, [sub, why]);
  const rooms = await db.query(
    `UPDATE room_bookings SET status = 'cancelled', decision_note = $2, updated_at = now()
      WHERE booked_by_sub = $1 AND status IN ('requested', 'confirmed') AND ends_at > now()`, [sub, why]);
  return { trips: trips.rowCount ?? 0, rooms: rooms.rowCount ?? 0 };
}

/** Aufbewahrung wie bei Tickets: danach Namen und Dateien aus Fahrten und Schäden entfernen, Raumbuchungen löschen. Läuft auch, wenn ein Bereich aus ist. */
export async function pruneModules(pool: pg.Pool, days: number): Promise<{ anonymized_trips: number; anonymized_damages: number; deleted_room_bookings: number }> {
  if (days < 30) throw new Error('Aufbewahrungsfrist unterhalb des Minimums');
  const trips = await pool.query(
    `WITH old AS (
       UPDATE fleet_trips SET driver_sub = NULL, driver_name = 'anonymisiert', unit = '', dest = '–', purpose = '–', note = '', decision_note = '',
              return_note = '', anonymized = TRUE, updated_at = now()
        WHERE NOT anonymized AND status IN ('done', 'rejected', 'cancelled') AND coalesce(returned_at, ends_at) < now() - make_interval(days => $1)
        RETURNING id),
     gone AS (DELETE FROM fleet_files WHERE trip_id IN (SELECT id FROM old))
     SELECT id FROM old`, [days]);
  const damages = await pool.query(
    `WITH old AS (
       UPDATE fleet_damages SET reported_by = 'anonymisiert', description = '–', note = '', anonymized = TRUE, updated_at = now()
        WHERE NOT anonymized AND status = 'behoben' AND done_at < now() - make_interval(days => $1) RETURNING id),
     gone AS (DELETE FROM fleet_files WHERE damage_id IN (SELECT id FROM old))
     SELECT id FROM old`, [days]);
  const rooms = await pool.query('DELETE FROM room_bookings WHERE ends_at < now() - make_interval(days => $1)', [days]);
  return { anonymized_trips: trips.rowCount ?? 0, anonymized_damages: damages.rowCount ?? 0, deleted_room_bookings: rooms.rowCount ?? 0 };
}
