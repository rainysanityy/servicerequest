-- =============================================================================
-- 009_service_hours.sql – Servicezeiten je Wochentag (Administration → SLA & Servicezeiten)
-- Grundlage für die Anzeige auf der Startseite und für SLA-Fristen mit "Nur Geschäftszeiten".
-- Wochentag nach ISO: 1 = Montag … 7 = Sonntag. Startwert: Mo–Fr 08:00–17:00 (bisherige feste Regel).
-- =============================================================================
SET search_path = portal;

CREATE TABLE service_hours (
  weekday    SMALLINT PRIMARY KEY CHECK (weekday BETWEEN 1 AND 7),
  open_time  TIME,
  close_time TIME,
  CHECK ((open_time IS NULL) = (close_time IS NULL)),
  CHECK (open_time IS NULL OR open_time < close_time)
);
INSERT INTO service_hours (weekday, open_time, close_time) VALUES
  (1, '08:00', '17:00'), (2, '08:00', '17:00'), (3, '08:00', '17:00'), (4, '08:00', '17:00'), (5, '08:00', '17:00'),
  (6, NULL, NULL), (7, NULL, NULL);

-- Kleine Einstellungen der Oberfläche (z. B. Hinweis zu Feiertagen)
CREATE TABLE portal_settings (
  key        TEXT PRIMARY KEY CHECK (key ~ '^[a-z0-9_.-]{1,64}$'),
  value      TEXT NOT NULL CHECK (char_length(value) <= 500),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO portal_settings (key, value) VALUES ('service_hours.note', '');

REVOKE ALL ON service_hours, portal_settings FROM PUBLIC;
GRANT SELECT, UPDATE ON service_hours TO portal_app;
GRANT SELECT, INSERT, UPDATE ON portal_settings TO portal_app;
