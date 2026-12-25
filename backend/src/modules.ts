/**
 * Abschaltbare Bereiche: Fahrzeugbuchung ("fleet"), Raumbuchung ("rooms") und Terminbuchung beim UHD ("appointments").
 * Ausgeschaltet sieht sie niemand: Die API antwortet auch der Administration mit 404, als gäbe es den Bereich nicht, und Glocke,
 * Navigation und Statistik lassen ihn weg. Der Schalter (routes/modules.ts) bleibt erreichbar, die Daten bleiben gespeichert.
 */
import type { FastifyRequest } from 'fastify';
import type pg from 'pg';
import { writeAudit } from './audit.js';
import { hasRole, type AuthUser } from './auth.js';
import type { Db, DbClient } from './db.js';
import { forbidden, HttpError, notFound } from './util.js';

export const MODULES = ['fleet', 'rooms', 'appointments'] as const;
export type ModuleId = (typeof MODULES)[number];
/** Bereiche mit Zusatzrolle unter Benutzer & Rollen; Räume haben ihre Verwaltung je Raum (room_managers). */
export const ROLE_MODULES = ['fleet'] as const;
export type RoleModule = (typeof ROLE_MODULES)[number];
export const isRoleModule = (s: string): s is RoleModule => (ROLE_MODULES as readonly string[]).includes(s);
/** off = ausgeschaltet, use = buchen, manage = zusätzlich verwalten */
export type ModuleLevel = 'off' | 'use' | 'manage';
/** sidebar = Menüpunkt in der Seitenleiste; ausgeblendet bleibt der Bereich über den Katalog erreichbar */
export interface ModuleState { level: ModuleLevel; sidebar: boolean }

/** Ein Wert je Bereich */
export const perModule = <T>(of: (m: ModuleId) => T) => Object.fromEntries(MODULES.map((m) => [m, of(m)])) as Record<ModuleId, T>;

/** Nur ein ausdrückliches „on“ schaltet ein: Bei einer unlesbaren Einstellung bleibt der Bereich verborgen. */
export async function enabledModules(db: DbClient): Promise<Record<ModuleId, boolean>> {
  const { rows } = await db.query<{ key: string }>(`SELECT key FROM portal_settings WHERE key = ANY($1) AND value = 'on'`, [MODULES.map((m) => `module.${m}`)]);
  const on = new Set(rows.map((r) => r.key));
  return perModule((m) => on.has(`module.${m}`));
}

/** Der Menüpunkt ist da, solange er nicht ausdrücklich ausgeblendet ist. */
export async function sidebarModules(db: DbClient): Promise<Record<ModuleId, boolean>> {
  const { rows } = await db.query<{ key: string }>(`SELECT key FROM portal_settings WHERE key = ANY($1) AND value = 'off'`, [MODULES.map((m) => `module.${m}.sidebar`)]);
  const off = new Set(rows.map((r) => r.key));
  return perModule((m) => !off.has(`module.${m}.sidebar`));
}

/** Stand für die Oberfläche. Bei ausgeschalteten Bereichen steht nichts über den Menüpunkt darin. */
export async function moduleStates(db: DbClient, user: AuthUser): Promise<Record<ModuleId, ModuleState>> {
  const [levels, sidebar] = [await moduleLevels(db, user), await sidebarModules(db)];
  return perModule((m) => ({ level: levels[m], sidebar: levels[m] !== 'off' && sidebar[m] }));
}

export async function moduleLevels(db: DbClient, user: AuthUser): Promise<Record<ModuleId, ModuleLevel>> {
  const on = await enabledModules(db);
  const managed = hasRole(user, 'admin')
    ? new Set<string>(MODULES)
    : new Set((await db.query<{ module: string }>(`SELECT module FROM module_managers WHERE sub = $1
        UNION SELECT 'rooms' FROM room_managers WHERE sub = $1`, [user.sub])).rows.map((r) => r.module));
  // Termine verwaltet der UHD selbst, ohne Zusatzrolle
  if (hasRole(user, 'first-level')) managed.add('appointments');
  return perModule((m) => (!on[m] ? 'off' : managed.has(m) ? 'manage' : 'use'));
}

/** onRequest-Hook für alle Routen eines Bereichs (nach der Anmeldung, vor dem Lesen des Inhalts). */
export function moduleGate(pool: Db, module: ModuleId) {
  return async () => {
    if (!(await enabledModules(pool))[module]) throw notFound();
  };
}

/** Bei Räumen: verwaltet mindestens einen; welchen, prüft routes/rooms.ts. */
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

/** Konten je Zusatzrolle (vergeben unter Benutzer & Rollen) */
export async function managersByModule(db: DbClient): Promise<Record<RoleModule, Set<string>>> {
  const { rows } = await db.query<{ module: string; sub: string }>('SELECT module, sub FROM module_managers');
  return { fleet: new Set(rows.filter((r) => r.module === 'fleet').map((r) => r.sub)) };
}

/** Wer Meldungen bekommt: Konten mit der Zusatzrolle bzw. die Zuständigen des Raums, sonst die Administration. */
export async function managerSubs(db: DbClient, of: { module: RoleModule } | { room: string }): Promise<string[]> {
  const named = ('room' in of
    ? await db.query<{ sub: string }>('SELECT sub FROM room_managers WHERE room_id = $1', [of.room])
    : await db.query<{ sub: string }>('SELECT sub FROM module_managers WHERE module = $1', [of.module])).rows;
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
  `NOT EXISTS (SELECT 1 FROM (VALUES ${MODULES.map((m) => `('${m}')`).join(', ')}) AS m(id)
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
export async function cleanupModules(db: Db, sub: string): Promise<{ trips: number; rooms: number; appointments: number }> {
  await db.query('DELETE FROM module_managers WHERE sub = $1', [sub]);
  await db.query('DELETE FROM room_managers WHERE sub = $1', [sub]);
  const why = 'Konto gelöscht';
  const trips = await db.query(
    `UPDATE fleet_trips SET status = 'cancelled', decision_note = $2, updated_at = now() WHERE driver_sub = $1 AND status IN ('requested', 'planned')`, [sub, why]);
  const rooms = await db.query(
    `UPDATE room_bookings SET status = 'cancelled', decision_note = $2, updated_at = now()
      WHERE booked_by_sub = $1 AND status IN ('requested', 'confirmed') AND ends_at > now()`, [sub, why]);
  await db.query('DELETE FROM appointment_staff WHERE sub = $1', [sub]);
  const appointments = await db.query(
    `UPDATE appointments SET status = 'cancelled', updated_at = now() WHERE booked_by_sub = $1 AND status = 'booked' AND ends_at > now()`, [sub]);
  return { trips: trips.rowCount ?? 0, rooms: rooms.rowCount ?? 0, appointments: appointments.rowCount ?? 0 };
}

/** Aufbewahrung wie bei Tickets: danach Namen und Dateien aus Fahrten und Schäden entfernen, Raumbuchungen und Termine löschen. Läuft auch, wenn ein Bereich aus ist. */
export async function pruneModules(pool: pg.Pool, days: number): Promise<{ anonymized_trips: number; anonymized_damages: number; deleted_room_bookings: number; deleted_appointments: number }> {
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
  const appointments = await pool.query('DELETE FROM appointments WHERE ends_at < now() - make_interval(days => $1)', [days]);
  await pool.query('DELETE FROM appointment_blocks WHERE ends_at < now() - make_interval(days => $1)', [days]);
  const rooms = await pool.query('DELETE FROM room_bookings WHERE ends_at < now() - make_interval(days => $1)', [days]);
  return { anonymized_trips: trips.rowCount ?? 0, anonymized_damages: damages.rowCount ?? 0, deleted_room_bookings: rooms.rowCount ?? 0, deleted_appointments: appointments.rowCount ?? 0 };
}
