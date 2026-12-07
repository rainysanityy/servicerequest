-- =============================================================================
-- 011_service_closures.sql – Schließtage (z. B. Brückentage, Betriebsruhe, Landesfeiertage)
-- Bundesweite Feiertage werden berechnet und über portal_settings 'service_hours.holidays' ein-/ausgeschaltet.
-- =============================================================================
SET search_path = portal;

CREATE TABLE service_closures (
  day        DATE PRIMARY KEY,
  label      TEXT NOT NULL CHECK (char_length(label) BETWEEN 1 AND 100),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
REVOKE ALL ON service_closures FROM PUBLIC;
GRANT SELECT, INSERT, DELETE ON service_closures TO portal_app;

INSERT INTO portal_settings (key, value) VALUES ('service_hours.holidays', 'on') ON CONFLICT (key) DO NOTHING;
