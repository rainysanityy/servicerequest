-- =============================================================================
-- 023_sites.sql – Standorte mit eigenem UHD
--  * sites: vom Admin gepflegte Liste; die id bleibt beim Umbenennen gleich (Bezug für andere Systeme, z. B. Werkbank)
--  * sites.uhd_rights: Rechte der UHD-Rolle dieses Standorts (none | read | write je Bereich). Ein neuer Standort
--    bekommt seine Rolle über den Spaltenvorgabewert. Fehlt ein Bereich, gilt er als gesperrt.
--  * user_sites: welche Konten zu welchem Standort gehören. Heute wirkt das nur für den UHD, Admins sehen alles;
--    die Tabelle ist bewusst nicht auf den UHD beschränkt, damit Admins später genauso begrenzt werden können.
--  * tickets.site_id: bei neuen Tickets gewählt; NULL = Ticket aus der Zeit davor (jeder UHD sieht es und kann es zuordnen)
-- =============================================================================
SET search_path = portal;

CREATE TABLE sites (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name        TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 60),
  -- FALSE = bei neuen Tickets nicht mehr wählbar; vorhandene Tickets bleiben beim UHD des Standorts
  active      BOOLEAN NOT NULL DEFAULT TRUE,
  sort_order  INTEGER NOT NULL DEFAULT 0,
  uhd_rights  JSONB NOT NULL DEFAULT
    '{"accounts":"write","approvers":"write","stats":"write","stock":"write","onbehalf":"write","transfer":"write","links":"write"}'
    CHECK (jsonb_typeof(uhd_rights) = 'object'),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX sites_name_uq ON sites (lower(name));

-- Ohne Fremdschlüssel auf user_profiles: Konten können zugeordnet werden, bevor sie sich zum ersten Mal anmelden
CREATE TABLE user_sites (
  sub      TEXT NOT NULL CHECK (char_length(sub) BETWEEN 1 AND 255),
  site_id  UUID NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
  PRIMARY KEY (sub, site_id)
);
CREATE INDEX user_sites_site_idx ON user_sites (site_id);

ALTER TABLE tickets ADD COLUMN site_id UUID REFERENCES sites(id);
CREATE INDEX tickets_site_idx ON tickets (site_id);

REVOKE ALL ON sites, user_sites FROM PUBLIC;
GRANT SELECT, INSERT, UPDATE, DELETE ON sites, user_sites TO portal_app;

INSERT INTO sites (name, sort_order) VALUES ('Hauptstandort', 1), ('Nebenstandort', 2);

-- Bisheriges Recht des UHD auf die Seite „Links“ in die Rollen übernehmen; künftig steht es nur noch dort
UPDATE sites SET uhd_rights = uhd_rights || jsonb_build_object('links', s.value)
  FROM portal_settings s WHERE s.key = 'links.access.first-level' AND s.value IN ('none', 'read', 'write');
DELETE FROM portal_settings WHERE key = 'links.access.first-level';

-- Vorhandene UHD-Konten gehören zunächst zu allen Standorten, damit nach dem Update niemand vor einer leeren Liste sitzt
INSERT INTO user_sites (sub, site_id)
  SELECT p.sub, s.id FROM user_profiles p CROSS JOIN sites s
   WHERE 'first-level' = ANY(p.roles) AND NOT 'admin' = ANY(p.roles);

ALTER TABLE ticket_events DROP CONSTRAINT IF EXISTS ticket_events_event_type_check;
ALTER TABLE ticket_events ADD CONSTRAINT ticket_events_event_type_check
  CHECK (event_type IN ('created','status','priority','assigned','comment','withdrawn','solution','approval','beneficiary','merged','snoozed','site'));

-- ---------------------------------------------------------------- Zugriffsregel
-- Darf dieses Konto Tickets dieses Standorts bearbeiten? Gegenstück in der API: siteAccess.ts (seesSite)
CREATE FUNCTION support_sees_site(p_sub TEXT, p_roles TEXT[], p_site UUID) RETURNS boolean
LANGUAGE sql STABLE SET search_path = portal AS $$
  SELECT 'admin' = ANY(p_roles)
      OR ('first-level' = ANY(p_roles)
          AND (p_site IS NULL OR EXISTS (SELECT 1 FROM user_sites us WHERE us.sub = p_sub AND us.site_id = p_site)))
$$;

-- Hat dieses Konto in mindestens einer seiner UHD-Rollen das Bearbeitungsrecht für den Bereich?
CREATE FUNCTION uhd_may(p_sub TEXT, p_roles TEXT[], p_area TEXT) RETURNS boolean
LANGUAGE sql STABLE SET search_path = portal AS $$
  SELECT 'admin' = ANY(p_roles)
      OR ('first-level' = ANY(p_roles)
          AND EXISTS (SELECT 1 FROM user_sites us JOIN sites s ON s.id = us.site_id
                       WHERE us.sub = p_sub AND s.uhd_rights ->> p_area = 'write'))
$$;

-- ---------------------------------------------------------------- Benachrichtigungen
-- Wie in 018, aber: neue dringende Tickets nur an den UHD des Standorts, dazu die Weitergabe ('site')
CREATE OR REPLACE FUNCTION ticket_event_notify() RETURNS trigger
LANGUAGE plpgsql SET search_path = portal AS $$
DECLARE
  t          RECORD;
  actor_name TEXT;
  lbl        TEXT;
  msg        TEXT;
  b          RECORD;
BEGIN
  SELECT id, requester_sub, assignee_sub, title, anonymized, priority, site_id INTO t FROM tickets WHERE id = NEW.ticket_id;
  IF NOT FOUND OR t.anonymized THEN RETURN NEW; END IF;
  SELECT display_name INTO actor_name FROM user_profiles WHERE sub = NEW.actor_sub;
  actor_name := coalesce(actor_name, 'System');

  CASE NEW.event_type
  WHEN 'created' THEN
    -- dringende neue Tickets erfährt der UHD des Standorts sofort (übrige stehen in der Warteschlange)
    IF t.priority IN ('critical', 'high') THEN
      FOR b IN SELECT sub FROM user_profiles WHERE support_sees_site(sub, roles, t.site_id) LOOP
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

  WHEN 'site' THEN
    -- Weitergabe an einen anderen Standort: dessen UHD und die anfragende Person erfahren es
    FOR b IN SELECT sub FROM user_profiles WHERE sub <> t.requester_sub AND support_sees_site(sub, roles, t.site_id) LOOP
      PERFORM notify_user(b.sub, t.id, 'site', NEW.actor_sub, 'An Standort ' || NEW.to_value || ' weitergegeben von ' || actor_name);
    END LOOP;
    PERFORM notify_user(t.requester_sub, t.id, 'site', NEW.actor_sub, 'Ihre Anfrage bearbeitet jetzt der Standort ' || NEW.to_value);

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

-- Wie in 018, aber: Anträge auf Freischaltung nur an Konten, die darüber entscheiden dürfen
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
    FOR s IN SELECT sub FROM user_profiles WHERE sub <> NEW.sub AND uhd_may(sub, roles, 'approvers') LOOP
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
