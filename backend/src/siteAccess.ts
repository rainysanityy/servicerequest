/**
 * Dienststellen (im Code: sites) und UHD-Rollen (Administration → Dienststellen & Rechte).
 *
 * Zugriffsregel: UHD- und Admin-Konten gehören zu Dienststellen (user_sites) und sehen nur deren Tickets, Personen und
 * Einstellungen. Nur eine Dienststelle, der Hauptstandort, hat sees_all: Wer dazugehört, sieht alle, außer das Konto ist auf
 * einzelne beschränkt (user_view_limits). Tickets und Personen ohne Dienststelle sieht nur, wer alle sieht. Beides
 * verrechnet die Sicht staff_sites; Gegenstück in der Datenbank: support_sees_site(), beide in Migration 027.
 * Welche Admins das ganze Portal verwalten und welche nur ihre Dienststellen, entscheidet effectiveRoles() in auth.ts.
 *
 * Rechte: Jede Dienststelle hat eine eigene UHD-Rolle mit einer Stufe je Bereich. Gehört ein Konto zu mehreren, gilt die
 * höchste Stufe; bei Rechten, die an einem Ticket hängen, die der Dienststelle des Tickets oder einer, die alle einsieht.
 */
import type { FastifyRequest } from 'fastify';
import type pg from 'pg';
import { z } from 'zod';
import { hasRole, mustUser, type AuthUser } from './auth.js';
import { writeAudit } from './audit.js';
import type { DbClient } from './db.js';
import { sitesOn } from './siteSwitch.js';
import { forbidden, HttpError } from './util.js';

/** Hauptstandort; jede Installation hat genau einen (Migration 028) */
export async function mainSite(db: DbClient): Promise<{ id: string; name: string; active: boolean }> {
  return (await db.query<{ id: string; name: string; active: boolean }>(
    'SELECT id, name, active FROM sites ORDER BY sees_all DESC, sort_order, lower(name) LIMIT 1')).rows[0]!;
}

export type Level = 'none' | 'read' | 'write';
const RANK: Record<Level, number> = { none: 0, read: 1, write: 2 };

/**
 * Bereiche mit Stufen. Ein neuer Bereich braucht auch eine Migration, die ihn in sites.uhd_rights ergänzt
 * (Vorgabewert und vorhandene Zeilen); bis dahin gilt er als gesperrt.
 */
const levels = z.enum(['none', 'read', 'write']);
const onOff = z.enum(['none', 'write']);
export const UhdRightsBody = z.object({
  accounts: levels,   // Konten ansehen; Passwort und Zwei-Faktor zurücksetzen
  approvers: levels,  // Abteilungsleitungen ansehen; freischalten und entfernen
  stats: levels,      // Support-Statistik und Prognose; XML-Export
  stock: levels,      // Lager der Werkbank ansehen; aus dem Ticket ausbuchen
  onbehalf: onOff,    // Tickets im Auftrag einer anderen Person anlegen
  transfer: onOff,    // Tickets an eine andere Dienststelle weitergeben
  links: levels,      // Seite „Links“ ansehen; bearbeiten
}).strict();
export type UhdRights = z.infer<typeof UhdRightsBody>;
export type Area = keyof UhdRights;
export const AREAS = Object.keys(UhdRightsBody.shape) as Area[];

const all = (level: Level) => Object.fromEntries(AREAS.map((a) => [a, level])) as Record<Area, Level>;

/** Gespeicherte Rechte lesen; Fehlendes oder Unlesbares gilt als gesperrt. */
export function readRights(raw: unknown): Record<Area, Level> {
  const out = all('none');
  for (const a of AREAS) {
    const v = UhdRightsBody.shape[a].safeParse((raw as Record<string, unknown> | null)?.[a]);
    if (v.success) out[a] = v.data;
  }
  return out;
}

/** seesAll: ohne Beschränkung; also: weitere Dienststellen, die ein beschränktes Konto über diese einsieht */
export interface SiteRole { id: string; name: string; seesAll: boolean; also: string[]; rights: Record<Area, Level> }
export interface Scope {
  /** UHD oder Administration */
  support: boolean;
  /** Administration des ganzen Portals: alle Dienststellen, alle Rechte */
  admin: boolean;
  /** Dienststellen des UHD- bzw. Admin-Kontos; admin hat Zugriff auch ohne sie */
  sites: SiteRole[];
}

const cache = new WeakMap<AuthUser, Promise<Scope>>();
/** Dienststellen und Rechte der angemeldeten Person; je Anfrage nur einmal geladen. */
export function scopeOf(db: DbClient, user: AuthUser): Promise<Scope> {
  let s = cache.get(user);
  if (!s) cache.set(user, s = loadScope(db, user));
  return s;
}

async function loadScope(db: DbClient, user: AuthUser): Promise<Scope> {
  if (!hasRole(user, 'first-level', 'admin')) return { support: false, admin: false, sites: [] };
  const { rows } = await db.query<{ id: string; name: string; sees_all: boolean; also: string[]; uhd_rights: unknown }>(
    `SELECT site_id AS id, name, sees_all, also, uhd_rights FROM staff_sites WHERE sub = $1 ORDER BY sort_order, lower(name)`, [user.sub]);
  const isAdmin = hasRole(user, 'admin', 'site-admin');
  return {
    support: true, admin: hasRole(user, 'admin'),
    sites: rows.map((r) => ({ id: r.id, name: r.name, seesAll: r.sees_all, also: r.also, rights: isAdmin ? all('write') : readRights(r.uhd_rights) })),
  };
}

const covers = (s: SiteRole, siteId: string | null) => s.seesAll || s.id === siteId || (siteId !== null && s.also.includes(siteId));

/** Darf die Person dieses Ticket als Support bearbeiten? */
export function seesSite(scope: Scope, siteId: string | null): boolean {
  if (!scope.support) return false;
  return scope.admin || scope.sites.some((s) => covers(s, siteId));
}

/** Stufe in einem Bereich; mit Dienststelle (Ticket) die der dort zuständigen Rollen, sonst die höchste. */
export function levelOf(scope: Scope, area: Area, siteId: string | null = null): Level {
  if (scope.admin) return 'write';
  return scope.sites.filter((s) => siteId === null || covers(s, siteId))
    .reduce<Level>((max, s) => (RANK[s.rights[area]] > RANK[max] ? s.rights[area] : max), 'none');
}

export const allows = (level: Level, need: 'read' | 'write') => RANK[level] >= RANK[need];

export function rightsOf(scope: Scope): Record<Area, Level> {
  return Object.fromEntries(AREAS.map((a) => [a, levelOf(scope, a)])) as Record<Area, Level>;
}

/**
 * Sichtbare Dienststellen als Abfrageparameter: null = alle, sonst Liste der IDs. Mit Bereich nur die, deren Rolle dort
 * die verlangte Stufe hat.
 */
export function siteIds(scope: Scope, area?: Area, need: 'read' | 'write' = 'read'): string[] | null {
  if (scope.admin) return null;
  const sites = scope.sites.filter((s) => !area || allows(s.rights[area], need));
  return sites.some((s) => s.seesAll) ? null : [...new Set(sites.flatMap((s) => [s.id, ...s.also]))];
}

/** SQL-Bedingung zu siteIds() für Tickets: param ist die Platzhalternummer, alias das Kürzel der Tabelle. */
export const siteSql = (param: number, alias = 't') =>
  `($${param}::uuid[] IS NULL OR ${alias}.site_id = ANY($${param}::uuid[]))`;

/** Wie siteSql, aber für Inhalte (Lösungen, Vorlagen, Links): ohne Dienststelle gelten sie für alle. */
export const contentSql = (param: number, alias = 't') => `(${alias}.site_id IS NULL OR ${siteSql(param, alias)})`;

/** Feste Dienststelle der Person; null = noch nicht gewählt. Ohne Dienststellen für alle der Hauptstandort. */
export async function homeSite(db: DbClient, sub: string): Promise<{ id: string; name: string; active: boolean } | null> {
  if (!sitesOn()) return mainSite(db);
  return (await db.query<{ id: string; name: string; active: boolean }>(
    'SELECT s.id, s.name, s.active FROM user_profiles p JOIN sites s ON s.id = p.home_site_id WHERE p.sub = $1', [sub])).rows[0] ?? null;
}

/** Dienststellen, deren Hinweise und Anleitungen die Person bekommt: die eigene, bei UHD und Admins dazu die betreuten. */
export async function contentSites(db: DbClient, user: AuthUser): Promise<string[]> {
  const scope = await scopeOf(db, user);
  const own = scope.sites.map((s) => s.id);
  // Konto ohne Einsicht in alles: nur die Inhalte seiner Dienststellen, auch wenn die Person früher eine andere gewählt hatte
  if (own.length && siteIds(scope)) return own;
  const home = await homeSite(db, user.sub);
  return [...new Set([...(home ? [home.id] : []), ...own])];
}

/** SQL-Bedingung zu siteIds() für Personen (Tabelle user_profiles). Ohne gewählte Dienststelle: nur, wer alle sieht. */
export const personSql = (param: number, alias = 'u') =>
  `($${param}::uuid[] IS NULL OR ${alias}.home_site_id = ANY($${param}::uuid[]))`;

async function deny(pool: pg.Pool, req: FastifyRequest, required: string): Promise<never> {
  await writeAudit(pool, req, {
    action: 'authz.denied', entityType: 'route', entityId: `${req.method} ${req.routeOptions.url ?? ''}`,
    outcome: 'denied', details: { required },
  });
  throw forbidden();
}

/**
 * Einstellungen einer Dienststelle ändern: Administration des Portals alles, Administration einer Dienststelle nur deren
 * Einträge. Gemeinsames (null) ändert nur die Administration des Portals. Vorher: requireRole(pool, 'admin', 'site-admin').
 */
export async function assertManages(pool: pg.Pool, req: FastifyRequest, ...sites: (string | null)[]): Promise<void> {
  const scope = await scopeOf(pool, mustUser(req));
  if (!scope.admin && !sites.every((id) => id !== null && scope.sites.some((s) => s.id === id))) await deny(pool, req, 'site-admin');
}

/** preHandler: UHD oder Administration mit der verlangten Stufe im Bereich; protokolliert Ablehnungen wie requireRole. */
export function requireRight(pool: pg.Pool, area: Area, need: 'read' | 'write') {
  return async (req: FastifyRequest) => {
    const scope = await scopeOf(pool, mustUser(req));
    if (!scope.support || !allows(levelOf(scope, area), need)) await deny(pool, req, `uhd:${area}:${need}`);
  };
}

/** Wie requireRight, aber mit der Rolle der Dienststelle, zu der das Ticket gehört. */
export async function assertTicketRight(pool: pg.Pool, req: FastifyRequest, area: Area, need: 'read' | 'write', siteId: string | null): Promise<void> {
  if (!allows(levelOf(await scopeOf(pool, mustUser(req)), area, siteId), need)) await deny(pool, req, `uhd:${area}:${need}`);
}

/** Zuweisung nur an Konten, die das Ticket auch sehen. */
export async function assertAssignable(db: DbClient, sub: string, siteId: string | null): Promise<void> {
  const p = (await db.query<{ sees: boolean }>(
    `SELECT support_sees_site(sub, roles, $2::uuid) AS sees FROM user_profiles WHERE sub = $1 AND roles && ARRAY['first-level','admin']::text[]`,
    [sub, siteId])).rows[0];
  if (!p) throw new HttpError(422, 'Zuweisung nur an Support-Mitarbeitende möglich', 'invalid_assignee');
  if (!p.sees) throw new HttpError(422, 'Diese Person gehört nicht zum UHD der Dienststelle', 'assignee_other_site');
}
