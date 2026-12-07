-- =============================================================================
-- 010_service_hour_ranges.sql – mehrere Zeitfenster je Wochentag (z. B. Mittagspause)
-- Ersetzt service_hours (ein Fenster je Tag) durch service_hour_ranges; bestehende Zeiten werden übernommen.
-- =============================================================================
SET search_path = portal;

CREATE TABLE service_hour_ranges (
  weekday    SMALLINT NOT NULL CHECK (weekday BETWEEN 1 AND 7),
  open_time  TIME NOT NULL,
  close_time TIME NOT NULL,
  PRIMARY KEY (weekday, open_time),
  CHECK (open_time < close_time)
);
INSERT INTO service_hour_ranges (weekday, open_time, close_time)
  SELECT weekday, open_time, close_time FROM service_hours WHERE open_time IS NOT NULL;
DROP TABLE service_hours;

REVOKE ALL ON service_hour_ranges FROM PUBLIC;
GRANT SELECT, INSERT, DELETE ON service_hour_ranges TO portal_app;
