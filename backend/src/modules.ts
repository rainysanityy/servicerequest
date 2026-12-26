/**
 * Abschaltbare Bereiche, insgesamt und je Rolle (Admin → Bereiche je Rolle): die Buchungen Fahrzeuge ("fleet"), Räume ("rooms")
 * und Termine beim UHD ("appointments"), dazu Links, Statistik, Hilfe-Assistent, das Feedback zum
 * Portal und die Wahl des Designs („design“, reine Anzeige: ohne sie gilt das Design Standard).
 * Ausgeschaltet gibt es einen Bereich für die Betroffenen nicht: Die API antwortet mit 404, und Glocke, Navigation, Katalog und
 * Statistik lassen ihn weg. Der Schalter (routes/modules.ts) bleibt für die Administration erreichbar, die Daten bleiben gespeichert.
 *
 * Es zählt die höchste Rolle einer Person. Dazu kommen die Verwalterrollen der Buchungen (module_managers, vergeben unter Benutzer &
 * Rollen): Wer eine hat, verwaltet den Bereich auch dann, wenn er für die eigene Rolle aus ist, nicht aber, wenn er für alle oder für
 * Verwalter aus ist. Raumverwalter verwalten nur die Räume, die ihnen zugewiesen sind (room_managers).
 */
import type { FastifyRequest } from 'fastify';
import type pg from 'pg';
import { writeAudit } from './audit.js';
import { hasRole, mustUser, ROLES, type AuthUser, type Role } from './auth.js';
import type { Db, DbClient } from './db.js';
import { forbidden, HttpError, notFound } from './util.js';

export const MODULES = ['fleet', 'rooms', 'appointments'] as const;
export type ModuleId = (typeof MODULES)[number];
/** Alles, was sich ein- und ausschalten lässt */
export const AREAS = [...MODULES, 'links', 'stats', 'assistant', 'feedback', 'design'] as const;
export type AreaId = (typeof AREAS)[number];
export const isModule = (a: string): a is ModuleId => (MODULES as readonly string[]).includes(a);
/** off = ausgeschaltet, use = benutzen, manage = zusätzlich verwalten bzw. bearbeiten */
export type ModuleLevel = 'off' | 'use' | 'manage';
/** sidebar = Menüpunkt in der Seitenleiste; ausgeblendet bleibt der Bereich über den Katalog erreichbar. manager = hat die Verwalterrolle */
export interface ModuleState { level: ModuleLevel; sidebar: boolean; manager: boolean }

/**
 * Punkte der Seitenleiste und die Rollen, die sie haben. Die Administration blendet sie je Rolle ein und aus; das ändert keine Rechte,
 * die Seiten bleiben über das Kontomenü erreichbar, die Buchungen über den Katalog. „Admin“ fehlt mit Absicht, damit sich niemand den Weg zurück nimmt.
 */
export const NAV_ITEMS = {
  start: ROLES, catalog: ROLES, tickets: ROLES, approvals: ROLES, fleet: ROLES, rooms: ROLES, appointments: ROLES, links: ROLES, stats: ROLES,
  support: ['first-level', 'admin'], accounts: ['first-level', 'admin'], news: ROLES,
} as const satisfies Record<string, readonly Role[]>;
export type NavId = keyof typeof NAV_ITEMS;
export const NAV_IDS = Object.keys(NAV_ITEMS) as [NavId, ...NavId[]];
export const navKey = (id: NavId, r: Role) => `nav.${id}.role.${r}`;

/**
 * Ausgeblendete Punkte je Rolle. Ohne Einstellung sind alle da, nur die Buchungen nicht; für sie gilt dann noch das frühere
 * gemeinsame Häkchen (module.<buchung>.sidebar).
 */
export async function loadHiddenNav(db: DbClient): Promise<Record<Role, NavId[]>> {
  const { rows } = await db.query<{ key: string; value: string }>(`SELECT key, value FROM portal_settings WHERE key LIKE 'nav.%' OR key = ANY($1)`, [MODULES.map((m) => `module.${m}.sidebar`)]);
  const v = new Map(rows.map((r) => [r.key, r.value]));
  const of = (r: Role) => NAV_IDS.filter((id) => (isModule(id) ? (v.get(navKey(id, r)) ?? v.get(`module.${id}.sidebar`)) !== 'on' : v.get(navKey(id, r)) === 'off'));
  return { user: of('user'), 'first-level': of('first-level'), admin: of('admin') };
}

/** Es zählt die höchste Rolle. */
const topRole = (user: AuthUser): Role => (hasRole(user, 'admin') ? 'admin' : hasRole(user, 'first-level') ? 'first-level' : 'user');

/** Ein Wert je Bereich */
export const perArea = <T>(of: (a: AreaId) => T) => Object.fromEntries(AREAS.map((a) => [a, of(a)])) as Record<AreaId, T>;

export const roleKey = (a: AreaId, r: Role | 'manager') => `module.${a}.role.${r}`;
/** 'read' | 'write': ob der UHD Links bearbeitet; die Administration darf es immer, Mitarbeitende nie */
export const LINKS_UHD_KEY = 'links.access.first-level';

/** Bereiche mit einer Obergrenze offener Buchungen je Person (Termine haben ihre eigene Einstellung). */
export type CappedModule = 'fleet' | 'rooms';
export const maxOpenKey = (m: CappedModule) => `module.${m}.max_open`;
/** Vorgabe der Obergrenze; 0 bedeutet unbegrenzt. */
export const DEFAULT_MAX_OPEN: Record<CappedModule, number> = { fleet: 3, rooms: 3 };

/** Obergrenze offener Buchungen je Person für einen Bereich; 0 = unbegrenzt. */
export async function maxOpenBookings(db: DbClient, m: CappedModule): Promise<number> {
  const raw = (await db.query<{ value: string }>('SELECT value FROM portal_settings WHERE key = $1', [maxOpenKey(m)])).rows[0]?.value;
  const n = raw === undefined ? DEFAULT_MAX_OPEN[m] : Number(raw);
  return Number.isInteger(n) && n >= 0 ? n : DEFAULT_MAX_OPEN[m];
}

export interface AreaSettings {
  /** gilt für alle; aus schlägt die Rollen */
  enabled: boolean;
  roles: Record<Role, boolean>;
  /** wirkt die Verwalterrolle? nur Buchungen */
  manager: boolean;
}

export async function loadAreas(db: DbClient): Promise<{ areas: Record<AreaId, AreaSettings>; uhdEditsLinks: boolean }> {
  const { rows } = await db.query<{ key: string; value: string }>(
    'SELECT key, value FROM portal_settings WHERE key = ANY($1)',
    [[LINKS_UHD_KEY, ...AREAS.flatMap((a) => [`module.${a}`, roleKey(a, 'manager'), ...ROLES.map((r) => roleKey(a, r))])]]);
  const v = new Map(rows.map((r) => [r.key, r.value]));
  // Nur ein ausdrückliches „on“ schaltet ein: Bei einer unlesbaren Einstellung bleibt der Bereich verborgen
  const on = (key: string) => v.get(key) === 'on';
  return {
    areas: perArea((a) => ({
      enabled: on(`module.${a}`),
      roles: { user: on(roleKey(a, 'user')), 'first-level': on(roleKey(a, 'first-level')), admin: on(roleKey(a, 'admin')) },
      manager: isModule(a) && on(roleKey(a, 'manager')),
    })),
    uhdEditsLinks: v.get(LINKS_UHD_KEY) === 'write',
  };
}

/** Stand für die Oberfläche. Bei ausgeschalteten Bereichen steht nichts über den Menüpunkt darin. */
export async function moduleStates(db: DbClient, user: AuthUser): Promise<Record<AreaId, ModuleState> & { /** übrige Punkte, ohne Buchungen */ hiddenNav: NavId[] }> {
  const { levels, named } = await access(db, user);
  const hidden = (await loadHiddenNav(db))[topRole(user)];
  // Wer den Bereich verwaltet, braucht den Menüpunkt für die tägliche Arbeit
  const inMenu = (a: AreaId) => !isModule(a) || !hidden.includes(a) || named(a);
  return {
    ...perArea((a) => ({ level: levels[a], sidebar: levels[a] !== 'off' && inMenu(a), manager: named(a) })),
    hiddenNav: hidden.filter((id) => !isModule(id)),
  };
}

export async function moduleLevels(db: DbClient, user: AuthUser): Promise<Record<AreaId, ModuleLevel>> {
  return (await access(db, user)).levels;
}

async function access(db: DbClient, user: AuthUser) {
  const { areas, uhdEditsLinks } = await loadAreas(db);
  const role = topRole(user);
  const held = new Set((await db.query<{ module: string }>('SELECT module FROM module_managers WHERE sub = $1', [user.sub])).rows.map((r) => r.module));
  const named = (a: AreaId) => areas[a].enabled && areas[a].manager && held.has(a);
  // Termine verwaltet auch der UHD, ohne Verwalterrolle
  const byRole = (a: AreaId) => (role === 'admin' && (isModule(a) || a === 'links'))
    || (role === 'first-level' && (a === 'appointments' || (a === 'links' && uhdEditsLinks)));
  const levels = perArea<ModuleLevel>((a) => {
    if (!areas[a].enabled) return 'off';
    if (named(a)) return 'manage';
    if (!areas[a].roles[role]) return 'off';
    return byRole(a) ? 'manage' : 'use';
  });
  return { levels, named };
}

/** Buchungsbereiche, die die Person nicht sieht (für Meldungen und Auswertungen) */
export async function hiddenModules(db: DbClient, user: AuthUser): Promise<ModuleId[]> {
  const levels = await moduleLevels(db, user);
  return MODULES.filter((m) => levels[m] === 'off');
}

/** onRequest-Hook oder preHandler: Wer den Bereich nicht sieht, bekommt 404, als gäbe es ihn nicht. */
export function moduleGate(pool: Db, area: AreaId) {
  return async (req: FastifyRequest) => {
    if ((await moduleLevels(pool, mustUser(req)))[area] === 'off') throw notFound();
  };
}

/** Bei Räumen: welche davon, prüft routes/rooms.ts. */
export async function isManager(db: DbClient, module: AreaId, user: AuthUser): Promise<boolean> {
  return (await moduleLevels(db, user))[module] === 'manage';
}

/** preHandler (nach moduleGate): nur Verwaltung des Bereichs; protokolliert Ablehnungen wie requireRole. */
export function requireManager(pool: Db, module: AreaId) {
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

/** Konten je Verwalterrolle (vergeben unter Benutzer & Rollen) */
export async function managersByModule(db: DbClient): Promise<Record<ModuleId, Set<string>>> {
  const { rows } = await db.query<{ module: string; sub: string }>('SELECT module, sub FROM module_managers');
  const of = (m: ModuleId) => new Set(rows.filter((r) => r.module === m).map((r) => r.sub));
  return { fleet: of('fleet'), rooms: of('rooms'), appointments: of('appointments') };
}

/** SQL-Bedingung: Die Verwalterrolle des Bereichs ist eingeschaltet. */
export const managerRoleOn = (m: ModuleId) => `EXISTS (SELECT 1 FROM portal_settings WHERE key = '${roleKey(m, 'manager')}' AND value = 'on')`;

/** Konten, deren Verwalterrolle gerade wirkt; bei einem Raum die ihm zugewiesenen */
export async function namedSubs(db: DbClient, of: { module: ModuleId } | { room: string }): Promise<string[]> {
  return ('room' in of
    ? await db.query<{ sub: string }>(`SELECT sub FROM room_managers WHERE room_id = $1 AND ${managerRoleOn('rooms')}`, [of.room])
    : await db.query<{ sub: string }>(`SELECT sub FROM module_managers WHERE module = $1 AND ${managerRoleOn(of.module)}`, [of.module])).rows.map((r) => r.sub);
}

/** Wer Meldungen bekommt: die Verwalter des Bereichs bzw. des Raums, sonst die Administration. */
export async function managerSubs(db: DbClient, of: { module: ModuleId } | { room: string }): Promise<string[]> {
  const named = await namedSubs(db, of);
  if (named.length) return named;
  const { rows } = await db.query<{ sub: string }>(`SELECT sub FROM user_profiles WHERE 'admin' = ANY(roles)`);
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

/** SQL-Bedingung: Meldung n gehört zu keinem Bereich, den die Person nicht sieht; $n = hiddenModules(). */
export const notificationVisible = (n: number) => `(n.module IS NULL OR n.module <> ALL($${n}::text[]))`;

/**
 * Meldungsarten, die nur Verwaltende etwas angehen: Sie zeigen fremde Buchungen (wer wann welches Fahrzeug bzw.
 * welchen Raum/Termin möchte). Wird eine Verwalterrolle entzogen, dürfen die bereits erhaltenen Meldungen dieser
 * Art nicht in der Glocke stehen bleiben.
 */
export const MANAGER_NOTIFICATION_KINDS = ['fleet_request', 'fleet_withdrawn', 'rooms_request', 'appointment_booked'] as const;

/**
 * SQL-Bedingung: Eine Verwalter-Meldung ist nur sichtbar, solange die Person den Bereich gerade verwaltet (bei
 * Terminen auch als eingetragene Servicekraft). Dadurch verschwinden alte Meldungen, sobald die Verwalterrolle
 * entzogen ist – die eigenen Buchungs-Meldungen (andere Arten) bleiben erhalten. Parameter: kinds, managed, staff.
 */
export const managerKindVisible = (kinds: number, managed: number, staff: number) =>
  `(n.kind <> ALL($${kinds}::text[]) OR n.module = ANY($${managed}::text[]) OR (n.module = 'appointments' AND $${staff}::boolean))`;

export interface NotificationScope { hidden: ModuleId[]; managed: ModuleId[]; apptStaff: boolean }

/** Sichtbarkeits-Umfang für die Glocke in einem Rutsch: ausgeblendete und verwaltete Bereiche sowie Termin-Servicekraft. */
export async function notificationScope(db: DbClient, user: AuthUser): Promise<NotificationScope> {
  const levels = await moduleLevels(db, user);
  const apptStaff = ((await db.query('SELECT 1 FROM appointment_staff WHERE sub = $1', [user.sub])).rowCount ?? 0) > 0;
  return {
    hidden: MODULES.filter((m) => levels[m] === 'off'),
    managed: MODULES.filter((m) => levels[m] === 'manage'),
    apptStaff,
  };
}

/** SQL-Bedingung für Auswertungen: Protokolleinträge dieser Bereiche nicht mitzählen (das Audit-Log selbst bleibt vollständig); $n = hiddenModules(). */
export const auditActionVisible = (n: number) => `split_part(audit_log.action, '.', 1) <> ALL($${n}::text[])`;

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
