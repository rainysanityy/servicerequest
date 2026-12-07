import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { z } from 'zod';
import { requireRole } from '../auth.js';
import { writeAudit } from '../audit.js';
import { withTx } from '../db.js';
import { text } from '../util.js';
import { invalidateSchedule } from '../workflow.js';

const DAYS = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Uhrzeit im Format HH:MM');
const Range = z.object({ open: time, close: time }).strict();
const Body = z.object({
  days: z.array(z.object({
    weekday: z.number().int().min(1).max(7),
    ranges: z.array(Range).max(4),           // z. B. vormittags und nachmittags (Mittagspause)
  }).strict()).length(7),
  note: text(0, 300).default(''),
}).strict().superRefine((b, ctx) => {
  if (new Set(b.days.map((d) => d.weekday)).size !== 7) ctx.addIssue({ code: 'custom', path: ['days'], message: 'Jeder Wochentag genau einmal' });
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

async function load(db: pg.Pool | pg.PoolClient) {
  const { rows } = await db.query<{ weekday: number; open: string; close: string }>(
    `SELECT weekday, to_char(open_time, 'HH24:MI') AS open, to_char(close_time, 'HH24:MI') AS close
       FROM service_hour_ranges ORDER BY weekday, open_time`);
  const days: Day[] = [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({
    weekday, ranges: rows.filter((r) => r.weekday === weekday).map(({ open, close }) => ({ open, close })),
  }));
  const note = (await db.query<{ value: string }>(`SELECT value FROM portal_settings WHERE key = 'service_hours.note'`)).rows[0]?.value ?? '';
  return { days, note, summary: summarize(days) };
}

/** Jetzt geöffnet? (Serverzeit, wie die SLA-Berechnung) */
export function openNow(days: Day[], now = new Date()): boolean {
  const d = days.find((x) => x.weekday === ((now.getDay() + 6) % 7) + 1);
  const hm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  return !!d?.ranges.some((r) => hm >= r.open && hm < r.close);
}

export async function serviceHoursRoutes(app: FastifyInstance, { pool }: { pool: pg.Pool }) {
  const anyRole = requireRole(pool, 'user', 'first-level', 'admin');
  const admin = requireRole(pool, 'admin');

  app.get('/api/service-hours', { preHandler: anyRole }, async () => {
    const r = await load(pool);
    return { ...r, openNow: openNow(r.days) };
  });

  app.put('/api/admin/service-hours', { preHandler: admin, config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (req) => {
    const body = Body.parse(req.body);
    const result = await withTx(pool, async (c) => {
      await c.query('DELETE FROM service_hour_ranges');
      for (const d of body.days) {
        for (const r of d.ranges) {
          await c.query('INSERT INTO service_hour_ranges (weekday, open_time, close_time) VALUES ($1, $2, $3)', [d.weekday, r.open, r.close]);
        }
      }
      await c.query(
        `INSERT INTO portal_settings (key, value) VALUES ('service_hours.note', $1)
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`, [body.note]);
      const r = await load(c);
      await writeAudit(c, req, { action: 'admin.service_hours.update', entityType: 'settings', entityId: 'service_hours', details: { summary: r.summary, note: body.note } });
      return r;
    });
    invalidateSchedule();
    return { ...result, openNow: openNow(result.days) };
  });
}
