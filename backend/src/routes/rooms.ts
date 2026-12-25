/**
 * Raumbuchung. Alle Angemeldeten sehen, wann ein Raum belegt ist, und buchen selbst; von wem und wofür fremde Buchungen sind,
 * sieht nur die Raumverwaltung. Räume mit Freigabe sind ab der Anfrage vorgemerkt.
 */
import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { z } from 'zod';
import { writeAudit } from '../audit.js';
import { mustUser } from '../auth.js';
import { withTx } from '../db.js';
import { isManager, managerSubs, moduleGate, notifyModule, rangeText, requireManager } from '../modules.js';
import { conflict, HttpError, line, notFound, text, uuid } from '../util.js';

const HOUR = 3_600_000, DAY = 24 * HOUR;
const time = z.string().datetime({ offset: true }).transform((s) => new Date(s));
const RoomBody = z.object({
  name: line(1, 80), location: line(0, 120).default(''), seats: z.number().int().min(1).max(2000),
  equipment: z.array(line(1, 40)).max(20).default([]), note: text(0, 500).default(''),
  needs_approval: z.boolean().default(false), active: z.boolean().default(true),
}).strict();
const BookingBody = z.object({
  room_id: uuid, title: line(1, 120), persons: z.number().int().min(1).max(2000).nullable().default(null), note: text(0, 500).default(''),
  starts_at: time, ends_at: time,
}).strict();
const IdParams = z.object({ id: uuid }).strict();
const Reason = z.object({ reason: line(0, 300).default('') }).strict();

interface Room { id: string; name: string; seats: number; needs_approval: boolean; active: boolean }
interface Booking { id: string; room_id: string; booked_by_sub: string; starts_at: Date; ends_at: Date; status: string; room_name: string }

const nameTaken = (err: unknown): never => {
  if ((err as { code?: string }).code === '23505') throw conflict('Einen Raum mit diesem Namen gibt es schon.');
  throw err;
};

export async function roomRoutes(app: FastifyInstance, { pool }: { pool: pg.Pool }) {
  app.addHook('onRequest', moduleGate(pool, 'rooms'));
  const limit = { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } };
  const manage = { preHandler: requireManager(pool, 'rooms'), ...limit };
  /** Änderungen nacheinander, damit sich zwei gleichzeitige Buchungen nicht überschneiden. */
  const change = <T>(fn: (c: pg.PoolClient) => Promise<T>) => withTx(pool, async (c) => {
    await c.query(`SELECT pg_advisory_xact_lock(hashtext('portal.rooms'))`);
    return fn(c);
  });

  const load = async (c: pg.PoolClient, id: string): Promise<Booking> => {
    const b = (await c.query<Booking>(
      `SELECT b.id, b.room_id, b.booked_by_sub, b.starts_at, b.ends_at, b.status, r.name AS room_name
         FROM room_bookings b JOIN rooms r ON r.id = b.room_id WHERE b.id = $1`, [id])).rows[0];
    if (!b) throw notFound();
    return b;
  };
  /** Prüft Raum, Zeitraum und Überschneidungen; gibt den Raum zurück. */
  const check = async (c: pg.PoolClient, b: z.infer<typeof BookingBody>, exceptId: string | null): Promise<Room> => {
    const room = (await c.query<Room>('SELECT id, name, seats, needs_approval, active FROM rooms WHERE id = $1', [b.room_id])).rows[0];
    if (!room || !room.active) throw new HttpError(400, 'Dieser Raum ist nicht (mehr) buchbar.', 'bad_room');
    if (b.ends_at <= b.starts_at) throw new HttpError(400, 'Das Ende muss nach dem Beginn liegen.', 'bad_range');
    if (b.ends_at.getTime() <= Date.now()) throw new HttpError(400, 'Der Zeitraum liegt in der Vergangenheit.', 'bad_range');
    if (b.ends_at.getTime() - b.starts_at.getTime() > 31 * DAY) throw new HttpError(400, 'Eine Buchung darf höchstens 31 Tage dauern.', 'bad_range');
    if (b.starts_at.getTime() > Date.now() + 366 * DAY) throw new HttpError(400, 'Buchungen sind höchstens ein Jahr im Voraus möglich.', 'bad_range');
    if (b.persons && b.persons > room.seats) throw new HttpError(400, `Der Raum hat nur ${room.seats} Plätze.`, 'too_many_persons');
    const hit = await c.query<{ starts_at: Date; ends_at: Date }>(
      `SELECT starts_at, ends_at FROM room_bookings
        WHERE room_id = $1 AND status IN ('requested', 'confirmed') AND starts_at < $3 AND ends_at > $2 AND id IS DISTINCT FROM $4::uuid
        ORDER BY starts_at LIMIT 1`, [b.room_id, b.starts_at, b.ends_at, exceptId]);
    if (hit.rows[0]) throw conflict(`„${room.name}“ ist in dieser Zeit schon belegt (${rangeText(hit.rows[0].starts_at, hit.rows[0].ends_at)}).`);
    return room;
  };

  app.get('/api/rooms', async (req) => {
    const user = mustUser(req);
    const q = z.object({ from: time, to: time }).strict().parse(req.query);
    if (q.to <= q.from || q.to.getTime() - q.from.getTime() > 45 * DAY) throw new HttpError(400, 'Ungültiger Zeitraum', 'bad_range');
    const manager = await isManager(pool, 'rooms', user);
    const [rooms, bookings, open] = await Promise.all([
      pool.query(`SELECT id, name, location, seats, equipment, note, needs_approval, active FROM rooms WHERE active OR $1 ORDER BY active DESC, lower(name)`, [manager]),
      pool.query(
        `SELECT b.id, b.room_id, b.starts_at, b.ends_at, b.status, b.booked_by_sub = $3 AS mine,
                CASE WHEN $4 OR b.booked_by_sub = $3 THEN b.title END AS title,
                CASE WHEN $4 OR b.booked_by_sub = $3 THEN b.booked_by_name END AS person,
                CASE WHEN $4 OR b.booked_by_sub = $3 THEN b.persons END AS persons,
                CASE WHEN $4 OR b.booked_by_sub = $3 THEN b.note END AS note
           FROM room_bookings b JOIN rooms r ON r.id = b.room_id
          WHERE b.status IN ('requested', 'confirmed') AND b.starts_at < $2 AND b.ends_at > $1 AND (r.active OR $4)
          ORDER BY b.starts_at`, [q.from, q.to, user.sub, manager]),
      manager ? pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM room_bookings WHERE status = 'requested' AND ends_at > now()`) : null,
    ]);
    return { manager, rooms: rooms.rows, bookings: bookings.rows, ...(open ? { requests: open.rows[0]!.n } : {}) };
  });

  app.get('/api/rooms/mine', async (req) => {
    const { rows } = await pool.query(
      `SELECT b.id, b.room_id, r.name AS room_name, r.location, b.title, b.persons, b.note, b.starts_at, b.ends_at, b.status, b.decision_note
         FROM room_bookings b JOIN rooms r ON r.id = b.room_id
        WHERE b.booked_by_sub = $1 AND b.ends_at > now() - interval '90 days'
        ORDER BY (b.ends_at > now() AND b.status IN ('requested', 'confirmed')) DESC, abs(extract(epoch FROM b.starts_at - now())) LIMIT 200`, [mustUser(req).sub]);
    return { items: rows };
  });

  /** Offene Anfragen für die Raumverwaltung */
  app.get('/api/rooms/requests', { preHandler: requireManager(pool, 'rooms') }, async () => {
    const { rows } = await pool.query(
      `SELECT b.id, b.room_id, r.name AS room_name, r.location, b.title, b.persons, b.note, b.starts_at, b.ends_at, b.status, b.decision_note, b.booked_by_name AS person
         FROM room_bookings b JOIN rooms r ON r.id = b.room_id WHERE b.status = 'requested' AND b.ends_at > now() ORDER BY b.starts_at LIMIT 200`);
    return { items: rows };
  });

  app.post('/api/rooms/bookings', limit, async (req, reply) => {
    const user = mustUser(req);
    const b = BookingBody.parse(req.body);
    const res = await change(async (c) => {
      const room = await check(c, b, null);
      if (b.starts_at.getTime() < Date.now() - HOUR) throw new HttpError(400, 'Der Beginn liegt in der Vergangenheit.', 'bad_range');
      const status = room.needs_approval && !(await isManager(c, 'rooms', user)) ? 'requested' : 'confirmed';
      const id = (await c.query<{ id: string }>(
        `INSERT INTO room_bookings (room_id, booked_by_sub, booked_by_name, title, persons, note, starts_at, ends_at, status)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
        [room.id, user.sub, user.name, b.title, b.persons, b.note, b.starts_at, b.ends_at, status])).rows[0]!.id;
      await writeAudit(c, req, { action: 'rooms.booking.create', entityType: 'room_booking', entityId: id, details: { room: room.name, status } });
      if (status === 'requested') {
        await notifyModule(c, 'rooms', { to: await managerSubs(c, 'rooms'), actor: user.sub, kind: 'rooms_request', link: '/raeume/anfragen',
          message: `${user.name} möchte „${room.name}“ buchen: ${rangeText(b.starts_at, b.ends_at)}` });
      }
      return { id, status };
    });
    reply.code(201);
    return res;
  });

  app.put('/api/rooms/bookings/:id', limit, async (req) => {
    const user = mustUser(req);
    const { id } = IdParams.parse(req.params);
    const b = BookingBody.parse(req.body);
    return change(async (c) => {
      const old = await load(c, id);
      const manager = await isManager(c, 'rooms', user);
      if (old.booked_by_sub !== user.sub && !manager) throw notFound();
      if (!['requested', 'confirmed'].includes(old.status) || old.ends_at.getTime() <= Date.now()) throw conflict('Diese Buchung lässt sich nicht mehr ändern.');
      const room = await check(c, b, id);
      const moved = old.room_id !== b.room_id || +old.starts_at !== +b.starts_at || +old.ends_at !== +b.ends_at;
      // Eine neue Zeit oder ein anderer Raum braucht eine neue Freigabe
      const status = manager ? old.status : moved ? (room.needs_approval ? 'requested' : 'confirmed') : old.status;
      await c.query(
        `UPDATE room_bookings SET room_id = $2, title = $3, persons = $4, note = $5, starts_at = $6, ends_at = $7, status = $8, updated_at = now() WHERE id = $1`,
        [id, b.room_id, b.title, b.persons, b.note, b.starts_at, b.ends_at, status]);
      await writeAudit(c, req, { action: 'rooms.booking.update', entityType: 'room_booking', entityId: id, details: { room: room.name, status, moved } });
      if (manager && moved) {
        await notifyModule(c, 'rooms', { to: [old.booked_by_sub], actor: user.sub, kind: 'rooms_changed', link: '/raeume/meine',
          message: `Ihre Raumbuchung wurde geändert: „${room.name}“, ${rangeText(b.starts_at, b.ends_at)}` });
      } else if (moved && status === 'requested') {
        await notifyModule(c, 'rooms', { to: await managerSubs(c, 'rooms'), actor: user.sub, kind: 'rooms_request', link: '/raeume/anfragen',
          message: `${user.name} möchte „${room.name}“ buchen: ${rangeText(b.starts_at, b.ends_at)}` });
      }
      return { id, status };
    });
  });

  app.post('/api/rooms/bookings/:id/cancel', limit, async (req) => {
    const user = mustUser(req);
    const { id } = IdParams.parse(req.params);
    const { reason } = Reason.parse(req.body ?? {});
    await change(async (c) => {
      const b = await load(c, id);
      if (b.booked_by_sub !== user.sub && !(await isManager(c, 'rooms', user))) throw notFound();
      if (!['requested', 'confirmed'].includes(b.status) || b.ends_at.getTime() <= Date.now()) throw conflict('Diese Buchung lässt sich nicht mehr stornieren.');
      await c.query(`UPDATE room_bookings SET status = 'cancelled', decision_note = $2, updated_at = now() WHERE id = $1`, [id, reason]);
      await writeAudit(c, req, { action: 'rooms.booking.cancel', entityType: 'room_booking', entityId: id, details: { room: b.room_name } });
      await notifyModule(c, 'rooms', { to: [b.booked_by_sub], actor: user.sub, kind: 'rooms_rejected', link: '/raeume/meine',
        message: `Ihre Raumbuchung wurde storniert: „${b.room_name}“, ${rangeText(b.starts_at, b.ends_at)}${reason ? `. Grund: ${reason}` : ''}` });
    });
    return { ok: true };
  });

  for (const [path, status] of [['approve', 'confirmed'], ['reject', 'rejected']] as const) {
    app.post(`/api/rooms/bookings/:id/${path}`, manage, async (req) => {
      const { id } = IdParams.parse(req.params);
      const { reason } = Reason.parse(req.body ?? {});
      await change(async (c) => {
        const b = await load(c, id);
        if (b.status !== 'requested') throw conflict('Über diese Anfrage wurde schon entschieden.');
        await c.query('UPDATE room_bookings SET status = $2, decision_note = $3, updated_at = now() WHERE id = $1', [id, status, reason]);
        await writeAudit(c, req, { action: `rooms.booking.${path}`, entityType: 'room_booking', entityId: id, details: { room: b.room_name } });
        await notifyModule(c, 'rooms', { to: [b.booked_by_sub], actor: mustUser(req).sub, kind: status === 'confirmed' ? 'rooms_approved' : 'rooms_rejected', link: '/raeume/meine',
          message: `Raumbuchung ${status === 'confirmed' ? 'bestätigt' : 'abgelehnt'}: „${b.room_name}“, ${rangeText(b.starts_at, b.ends_at)}${reason ? `. ${status === 'confirmed' ? 'Hinweis' : 'Grund'}: ${reason}` : ''}` });
      });
      return { ok: true };
    });
  }

  /* ------------------------------------------------------------ Räume pflegen */
  app.post('/api/rooms/list', manage, async (req, reply) => {
    const b = RoomBody.parse(req.body);
    const id = (await pool.query<{ id: string }>(
      `INSERT INTO rooms (name, location, seats, equipment, note, needs_approval, active) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
      [b.name, b.location, b.seats, b.equipment, b.note, b.needs_approval, b.active]).catch(nameTaken)).rows[0]!.id;
    await writeAudit(pool, req, { action: 'rooms.room.create', entityType: 'room', entityId: id, details: { name: b.name } });
    reply.code(201);
    return { id };
  });

  app.put('/api/rooms/list/:id', manage, async (req) => {
    const { id } = IdParams.parse(req.params);
    const b = RoomBody.parse(req.body);
    const r = await pool.query(
      `UPDATE rooms SET name = $2, location = $3, seats = $4, equipment = $5, note = $6, needs_approval = $7, active = $8, updated_at = now() WHERE id = $1`,
      [id, b.name, b.location, b.seats, b.equipment, b.note, b.needs_approval, b.active]).catch(nameTaken);
    if (!r.rowCount) throw notFound();
    await writeAudit(pool, req, { action: 'rooms.room.update', entityType: 'room', entityId: id, details: { name: b.name, active: b.active } });
    return { ok: true };
  });

  /** Nur Räume ohne Buchungen; sonst „nicht mehr buchbar“ setzen, damit der Verlauf bleibt. */
  app.post('/api/rooms/list/:id/delete', manage, async (req) => {
    const { id } = IdParams.parse(req.params);
    await change(async (c) => {
      if ((await c.query('SELECT 1 FROM room_bookings WHERE room_id = $1 LIMIT 1', [id])).rowCount) {
        throw conflict('Zu diesem Raum gibt es Buchungen. Bitte stattdessen „Buchbar“ ausschalten.');
      }
      const { rows } = await c.query<{ name: string }>('DELETE FROM rooms WHERE id = $1 RETURNING name', [id]);
      if (!rows[0]) throw notFound();
      await writeAudit(c, req, { action: 'rooms.room.delete', entityType: 'room', entityId: id, details: { name: rows[0].name } });
    });
    return { ok: true };
  });
}
