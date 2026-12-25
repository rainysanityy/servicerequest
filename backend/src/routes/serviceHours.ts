import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { z } from 'zod';
import { mustUser, requireRole } from '../auth.js';
import { writeAudit } from '../audit.js';
import { withTx, type DbClient } from '../db.js';
import { assertManages, homeSite } from '../siteAccess.js';
import { line, notFound, text, uuid } from '../util.js';
import { dayKey, germanHolidays, type Closure } from '../holidays.js';
import { invalidateSchedule } from '../workflow.js';

const DAYS = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Uhrzeit im Format HH:MM');
const Range = z.object({ open: time, close: time }).strict();
export const SitePhone = z.string().trim().max(60).regex(/^[0-9+ /().,;:A-Za-zÄÖÜäöüß-]*$/, 'Telefonnummer enthält ungültige Zeichen').default('');
const Body = z.object({
  siteId: uuid,
  /** Service Desk dieser Dienststelle; leer = Nummer aus der Installation */
  phone: SitePhone,
  days: z.array(z.object({
    weekday: z.number().int().min(1).max(7),
    ranges: z.array(Range).max(4),           // z. B. vormittags und nachmittags (Mittagspause)
  }).strict()).length(7),
  note: text(0, 300).default(''),
  holidays: z.boolean().default(true),
  closures: z.array(z.object({
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Datum im Format JJJJ-MM-TT'),
    label: line(1, 100),
  }).strict()).max(200).default([]),
}).strict().superRefine((b, ctx) => {
  if (new Set(b.days.map((d) => d.weekday)).size !== 7) ctx.addIssue({ code: 'custom', path: ['days'], message: 'Jeder Wochentag genau einmal' });
  const seen = new Set<string>();
  b.closures.forEach((c, i) => {
    if (Number.isNaN(new Date(`${c.date}T00:00:00`).getTime())) ctx.addIssue({ code: 'custom', path: ['closures', i], message: `Ungültiges Datum: ${c.date}` });
    if (seen.has(c.date)) ctx.addIssue({ code: 'custom', path: ['closures', i], message: `Schließtag doppelt: ${c.date}` });
    seen.add(c.date);
  });
  b.days.forEach((d, i) => {
    const sorted = [...d.ranges].sort((x, y) => x.open.localeCompare(y.open));
    sorted.forEach((r, j) => {
      if (r.open >= r.close) ctx.addIssue({ code: 'custom', path: ['days', i], message: `${DAYS[d.weekday - 1]}: Ende muss nach dem Beginn liegen (${r.open}–${r.close})` });
      const prev = sorted[j - 1];
      if (prev && r.open < prev.close) ctx.addIssue({ code: 'custom', path: ['days', i], message: `${DAYS[d.weekday - 1]}: Zeitfenster überschneiden sich (${prev.open}–${prev.close} und ${r.open}–${r.close})` });
    });
  });
});

export interface Day { weekday: number; ranges: { open: string; close: string }[] }

const fmtDay = (d: Day) => d.ranges.map((r) => `${r.open}–${r.close}`).join(', ');

/** Kurztext wie „Mo–Do 07:30–12:00, 13:00–16:00 · Fr 07:30–12:00“ (gleiche Zeiten an Folgetagen zusammengefasst). */
export function summarize(days: Day[]): string {
  const sorted = [...days].sort((a, b) => a.weekday - b.weekday);
  const parts: string[] = [];
  for (let i = 0; i < sorted.length;) {
    const d = sorted[i]!;
    let j = i;
    while (j + 1 < sorted.length && fmtDay(sorted[j + 1]!) === fmtDay(d)) j++;
    if (d.ranges.length) parts.push(`${DAYS[d.weekday - 1]}${j > i ? `–${DAYS[sorted[j]!.weekday - 1]}` : ''} ${fmtDay(d)}`);
    i = j + 1;
  }
  return parts.length ? parts.join(' · ') : 'derzeit keine Servicezeiten';
}

async function load(db: DbClient, siteId: string, now = new Date()) {
  const site = (await db.query<{ id: string; name: string; phone: string; hours_note: string; holidays: boolean }>(
    'SELECT id, name, phone, hours_note, holidays FROM sites WHERE id = $1', [siteId])).rows[0];
  if (!site) throw notFound();
  const { rows } = await db.query<{ weekday: number; open: string; close: string }>(
    `SELECT weekday, to_char(open_time, 'HH24:MI') AS open, to_char(close_time, 'HH24:MI') AS close
       FROM service_hour_ranges WHERE site_id = $1 ORDER BY weekday, open_time`, [siteId]);
  const days: Day[] = [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({
    weekday, ranges: rows.filter((r) => r.weekday === weekday).map(({ open, close }) => ({ open, close })),
  }));
  const closures = (await db.query<{ date: string; label: string }>(
    `SELECT to_char(day, 'YYYY-MM-DD') AS date, label FROM service_closures WHERE site_id = $1 AND day >= $2::date ORDER BY day`, [siteId, dayKey(now)])).rows;
  const next = upcoming(days, site.holidays, closures, now);
  return {
    site: { id: site.id, name: site.name }, phone: site.phone, days, note: site.hours_note, summary: summarize(days),
    holidays: site.holidays, closures, ...next, openNow: !next.closedToday && openNow(days, now),
  };
}

/**
 * Anstehende Feier-/Schließtage (nächste 60 Tage, max. 8) und ob heute geschlossen ist.
 * Wochentage ohne Servicezeiten werden nicht extra aufgeführt.
 */
export function upcoming(days: Day[], holidays: boolean, closures: { date: string; label: string }[], now = new Date()) {
  const today = dayKey(now);
  const limit = dayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 60));
  const all = new Map<string, Closure>();
  if (holidays) for (const y of [now.getFullYear(), now.getFullYear() + 1]) for (const h of germanHolidays(y)) all.set(h.date, h);
  for (const c of closures) all.set(c.date, { ...c, kind: 'custom' });
  const openWeekday = (date: string) => {
    const wd = ((new Date(`${date}T12:00:00`).getDay() + 6) % 7) + 1;
    return (days.find((d) => d.weekday === wd)?.ranges.length ?? 0) > 0;
  };
  const list = [...all.values()].filter((c) => c.date >= today && c.date <= limit && openWeekday(c.date))
    .sort((a, b) => a.date.localeCompare(b.date));
  return { upcoming: list.slice(0, 8), closedToday: all.get(today)?.label ?? null };
}

/** Jetzt geöffnet? (Serverzeit, wie die SLA-Berechnung; Feier-/Schließtage prüft der Aufrufer) */
export function openNow(days: Day[], now = new Date()): boolean {
  const d = days.find((x) => x.weekday === ((now.getDay() + 6) % 7) + 1);
  const hm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  return !!d?.ranges.some((r) => hm >= r.open && hm < r.close);
}

export async function serviceHoursRoutes(app: FastifyInstance, { pool }: { pool: pg.Pool }) {
  const anyRole = requireRole(pool, 'user', 'first-level', 'admin');
  const admin = requireRole(pool, 'admin', 'site-admin');

  /** Zeiten der eigenen Dienststelle; solange keine gewählt ist, die der ersten. */
  app.get('/api/service-hours', { preHandler: anyRole }, async (req) => {
    const home = await homeSite(pool, mustUser(req).sub);
    const id = home?.id ?? (await pool.query<{ id: string }>('SELECT id FROM sites WHERE active ORDER BY sort_order, lower(name) LIMIT 1')).rows[0]?.id;
    if (!id) throw notFound();
    return load(pool, id);
  });

  app.get('/api/admin/service-hours', { preHandler: admin }, async (req) => {
    const { siteId } = z.object({ siteId: uuid }).strict().parse(req.query);
    await assertManages(pool, req, siteId);
    return load(pool, siteId);
  });

  app.put('/api/admin/service-hours', { preHandler: admin, config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (req) => {
    const body = Body.parse(req.body);
    await assertManages(pool, req, body.siteId);
    const result = await withTx(pool, async (c) => {
      const site = await c.query('UPDATE sites SET phone = $2, hours_note = $3, holidays = $4, hours_checked = TRUE, updated_at = now() WHERE id = $1',
        [body.siteId, body.phone, body.note, body.holidays]);
      if (!site.rowCount) throw notFound();
      await c.query('DELETE FROM service_hour_ranges WHERE site_id = $1', [body.siteId]);
      for (const d of body.days) {
        for (const r of d.ranges) {
          await c.query('INSERT INTO service_hour_ranges (site_id, weekday, open_time, close_time) VALUES ($1, $2, $3, $4)', [body.siteId, d.weekday, r.open, r.close]);
        }
      }
      await c.query('DELETE FROM service_closures WHERE site_id = $1', [body.siteId]);
      for (const cl of body.closures) await c.query('INSERT INTO service_closures (site_id, day, label) VALUES ($1, $2, $3)', [body.siteId, cl.date, cl.label]);
      const r = await load(c, body.siteId);
      await writeAudit(c, req, {
        action: 'admin.service_hours.update', entityType: 'settings', entityId: 'service_hours',
        details: { site: r.site.name, phone: body.phone, summary: r.summary, note: body.note, holidays: body.holidays, closures: body.closures.length },
      });
      return r;
    });
    invalidateSchedule();
    return result;
  });
}
