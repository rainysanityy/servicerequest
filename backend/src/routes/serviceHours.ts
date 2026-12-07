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
const Body = z.object({
  days: z.array(z.object({
    weekday: z.number().int().min(1).max(7),
    open: time.nullable(),
    close: time.nullable(),
  }).strict()).length(7),
  note: text(0, 300).default(''),
}).strict().superRefine((b, ctx) => {
  b.days.forEach((d, i) => {
    if ((d.open === null) !== (d.close === null)) ctx.addIssue({ code: 'custom', path: ['days', i], message: `${DAYS[d.weekday - 1]}: Beginn und Ende angeben oder „geschlossen“` });
    else if (d.open && d.close && d.open >= d.close) ctx.addIssue({ code: 'custom', path: ['days', i], message: `${DAYS[d.weekday - 1]}: Ende muss nach dem Beginn liegen` });
  });
  if (new Set(b.days.map((d) => d.weekday)).size !== 7) ctx.addIssue({ code: 'custom', path: ['days'], message: 'Jeder Wochentag genau einmal' });
});

interface Day { weekday: number; open: string | null; close: string | null }

/** Kurztext wie „Mo–Do 07:30–16:00 · Fr 07:30–12:00“ (gleiche Zeiten an Folgetagen zusammengefasst). */
export function summarize(days: Day[]): string {
  const sorted = [...days].sort((a, b) => a.weekday - b.weekday);
  const parts: string[] = [];
  for (let i = 0; i < sorted.length;) {
    const d = sorted[i]!;
    let j = i;
    while (j + 1 < sorted.length && sorted[j + 1]!.open === d.open && sorted[j + 1]!.close === d.close) j++;
    if (d.open && d.close) parts.push(`${DAYS[d.weekday - 1]}${j > i ? `–${DAYS[sorted[j]!.weekday - 1]}` : ''} ${d.open}–${d.close}`);
    i = j + 1;
  }
  return parts.length ? parts.join(' · ') : 'derzeit keine Servicezeiten';
}

async function load(db: pg.Pool | pg.PoolClient) {
  const { rows } = await db.query<Day>(
    `SELECT weekday, to_char(open_time, 'HH24:MI') AS open, to_char(close_time, 'HH24:MI') AS close FROM service_hours ORDER BY weekday`);
  const note = (await db.query<{ value: string }>(`SELECT value FROM portal_settings WHERE key = 'service_hours.note'`)).rows[0]?.value ?? '';
  return { days: rows, note, summary: summarize(rows) };
}

/** Jetzt geöffnet? (Serverzeit, wie die SLA-Berechnung) */
function openNow(days: Day[], now = new Date()): boolean {
  const d = days.find((x) => x.weekday === ((now.getDay() + 6) % 7) + 1);
  if (!d?.open || !d.close) return false;
  const hm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  return hm >= d.open && hm < d.close;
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
      for (const d of body.days) {
        await c.query('UPDATE service_hours SET open_time = $2, close_time = $3 WHERE weekday = $1', [d.weekday, d.open, d.close]);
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
