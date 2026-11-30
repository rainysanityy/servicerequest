-- =============================================================================
-- 005_approvals.sql – Freigabe durch Vorgesetzte im Portal
--  * Bei Katalogeinträgen mit "Freigabe erforderlich" nennt die antragstellende Person die
--    E-Mail-Adresse der/des Vorgesetzten. Das Ticket startet im Status "Wartet auf Freigabe".
--  * Hat die Person ein Portal-Konto mit dieser Adresse, sieht sie die Anfrage unter "Freigaben"
--    und genehmigt oder lehnt ab. Ohne Konto holt der Service Desk die Freigabe ein
--    (Statuswechsel wie bisher, wird als Entscheidung "durch Support" vermerkt).
-- =============================================================================
SET search_path = portal;

CREATE TABLE ticket_approvals (
  ticket_id      UUID PRIMARY KEY REFERENCES tickets(id) ON DELETE CASCADE,
  approver_email TEXT NOT NULL CHECK (char_length(approver_email) BETWEEN 3 AND 254 AND approver_email = lower(approver_email)),
  state          TEXT NOT NULL DEFAULT 'pending' CHECK (state IN ('pending', 'approved', 'rejected')),
  decided_by_sub TEXT REFERENCES user_profiles(sub),
  decided_via    TEXT CHECK (decided_via IN ('approver', 'support')),
  comment        TEXT CHECK (char_length(comment) <= 1000),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  decided_at     TIMESTAMPTZ,
  CHECK ((state = 'pending') = (decided_at IS NULL))
);
CREATE INDEX ticket_approvals_pending_idx ON ticket_approvals (approver_email) WHERE state = 'pending';

-- Ereignistyp "approval" für die Zeitleiste
ALTER TABLE ticket_events DROP CONSTRAINT IF EXISTS ticket_events_event_type_check;
ALTER TABLE ticket_events ADD CONSTRAINT ticket_events_event_type_check
  CHECK (event_type IN ('created','status','priority','assigned','comment','withdrawn','solution','approval'));

-- Statuswechsel aus "Wartet auf Freigabe" durch den Support -> Entscheidung festhalten
-- (Freigabe telefonisch/schriftlich eingeholt). Gilt nur, solange die Freigabe offen ist.
CREATE OR REPLACE FUNCTION ticket_approval_on_status() RETURNS trigger
LANGUAGE plpgsql SET search_path = portal AS $$
BEGIN
  IF OLD.status = 'waiting_for_approval' AND NEW.status <> OLD.status THEN
    UPDATE ticket_approvals
       SET state = CASE WHEN NEW.status IN ('rejected', 'withdrawn') THEN 'rejected' ELSE 'approved' END,
           decided_via = 'support',
           decided_at = now()
     WHERE ticket_id = NEW.id AND state = 'pending';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER tickets_approval_status_trg AFTER UPDATE OF status ON tickets
  FOR EACH ROW EXECUTE FUNCTION ticket_approval_on_status();

-- Aufbewahrung: anonymisierte Tickets verlieren auch Freigabe-Adresse und -Kommentar
CREATE OR REPLACE FUNCTION ticket_approval_on_anonymize() RETURNS trigger
LANGUAGE plpgsql SET search_path = portal AS $$
BEGIN
  IF NEW.anonymized AND NOT OLD.anonymized THEN
    UPDATE ticket_approvals SET approver_email = 'anonymisiert', comment = NULL WHERE ticket_id = NEW.id;
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER tickets_approval_anon_trg AFTER UPDATE OF anonymized ON tickets
  FOR EACH ROW EXECUTE FUNCTION ticket_approval_on_anonymize();

REVOKE ALL ON ticket_approvals FROM PUBLIC;
GRANT SELECT, INSERT, UPDATE ON ticket_approvals TO portal_app;
