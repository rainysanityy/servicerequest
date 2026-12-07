import type { DbClient } from './db.js';
import type { AuthUser, Role } from './auth.js';
import type { Priority } from './util.js';

export interface Transition {
  from_status: string;
  to_status: string;
  allowed_role: Role;
}

/**
 * Ermittelt die für den Benutzer zulässigen Zielstatus.
 * - Rolle "user" gilt nur für eigene Tickets (Requester).
 * - Rollen "first-level"/"admin" gelten für alle Tickets.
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
export function computeDue(start: Date, minutes: number, businessHoursOnly: boolean, schedule: Schedule = DEFAULT_SCHEDULE): Date {
  if (!businessHoursOnly || !schedule.some((d) => d.length > 0)) return new Date(start.getTime() + minutes * 60_000);
  const d = new Date(start.getTime());
  let remaining = minutes;
  const at = (x: Date, min: number) => { x.setHours(Math.floor(min / 60), min % 60, 0, 0); };
  // Fenster für Fenster, Tag für Tag (Schutzgrenze ~1 Jahr)
  for (let guard = 0; remaining > 0 && guard < 400; guard++) {
    for (const w of schedule[d.getDay()] ?? []) {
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

let cache: { at: number; schedule: Schedule } | null = null;
/** Servicezeiten aus der Datenbank (60 s zwischengespeichert). */
export async function loadSchedule(db: DbClient): Promise<Schedule> {
  if (cache && Date.now() - cache.at < 60_000) return cache.schedule;
  const { rows } = await db.query<{ weekday: number; open_time: string; close_time: string }>(
    'SELECT weekday, open_time::text, close_time::text FROM service_hour_ranges ORDER BY weekday, open_time');
  const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  const schedule: Schedule = Array.from({ length: 7 }, () => []);
  for (const r of rows) schedule[r.weekday % 7]!.push({ open: toMin(r.open_time), close: toMin(r.close_time) });
  cache = { at: Date.now(), schedule };
  return schedule;
}
export function invalidateSchedule(): void { cache = null; }

export async function slaFor(db: DbClient, prio: Priority, start: Date): Promise<SlaTimes> {
  const { rows } = await db.query<{ response_minutes: number; resolution_minutes: number; business_hours_only: boolean }>(
    'SELECT response_minutes, resolution_minutes, business_hours_only FROM sla_policies WHERE priority = $1',
    [prio],
  );
  const p = rows[0] ?? { response_minutes: 240, resolution_minutes: 2400, business_hours_only: true };
  const schedule = p.business_hours_only ? await loadSchedule(db) : DEFAULT_SCHEDULE;
  return {
    responseDueAt: computeDue(start, p.response_minutes, p.business_hours_only, schedule),
    dueAt: computeDue(start, p.resolution_minutes, p.business_hours_only, schedule),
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
