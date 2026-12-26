/**
 * Fahraufträge und Fuhrpark, Ablauf wie in der Fuhrparkverwaltung der KFZ-Stelle:
 * angefragt → geplant (freigegeben) → ausgegeben → zurück.
 * Mitarbeitende sehen Fahrzeuge nur als frei oder nicht frei, dazu die eigenen Buchungen. Kennzeichen, fremde Fahrten,
 * Schäden und Sperrgründe sieht nur die KFZ-Stelle (module_managers) bzw. die Administration.
 */
import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { z } from 'zod';
import { writeAudit } from '../audit.js';
import { mustUser } from '../auth.js';
import { withTx } from '../db.js';
import { freeFrom, sniff, type Span } from '../fleetRules.js';
import { isManager, managerSubs, maxOpenBookings, moduleGate, notifyModule, rangeText, requireManager } from '../modules.js';
import { conflict, HttpError, line, notFound, text, uuid } from '../util.js';

const DAY = 86_400_000;
const MAX_FILE = 8 * 1024 * 1024;
const LIMITS = { vehicle: 8, trip: 10, damage: 20 } as const;
const TANK = z.enum(['voll', '3/4', '1/2', '1/4', 'Reserve']);
const time = z.string().datetime({ offset: true }).transform((s) => new Date(s));
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((s) => !Number.isNaN(Date.parse(s)), 'Ungültiges Datum').nullable().default(null);
const kmValue = z.number().int().min(0).max(9_999_999);

const VehicleBody = z.object({
  plate: line(1, 20), name: line(1, 80), type: z.enum(['pkw', 'kombi', 'bus', 'van', 'lkw', 'anh']),
  fuel: z.enum(['Diesel', 'Benzin', 'Elektro', 'Hybrid', 'Ohne Antrieb']), seats: z.number().int().min(0).max(100), km: kmValue,
  place: line(0, 80).default(''), key_no: line(0, 40).default(''), hu: date, uvv: date, note: text(0, 500).default(''),
  bookable: z.boolean().default(true), active: z.boolean().default(true),
}).strict();
const persons = z.number().int().min(1).max(100);
const RequestBody = z.object({
  vehicle_id: uuid, starts_at: time, ends_at: time, dest: line(1, 120), purpose: line(1, 120), persons, note: text(0, 500).default(''),
}).strict();
const TripBody = z.object({
  vehicle_id: uuid, driver_name: line(1, 120), unit: line(0, 80).default(''), starts_at: time, ends_at: time,
  dest: line(1, 120), purpose: line(1, 120), persons: persons.nullable().default(null), note: text(0, 500).default(''),
}).strict();
const DamageBody = z.object({
  vehicle_id: uuid, trip_id: uuid.nullable().default(null), found_at: time, reported_by: line(1, 120), place: line(1, 40),
  severity: z.enum(['gering', 'mittel', 'unsicher']), description: text(1, 1000), block: z.boolean().default(false),
}).strict();
const BlockBody = z.object({
  vehicle_id: uuid, reason: line(1, 60), note: text(0, 500).default(''), starts_at: time, ends_at: time.nullable().default(null),
}).strict();
const FileBody = z.object({
  owner: z.enum(['vehicle', 'trip', 'damage']), id: uuid, name: line(1, 120),
  data: z.string().min(16).max(Math.ceil(MAX_FILE / 3) * 4).regex(/^[A-Za-z0-9+/]+={0,2}$/, 'Ungültiger Dateiinhalt'),
}).strict();
const IdParams = z.object({ id: uuid }).strict();
const Reason = z.object({ reason: line(0, 300).default('') }).strict();

interface Vehicle { id: string; plate: string; name: string; type: string; seats: number; km: number; bookable: boolean; active: boolean }
interface Trip {
  id: string; number: string; vehicle_id: string; driver_sub: string | null; driver_name: string; starts_at: Date; ends_at: Date;
  status: string; km_out: number | null;
}

/** Ein überfälliges Fahrzeug gilt bis zum Ende des Tages als unterwegs. */
const TRIP_FROM = 'least(starts_at, coalesce(issued_at, starts_at))';
const TRIP_TO = `CASE WHEN status = 'out' AND ends_at < now()
  THEN (date_trunc('day', now() AT TIME ZONE 'Europe/Berlin') + interval '1 day') AT TIME ZONE 'Europe/Berlin' ELSE ends_at END`;
const OPEN_TRIP = `status IN ('requested', 'planned', 'out')`;

const plateTaken = (err: unknown): never => {
  if ((err as { code?: string }).code === '23505') throw conflict('Dieses Kennzeichen gibt es schon.');
  throw err;
};

export async function fleetRoutes(app: FastifyInstance, { pool }: { pool: pg.Pool }) {
  app.addHook('onRequest', moduleGate(pool, 'fleet'));
  const limit = { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } };
  const managerOnly = requireManager(pool, 'fleet');
  const manage = { preHandler: managerOnly, ...limit };
  /** Änderungen nacheinander, damit ein Fahrzeug nie doppelt vergeben wird. */
  const change = <T>(fn: (c: pg.PoolClient) => Promise<T>) => withTx(pool, async (c) => {
    await c.query(`SELECT pg_advisory_xact_lock(hashtext('portal.fleet'))`);
    return fn(c);
  });

  const vehicle = async (c: pg.PoolClient, id: string): Promise<Vehicle> => {
    const v = (await c.query<Vehicle>('SELECT id, plate, name, type, seats, km, bookable, active FROM fleet_vehicles WHERE id = $1', [id])).rows[0];
    if (!v) throw new HttpError(400, 'Dieses Fahrzeug gibt es nicht (mehr).', 'bad_vehicle');
    return v;
  };
  const trip = async (c: pg.PoolClient, id: string): Promise<Trip> => {
    const t = (await c.query<Trip>('SELECT id, number, vehicle_id, driver_sub, driver_name, starts_at, ends_at, status, km_out FROM fleet_trips WHERE id = $1', [id])).rows[0];
    if (!t) throw notFound();
    return t;
  };
  const checkRange = (from: Date, to: Date) => {
    if (to <= from) throw new HttpError(400, 'Die Rückgabe muss nach der Abfahrt liegen.', 'bad_range');
    if (to.getTime() > Date.now() + 366 * DAY) throw new HttpError(400, 'Buchungen sind höchstens ein Jahr im Voraus möglich.', 'bad_range');
  };
  /** Alles, was ein Fahrzeug im Zeitraum belegt. Ein Ende genau zum Beginn des nächsten ist kein Konflikt. */
  const conflicts = async (c: pg.PoolClient, vehicleId: string, from: Date, to: Date | null, exceptTrip: string | null = null): Promise<string[]> => {
    const { rows } = await c.query<{ kind: string; number: string; who: string; status: string; a: Date; b: Date | null }>(
      `SELECT 'block' AS kind, number, reason AS who, '' AS status, starts_at AS a, ends_at AS b FROM fleet_blocks
        WHERE vehicle_id = $1 AND lifted_at IS NULL AND starts_at < coalesce($3::timestamptz, 'infinity') AND coalesce(ends_at, 'infinity') > $2::timestamptz
       UNION ALL
       SELECT 'trip', number, driver_name, CASE WHEN status = 'out' AND ends_at < now() THEN 'late' ELSE status END, ${TRIP_FROM}, ends_at FROM fleet_trips
        WHERE vehicle_id = $1 AND ${OPEN_TRIP} AND id IS DISTINCT FROM $4::uuid
          AND ${TRIP_FROM} < coalesce($3::timestamptz, 'infinity') AND (${TRIP_TO}) > $2::timestamptz
       ORDER BY 5`, [vehicleId, from, to, exceptTrip]);
    const word: Record<string, string> = { out: 'unterwegs', planned: 'verplant', requested: 'angefragt' };
    return rows.map((r) => (r.kind === 'block'
      ? `gesperrt (${r.who}), ${r.b ? rangeText(r.a, r.b) : 'bis auf Weiteres'}`
      : r.status === 'late' ? `noch nicht zurück von ${r.number} (${r.who})` : `${word[r.status]} mit ${r.number} (${r.who}), ${rangeText(r.a, r.b!)}`));
  };
  const mustBeFree = async (c: pg.PoolClient, v: Vehicle, from: Date, to: Date, exceptTrip: string | null) => {
    const hit = await conflicts(c, v.id, from, to, exceptTrip);
    if (hit.length) throw conflict(`${v.plate} ist in dieser Zeit belegt: ${hit.join('; ')}.`);
  };
  /** Geplante Fahrten, die eine neue Sperre trifft (sie werden nicht automatisch storniert). */
  const affected = async (c: pg.PoolClient, vehicleId: string, from: Date, to: Date | null): Promise<string[]> => (await c.query<{ number: string }>(
    `SELECT number FROM fleet_trips WHERE vehicle_id = $1 AND status IN ('requested', 'planned')
        AND starts_at < coalesce($3::timestamptz, 'infinity') AND ends_at > $2::timestamptz ORDER BY starts_at`, [vehicleId, from, to])).rows.map((r) => r.number);

  /* ------------------------------------------------------------ Mitarbeitende: frei / nicht frei, eigene Buchungen */
  app.get('/api/fleet/available', async (req) => {
    const q = z.object({ from: time, to: time }).strict().parse(req.query);
    checkRange(q.from, q.to);
    const [vehicles, busy] = await Promise.all([
      pool.query<{ id: string }>(
        `SELECT v.id, v.name, v.type, v.fuel, v.seats,
                ARRAY(SELECT f.id FROM fleet_files f WHERE f.vehicle_id = v.id ORDER BY f.sort_order, f.created_at) AS photos
           FROM fleet_vehicles v WHERE v.active AND v.bookable ORDER BY lower(v.name), v.plate`),
      pool.query<{ vehicle_id: string; a: Date; b: Date | null }>(
        `SELECT vehicle_id, starts_at AS a, ends_at AS b FROM fleet_blocks WHERE lifted_at IS NULL AND (ends_at IS NULL OR ends_at > $1::timestamptz)
         UNION ALL SELECT vehicle_id, ${TRIP_FROM}, ${TRIP_TO} FROM fleet_trips WHERE ${OPEN_TRIP} AND (${TRIP_TO}) > $1::timestamptz`, [q.from]),
    ]);
    const spans = new Map<string, Span[]>();
    for (const r of busy.rows) spans.set(r.vehicle_id, [...(spans.get(r.vehicle_id) ?? []), { from: r.a.getTime(), to: r.b ? r.b.getTime() : Infinity }]);
    return {
      items: vehicles.rows.map((v) => {
        const start = freeFrom(spans.get(v.id) ?? [], q.from.getTime(), q.to.getTime());
        return { ...v, free: start === q.from.getTime(), free_from: start === null ? null : new Date(start).toISOString() };
      }),
    };
  });

  app.get('/api/fleet/mine', async (req) => {
    const { rows } = await pool.query(
      `SELECT t.id, t.number, t.vehicle_id, v.name AS vehicle_name, v.type, v.seats, v.fuel, t.dest, t.purpose, t.persons, t.note, t.starts_at, t.ends_at,
              t.status, t.decision_note, t.issued_at, t.returned_at,
              (SELECT f.id FROM fleet_files f WHERE f.vehicle_id = v.id ORDER BY f.sort_order, f.created_at LIMIT 1) AS photo,
              coalesce((SELECT jsonb_agg(jsonb_build_object('id', f.id, 'name', f.name, 'mime', f.mime, 'size', f.size, 'created_at', f.created_at) ORDER BY f.created_at)
                          FROM fleet_files f WHERE f.trip_id = t.id), '[]') AS files
         FROM fleet_trips t JOIN fleet_vehicles v ON v.id = t.vehicle_id
        WHERE t.driver_sub = $1 ORDER BY (t.status IN ('requested', 'planned', 'out')) DESC, abs(extract(epoch FROM t.starts_at - now())) LIMIT 200`, [mustUser(req).sub]);
    return { items: rows };
  });

  app.post('/api/fleet/requests', limit, async (req, reply) => {
    const user = mustUser(req);
    const b = RequestBody.parse(req.body);
    const res = await change(async (c) => {
      const v = await vehicle(c, b.vehicle_id);
      if (!v.active || !v.bookable) throw new HttpError(400, 'Dieses Fahrzeug ist nicht buchbar.', 'bad_vehicle');
      checkRange(b.starts_at, b.ends_at);
      if (b.starts_at.getTime() < Date.now() - 5 * 60_000) throw new HttpError(400, 'Die Abholung liegt in der Vergangenheit.', 'bad_range');
      if (b.persons > v.seats) throw new HttpError(400, `Dieses Fahrzeug hat nur ${v.seats} Sitze.`, 'too_many_persons');
      // Obergrenze offener Buchungen je Person: schützt vor dem Blockieren vieler Fahrzeuge auf einmal.
      const cap = await maxOpenBookings(c, 'fleet');
      if (cap > 0) {
        const own = (await c.query<{ n: number }>(`SELECT count(*)::int AS n FROM fleet_trips WHERE driver_sub = $1 AND ${OPEN_TRIP}`, [user.sub])).rows[0]!.n;
        if (own >= cap) throw conflict(cap === 1
          ? 'Sie haben schon eine offene Fahrzeugbuchung. Schließen oder stornieren Sie diese zuerst.'
          : `Sie haben schon ${own} offene Fahrzeugbuchungen (Höchstzahl ${cap}). Schließen oder stornieren Sie zuerst eine davon.`);
      }
      // ohne Grund: Fremde Fahrten und Sperren gehen Mitarbeitende nichts an
      if ((await conflicts(c, v.id, b.starts_at, b.ends_at)).length) throw conflict('Das Fahrzeug ist in diesem Zeitraum inzwischen vergeben.');
      const t = (await c.query<{ id: string; number: string }>(
        `INSERT INTO fleet_trips (vehicle_id, driver_sub, driver_name, dest, purpose, persons, note, starts_at, ends_at, status)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'requested') RETURNING id, number`,
        [v.id, user.sub, user.name, b.dest, b.purpose, b.persons, b.note, b.starts_at, b.ends_at])).rows[0]!;
      await writeAudit(c, req, { action: 'fleet.trip.request', entityType: 'fleet_trip', entityId: t.number, details: { vehicle: v.plate } });
      await notifyModule(c, 'fleet', { to: await managerSubs(c, { module: 'fleet' }), actor: user.sub, kind: 'fleet_request', link: `/fahrzeuge/auftraege/${t.id}`,
        message: `Buchungsanfrage ${t.number} von ${user.name}: ${v.name}, ${rangeText(b.starts_at, b.ends_at)}` });
      return t;
    });
    reply.code(201);
    return res;
  });

  app.post('/api/fleet/requests/:id/withdraw', limit, async (req) => {
    const user = mustUser(req);
    const { id } = IdParams.parse(req.params);
    await change(async (c) => {
      const t = await trip(c, id);
      if (t.driver_sub !== user.sub) throw notFound();
      if (!['requested', 'planned'].includes(t.status)) throw conflict('Diese Buchung lässt sich nicht mehr stornieren.');
      await c.query(`UPDATE fleet_trips SET status = 'cancelled', updated_at = now() WHERE id = $1`, [id]);
      await writeAudit(c, req, { action: 'fleet.trip.withdraw', entityType: 'fleet_trip', entityId: t.number });
      await notifyModule(c, 'fleet', { to: await managerSubs(c, { module: 'fleet' }), actor: user.sub, kind: 'fleet_withdrawn', link: `/fahrzeuge/auftraege/${id}`,
        message: `${user.name} hat ${t.number} storniert (${rangeText(t.starts_at, t.ends_at)})` });
    });
    return { ok: true };
  });

  /* ------------------------------------------------------------ KFZ-Stelle: Gesamtbestand */
  app.get('/api/fleet/manage', { preHandler: managerOnly }, async () => {
    const files = (col: string) => `coalesce((SELECT jsonb_agg(jsonb_build_object('id', f.id, 'name', f.name, 'mime', f.mime, 'size', f.size, 'created_at', f.created_at)
        ORDER BY f.sort_order, f.created_at) FROM fleet_files f WHERE f.${col} = x.id), '[]') AS files`;
    const [vehicles, trips, damages, blocks] = await Promise.all([
      pool.query(`SELECT id, plate, name, type, fuel, seats, km, place, key_no, hu::text AS hu, uvv::text AS uvv, note, bookable, active, ${files('vehicle_id')}
                    FROM fleet_vehicles x ORDER BY active DESC, plate`),
      // offene Fahrten immer vollständig, abgeschlossene bis zu einer Obergrenze
      pool.query(`SELECT id, number, vehicle_id, driver_sub IS NOT NULL AS by_user, driver_name, unit, dest, purpose, persons, note, starts_at, ends_at, status, decision_note,
                         issued_at, returned_at, km_out, km_in, tank_out, tank_in, return_note, created_at, ${files('trip_id')}
                    FROM (SELECT * FROM fleet_trips WHERE ${OPEN_TRIP}
                          UNION ALL (SELECT * FROM fleet_trips WHERE NOT ${OPEN_TRIP} ORDER BY starts_at DESC LIMIT 1000)) x ORDER BY starts_at`),
      pool.query(`SELECT id, number, vehicle_id, trip_id, found_at, reported_by, place, severity, description, status, note, done_at, ${files('damage_id')}
                    FROM (SELECT * FROM fleet_damages ORDER BY (status <> 'behoben') DESC, found_at DESC LIMIT 1000) x ORDER BY found_at DESC`),
      pool.query(`SELECT id, number, vehicle_id, damage_id, reason, note, starts_at, ends_at, lifted_at
                    FROM (SELECT * FROM fleet_blocks ORDER BY (lifted_at IS NULL AND (ends_at IS NULL OR ends_at > now())) DESC, starts_at DESC LIMIT 1000) x ORDER BY starts_at`),
    ]);
    return { vehicles: vehicles.rows, trips: trips.rows, damages: damages.rows, blocks: blocks.rows };
  });

  /* ------------------------------------------------------------ Fahrzeuge */
  const vehicleValues = (b: z.infer<typeof VehicleBody>) =>
    [b.plate, b.name, b.type, b.fuel, b.seats, b.km, b.place, b.key_no, b.hu, b.uvv, b.note, b.bookable, b.active];
  app.post('/api/fleet/vehicles', manage, async (req, reply) => {
    const b = VehicleBody.parse(req.body);
    const id = (await pool.query<{ id: string }>(
      `INSERT INTO fleet_vehicles (plate, name, type, fuel, seats, km, place, key_no, hu, uvv, note, bookable, active)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13) RETURNING id`, vehicleValues(b)).catch(plateTaken)).rows[0]!.id;
    await writeAudit(pool, req, { action: 'fleet.vehicle.create', entityType: 'fleet_vehicle', entityId: b.plate, details: { name: b.name } });
    reply.code(201);
    return { id };
  });
  app.put('/api/fleet/vehicles/:id', manage, async (req) => {
    const { id } = IdParams.parse(req.params);
    const b = VehicleBody.parse(req.body);
    await change(async (c) => {
      if (!b.active && (await c.query(`SELECT 1 FROM fleet_trips WHERE vehicle_id = $1 AND ${OPEN_TRIP} LIMIT 1`, [id])).rowCount) {
        throw conflict('Für dieses Fahrzeug gibt es noch offene Fahraufträge. Bitte zuerst abschließen oder stornieren.');
      }
      const r = await c.query(
        `UPDATE fleet_vehicles SET plate = $2, name = $3, type = $4, fuel = $5, seats = $6, km = $7, place = $8, key_no = $9, hu = $10, uvv = $11,
                note = $12, bookable = $13, active = $14, updated_at = now() WHERE id = $1`, [id, ...vehicleValues(b)]).catch(plateTaken);
      if (!r.rowCount) throw notFound();
      await writeAudit(c, req, { action: 'fleet.vehicle.update', entityType: 'fleet_vehicle', entityId: b.plate, details: { name: b.name, bookable: b.bookable, active: b.active } });
    });
    return { ok: true };
  });
  /** Nur Fahrzeuge ohne Vorgänge (Fehleingaben); sonst ausmustern, damit der Verlauf bleibt. */
  app.post('/api/fleet/vehicles/:id/delete', manage, async (req) => {
    const { id } = IdParams.parse(req.params);
    await change(async (c) => {
      const used = await c.query(
        `SELECT 1 FROM fleet_trips WHERE vehicle_id = $1 UNION ALL SELECT 1 FROM fleet_damages WHERE vehicle_id = $1 UNION ALL SELECT 1 FROM fleet_blocks WHERE vehicle_id = $1 LIMIT 1`, [id]);
      if (used.rowCount) throw conflict('Zu diesem Fahrzeug gibt es Fahrten, Schäden oder Sperren. Bitte stattdessen ausmustern.');
      const { rows } = await c.query<{ plate: string }>('DELETE FROM fleet_vehicles WHERE id = $1 RETURNING plate', [id]);
      if (!rows[0]) throw notFound();
      await writeAudit(c, req, { action: 'fleet.vehicle.delete', entityType: 'fleet_vehicle', entityId: rows[0].plate });
    });
    return { ok: true };
  });

  /* ------------------------------------------------------------ Fahraufträge */
  app.post('/api/fleet/trips', manage, async (req, reply) => {
    const b = TripBody.parse(req.body);
    const res = await change(async (c) => {
      const v = await vehicle(c, b.vehicle_id);
      if (!v.active) throw new HttpError(400, 'Dieses Fahrzeug ist ausgemustert.', 'bad_vehicle');
      checkRange(b.starts_at, b.ends_at);
      if (b.ends_at.getTime() <= Date.now()) throw new HttpError(400, 'Der Zeitraum liegt in der Vergangenheit.', 'bad_range');
      await mustBeFree(c, v, b.starts_at, b.ends_at, null);
      const t = (await c.query<{ id: string; number: string }>(
        `INSERT INTO fleet_trips (vehicle_id, driver_name, unit, dest, purpose, persons, note, starts_at, ends_at, status)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'planned') RETURNING id, number`,
        [v.id, b.driver_name, b.unit, b.dest, b.purpose, b.persons, b.note, b.starts_at, b.ends_at])).rows[0]!;
      await writeAudit(c, req, { action: 'fleet.trip.create', entityType: 'fleet_trip', entityId: t.number, details: { vehicle: v.plate } });
      return t;
    });
    reply.code(201);
    return res;
  });

  app.put('/api/fleet/trips/:id', manage, async (req) => {
    const { id } = IdParams.parse(req.params);
    const b = TripBody.parse(req.body);
    await change(async (c) => {
      const t = await trip(c, id);
      if (!['requested', 'planned'].includes(t.status)) throw conflict('Dieser Fahrauftrag lässt sich nicht mehr ändern.');
      const v = await vehicle(c, b.vehicle_id);
      if (!v.active) throw new HttpError(400, 'Dieses Fahrzeug ist ausgemustert.', 'bad_vehicle');
      checkRange(b.starts_at, b.ends_at);
      await mustBeFree(c, v, b.starts_at, b.ends_at, id);
      // Wer selbst angefragt hat, bleibt Fahrer/in
      await c.query(
        `UPDATE fleet_trips SET vehicle_id = $2, driver_name = CASE WHEN driver_sub IS NULL THEN $3 ELSE driver_name END, unit = $4, dest = $5, purpose = $6,
                persons = $7, note = $8, starts_at = $9, ends_at = $10, updated_at = now() WHERE id = $1`,
        [id, v.id, b.driver_name, b.unit, b.dest, b.purpose, b.persons, b.note, b.starts_at, b.ends_at]);
      await writeAudit(c, req, { action: 'fleet.trip.update', entityType: 'fleet_trip', entityId: t.number, details: { vehicle: v.plate } });
      if (t.vehicle_id !== v.id || +t.starts_at !== +b.starts_at || +t.ends_at !== +b.ends_at) {
        await notifyModule(c, 'fleet', { to: [t.driver_sub], actor: mustUser(req).sub, kind: 'fleet_changed', link: '/fahrzeuge/meine',
          message: `Ihre Buchung ${t.number} wurde geändert: ${v.name}, ${rangeText(b.starts_at, b.ends_at)}` });
      }
    });
    return { ok: true };
  });

  app.post('/api/fleet/trips/:id/approve', manage, async (req) => {
    const { id } = IdParams.parse(req.params);
    await change(async (c) => {
      const t = await trip(c, id);
      if (t.status !== 'requested') throw conflict('Über diese Anfrage wurde schon entschieden.');
      const v = await vehicle(c, t.vehicle_id);
      await mustBeFree(c, v, t.starts_at, t.ends_at, id);
      await c.query(`UPDATE fleet_trips SET status = 'planned', updated_at = now() WHERE id = $1`, [id]);
      await writeAudit(c, req, { action: 'fleet.trip.approve', entityType: 'fleet_trip', entityId: t.number });
      await notifyModule(c, 'fleet', { to: [t.driver_sub], actor: mustUser(req).sub, kind: 'fleet_approved', link: '/fahrzeuge/meine',
        message: `Ihre Buchung ${t.number} ist freigegeben: ${v.name}, ${rangeText(t.starts_at, t.ends_at)}` });
    });
    return { ok: true };
  });

  for (const [path, status, from] of [['reject', 'rejected', ['requested']], ['cancel', 'cancelled', ['requested', 'planned']]] as const) {
    app.post(`/api/fleet/trips/:id/${path}`, manage, async (req) => {
      const { id } = IdParams.parse(req.params);
      const { reason } = Reason.parse(req.body ?? {});
      if (path === 'reject' && !reason) throw new HttpError(400, 'Bitte einen Grund angeben.', 'reason_required');
      await change(async (c) => {
        const t = await trip(c, id);
        if (!(from as readonly string[]).includes(t.status)) throw conflict('Der Stand des Fahrauftrags hat sich geändert. Bitte neu laden.');
        await c.query('UPDATE fleet_trips SET status = $2, decision_note = $3, updated_at = now() WHERE id = $1', [id, status, reason]);
        await writeAudit(c, req, { action: `fleet.trip.${path}`, entityType: 'fleet_trip', entityId: t.number });
        await notifyModule(c, 'fleet', { to: [t.driver_sub], actor: mustUser(req).sub, kind: 'fleet_rejected', link: '/fahrzeuge/meine',
          message: `Ihre Buchung ${t.number} wurde ${status === 'rejected' ? 'abgelehnt' : 'storniert'}${reason ? `: ${reason}` : ''}` });
      });
      return { ok: true };
    });
  }

  app.post('/api/fleet/trips/:id/issue', manage, async (req) => {
    const { id } = IdParams.parse(req.params);
    const b = z.object({ km: kmValue.nullable().default(null), tank: TANK.nullable().default(null), license_checked: z.literal(true), key_handed: z.literal(true) }).strict().parse(req.body);
    await change(async (c) => {
      const t = await trip(c, id);
      if (t.status !== 'planned') throw conflict('Der Stand des Fahrauftrags hat sich geändert. Bitte neu laden.');
      if (t.ends_at.getTime() <= Date.now()) throw conflict('Der geplante Zeitraum ist schon vorbei. Bitte den Fahrauftrag zuerst bearbeiten.');
      const v = await vehicle(c, t.vehicle_id);
      await mustBeFree(c, v, new Date(), t.ends_at, id);
      const km = v.type === 'anh' ? null : b.km;
      if (v.type !== 'anh' && km === null) throw new HttpError(400, 'Bitte den Kilometerstand angeben.', 'km_required');
      if (km !== null && km < v.km) throw new HttpError(400, `Der Kilometerstand kann nicht unter ${v.km} liegen.`, 'bad_km');
      await c.query(`UPDATE fleet_trips SET status = 'out', issued_at = now(), km_out = $2, tank_out = $3, updated_at = now() WHERE id = $1`, [id, km, km === null ? null : b.tank]);
      if (km !== null) await c.query('UPDATE fleet_vehicles SET km = $2, updated_at = now() WHERE id = $1', [v.id, km]);
      await writeAudit(c, req, { action: 'fleet.trip.issue', entityType: 'fleet_trip', entityId: t.number, details: { vehicle: v.plate, km } });
    });
    return { ok: true };
  });

  app.post('/api/fleet/trips/:id/return', manage, async (req) => {
    const { id } = IdParams.parse(req.params);
    const b = z.object({ km: kmValue.nullable().default(null), tank: TANK.nullable().default(null), note: text(0, 500).default('') }).strict().parse(req.body);
    await change(async (c) => {
      const t = await trip(c, id);
      if (t.status !== 'out') throw conflict('Das Fahrzeug ist nicht mehr unterwegs. Bitte neu laden.');
      const v = await vehicle(c, t.vehicle_id);
      const km = v.type === 'anh' ? null : b.km;
      if (v.type !== 'anh' && km === null) throw new HttpError(400, 'Bitte den Kilometerstand angeben.', 'km_required');
      if (km !== null && km < (t.km_out ?? 0)) throw new HttpError(400, `Der Kilometerstand kann nicht unter ${t.km_out} liegen (Stand bei Ausgabe).`, 'bad_km');
      await c.query(`UPDATE fleet_trips SET status = 'done', returned_at = now(), km_in = $2, tank_in = $3, return_note = $4, updated_at = now() WHERE id = $1`,
        [id, km, km === null ? null : b.tank, b.note]);
      if (km !== null) await c.query('UPDATE fleet_vehicles SET km = $2, updated_at = now() WHERE id = $1', [v.id, km]);
      await writeAudit(c, req, { action: 'fleet.trip.return', entityType: 'fleet_trip', entityId: t.number, details: { vehicle: v.plate, km } });
    });
    return { ok: true };
  });

  app.post('/api/fleet/trips/:id/extend', manage, async (req) => {
    const { id } = IdParams.parse(req.params);
    const { ends_at } = z.object({ ends_at: time }).strict().parse(req.body);
    await change(async (c) => {
      const t = await trip(c, id);
      if (t.status !== 'out') throw conflict('Das Fahrzeug ist nicht mehr unterwegs. Bitte neu laden.');
      if (ends_at.getTime() <= Date.now()) throw new HttpError(400, 'Die Rückgabe muss in der Zukunft liegen.', 'bad_range');
      checkRange(t.starts_at, ends_at);
      const v = await vehicle(c, t.vehicle_id);
      await mustBeFree(c, v, t.starts_at, ends_at, id);
      await c.query('UPDATE fleet_trips SET ends_at = $2, updated_at = now() WHERE id = $1', [id, ends_at]);
      await writeAudit(c, req, { action: 'fleet.trip.extend', entityType: 'fleet_trip', entityId: t.number });
      await notifyModule(c, 'fleet', { to: [t.driver_sub], actor: mustUser(req).sub, kind: 'fleet_changed', link: '/fahrzeuge/meine',
        message: `Neue Rückgabezeit für ${t.number}: ${rangeText(t.starts_at, ends_at)}` });
    });
    return { ok: true };
  });

  /* ------------------------------------------------------------ Schäden */
  app.post('/api/fleet/damages', manage, async (req, reply) => {
    const b = DamageBody.parse(req.body);
    const res = await change(async (c) => {
      const v = await vehicle(c, b.vehicle_id);
      if (b.found_at.getTime() > Date.now() + 5 * 60_000) throw new HttpError(400, 'Der Zeitpunkt darf nicht in der Zukunft liegen.', 'bad_range');
      if (b.trip_id && (await trip(c, b.trip_id)).vehicle_id !== v.id) throw new HttpError(400, 'Der Fahrauftrag gehört zu einem anderen Fahrzeug.', 'bad_trip');
      const d = (await c.query<{ id: string; number: string }>(
        `INSERT INTO fleet_damages (vehicle_id, trip_id, found_at, reported_by, place, severity, description) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id, number`,
        [v.id, b.trip_id, b.found_at, b.reported_by, b.place, b.severity, b.description])).rows[0]!;
      await writeAudit(c, req, { action: 'fleet.damage.create', entityType: 'fleet_damage', entityId: d.number, details: { vehicle: v.plate, severity: b.severity, block: b.block } });
      const blocked = (await c.query(`SELECT 1 FROM fleet_blocks WHERE vehicle_id = $1 AND lifted_at IS NULL AND starts_at <= now() AND (ends_at IS NULL OR ends_at > now()) LIMIT 1`, [v.id])).rowCount;
      if (!b.block || blocked) return { ...d, affected: [] };
      await c.query(`INSERT INTO fleet_blocks (vehicle_id, damage_id, reason, note, starts_at) VALUES ($1, $2, 'Schaden', $3, now())`, [v.id, d.id, b.description.slice(0, 120)]);
      return { ...d, affected: await affected(c, v.id, new Date(), null) };
    });
    reply.code(201);
    return res;
  });

  app.put('/api/fleet/damages/:id', manage, async (req) => {
    const { id } = IdParams.parse(req.params);
    const b = z.object({ status: z.enum(['offen', 'reparatur', 'behoben']), note: text(0, 500).default(''), lift: z.boolean().default(false) }).strict().parse(req.body);
    await change(async (c) => {
      const { rows } = await c.query<{ number: string }>(
        `UPDATE fleet_damages SET status = $2, note = $3, done_at = CASE WHEN $2 = 'behoben' THEN coalesce(done_at, now()) END, updated_at = now() WHERE id = $1 RETURNING number`,
        [id, b.status, b.note]);
      if (!rows[0]) throw notFound();
      if (b.lift && b.status === 'behoben') await c.query('UPDATE fleet_blocks SET lifted_at = now(), updated_at = now() WHERE damage_id = $1 AND lifted_at IS NULL', [id]);
      await writeAudit(c, req, { action: 'fleet.damage.update', entityType: 'fleet_damage', entityId: rows[0].number, details: { status: b.status, lift: b.lift } });
    });
    return { ok: true };
  });

  /* ------------------------------------------------------------ Sperren */
  const saveBlock = (req: Parameters<typeof mustUser>[0], id: string | null) => {
    const b = BlockBody.parse(req.body);
    return change(async (c) => {
      const v = await vehicle(c, b.vehicle_id);
      if (b.ends_at && b.ends_at <= b.starts_at) throw new HttpError(400, 'Das Ende muss nach dem Beginn liegen.', 'bad_range');
      const other = (await c.query<{ number: string; reason: string }>(
        `SELECT number, reason FROM fleet_blocks WHERE vehicle_id = $1 AND lifted_at IS NULL AND id IS DISTINCT FROM $4::uuid
            AND starts_at < coalesce($3::timestamptz, 'infinity') AND coalesce(ends_at, 'infinity') > $2::timestamptz LIMIT 1`, [v.id, b.starts_at, b.ends_at, id])).rows[0];
      if (other) throw conflict(`In dieser Zeit gibt es schon die Sperre ${other.number} (${other.reason}).`);
      const { rows } = id
        ? await c.query<{ id: string; number: string }>(
          `UPDATE fleet_blocks SET reason = $3, note = $4, starts_at = $5, ends_at = $6, updated_at = now() WHERE id = $1 AND vehicle_id = $2 AND lifted_at IS NULL RETURNING id, number`,
          [id, v.id, b.reason, b.note, b.starts_at, b.ends_at])
        : await c.query<{ id: string; number: string }>(
          'INSERT INTO fleet_blocks (vehicle_id, reason, note, starts_at, ends_at) VALUES ($1, $2, $3, $4, $5) RETURNING id, number', [v.id, b.reason, b.note, b.starts_at, b.ends_at]);
      if (!rows[0]) throw notFound();
      await writeAudit(c, req, { action: `fleet.block.${id ? 'update' : 'create'}`, entityType: 'fleet_block', entityId: rows[0].number, details: { vehicle: v.plate, reason: b.reason } });
      return { ...rows[0], affected: await affected(c, v.id, b.starts_at, b.ends_at) };
    });
  };
  app.post('/api/fleet/blocks', manage, async (req, reply) => { const r = await saveBlock(req, null); reply.code(201); return r; });
  app.put('/api/fleet/blocks/:id', manage, async (req) => saveBlock(req, IdParams.parse(req.params).id));
  app.post('/api/fleet/blocks/:id/lift', manage, async (req) => {
    const { id } = IdParams.parse(req.params);
    await change(async (c) => {
      const { rows } = await c.query<{ number: string }>('UPDATE fleet_blocks SET lifted_at = now(), updated_at = now() WHERE id = $1 AND lifted_at IS NULL RETURNING number', [id]);
      if (!rows[0]) throw conflict('Diese Sperre ist schon aufgehoben.');
      await writeAudit(c, req, { action: 'fleet.block.lift', entityType: 'fleet_block', entityId: rows[0].number });
    });
    return { ok: true };
  });

  /* ------------------------------------------------------------ Dateien (Inhalt als Base64; der Proxy erlaubt nur unter /api/fleet/files große Anfragen).
     Hochladen und entfernen kann nur die KFZ-Stelle; eigene Dokumente bleiben für die Person lesbar. */
  app.post('/api/fleet/files', { preHandler: manage.preHandler, bodyLimit: 12 * 1024 * 1024, config: { rateLimit: { max: 40, timeWindow: '1 minute' } } }, async (req, reply) => {
    const b = FileBody.parse(req.body);
    const mime = sniff(b.data);
    if (!mime || (b.owner === 'trip' && mime !== 'application/pdf') || (b.owner === 'vehicle' && mime === 'application/pdf')) {
      throw new HttpError(400, b.owner === 'trip' ? `„${b.name}“ ist keine PDF-Datei.` : b.owner === 'vehicle' ? `„${b.name}“ ist kein Bild (JPG, PNG, WebP).`
        : `„${b.name}“ ist weder ein PDF noch ein Bild (JPG, PNG, WebP).`, 'bad_file');
    }
    const id = await change(async (c) => {
      let label: string;
      if (b.owner === 'trip') {
        const t = await trip(c, b.id);
        if (['rejected', 'cancelled'].includes(t.status)) throw conflict('Zu dieser Buchung lässt sich nichts mehr hochladen.');
        label = t.number;
      } else {
        const r = await c.query<{ label: string }>(b.owner === 'vehicle' ? 'SELECT plate AS label FROM fleet_vehicles WHERE id = $1' : 'SELECT number AS label FROM fleet_damages WHERE id = $1', [b.id]);
        if (!r.rows[0]) throw notFound();
        label = r.rows[0].label;
      }
      const col = `${b.owner}_id`; // fester Satz aus dem Schema oben
      const n = (await c.query<{ n: number }>(`SELECT count(*)::int AS n FROM fleet_files WHERE ${col} = $1`, [b.id])).rows[0]!.n;
      if (n >= LIMITS[b.owner]) throw new HttpError(400, `Höchstens ${LIMITS[b.owner]} Dateien`, 'too_many');
      const { rows } = await c.query<{ id: string }>(
        `INSERT INTO fleet_files (${col}, name, mime, size, data, sort_order)
         SELECT $1, $2, $3, length(d.raw), d.raw, $5 FROM (SELECT decode($4, 'base64') AS raw) d RETURNING id`, [b.id, b.name, mime, b.data, n + 1]);
      await writeAudit(c, req, { action: 'fleet.file.add', entityType: 'fleet_file', entityId: rows[0]!.id, details: { owner: b.owner, of: label, name: b.name } });
      return rows[0]!.id;
    });
    reply.code(201);
    return { id };
  });

  app.get('/api/fleet/files/:id', async (req, reply) => {
    const user = mustUser(req);
    const { id } = IdParams.parse(req.params);
    const { rows } = await pool.query<{ name: string; mime: string; data: Buffer; open: boolean; driver_sub: string | null }>(
      `SELECT f.name, f.mime, f.data, coalesce(v.active AND v.bookable, FALSE) OR EXISTS (SELECT 1 FROM fleet_trips o WHERE o.vehicle_id = f.vehicle_id AND o.driver_sub = $2) AS open, t.driver_sub
         FROM fleet_files f LEFT JOIN fleet_vehicles v ON v.id = f.vehicle_id LEFT JOIN fleet_trips t ON t.id = f.trip_id WHERE f.id = $1`, [id, user.sub]);
    const f = rows[0];
    if (!f || !(f.open || f.driver_sub === user.sub || (await isManager(pool, 'fleet', user)))) throw notFound();
    reply.header('Content-Type', f.mime);
    reply.header('Content-Disposition', `inline; filename="${f.name.replace(/[^A-Za-z0-9._ -]/g, '_')}"`);
    return reply.send(f.data);
  });

  /** Dokumente eines ausgegebenen oder abgeschlossenen Fahrauftrags bleiben als Nachweis. */
  app.post('/api/fleet/files/:id/delete', manage, async (req) => {
    const { id } = IdParams.parse(req.params);
    await change(async (c) => {
      const f = (await c.query<{ name: string; status: string | null }>(
        'SELECT f.name, t.status FROM fleet_files f LEFT JOIN fleet_trips t ON t.id = f.trip_id WHERE f.id = $1', [id])).rows[0];
      if (!f) throw notFound();
      if (f.status && !['requested', 'planned'].includes(f.status)) throw conflict('Dokumente eines ausgegebenen Fahrzeugs bleiben erhalten.');
      await c.query('DELETE FROM fleet_files WHERE id = $1', [id]);
      await writeAudit(c, req, { action: 'fleet.file.delete', entityType: 'fleet_file', entityId: id, details: { name: f.name } });
    });
    return { ok: true };
  });

  app.post('/api/fleet/files/:id/cover', manage, async (req) => {
    const { id } = IdParams.parse(req.params);
    const r = await pool.query(
      `UPDATE fleet_files f SET sort_order = CASE WHEN f.id = $1 THEN 0 ELSE greatest(f.sort_order, 1) END
         FROM fleet_files x WHERE x.id = $1 AND x.vehicle_id IS NOT NULL AND f.vehicle_id = x.vehicle_id`, [id]);
    if (!r.rowCount) throw notFound();
    return { ok: true };
  });
}
