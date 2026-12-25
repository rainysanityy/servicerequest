/**
 * Standorte und UHD-Rollen (Administration → Standorte & UHD-Rechte).
 *
 * Zugriffsregel: Ein UHD-Konto sieht nur Tickets seiner Standorte. Die Administration sieht alles. Tickets ohne
 * Standort (aus der Zeit vor der Trennung) sieht jeder UHD. Gegenstück für die Benachrichtigungen in der Datenbank:
 * support_sees_site() in Migration 023.
 *
 * Rechte: Jeder Standort hat eine eigene UHD-Rolle mit einer Stufe je Bereich. Gehört ein Konto zu mehreren
 * Standorten, gilt die höchste Stufe; bei Rechten, die an einem Ticket hängen, die des Ticket-Standorts.
 */
import type { FastifyRequest } from 'fastify';
import type pg from 'pg';
import { z } from 'zod';
import { hasRole, mustUser, type AuthUser } from './auth.js';
import { writeAudit } from './audit.js';
import type { DbClient } from './db.js';
import { forbidden, HttpError } from './util.js';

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
  transfer: onOff,    // Tickets an einen anderen Standort weitergeben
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

export interface SiteRole { id: string; name: string; rights: Record<Area, Level> }
export interface Scope {
  /** UHD oder Administration */
  support: boolean;
  /** Administration: alle Standorte, alle Rechte */
  admin: boolean;
  /** Standorte des UHD-Kontos (Administration: leer, siehe admin) */
  sites: SiteRole[];
}

const cache = new WeakMap<AuthUser, Promise<Scope>>();
/** Standorte und Rechte der angemeldeten Person; je Anfrage nur einmal geladen. */
export function scopeOf(db: DbClient, user: AuthUser): Promise<Scope> {
  let s = cache.get(user);
  if (!s) cache.set(user, s = loadScope(db, user));
  return s;
}

async function loadScope(db: DbClient, user: AuthUser): Promise<Scope> {
  if (hasRole(user, 'admin')) return { support: true, admin: true, sites: [] };
  if (!hasRole(user, 'first-level')) return { support: false, admin: false, sites: [] };
  const { rows } = await db.query<{ id: string; name: string; uhd_rights: unknown }>(
    `SELECT s.id, s.name, s.uhd_rights FROM user_sites us JOIN sites s ON s.id = us.site_id
      WHERE us.sub = $1 ORDER BY s.sort_order, lower(s.name)`, [user.sub]);
  return { support: true, admin: false, sites: rows.map((r) => ({ id: r.id, name: r.name, rights: readRights(r.uhd_rights) })) };
}

/** Darf die Person dieses Ticket als Support bearbeiten? */
export function seesSite(scope: Scope, siteId: string | null): boolean {
  if (!scope.support) return false;
  return scope.admin || siteId === null || scope.sites.some((s) => s.id === siteId);
}

/** Stufe in einem Bereich; mit Standort (Ticket) die der dortigen Rolle, sonst die höchste. */
export function levelOf(scope: Scope, area: Area, siteId: string | null = null): Level {
  if (scope.admin) return 'write';
  return scope.sites.filter((s) => siteId === null || s.id === siteId)
    .reduce<Level>((max, s) => (RANK[s.rights[area]] > RANK[max] ? s.rights[area] : max), 'none');
}

export const allows = (level: Level, need: 'read' | 'write') => RANK[level] >= RANK[need];

export function rightsOf(scope: Scope): Record<Area, Level> {
  return Object.fromEntries(AREAS.map((a) => [a, levelOf(scope, a)])) as Record<Area, Level>;
}

/**
 * Sichtbare Standorte als Abfrageparameter: null = alle, sonst Liste der IDs. Mit Bereich nur die Standorte,
 * deren Rolle dort die verlangte Stufe hat.
 */
export function siteIds(scope: Scope, area?: Area, need: 'read' | 'write' = 'read'): string[] | null {
  if (scope.admin) return null;
  return scope.sites.filter((s) => !area || allows(s.rights[area], need)).map((s) => s.id);
}

/** SQL-Bedingung zu siteIds(): param ist die Platzhalternummer, alias das Kürzel der Tabelle tickets. */
export const siteSql = (param: number, alias = 't') =>
  `($${param}::uuid[] IS NULL OR ${alias}.site_id IS NULL OR ${alias}.site_id = ANY($${param}::uuid[]))`;

async function deny(pool: pg.Pool, req: FastifyRequest, required: string): Promise<never> {
  await writeAudit(pool, req, {
    action: 'authz.denied', entityType: 'route', entityId: `${req.method} ${req.routeOptions.url ?? ''}`,
    outcome: 'denied', details: { required },
  });
  throw forbidden();
}

/** preHandler: UHD oder Administration mit der verlangten Stufe im Bereich; protokolliert Ablehnungen wie requireRole. */
export function requireRight(pool: pg.Pool, area: Area, need: 'read' | 'write') {
  return async (req: FastifyRequest) => {
    const scope = await scopeOf(pool, mustUser(req));
    if (!scope.support || !allows(levelOf(scope, area), need)) await deny(pool, req, `uhd:${area}:${need}`);
  };
}

/** Wie requireRight, aber mit der Rolle des Standorts, zu dem das Ticket gehört. */
export async function assertTicketRight(pool: pg.Pool, req: FastifyRequest, area: Area, need: 'read' | 'write', siteId: string | null): Promise<void> {
  if (!allows(levelOf(await scopeOf(pool, mustUser(req)), area, siteId), need)) await deny(pool, req, `uhd:${area}:${need}`);
}

/** Zuweisung nur an Konten, die das Ticket auch sehen. */
export async function assertAssignable(db: DbClient, sub: string, siteId: string | null): Promise<void> {
  const p = (await db.query<{ sees: boolean }>(
    `SELECT support_sees_site(sub, roles, $2::uuid) AS sees FROM user_profiles WHERE sub = $1 AND roles && ARRAY['first-level','admin']::text[]`,
    [sub, siteId])).rows[0];
  if (!p) throw new HttpError(422, 'Zuweisung nur an Support-Mitarbeitende möglich', 'invalid_assignee');
  if (!p.sees) throw new HttpError(422, 'Diese Person gehört nicht zum UHD des Standorts', 'assignee_other_site');
}
