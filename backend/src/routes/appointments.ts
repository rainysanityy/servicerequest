/**
 * Terminbuchung vor Ort beim UHD. Mitarbeitende bekommen nur „frei“ oder „nicht frei“: Antworten und Fehlermeldungen nennen keinen
 * Grund, keine Namen und keine Fehlzeiten, und verschiedene Gründe sind nicht zu unterscheiden. UHD, Terminverwalter und Administration sehen die
 * Termine und wie viele Personen da sind, aber nicht, wer fehlt (das regeln die Freigaben in der Werkbank).
 */
import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { z } from 'zod';
import { MAX_HORIZON_DAYS, type AbsenceSource } from '../absences.js';
import { closedLabel, dates, presentCount, slotsOf, uncovered, unmatched, type Person, type Situation } from '../appointments.js';
import { writeAudit } from '../audit.js';
import { mustUser, requireRole } from '../auth.js';
import { withTx, type DbClient } from '../db.js';
import { isManager, moduleGate, namedSubs, notifyModule, rangeText, requireManager } from '../modules.js';
import { conflict, forbidden, HttpError, line, notFound, text, uuid } from '../util.js';
import { loadServiceHours } from './serviceHours.js';

const DAY = 86_400_000;
const time = z.string().datetime({ offset: true }).transform((s) => new Date(s));
const Settings = z.object({
  slot: z.union([z.literal(15), z.literal(20), z.literal(30), z.literal(45), z.literal(60)]),
  parallel: z.number().int().min(1).max(20),
  leadHours: z.number().int().min(0).max(168),
  horizonDays: z.number().int().min(1).max(MAX_HORIZON_DAYS),
  maxOpen: z.number().int().min(1).max(20),
  place: line(0, 120), hint: text(0, 300),
  useAbsences: z.boolean(),
}).strict();
type Settings = z.infer<typeof Settings>;
const DEFAULTS: Settings = { slot: 30, parallel: 1, leadHours: 2, horizonDays: 28, maxOpen: 2, place: '', hint: '', useAbsences: true };
const SettingsBody = Settings.extend({ staff: z.array(z.string().min(1).max(255)).max(200) });
const KEY = 'appointments.config';
const Booking = z.object({ starts_at: time, topic: line(1, 120), note: text(0, 500).default(''), /** für eine andere Person; nur Verwaltung */ person: line(1, 120).nullable().default(null) }).strict();
const IdParams = z.object({ id: uuid }).strict();

/** Ein Text für jeden Grund, damit die Meldung nichts verrät */
const notFree = () => new HttpError(409, 'Dieser Termin ist nicht mehr frei. Bitte wählen Sie eine andere Zeit.', 'slot_not_free');

interface Appointment { id: string; booked_by_sub: string | null; booked_by_name: string; starts_at: Date; ends_at: Date; status: string }

export async function appointmentRoutes(app: FastifyInstance, { pool, absences }: { pool: pg.Pool; absences: AbsenceSource }) {
  app.addHook('onRequest', moduleGate(pool, 'appointments'));
  const limit = { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } };
  const manage = { preHandler: requireManager(pool, 'appointments'), ...limit };
  const admin = { preHandler: requireRole(pool, 'admin'), ...limit };
  /** Änderungen nacheinander, damit zwei gleichzeitige Buchungen nicht denselben Platz bekommen. */
  const change = <T>(fn: (c: pg.PoolClient) => Promise<T>) => withTx(pool, async (c) => {
    await c.query(`SELECT pg_advisory_xact_lock(hashtext('portal.appointments'))`);
    return fn(c);
  });

  const loadSettings = async (db: DbClient): Promise<Settings> => {
    const raw = (await db.query<{ value: string }>('SELECT value FROM portal_settings WHERE key = $1', [KEY])).rows[0]?.value;
    return raw ? Settings.parse({ ...DEFAULTS, ...(JSON.parse(raw) as object) }) : DEFAULTS;
  };
  /** Konten, die Termine übernehmen können, und ob sie ausgewählt sind */
  const candidates = async (db: DbClient) => (await db.query<Person & { selected: boolean; admin: boolean }>(
    `SELECT p.sub, p.display_name AS name, s.sub IS NOT NULL AS selected, 'admin' = ANY(p.roles) AS admin
       FROM user_profiles p LEFT JOIN appointment_staff s ON s.sub = p.sub
      WHERE 'first-level' = ANY(p.roles) ORDER BY lower(p.display_name)`)).rows;
  /** Ausgewählte Personen; ohne Auswahl alle UHD-Konten, und nur wenn es keine gibt, die Administration */
  const staffOf = (all: Awaited<ReturnType<typeof candidates>>): Person[] => {
    const chosen = all.filter((p) => p.selected), uhd = all.filter((p) => !p.admin);
    return chosen.length ? chosen : uhd.length ? uhd : all;
  };
  /** Meldungen gehen an alle, die Termine übernehmen, und an die Terminverwalter */
  const office = async (db: DbClient, staff: Person[]) => [...staff.map((p) => p.sub), ...await namedSubs(db, { module: 'appointments' })];
  const situation = async (db: pg.Pool | pg.PoolClient, s: Settings, away: Situation['absences'], from: Date, to: Date) => {
    const hours = await loadServiceHours(db, new Date(Math.min(from.getTime(), Date.now())));
    const people = await candidates(db);
    const blocks = (await db.query<{ id: string; starts_at: Date; ends_at: Date; note: string }>(
      'SELECT id, starts_at, ends_at, note FROM appointment_blocks WHERE starts_at < $2 AND ends_at > $1 ORDER BY starts_at', [from, to])).rows;
    const booked = (await db.query<{ starts_at: Date; ends_at: Date }>(
      `SELECT starts_at, ends_at FROM appointments WHERE status = 'booked' AND starts_at < $2 AND ends_at > $1`, [from, to])).rows;
    const sit: Situation = {
      days: hours.days, holidays: hours.holidays, closures: hours.closures, staff: staffOf(people),
      absences: s.useAbsences ? away : { state: 'off', entries: [] }, blocks, booked,
    };
    return { sit, blocks, people };
  };
  const midnight = (date: string) => new Date(`${date}T00:00:00`);

  /* ------------------------------------------------------------ Mitarbeitende */
  app.get('/api/appointments', async (req) => {
    const user = mustUser(req);
    const s = await loadSettings(pool);
    const now = new Date();
    const list = dates(now, s.horizonDays + 1);
    const { sit } = await situation(pool, s, await absences.get(), midnight(list[0]!), new Date(midnight(list.at(-1)!).getTime() + 2 * DAY));
    const mine = (await pool.query(
      `SELECT id, topic, note, starts_at, ends_at, status, cancelled_by_uhd, message FROM appointments
        WHERE booked_by_sub = $1 AND ends_at > now() - interval '90 days'
        ORDER BY (ends_at > now() AND status = 'booked') DESC, abs(extract(epoch FROM starts_at - now())) LIMIT 100`, [user.sub])).rows;
    return {
      minutes: s.slot, place: s.place, hint: s.hint, maxOpen: s.maxOpen, mine,
      days: list.map((date) => ({ date, slots: slotsOf(sit, s, date, now.getTime()).map((x) => ({ start: x.start, free: x.free })) })).filter((d) => d.slots.length),
    };
  });

  app.post('/api/appointments', limit, async (req, reply) => {
    const user = mustUser(req);
    const b = Booking.parse(req.body);
    if (b.person && !(await isManager(pool, 'appointments', user))) throw forbidden();
    const away = await absences.get();
    const res = await change(async (c) => {
      const s = await loadSettings(c);
      const now = new Date();
      // Eigene Termine zuerst prüfen: Das betrifft nur die Person selbst und verrät nichts über den UHD
      const own = b.person ? [] : (await c.query<{ starts_at: Date; ends_at: Date }>(
        `SELECT starts_at, ends_at FROM appointments WHERE booked_by_sub = $1 AND status = 'booked' AND ends_at > now()`, [user.sub])).rows;
      if (own.length >= s.maxOpen) {
        throw conflict(s.maxOpen === 1 ? 'Sie haben schon einen offenen Termin. Stornieren Sie ihn zuerst, um einen anderen zu buchen.'
          : `Sie haben schon ${own.length} offene Termine. Stornieren Sie zuerst einen davon.`);
      }
      const date = dates(b.starts_at, 1)[0]!;
      if (!dates(now, s.horizonDays + 1).includes(date)) throw notFree();
      const { sit } = await situation(c, s, away, midnight(date), new Date(midnight(date).getTime() + 2 * DAY));
      const slot = slotsOf(sit, s, date, now.getTime()).find((x) => x.start.getTime() === b.starts_at.getTime());
      if (!slot?.free) throw notFree();
      if (own.some((o) => o.starts_at < slot.end && o.ends_at > slot.start)) throw conflict('Sie haben zu dieser Zeit schon einen Termin.');
      const id = (await c.query<{ id: string }>(
        `INSERT INTO appointments (booked_by_sub, booked_by_name, topic, note, starts_at, ends_at) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
        [b.person ? null : user.sub, b.person ?? user.name, b.topic, b.note, slot.start, slot.end])).rows[0]!.id;
      await writeAudit(c, req, { action: 'appointments.create', entityType: 'appointment', entityId: id, details: { starts_at: slot.start.toISOString(), ...(b.person ? { for_other: true } : {}) } });
      await notifyModule(c, 'appointments', { to: await office(c, sit.staff), actor: user.sub, kind: 'appointment_booked', link: '/termine/kalender',
        message: `Neuer Termin: ${b.person ?? user.name}, ${rangeText(slot.start, slot.end)} (${b.topic})` });
      return { id };
    });
    reply.code(201);
    return res;
  });

  app.post('/api/appointments/:id/cancel', limit, async (req) => {
    const user = mustUser(req);
    const { id } = IdParams.parse(req.params);
    const { message } = z.object({ message: line(0, 300).default('') }).strict().parse(req.body ?? {});
    await change(async (c) => {
      const a = (await c.query<Appointment>('SELECT id, booked_by_sub, booked_by_name, starts_at, ends_at, status FROM appointments WHERE id = $1', [id])).rows[0];
      const own = a?.booked_by_sub === user.sub;
      if (!a || (!own && !(await isManager(c, 'appointments', user)))) throw notFound();
      if (a.status !== 'booked' || a.ends_at.getTime() <= Date.now()) throw conflict('Dieser Termin lässt sich nicht mehr stornieren.');
      await c.query(`UPDATE appointments SET status = 'cancelled', cancelled_by_uhd = $2, message = $3, updated_at = now() WHERE id = $1`, [id, !own, own ? '' : message]);
      await writeAudit(c, req, { action: 'appointments.cancel', entityType: 'appointment', entityId: id, details: { by_uhd: !own } });
      const when = rangeText(a.starts_at, a.ends_at);
      await notifyModule(c, 'appointments', own
        ? { to: await office(c, staffOf(await candidates(c))), actor: user.sub, kind: 'appointment_cancelled', link: '/termine/kalender', message: `Termin storniert: ${a.booked_by_name}, ${when}` }
        : { to: [a.booked_by_sub], actor: user.sub, kind: 'appointment_cancelled', link: '/termine/meine', message: `Ihr Termin beim UHD wurde abgesagt: ${when}${message ? `. ${message}` : ''}` });
    });
    return { ok: true };
  });

  /* ------------------------------------------------------------ UHD, Terminverwalter und Administration */
  app.get('/api/appointments/calendar', { preHandler: requireManager(pool, 'appointments') }, async (req) => {
    const q = z.object({ from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), days: z.coerce.number().int().min(1).max(31).default(7) }).strict().parse(req.query);
    const from = midnight(q.from);
    if (Number.isNaN(from.getTime())) throw new HttpError(400, 'Ungültiges Datum', 'bad_range');
    const list = dates(from, q.days);
    const to = midnight(dates(from, q.days + 1).at(-1)!);
    const s = await loadSettings(pool);
    const away = await absences.get();
    const { sit, blocks } = await situation(pool, s, away, from, to);
    const items = (await pool.query<Appointment & { topic: string; note: string }>(
      `SELECT id, booked_by_name AS person, booked_by_sub IS NOT NULL AS by_user, topic, note, starts_at, ends_at FROM appointments
        WHERE status = 'booked' AND starts_at < $2 AND ends_at > $1 ORDER BY starts_at, booked_by_name`, [from, to])).rows;
    const today = dates(new Date(), 1)[0]!, last = dates(new Date(), MAX_HORIZON_DAYS + 1).at(-1)!;
    return {
      absences: sit.absences.state, minutes: s.slot, staff: sit.staff.length, blocks,
      days: list.map((date) => ({
        date, closed: closedLabel(sit, date), ranges: sit.days.find((d) => d.weekday === ((midnight(date).getDay() + 6) % 7) + 1)?.ranges ?? [],
        // Vergangene Tage und Tage hinter dem geholten Zeitraum: keine Aussage
        present: date < today || date > last || sit.absences.state === 'error' ? null : presentCount(sit, date),
      })),
      items: items.map((a) => ({ ...a, uncovered: a.ends_at.getTime() > Date.now() && uncovered(sit, a) })),
    };
  });

  app.post('/api/appointments/blocks', manage, async (req, reply) => {
    const b = z.object({ starts_at: time, ends_at: time, note: line(0, 120).default('') }).strict().parse(req.body);
    if (b.ends_at <= b.starts_at) throw new HttpError(400, 'Das Ende muss nach dem Beginn liegen.', 'bad_range');
    if (b.ends_at.getTime() <= Date.now()) throw new HttpError(400, 'Der Zeitraum liegt in der Vergangenheit.', 'bad_range');
    if (b.ends_at.getTime() - b.starts_at.getTime() > 92 * DAY) throw new HttpError(400, 'Eine Sperre darf höchstens drei Monate dauern.', 'bad_range');
    const res = await change(async (c) => {
      const id = (await c.query<{ id: string }>('INSERT INTO appointment_blocks (starts_at, ends_at, note, created_by) VALUES ($1, $2, $3, $4) RETURNING id',
        [b.starts_at, b.ends_at, b.note, mustUser(req).sub])).rows[0]!.id;
      const hit = (await c.query<{ n: number }>(`SELECT count(*)::int AS n FROM appointments WHERE status = 'booked' AND starts_at < $2 AND ends_at > $1`, [b.starts_at, b.ends_at])).rows[0]!.n;
      await writeAudit(c, req, { action: 'appointments.block.create', entityType: 'appointment_block', entityId: id, details: { from: b.starts_at.toISOString(), to: b.ends_at.toISOString() } });
      return { id, affected: hit };
    });
    reply.code(201);
    return res;
  });

  app.post('/api/appointments/blocks/:id/delete', manage, async (req) => {
    const { id } = IdParams.parse(req.params);
    if (!(await pool.query('DELETE FROM appointment_blocks WHERE id = $1', [id])).rowCount) throw notFound();
    await writeAudit(pool, req, { action: 'appointments.block.delete', entityType: 'appointment_block', entityId: id });
    return { ok: true };
  });

  /* ------------------------------------------------------------ Einstellungen (Administration) */
  const overview = async () => {
    const s = await loadSettings(pool);
    const away = await absences.get();
    const now = new Date();
    const { sit, people } = await situation(pool, s, away, now, now);
    return {
      ...s, linked: absences.linked, absences: sit.absences.state, unmatched: unmatched(sit, people), hours: (await loadServiceHours(pool)).summary,
      people: people.map(({ sub, name, selected, admin: a }) => ({ sub, name, selected, admin: a })),
    };
  };
  app.get('/api/appointments/settings', { preHandler: admin.preHandler }, overview);

  app.put('/api/appointments/settings', admin, async (req) => {
    const { staff, ...s } = SettingsBody.parse(req.body);
    await change(async (c) => {
      const known = new Set((await candidates(c)).map((p) => p.sub));
      const chosen = [...new Set(staff)].filter((x) => known.has(x));
      await c.query(`INSERT INTO portal_settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`, [KEY, JSON.stringify(s)]);
      await c.query('DELETE FROM appointment_staff');
      await c.query('INSERT INTO appointment_staff (sub) SELECT unnest($1::text[])', [chosen]);
      await writeAudit(c, req, { action: 'appointments.settings', entityType: 'settings', entityId: KEY, details: { ...s, hint: undefined, staff: chosen.length } });
    });
    return overview();
  });
}
