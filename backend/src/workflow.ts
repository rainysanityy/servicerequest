import type { DbClient } from './db.js';
import type { AuthUser, Role } from './auth.js';
import type { Priority } from './util.js';
import { dayKey, germanHolidays } from './holidays.js';

export interface Transition {
  from_status: string;
  to_status: string;
  allowed_role: Role;
}

/**
 * Ermittelt die für den Benutzer zulässigen Zielstatus.
 * - Rolle "user" gilt nur für eigene Tickets (Requester).
 * - Rollen "first-level"/"admin" gelten für Tickets, die die Person als Support sieht (siehe siteAccess.ts).
 */
export function allowedTargets(
  transitions: Transition[],
  fromStatus: string,
  user: AuthUser,
  isRequester: boolean,
): string[] {
  const targets = new Set<string>();
  for (const t of transitions) {
    if (t.from_status !== fromStatus) continue;
    if (t.allowed_role === 'user') {
      if (isRequester) targets.add(t.to_status);
    } else if (user.roles.includes(t.allowed_role)) {
      targets.add(t.to_status);
    }
  }
  return [...targets];
}

export async function loadTransitions(db: DbClient): Promise<Transition[]> {
  const { rows } = await db.query<Transition>('SELECT from_status, to_status, allowed_role FROM status_transitions');
  return rows;
}

export interface SlaTimes {
  responseDueAt: Date;
  dueAt: Date;
}

/** Servicezeiten: Index = JS-Wochentag (0 = So … 6 = Sa); je Tag sortierte Zeitfenster (Minuten seit Mitternacht), leer = geschlossen. */
export type Schedule = { open: number; close: number }[][];
export const DEFAULT_SCHEDULE: Schedule = [[], ...Array.from({ length: 5 }, () => [{ open: 8 * 60, close: 17 * 60 }]), []];

/**
 * Berechnet SLA-Fälligkeiten. Für "business_hours_only" zählen nur die Servicezeiten
 * (Administration → SLA & Servicezeiten, auch mehrere Zeitfenster je Tag; Serverzeit Europe/Berlin).
 */
export function computeDue(start: Date, minutes: number, businessHoursOnly: boolean, schedule: Schedule = DEFAULT_SCHEDULE,
  closedDays: ReadonlySet<string> = new Set()): Date {
  if (!businessHoursOnly || !schedule.some((d) => d.length > 0)) return new Date(start.getTime() + minutes * 60_000);
  const d = new Date(start.getTime());
  let remaining = minutes;
  const at = (x: Date, min: number) => { x.setHours(Math.floor(min / 60), min % 60, 0, 0); };
  // Fenster für Fenster, Tag für Tag (Schutzgrenze ~1 Jahr)
  for (let guard = 0; remaining > 0 && guard < 400; guard++) {
    for (const w of closedDays.has(dayKey(d)) ? [] : schedule[d.getDay()] ?? []) {
      const nowMin = d.getHours() * 60 + d.getMinutes();
      if (nowMin >= w.close) continue;
      if (nowMin < w.open) at(d, w.open);
      const close = new Date(d); at(close, w.close);
      const available = Math.max(0, Math.floor((close.getTime() - d.getTime()) / 60_000));
      if (available >= remaining) return new Date(d.getTime() + remaining * 60_000);
      remaining -= available;
      d.setTime(close.getTime());
    }
    d.setDate(d.getDate() + 1);
    d.setHours(0, 0, 0, 0);
  }
  return d;
}

export interface ServiceCalendar { schedule: Schedule; closed: Map<string, string>; holidays: boolean }
const cache = new Map<string, { at: number; cal: ServiceCalendar }>();
/** Unterabfrage: Dienststelle aus dem Parameter; ohne Angabe (Tickets ohne Dienststelle) gelten die Zeiten der ersten Dienststelle. */
const siteOrFirst = (param: number) => `coalesce($${param}::uuid, (SELECT id FROM sites ORDER BY sort_order, lower(name) LIMIT 1))`;
/** Servicezeiten, Feiertage und Schließtage einer Dienststelle aus der Datenbank (60 s zwischengespeichert). */
export async function loadServiceCalendar(db: DbClient, siteId: string | null): Promise<ServiceCalendar> {
  const hit = cache.get(siteId ?? '');
  if (hit && Date.now() - hit.at < 60_000) return hit.cal;
  const { rows } = await db.query<{ weekday: number; open_time: string; close_time: string }>(
    `SELECT weekday, open_time::text, close_time::text FROM service_hour_ranges WHERE site_id = ${siteOrFirst(1)} ORDER BY weekday, open_time`, [siteId]);
  const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  const schedule: Schedule = Array.from({ length: 7 }, () => []);
  for (const r of rows) schedule[r.weekday % 7]!.push({ open: toMin(r.open_time), close: toMin(r.close_time) });
  const holidays = (await db.query<{ holidays: boolean }>(`SELECT holidays FROM sites WHERE id = ${siteOrFirst(1)}`, [siteId])).rows[0]?.holidays ?? true;
  const closed = new Map<string, string>();
  if (holidays) {
    const y = new Date().getFullYear();
    for (const year of [y - 1, y, y + 1, y + 2]) for (const h of germanHolidays(year)) closed.set(h.date, h.label);
  }
  const custom = await db.query<{ day: string; label: string }>(
    `SELECT to_char(day, 'YYYY-MM-DD') AS day, label FROM service_closures
      WHERE site_id = ${siteOrFirst(1)} AND day >= CURRENT_DATE - 400 ORDER BY day`, [siteId]);
  for (const c of custom.rows) closed.set(c.day, c.label);
  const cal = { schedule, closed, holidays };
  cache.set(siteId ?? '', { at: Date.now(), cal });
  return cal;
}
export function invalidateSchedule(): void { cache.clear(); }

/** Fristen nach den Regeln der Dienststelle, zu der das Ticket gehört. */
export async function slaFor(db: DbClient, prio: Priority, start: Date, siteId: string | null): Promise<SlaTimes> {
  const { rows } = await db.query<{ response_minutes: number; resolution_minutes: number; business_hours_only: boolean }>(
    `SELECT response_minutes, resolution_minutes, business_hours_only FROM sla_policies WHERE priority = $1 AND site_id = ${siteOrFirst(2)}`,
    [prio, siteId],
  );
  const p = rows[0] ?? { response_minutes: 240, resolution_minutes: 2400, business_hours_only: true };
  const cal = p.business_hours_only ? await loadServiceCalendar(db, siteId) : null;
  const schedule = cal?.schedule ?? DEFAULT_SCHEDULE;
  const closed = new Set(cal?.closed.keys() ?? []);
  return {
    responseDueAt: computeDue(start, p.response_minutes, p.business_hours_only, schedule, closed),
    dueAt: computeDue(start, p.resolution_minutes, p.business_hours_only, schedule, closed),
  };
}

/** SQL-Fragment, das Lösungs-/Abschlusszeitpunkte passend zum neuen Status setzt. */
export function statusTimestampsSql(param: string): string {
  return `
  resolved_at = CASE WHEN ${param} = 'resolved' THEN now()
                     WHEN ${param} IN ('closed','rejected','withdrawn') THEN resolved_at
                     ELSE NULL END,
  closed_at   = CASE WHEN ${param} IN ('closed','rejected','withdrawn') THEN now() ELSE NULL END`;
}
