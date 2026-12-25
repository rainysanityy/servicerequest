-- =============================================================================
-- 032_appointments.sql – Terminbuchung vor Ort beim UHD (dritter abschaltbarer Bereich, 'module.appointments').
--  * Buchbar ist, was in den Servicezeiten liegt (service_hour_ranges, Feier- und Schließtage) und wofür laut Fehlzeiten der
--    Admin-Werkbank jemand da ist. Die Fehlzeiten speichert das Portal nicht (backend/src/absences.ts, nur im Arbeitsspeicher).
--  * appointment_blocks: gesperrte Zeiten des UHD, z. B. Teamrunde. Mitarbeitende erfahren weder Sperre noch Grund.
--  * appointment_staff: wer Termine übernimmt; leer = alle UHD-Konten.
--  * Doppelbuchungen verhindert die API unter einer Sperre (backend/src/routes/appointments.ts).
-- =============================================================================
SET search_path = portal;

CREATE TABLE appointments (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booked_by_sub    TEXT NOT NULL,
  booked_by_name   TEXT NOT NULL,
  topic            TEXT NOT NULL CHECK (char_length(topic) BETWEEN 1 AND 120),
  note             TEXT NOT NULL DEFAULT '' CHECK (char_length(note) <= 500),
  starts_at        TIMESTAMPTZ NOT NULL,
  ends_at          TIMESTAMPTZ NOT NULL,
  status           TEXT NOT NULL DEFAULT 'booked' CHECK (status IN ('booked', 'cancelled')),
  -- Absage durch den UHD, mit freiwilliger Nachricht an die Person
  cancelled_by_uhd BOOLEAN NOT NULL DEFAULT FALSE,
  message          TEXT NOT NULL DEFAULT '' CHECK (char_length(message) <= 300),
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (ends_at > starts_at)
);
CREATE INDEX appointments_time_idx ON appointments (starts_at) WHERE status = 'booked';
CREATE INDEX appointments_person_idx ON appointments (booked_by_sub, starts_at);

CREATE TABLE appointment_blocks (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  starts_at   TIMESTAMPTZ NOT NULL,
  ends_at     TIMESTAMPTZ NOT NULL,
  note        TEXT NOT NULL DEFAULT '' CHECK (char_length(note) <= 120),
  created_by  TEXT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (ends_at > starts_at)
);
CREATE INDEX appointment_blocks_time_idx ON appointment_blocks (ends_at);

CREATE TABLE appointment_staff (
  sub         TEXT PRIMARY KEY,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE notifications DROP CONSTRAINT IF EXISTS notifications_module_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_module_check CHECK (module IN ('fleet', 'rooms', 'appointments'));

REVOKE ALL ON appointments, appointment_blocks, appointment_staff FROM PUBLIC;
GRANT SELECT, INSERT, UPDATE, DELETE ON appointments TO portal_app;
GRANT SELECT, INSERT, DELETE ON appointment_blocks, appointment_staff TO portal_app;

INSERT INTO portal_settings (key, value) VALUES ('module.appointments', 'on') ON CONFLICT (key) DO NOTHING;
