-- =============================================================================
-- 018: Mehr Benachrichtigungen (Glocke)
--  * Meldungen ohne Ticket (Konto/Freigaben): ticket_id optional, Ziel per link (Pfad im Portal)
--  * Abteilungsleitung: Antrag → UHD/Administration; Freischaltung, Ablehnung, Entzug → Person
--  * Vertretung: eingetragene Vertretung erfährt es, ebenso vom Ende
--  * Tickets: neue dringende Tickets → UHD; Freigabe entschieden → bearbeitende Person;
--    zusammengeführt → anfragende Person; automatischer Abschluss; Texte ohne „bitte bestätigen“
-- =============================================================================

ALTER TABLE notifications ALTER COLUMN ticket_id DROP NOT NULL;
ALTER TABLE notifications ADD COLUMN link TEXT CHECK (link ~ '^/[a-z0-9/_-]{0,80}$');
ALTER TABLE notifications ADD CONSTRAINT notifications_target_check CHECK (ticket_id IS NOT NULL OR link IS NOT NULL);

-- Meldung ohne Ticketbezug; doppelte Meldung gleicher Art in derselben Transaktion wird unterdrückt.
CREATE OR REPLACE FUNCTION notify_account(p_recipient TEXT, p_kind TEXT, p_actor TEXT, p_message TEXT, p_link TEXT)
RETURNS void LANGUAGE plpgsql SET search_path = portal AS $$
BEGIN
  IF p_recipient IS NULL OR p_recipient = p_actor THEN RETURN; END IF;
  IF coalesce(current_setting('portal.no_notify', true), '') = 'on' THEN RETURN; END IF;
  IF EXISTS (SELECT 1 FROM notifications WHERE recipient_sub = p_recipient AND ticket_id IS NULL
               AND kind = p_kind AND created_at = now()) THEN
    RETURN;
  END IF;
  INSERT INTO notifications (recipient_sub, ticket_id, kind, actor_sub, message, link)
  VALUES (p_recipient, NULL, p_kind, p_actor, left(p_message, 300), p_link);
END $$;

-- ------------------------------------------------------------------ Abteilungsleitung
CREATE OR REPLACE FUNCTION approver_verification_notify() RETURNS trigger
LANGUAGE plpgsql SET search_path = portal AS $$
DECLARE
  who   TEXT;
  actor TEXT;
  s     RECORD;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.state = OLD.state AND NEW.department = OLD.department THEN RETURN NEW; END IF;
  SELECT display_name INTO who FROM user_profiles WHERE sub = NEW.sub;
  SELECT display_name INTO actor FROM user_profiles WHERE sub = NEW.decided_by_sub;
  CASE NEW.state
  WHEN 'requested' THEN
    FOR s IN SELECT sub FROM user_profiles WHERE roles && ARRAY['first-level', 'admin'] AND sub <> NEW.sub LOOP
      PERFORM notify_account(s.sub, 'approver_request', NEW.sub,
        coalesce(who, 'Eine Person') || ' beantragt die Freischaltung als Abteilungsleitung (' || NEW.department || ')', '/konten');
    END LOOP;
  WHEN 'approved' THEN
    IF NEW.decided_by_sub = NEW.sub THEN RETURN NEW; END IF;   -- Administration hat sich selbst freigeschaltet
    PERFORM notify_account(NEW.sub, 'approver_approved', NEW.decided_by_sub,
      'Sie sind als Abteilungsleitung freigeschaltet (' || NEW.department || ') – Freigaben entscheiden Sie unter „Freigaben“', '/freigaben');
  WHEN 'rejected' THEN
    PERFORM notify_account(NEW.sub, 'approver_rejected', NEW.decided_by_sub,
      'Freischaltung als Abteilungsleitung abgelehnt' || coalesce(' von ' || actor, '') || coalesce(': ' || NEW.decision_comment, ''), '/freigaben');
  WHEN 'revoked' THEN
    PERFORM notify_account(NEW.sub, 'approver_revoked', NEW.decided_by_sub,
      'Ihre Freischaltung als Abteilungsleitung wurde aufgehoben' || coalesce(': ' || NEW.decision_comment, ''), '/freigaben');
  END CASE;
  RETURN NEW;
END $$;

CREATE TRIGGER approver_verifications_notify_trg AFTER INSERT OR UPDATE ON approver_verifications
  FOR EACH ROW EXECUTE FUNCTION approver_verification_notify();

-- ------------------------------------------------------------------ Vertretung
CREATE OR REPLACE FUNCTION approval_delegation_notify() RETURNS trigger
LANGUAGE plpgsql SET search_path = portal AS $$
DECLARE
  a RECORD;
  d RECORD;
BEGIN
  IF TG_OP = 'DELETE' THEN
    SELECT sub, display_name INTO a FROM user_profiles WHERE lower(email) = OLD.approver_email LIMIT 1;
    FOR d IN SELECT sub FROM user_profiles WHERE lower(email) = OLD.delegate_email LOOP
      PERFORM notify_account(d.sub, 'delegation_ended', a.sub,
        'Ihre Vertretung für Freigaben von ' || coalesce(a.display_name, OLD.approver_email) || ' ist beendet', '/freigaben');
    END LOOP;
    RETURN OLD;
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.delegate_email = OLD.delegate_email AND NEW.from_date = OLD.from_date
     AND NEW.until_date IS NOT DISTINCT FROM OLD.until_date THEN
    RETURN NEW;
  END IF;
  SELECT sub, display_name INTO a FROM user_profiles WHERE lower(email) = NEW.approver_email LIMIT 1;
  FOR d IN SELECT sub FROM user_profiles WHERE lower(email) = NEW.delegate_email LOOP
    PERFORM notify_account(d.sub, 'delegation_set', a.sub,
      coalesce(a.display_name, NEW.approver_email) || ' hat Sie als Vertretung für Freigaben eingetragen (ab '
        || to_char(NEW.from_date, 'DD.MM.YYYY') || coalesce(' bis ' || to_char(NEW.until_date, 'DD.MM.YYYY'), '') || ')', '/freigaben');
  END LOOP;
  -- eine vorherige Vertretung erfährt, dass sie nicht mehr zuständig ist
  IF TG_OP = 'UPDATE' AND NEW.delegate_email <> OLD.delegate_email THEN
    FOR d IN SELECT sub FROM user_profiles WHERE lower(email) = OLD.delegate_email LOOP
      PERFORM notify_account(d.sub, 'delegation_ended', a.sub,
        'Ihre Vertretung für Freigaben von ' || coalesce(a.display_name, NEW.approver_email) || ' ist beendet', '/freigaben');
    END LOOP;
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER approval_delegations_notify_trg AFTER INSERT OR UPDATE OR DELETE ON approval_delegations
  FOR EACH ROW EXECUTE FUNCTION approval_delegation_notify();

-- ------------------------------------------------------------------ Tickets
CREATE OR REPLACE FUNCTION ticket_event_notify() RETURNS trigger
LANGUAGE plpgsql SET search_path = portal AS $$
DECLARE
  t          RECORD;
  actor_name TEXT;
  lbl        TEXT;
  msg        TEXT;
  b          RECORD;
BEGIN
  SELECT id, requester_sub, assignee_sub, title, anonymized, priority INTO t FROM tickets WHERE id = NEW.ticket_id;
  IF NOT FOUND OR t.anonymized THEN RETURN NEW; END IF;
  SELECT display_name INTO actor_name FROM user_profiles WHERE sub = NEW.actor_sub;
  actor_name := coalesce(actor_name, 'System');

  CASE NEW.event_type
  WHEN 'created' THEN
    -- dringende neue Tickets erfährt der UHD sofort (übrige stehen in der Warteschlange)
    IF t.priority IN ('critical', 'high') THEN
      FOR b IN SELECT sub FROM user_profiles WHERE roles && ARRAY['first-level'] LOOP
        PERFORM notify_user(b.sub, t.id, 'new_urgent', NEW.actor_sub,
          CASE t.priority WHEN 'critical' THEN 'Neues kritisches Ticket von ' ELSE 'Neues Ticket mit hoher Priorität von ' END || actor_name);
      END LOOP;
    END IF;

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
      WHEN 'resolved'         THEN 'Ihr Anliegen wurde gelöst – besteht es weiter, öffnen Sie das Ticket erneut'
      WHEN 'rejected'         THEN 'Ihre Anfrage wurde abgelehnt'
      WHEN 'closed'           THEN CASE WHEN NEW.actor_sub IS NULL AND NEW.from_value = 'resolved'
                                        THEN 'Ticket automatisch abgeschlossen' ELSE 'Ticket abgeschlossen' END
      WHEN 'in_progress'      THEN CASE WHEN NEW.from_value = 'resolved' THEN 'Ticket wieder geöffnet' ELSE 'Status geändert: ' || lbl END
      ELSE 'Status geändert: ' || lbl END;
    -- automatischer Abschluss: anfragende Person informieren, Bearbeitende nicht (kein Handlungsbedarf)
    PERFORM notify_user(t.requester_sub, t.id, 'status_' || NEW.to_value, NEW.actor_sub, msg);
    IF NOT (NEW.actor_sub IS NULL AND NEW.to_value = 'closed') THEN
      PERFORM notify_user(t.assignee_sub, t.id, 'status_' || NEW.to_value, NEW.actor_sub,
                          CASE WHEN NEW.from_value = 'resolved' AND NEW.to_value = 'in_progress'
                               THEN 'Wieder geöffnet von ' || actor_name
                               ELSE 'Status geändert: ' || lbl || ' (durch ' || actor_name || ')' END);
    END IF;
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
                        'Lösung: ' || coalesce(NEW.to_value, '') || ' – Details im Ticket');

  WHEN 'withdrawn' THEN
    PERFORM notify_user(t.assignee_sub, t.id, 'withdrawn', NEW.actor_sub, 'Anfrage zurückgezogen von ' || actor_name);

  WHEN 'merged' THEN
    -- dieses Ticket wurde in ein anderes überführt (to_value = Zielnummer)
    IF NEW.to_value IS NOT NULL THEN
      PERFORM notify_user(t.requester_sub, t.id, 'merged', NEW.actor_sub,
                          'Ihr Ticket wird gemeinsam mit ' || NEW.to_value || ' bearbeitet');
    END IF;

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
      -- bearbeitende Person kann weitermachen bzw. weiß Bescheid
      PERFORM notify_user(t.assignee_sub, t.id, 'approval_' || NEW.to_value, NEW.actor_sub,
                          CASE NEW.to_value WHEN 'approved' THEN 'Freigabe erteilt – kann umgesetzt werden (' ELSE 'Freigabe abgelehnt (' END || actor_name || ')');
    END IF;

  WHEN 'beneficiary' THEN
    IF split_part(coalesce(NEW.to_value, ''), ' von ', 1) = split_part(coalesce(NEW.to_value, ''), ' von ', 2) THEN
      PERFORM notify_user(t.requester_sub, t.id, 'beneficiary_complete', NEW.actor_sub,
                          'Gruppenantrag vollständig umgesetzt (' || NEW.to_value || ')');
    END IF;
  ELSE
    NULL;
  END CASE;
  RETURN NEW;
END $$;
