-- =============================================================================
-- 006_notifications_groups.sql
--  1. Benachrichtigungen im Portal (Glocke mit Zähler, "ungelesen" an Tickets)
--     Erzeugt per Trigger aus der Ticket-Zeitleiste (ticket_events) – damit erhält
--     jede fachliche Aktion automatisch die passende Benachrichtigung, egal über
--     welchen API-Weg sie ausgelöst wurde.
--  2. Gruppenanträge: ein Ticket für mehrere Personen oder eine ganze Abteilung
--     (z. B. "Abteilung Vertrieb braucht Lesezugriff auf S:\Vertrieb").
--     Der Support hakt je Person ab; Begünstigte mit Portal-Konto werden informiert.
-- =============================================================================
SET search_path = portal;

-- ---------------------------------------------------------------------------
-- Gruppenanträge
-- ---------------------------------------------------------------------------
ALTER TABLE catalog_items ADD COLUMN allow_group BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE tickets ADD COLUMN beneficiary_mode TEXT NOT NULL DEFAULT 'self'
  CHECK (beneficiary_mode IN ('self', 'persons', 'department'));

CREATE TABLE ticket_beneficiaries (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id      UUID NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  position       SMALLINT NOT NULL CHECK (position BETWEEN 1 AND 500),
  kind           TEXT NOT NULL CHECK (kind IN ('person', 'department')),
  name           TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
  personnel_no   TEXT CHECK (personnel_no ~ '^[A-Za-z0-9-]{2,20}$'),
  email          TEXT CHECK (email IS NULL OR (char_length(email) BETWEEN 3 AND 254 AND email = lower(email))),
  member_count   INTEGER CHECK (member_count BETWEEN 1 AND 100000),
  include_future BOOLEAN NOT NULL DEFAULT FALSE,
  note           TEXT CHECK (char_length(note) <= 500),
  done_at        TIMESTAMPTZ,
  done_by_sub    TEXT REFERENCES user_profiles(sub),
  UNIQUE (ticket_id, position),
  CHECK ((done_at IS NULL) = (done_by_sub IS NULL))
);
CREATE INDEX ticket_beneficiaries_email_idx ON ticket_beneficiaries (email) WHERE email IS NOT NULL;

-- Gruppenanträge sind sinnvoll für Berechtigungen, VPN und Software
UPDATE catalog_items SET allow_group = TRUE, updated_at = now()
 WHERE category_id IN ('access', 'software') AND active;

-- Ereignistyp "beneficiary" (Fortschritt "x von y erledigt") für die Zeitleiste
ALTER TABLE ticket_events DROP CONSTRAINT IF EXISTS ticket_events_event_type_check;
ALTER TABLE ticket_events ADD CONSTRAINT ticket_events_event_type_check
  CHECK (event_type IN ('created','status','priority','assigned','comment','withdrawn','solution','approval','beneficiary'));

-- ---------------------------------------------------------------------------
-- Benachrichtigungen
-- ---------------------------------------------------------------------------
CREATE TABLE notifications (
  id            BIGSERIAL PRIMARY KEY,
  recipient_sub TEXT NOT NULL REFERENCES user_profiles(sub) ON DELETE CASCADE,
  ticket_id     UUID NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  kind          TEXT NOT NULL CHECK (kind ~ '^[a-z_]{2,32}$'),
  actor_sub     TEXT REFERENCES user_profiles(sub) ON DELETE SET NULL,
  message       TEXT NOT NULL CHECK (char_length(message) BETWEEN 1 AND 300),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  read_at       TIMESTAMPTZ
);
CREATE INDEX notifications_recipient_idx ON notifications (recipient_sub, created_at DESC);
CREATE INDEX notifications_unread_idx    ON notifications (recipient_sub, ticket_id) WHERE read_at IS NULL;

-- Legt eine Benachrichtigung an. Nicht an die auslösende Person selbst und höchstens
-- eine je Person/Ticket/Transaktion (now() ist innerhalb einer Transaktion konstant):
-- Eine Aktion erzeugt oft mehrere Ereignisse (z. B. Freigabe + Statuswechsel) – die
-- erste und damit aussagekräftigste Meldung gewinnt.
CREATE OR REPLACE FUNCTION notify_user(p_recipient TEXT, p_ticket UUID, p_kind TEXT, p_actor TEXT, p_message TEXT)
RETURNS void LANGUAGE plpgsql SET search_path = portal AS $$
BEGIN
  IF p_recipient IS NULL OR p_recipient = p_actor THEN RETURN; END IF;
  IF coalesce(current_setting('portal.no_notify', true), '') = 'on' THEN RETURN; END IF;
  IF EXISTS (SELECT 1 FROM notifications
              WHERE recipient_sub = p_recipient AND ticket_id = p_ticket AND created_at = now()) THEN
    RETURN;
  END IF;
  INSERT INTO notifications (recipient_sub, ticket_id, kind, actor_sub, message)
  VALUES (p_recipient, p_ticket, p_kind, p_actor, left(p_message, 300));
END $$;

CREATE OR REPLACE FUNCTION ticket_event_notify() RETURNS trigger
LANGUAGE plpgsql SET search_path = portal AS $$
DECLARE
  t          RECORD;
  actor_name TEXT;
  lbl        TEXT;
  msg        TEXT;
  b          RECORD;
BEGIN
  SELECT id, requester_sub, assignee_sub, title, anonymized INTO t FROM tickets WHERE id = NEW.ticket_id;
  IF NOT FOUND OR t.anonymized THEN RETURN NEW; END IF;
  SELECT display_name INTO actor_name FROM user_profiles WHERE sub = NEW.actor_sub;
  actor_name := coalesce(actor_name, 'System');

  CASE NEW.event_type
  WHEN 'comment' THEN
    IF NEW.to_value = 'internal' THEN
      PERFORM notify_user(t.assignee_sub, t.id, 'internal_note', NEW.actor_sub, 'Interne Notiz von ' || actor_name);
    ELSE
      PERFORM notify_user(t.requester_sub, t.id, 'comment', NEW.actor_sub, 'Neue Nachricht von ' || actor_name);
      PERFORM notify_user(t.assignee_sub, t.id, 'comment', NEW.actor_sub, 'Neue Nachricht von ' || actor_name);
    END IF;

  WHEN 'status' THEN
    SELECT label INTO lbl FROM ticket_statuses WHERE code = NEW.to_value;
    lbl := coalesce(lbl, NEW.to_value);
    msg := CASE NEW.to_value
      WHEN 'waiting_for_user' THEN 'Rückfrage vom Support – bitte antworten'
      WHEN 'resolved'         THEN 'Ihr Anliegen wurde gelöst – bitte bestätigen'
      WHEN 'rejected'         THEN 'Ihre Anfrage wurde abgelehnt'
      WHEN 'closed'           THEN 'Ticket abgeschlossen'
      ELSE 'Status geändert: ' || lbl END;
    PERFORM notify_user(t.requester_sub, t.id, 'status_' || NEW.to_value, NEW.actor_sub, msg);
    PERFORM notify_user(t.assignee_sub, t.id, 'status_' || NEW.to_value, NEW.actor_sub,
                        'Status geändert: ' || lbl || ' (durch ' || actor_name || ')');
    -- Begünstigte eines Gruppenantrags erfahren, wenn daraus nichts wird
    IF NEW.to_value IN ('rejected', 'withdrawn') THEN
      FOR b IN SELECT DISTINCT u.sub FROM ticket_beneficiaries tb JOIN user_profiles u ON lower(u.email) = tb.email
                WHERE tb.ticket_id = t.id AND tb.done_at IS NULL LOOP
        PERFORM notify_user(b.sub, t.id, 'beneficiary_' || NEW.to_value, NEW.actor_sub,
                            CASE NEW.to_value WHEN 'rejected' THEN 'Die für Sie gestellte Anfrage wurde abgelehnt'
                                              ELSE 'Die für Sie gestellte Anfrage wurde zurückgezogen' END);
      END LOOP;
    END IF;

  WHEN 'assigned' THEN
    IF NEW.to_value IS NOT NULL THEN
      PERFORM notify_user(NEW.to_value, t.id, 'assigned', NEW.actor_sub, 'Ihnen zugewiesen von ' || actor_name);
      IF NEW.from_value IS NULL THEN
        SELECT display_name INTO lbl FROM user_profiles WHERE sub = NEW.to_value;
        PERFORM notify_user(t.requester_sub, t.id, 'taken', NEW.actor_sub, coalesce(lbl, 'Der Support') || ' bearbeitet Ihre Anfrage');
      END IF;
    END IF;

  WHEN 'priority' THEN
    PERFORM notify_user(t.assignee_sub, t.id, 'priority', NEW.actor_sub, 'Priorität geändert durch ' || actor_name);

  WHEN 'solution' THEN
    PERFORM notify_user(t.requester_sub, t.id, 'solution', NEW.actor_sub,
                        'Lösung vorgeschlagen: ' || coalesce(NEW.to_value, '') || ' – bitte bestätigen');

  WHEN 'withdrawn' THEN
    PERFORM notify_user(t.assignee_sub, t.id, 'withdrawn', NEW.actor_sub, 'Anfrage zurückgezogen von ' || actor_name);

  WHEN 'approval' THEN
    IF NEW.to_value = 'requested' THEN
      SELECT display_name INTO lbl FROM user_profiles WHERE sub = t.requester_sub;
      FOR b IN SELECT u.sub FROM ticket_approvals a JOIN user_profiles u ON lower(u.email) = a.approver_email
                WHERE a.ticket_id = t.id AND u.sub <> t.requester_sub LOOP
        PERFORM notify_user(b.sub, t.id, 'approval_requested', NEW.actor_sub, 'Freigabe angefragt von ' || coalesce(lbl, 'einer Person'));
      END LOOP;
    ELSIF NEW.to_value IN ('approved', 'rejected') THEN
      PERFORM notify_user(t.requester_sub, t.id, 'approval_' || NEW.to_value, NEW.actor_sub,
                          CASE NEW.to_value WHEN 'approved' THEN 'Freigabe erteilt von ' ELSE 'Freigabe abgelehnt von ' END || actor_name);
    END IF;

  WHEN 'beneficiary' THEN
    -- to_value = "x von y": Antragsteller/in nur informieren, wenn alles umgesetzt ist
    IF split_part(coalesce(NEW.to_value, ''), ' von ', 1) = split_part(coalesce(NEW.to_value, ''), ' von ', 2) THEN
      PERFORM notify_user(t.requester_sub, t.id, 'beneficiary_complete', NEW.actor_sub,
                          'Gruppenantrag vollständig umgesetzt (' || NEW.to_value || ')');
    END IF;
  ELSE
    NULL;
  END CASE;
  RETURN NEW;
END $$;

CREATE TRIGGER ticket_events_notify_trg AFTER INSERT ON ticket_events
  FOR EACH ROW EXECUTE FUNCTION ticket_event_notify();

-- Begünstigte mit Portal-Konto (gleiche E-Mail-Adresse): bei Antrag und bei Umsetzung informieren
CREATE OR REPLACE FUNCTION ticket_beneficiary_notify() RETURNS trigger
LANGUAGE plpgsql SET search_path = portal AS $$
DECLARE
  t   RECORD;
  who TEXT;
  u   RECORD;
BEGIN
  IF NEW.email IS NULL THEN RETURN NEW; END IF;
  SELECT tk.id, tk.requester_sub, tk.anonymized, p.display_name AS requester_name INTO t
    FROM tickets tk JOIN user_profiles p ON p.sub = tk.requester_sub WHERE tk.id = NEW.ticket_id;
  IF NOT FOUND OR t.anonymized THEN RETURN NEW; END IF;
  FOR u IN SELECT sub FROM user_profiles WHERE lower(email) = NEW.email LOOP
    IF TG_OP = 'INSERT' THEN
      PERFORM notify_user(u.sub, t.id, 'beneficiary_requested', t.requester_sub, t.requester_name || ' hat das für Sie beantragt');
    ELSIF OLD.done_at IS NULL AND NEW.done_at IS NOT NULL THEN
      SELECT display_name INTO who FROM user_profiles WHERE sub = NEW.done_by_sub;
      PERFORM notify_user(u.sub, t.id, 'beneficiary_done', NEW.done_by_sub, 'Für Sie umgesetzt von ' || coalesce(who, 'dem Support'));
    END IF;
  END LOOP;
  RETURN NEW;
END $$;

CREATE TRIGGER ticket_beneficiaries_notify_trg AFTER INSERT OR UPDATE OF done_at ON ticket_beneficiaries
  FOR EACH ROW EXECUTE FUNCTION ticket_beneficiary_notify();

-- Aufbewahrung: anonymisierte Tickets verlieren Benachrichtigungen und personenbezogene
-- Angaben der Begünstigten (Name, Personalnummer, E-Mail, Hinweis)
CREATE OR REPLACE FUNCTION ticket_groups_on_anonymize() RETURNS trigger
LANGUAGE plpgsql SET search_path = portal AS $$
BEGIN
  IF NEW.anonymized AND NOT OLD.anonymized THEN
    DELETE FROM notifications WHERE ticket_id = NEW.id;
    UPDATE ticket_beneficiaries
       SET name = 'anonymisiert', personnel_no = NULL, email = NULL, note = NULL
     WHERE ticket_id = NEW.id;
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER tickets_groups_anon_trg AFTER UPDATE OF anonymized ON tickets
  FOR EACH ROW EXECUTE FUNCTION ticket_groups_on_anonymize();

-- ---------------------------------------------------------------------------
-- Rechte der Laufzeitrolle
-- ---------------------------------------------------------------------------
REVOKE ALL ON ticket_beneficiaries, notifications FROM PUBLIC;
REVOKE ALL ON FUNCTION notify_user(TEXT, UUID, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT SELECT, INSERT, UPDATE ON ticket_beneficiaries TO portal_app;
GRANT SELECT, INSERT, DELETE ON notifications TO portal_app;   -- DELETE: Aufräumen alter Meldungen
GRANT UPDATE (read_at) ON notifications TO portal_app;         -- nur "gelesen" setzen
GRANT USAGE ON SEQUENCE notifications_id_seq TO portal_app;
GRANT EXECUTE ON FUNCTION notify_user(TEXT, UUID, TEXT, TEXT, TEXT) TO portal_app;
