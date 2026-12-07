-- =============================================================================
-- 014_qol_feedback_delegation_snooze.sql
--  * Zufriedenheit nach Abschluss (ticket_feedback)
--  * Freigaben: Erinnerung/Eskalation und Vertretung bei Abwesenheit
--  * Wiedervorlage von Tickets (snoozed_until)
--  * Antwortvorlagen mit Platzhaltern (reply_templates)
--  * Geplante Wartungsfenster (maintenance_windows)
-- =============================================================================
SET search_path = portal;

-- ---------------------------------------------------------------- Zufriedenheit
CREATE TABLE ticket_feedback (
  ticket_id  UUID PRIMARY KEY REFERENCES tickets(id) ON DELETE CASCADE,
  rating     SMALLINT NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment    TEXT CHECK (char_length(comment) <= 1000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
REVOKE ALL ON ticket_feedback FROM PUBLIC;
GRANT SELECT, INSERT, UPDATE ON ticket_feedback TO portal_app;

-- ---------------------------------------------------------------- Freigaben
ALTER TABLE ticket_approvals
  ADD COLUMN reminded_at  TIMESTAMPTZ,
  ADD COLUMN escalated_at TIMESTAMPTZ,
  -- bei Entscheidung in Vertretung: für wen
  ADD COLUMN decided_for  TEXT CHECK (char_length(decided_for) <= 254);

CREATE TABLE approval_delegations (
  approver_email TEXT PRIMARY KEY CHECK (char_length(approver_email) BETWEEN 3 AND 254 AND approver_email = lower(approver_email)),
  delegate_email TEXT NOT NULL CHECK (char_length(delegate_email) BETWEEN 3 AND 254 AND delegate_email = lower(delegate_email)),
  from_date      DATE NOT NULL DEFAULT CURRENT_DATE,
  until_date     DATE,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (approver_email <> delegate_email),
  CHECK (until_date IS NULL OR until_date >= from_date)
);
CREATE INDEX approval_delegations_delegate_idx ON approval_delegations (delegate_email);
REVOKE ALL ON approval_delegations FROM PUBLIC;
GRANT SELECT, INSERT, UPDATE, DELETE ON approval_delegations TO portal_app;

-- ---------------------------------------------------------------- Wiedervorlage
ALTER TABLE tickets
  ADD COLUMN snoozed_until TIMESTAMPTZ,
  ADD COLUMN snooze_note   TEXT CHECK (char_length(snooze_note) <= 300);
CREATE INDEX tickets_snoozed_idx ON tickets (snoozed_until) WHERE snoozed_until IS NOT NULL;

ALTER TABLE ticket_events DROP CONSTRAINT IF EXISTS ticket_events_event_type_check;
ALTER TABLE ticket_events ADD CONSTRAINT ticket_events_event_type_check
  CHECK (event_type IN ('created','status','priority','assigned','comment','withdrawn','solution','approval','beneficiary','merged','snoozed'));

-- ---------------------------------------------------------------- Antwortvorlagen
CREATE TABLE reply_templates (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title      TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
  body       TEXT NOT NULL CHECK (char_length(body) BETWEEN 1 AND 5000),
  active     BOOLEAN NOT NULL DEFAULT TRUE,
  sort_order INT NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
REVOKE ALL ON reply_templates FROM PUBLIC;
GRANT SELECT, INSERT, UPDATE, DELETE ON reply_templates TO portal_app;

INSERT INTO reply_templates (title, body, sort_order) VALUES
  ('Rückfrage: weitere Angaben', E'Hallo {Name},\n\nvielen Dank für Ihre Anfrage {Ticketnummer}. Damit wir weitermachen können, benötigen wir noch folgende Angaben:\n\n- \n\nViele Grüße\n{Bearbeiter}', 10),
  ('In Arbeit – Zwischenstand', E'Hallo {Name},\n\nwir arbeiten an Ihrer Anfrage „{Titel}“. Voraussichtlich ist sie bis {Zieltermin} erledigt. Sie müssen derzeit nichts weiter tun.\n\nViele Grüße\n{Bearbeiter}', 20),
  ('Termin vereinbaren', E'Hallo {Name},\n\nfür Ihre Anfrage {Ticketnummer} kommen wir gern bei Ihnen vorbei. Wann passt es Ihnen? Bitte nennen Sie zwei Terminvorschläge.\n\nViele Grüße\n{Bearbeiter}', 30),
  ('Gerät abholbereit', E'Hallo {Name},\n\nIhr Gerät zur Anfrage {Ticketnummer} ist vorbereitet und kann zu den Servicezeiten abgeholt werden.\n\nViele Grüße\n{Bearbeiter}', 40);

-- ---------------------------------------------------------------- Wartungsfenster
CREATE TABLE maintenance_windows (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  starts_at     TIMESTAMPTZ NOT NULL,
  ends_at       TIMESTAMPTZ NOT NULL,
  message       TEXT NOT NULL CHECK (char_length(message) BETWEEN 1 AND 500),
  announce_days SMALLINT NOT NULL DEFAULT 3 CHECK (announce_days BETWEEN 0 AND 30),
  lock_access   BOOLEAN NOT NULL DEFAULT TRUE,
  state         TEXT NOT NULL DEFAULT 'planned' CHECK (state IN ('planned', 'active', 'done', 'cancelled')),
  -- Sperre wurde vom Fenster gesetzt (nur dann hebt das Ende sie wieder auf)
  locked_by_window BOOLEAN NOT NULL DEFAULT FALSE,
  created_by    TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (ends_at > starts_at)
);
CREATE INDEX maintenance_windows_open_idx ON maintenance_windows (starts_at) WHERE state IN ('planned', 'active');
REVOKE ALL ON maintenance_windows FROM PUBLIC;
GRANT SELECT, INSERT, UPDATE ON maintenance_windows TO portal_app;
