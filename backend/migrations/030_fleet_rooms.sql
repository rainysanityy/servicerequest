-- =============================================================================
-- 030_fleet_rooms.sql – Fahraufträge (Fuhrpark) und Raumbuchung, je mit eigenem Schalter.
--  * portal_settings 'module.fleet' / 'module.rooms' = on | off (Admin → Buchungen). Ausgeschaltet antwortet die API
--    allen mit 404, auch der Administration; die Daten bleiben liegen.
--  * module_managers: wer den Fuhrpark verwaltet (Rolle Fahrzeugverwaltung); room_managers: wer welchen Raum verwaltet.
--    Die Administration darf beides immer.
--  * Überschneidungen verhindert die API unter einer Sperre je Bereich (backend/src/routes/fleet.ts, rooms.ts).
--  * Personen stehen als Kennung und Name in den Vorgängen, ohne Fremdschlüssel auf user_profiles: Konten lassen sich löschen,
--    ohne dass Vorgänge verschwinden. Das Aufräumen nach Ablauf der Frist steht in backend/src/modules.ts.
-- =============================================================================
SET search_path = portal;

CREATE TABLE module_managers (
  module      TEXT NOT NULL CHECK (module IN ('fleet')),
  sub         TEXT NOT NULL,
  -- Name bei der Vergabe, falls sich die Person noch nie angemeldet hat
  name        TEXT NOT NULL DEFAULT '',
  username    TEXT NOT NULL DEFAULT '',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (module, sub)
);

-- Meldungen eines ausgeschalteten Bereichs zeigt die Glocke nicht
ALTER TABLE notifications ADD COLUMN module TEXT CHECK (module IN ('fleet', 'rooms'));

-- ---------------------------------------------------------------- Fuhrpark
CREATE TABLE fleet_vehicles (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  plate       TEXT NOT NULL CHECK (char_length(plate) BETWEEN 1 AND 20),
  name        TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
  type        TEXT NOT NULL CHECK (type IN ('pkw', 'kombi', 'bus', 'van', 'lkw', 'anh')),
  fuel        TEXT NOT NULL CHECK (fuel IN ('Diesel', 'Benzin', 'Elektro', 'Hybrid', 'Ohne Antrieb')),
  seats       INTEGER NOT NULL DEFAULT 5 CHECK (seats BETWEEN 0 AND 100),
  km          INTEGER NOT NULL DEFAULT 0 CHECK (km BETWEEN 0 AND 9999999),
  place       TEXT NOT NULL DEFAULT '',
  key_no      TEXT NOT NULL DEFAULT '',
  hu          DATE,
  uvv         DATE,
  note        TEXT NOT NULL DEFAULT '',
  -- Mitarbeitende dürfen das Fahrzeug selbst anfragen
  bookable    BOOLEAN NOT NULL DEFAULT TRUE,
  -- FALSE = ausgemustert: keine neuen Fahrten, der Verlauf bleibt
  active      BOOLEAN NOT NULL DEFAULT TRUE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX fleet_vehicles_plate_uq ON fleet_vehicles (lower(plate));

CREATE SEQUENCE fleet_trip_seq;
CREATE TABLE fleet_trips (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  number         TEXT NOT NULL UNIQUE DEFAULT 'FA-' || lpad(nextval('portal.fleet_trip_seq')::text, 5, '0'),
  vehicle_id     UUID NOT NULL REFERENCES fleet_vehicles(id),
  -- gesetzt, wenn die Person selbst angefragt hat; sonst hat die KFZ-Stelle den Auftrag angelegt
  driver_sub     TEXT,
  driver_name    TEXT NOT NULL CHECK (char_length(driver_name) BETWEEN 1 AND 160),
  unit           TEXT NOT NULL DEFAULT '',
  dest           TEXT NOT NULL,
  purpose        TEXT NOT NULL,
  persons        INTEGER CHECK (persons BETWEEN 1 AND 100),
  note           TEXT NOT NULL DEFAULT '',
  starts_at      TIMESTAMPTZ NOT NULL,
  ends_at        TIMESTAMPTZ NOT NULL,
  status         TEXT NOT NULL CHECK (status IN ('requested', 'planned', 'out', 'done', 'rejected', 'cancelled')),
  decision_note  TEXT NOT NULL DEFAULT '',
  issued_at      TIMESTAMPTZ,
  returned_at    TIMESTAMPTZ,
  km_out         INTEGER,
  km_in          INTEGER,
  tank_out       TEXT,
  tank_in        TEXT,
  return_note    TEXT NOT NULL DEFAULT '',
  anonymized     BOOLEAN NOT NULL DEFAULT FALSE,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (ends_at > starts_at),
  CHECK (status NOT IN ('out', 'done') OR issued_at IS NOT NULL),
  CHECK (status <> 'done' OR returned_at IS NOT NULL)
);
CREATE INDEX fleet_trips_vehicle_idx ON fleet_trips (vehicle_id, starts_at);
CREATE INDEX fleet_trips_driver_idx ON fleet_trips (driver_sub) WHERE driver_sub IS NOT NULL;

CREATE SEQUENCE fleet_damage_seq;
CREATE TABLE fleet_damages (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  number       TEXT NOT NULL UNIQUE DEFAULT 'SD-' || lpad(nextval('portal.fleet_damage_seq')::text, 5, '0'),
  vehicle_id   UUID NOT NULL REFERENCES fleet_vehicles(id),
  trip_id      UUID REFERENCES fleet_trips(id) ON DELETE SET NULL,
  found_at     TIMESTAMPTZ NOT NULL,
  reported_by  TEXT NOT NULL,
  place        TEXT NOT NULL,
  severity     TEXT NOT NULL CHECK (severity IN ('gering', 'mittel', 'unsicher')),
  description  TEXT NOT NULL,
  status       TEXT NOT NULL DEFAULT 'offen' CHECK (status IN ('offen', 'reparatur', 'behoben')),
  note         TEXT NOT NULL DEFAULT '',
  done_at      TIMESTAMPTZ,
  anonymized   BOOLEAN NOT NULL DEFAULT FALSE,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK ((status = 'behoben') = (done_at IS NOT NULL))
);
CREATE INDEX fleet_damages_vehicle_idx ON fleet_damages (vehicle_id);

CREATE SEQUENCE fleet_block_seq;
CREATE TABLE fleet_blocks (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  number      TEXT NOT NULL UNIQUE DEFAULT 'SP-' || lpad(nextval('portal.fleet_block_seq')::text, 5, '0'),
  vehicle_id  UUID NOT NULL REFERENCES fleet_vehicles(id),
  damage_id   UUID REFERENCES fleet_damages(id) ON DELETE SET NULL,
  reason      TEXT NOT NULL,
  note        TEXT NOT NULL DEFAULT '',
  starts_at   TIMESTAMPTZ NOT NULL,
  ends_at     TIMESTAMPTZ,              -- leer = bis auf Weiteres
  lifted_at   TIMESTAMPTZ,              -- vorzeitig aufgehoben
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (ends_at IS NULL OR ends_at > starts_at)
);
CREATE INDEX fleet_blocks_vehicle_idx ON fleet_blocks (vehicle_id, starts_at);

-- Fahrzeugbilder, Fahrauftrag als PDF, Fotos und Gutachten zu Schäden. In der Datenbank, damit die Sicherung sie enthält.
CREATE TABLE fleet_files (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  vehicle_id  UUID REFERENCES fleet_vehicles(id) ON DELETE CASCADE,
  trip_id     UUID REFERENCES fleet_trips(id) ON DELETE CASCADE,
  damage_id   UUID REFERENCES fleet_damages(id) ON DELETE CASCADE,
  name        TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
  mime        TEXT NOT NULL CHECK (mime IN ('application/pdf', 'image/jpeg', 'image/png', 'image/webp')),
  size        INTEGER NOT NULL CHECK (size BETWEEN 1 AND 8388608),
  data        BYTEA NOT NULL,
  sort_order  INTEGER NOT NULL DEFAULT 0,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (num_nonnulls(vehicle_id, trip_id, damage_id) = 1)
);
CREATE INDEX fleet_files_vehicle_idx ON fleet_files (vehicle_id) WHERE vehicle_id IS NOT NULL;
CREATE INDEX fleet_files_trip_idx ON fleet_files (trip_id) WHERE trip_id IS NOT NULL;
CREATE INDEX fleet_files_damage_idx ON fleet_files (damage_id) WHERE damage_id IS NOT NULL;

-- ---------------------------------------------------------------- Räume
CREATE TABLE rooms (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name            TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
  location        TEXT NOT NULL DEFAULT '',
  seats           INTEGER NOT NULL DEFAULT 8 CHECK (seats BETWEEN 1 AND 2000),
  equipment       TEXT[] NOT NULL DEFAULT '{}',
  note            TEXT NOT NULL DEFAULT '',
  -- TRUE = Buchungen gibt frei, wer den Raum verwaltet
  needs_approval  BOOLEAN NOT NULL DEFAULT FALSE,
  active          BOOLEAN NOT NULL DEFAULT TRUE,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX rooms_name_uq ON rooms (lower(name));

CREATE TABLE room_managers (
  room_id     UUID NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  sub         TEXT NOT NULL,
  name        TEXT NOT NULL DEFAULT '',
  username    TEXT NOT NULL DEFAULT '',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (room_id, sub)
);
CREATE INDEX room_managers_sub_idx ON room_managers (sub);

CREATE TABLE room_bookings (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id        UUID NOT NULL REFERENCES rooms(id),
  booked_by_sub  TEXT NOT NULL,
  booked_by_name TEXT NOT NULL,
  title          TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
  persons        INTEGER CHECK (persons BETWEEN 1 AND 2000),
  note           TEXT NOT NULL DEFAULT '',
  starts_at      TIMESTAMPTZ NOT NULL,
  ends_at        TIMESTAMPTZ NOT NULL,
  status         TEXT NOT NULL CHECK (status IN ('requested', 'confirmed', 'rejected', 'cancelled')),
  decision_note  TEXT NOT NULL DEFAULT '',
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (ends_at > starts_at)
);
CREATE INDEX room_bookings_room_idx ON room_bookings (room_id, starts_at);
CREATE INDEX room_bookings_person_idx ON room_bookings (booked_by_sub, starts_at);

-- ---------------------------------------------------------------- Rechte
REVOKE ALL ON module_managers, room_managers, fleet_vehicles, fleet_trips, fleet_damages, fleet_blocks, fleet_files, rooms, room_bookings FROM PUBLIC;
GRANT SELECT, INSERT, DELETE ON module_managers, room_managers TO portal_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON fleet_vehicles, fleet_files, rooms, room_bookings TO portal_app;
GRANT SELECT, INSERT, UPDATE ON fleet_trips, fleet_damages, fleet_blocks TO portal_app;
GRANT USAGE ON SEQUENCE fleet_trip_seq, fleet_damage_seq, fleet_block_seq TO portal_app;

INSERT INTO portal_settings (key, value) VALUES ('module.fleet', 'on'), ('module.rooms', 'on')
  ON CONFLICT (key) DO NOTHING;
