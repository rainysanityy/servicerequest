-- =============================================================================
-- 024_site_settings.sql – alles je Dienststelle (in der Datenbank: sites)
--  * Servicezeiten, Feiertagsregel, Schließtage, Hinweis, Telefonnummer und SLA-Fristen hat jede Dienststelle für sich.
--    Vorhandene übernehmen die bisherigen gemeinsamen Werte. Neue: createSite() in backend/src/sites.ts.
--  * Hinweisbanner: zusätzlich zum gemeinsamen (portal_settings 'announcement') eines je Dienststelle.
--  * Standardlösungen, Antwortvorlagen und Links: site_id NULL = für alle Dienststellen, sonst nur für diese.
-- Mit der Dienststelle verschwinden ihre Einträge (ON DELETE CASCADE); ein SET NULL würde sie für alle sichtbar machen.
-- =============================================================================
SET search_path = portal;

ALTER TABLE sites
  -- leer = Nummer aus der Konfiguration (PORTAL_SUPPORT_PHONE)
  ADD COLUMN phone          TEXT NOT NULL DEFAULT '' CHECK (char_length(phone) <= 60),
  ADD COLUMN hours_note     TEXT NOT NULL DEFAULT '' CHECK (char_length(hours_note) <= 300),
  ADD COLUMN holidays       BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN announcement   JSONB;
UPDATE sites SET
  hours_note = coalesce((SELECT left(value, 300) FROM portal_settings WHERE key = 'service_hours.note'), ''),
  holidays   = coalesce((SELECT value <> 'off' FROM portal_settings WHERE key = 'service_hours.holidays'), TRUE);
DELETE FROM portal_settings WHERE key IN ('service_hours.note', 'service_hours.holidays');

-- ---------------------------------------------------------------- Servicezeiten
ALTER TABLE service_hour_ranges ADD COLUMN site_id UUID REFERENCES sites(id) ON DELETE CASCADE;
ALTER TABLE service_hour_ranges DROP CONSTRAINT service_hour_ranges_pkey;
INSERT INTO service_hour_ranges (site_id, weekday, open_time, close_time)
  SELECT s.id, r.weekday, r.open_time, r.close_time FROM service_hour_ranges r CROSS JOIN sites s;
DELETE FROM service_hour_ranges WHERE site_id IS NULL;
ALTER TABLE service_hour_ranges ADD PRIMARY KEY (site_id, weekday, open_time);

ALTER TABLE service_closures ADD COLUMN site_id UUID REFERENCES sites(id) ON DELETE CASCADE;
ALTER TABLE service_closures DROP CONSTRAINT service_closures_pkey;
INSERT INTO service_closures (site_id, day, label, created_at)
  SELECT s.id, c.day, c.label, c.created_at FROM service_closures c CROSS JOIN sites s;
DELETE FROM service_closures WHERE site_id IS NULL;
ALTER TABLE service_closures ADD PRIMARY KEY (site_id, day);

-- ---------------------------------------------------------------- SLA-Fristen
ALTER TABLE sla_policies ADD COLUMN site_id UUID REFERENCES sites(id) ON DELETE CASCADE;
ALTER TABLE sla_policies DROP CONSTRAINT sla_policies_priority_key;
INSERT INTO sla_policies (site_id, priority, name, response_minutes, resolution_minutes, business_hours_only, updated_at)
  SELECT s.id, p.priority, p.name, p.response_minutes, p.resolution_minutes, p.business_hours_only, p.updated_at
    FROM sla_policies p CROSS JOIN sites s;
DELETE FROM sla_policies WHERE site_id IS NULL;
ALTER TABLE sla_policies ALTER COLUMN site_id SET NOT NULL;
ALTER TABLE sla_policies ADD CONSTRAINT sla_policies_site_priority_uq UNIQUE (site_id, priority);

-- ---------------------------------------------------------------- Inhalte
ALTER TABLE standard_solutions ADD COLUMN site_id UUID REFERENCES sites(id) ON DELETE CASCADE;
ALTER TABLE reply_templates    ADD COLUMN site_id UUID REFERENCES sites(id) ON DELETE CASCADE;
ALTER TABLE links              ADD COLUMN site_id UUID REFERENCES sites(id) ON DELETE CASCADE;
CREATE INDEX standard_solutions_site_idx ON standard_solutions (site_id);
CREATE INDEX reply_templates_site_idx ON reply_templates (site_id);
CREATE INDEX links_site_idx ON links (site_id);

-- ---------------------------------------------------------------- Dienststelle je Person
-- Wählt die Person beim ersten Anmelden selbst und kann ihn ändern. NULL = noch nicht gewählt; solche Konten betreut
-- nur, wer alle Dienststellen sieht.
ALTER TABLE user_profiles ADD COLUMN home_site_id UUID REFERENCES sites(id) ON DELETE SET NULL;
CREATE INDEX user_profiles_home_site_idx ON user_profiles (home_site_id);

-- Beim Pseudonymisieren (apply_retention) auch die Dienststelle entfernen
CREATE FUNCTION forget_home_site() RETURNS trigger LANGUAGE plpgsql SET search_path = portal AS $$
BEGIN
  NEW.home_site_id := NULL;
  RETURN NEW;
END $$;
CREATE TRIGGER user_profiles_forget_site BEFORE UPDATE OF username ON user_profiles
  FOR EACH ROW WHEN (NEW.username LIKE 'anon-%') EXECUTE FUNCTION forget_home_site();

-- ---------------------------------------------------------------- Wer sieht welche Dienststelle
-- sees_all: Wer als UHD oder Administration hierher gehört, sieht auch alle anderen Dienststellen. Die übrigen sehen nur
-- sich selbst. Startwert: die erste Dienststelle (Hauptstandort); neue sind immer abgeschottet.
ALTER TABLE sites ADD COLUMN sees_all BOOLEAN NOT NULL DEFAULT FALSE;
UPDATE sites SET sees_all = TRUE WHERE id = (SELECT id FROM sites ORDER BY sort_order, lower(name) LIMIT 1);

-- Admins gehören jetzt auch zu Dienststellen. Vorhandene kommen zur ersten, damit sich niemand aussperrt.
-- user_profiles.roles enthält ab jetzt die wirksamen Rollen (backend/src/auth.ts): 'admin' = ganzes Portal,
-- 'site-admin' = nur die eigenen Dienststellen.
INSERT INTO user_sites (sub, site_id)
  SELECT p.sub, s.id FROM user_profiles p JOIN sites s ON s.sees_all WHERE 'admin' = ANY(p.roles)
  ON CONFLICT DO NOTHING;

-- Darf dieses Konto Tickets dieser Dienststelle bearbeiten? Tickets ohne Dienststelle (aus der Zeit vor der Trennung) können
-- von überall stammen und bleiben deshalb denen vorbehalten, die alles sehen. Gegenstück: siteAccess.ts (seesSite)
CREATE OR REPLACE FUNCTION support_sees_site(p_sub TEXT, p_roles TEXT[], p_site UUID) RETURNS boolean
LANGUAGE sql STABLE SET search_path = portal AS $$
  SELECT 'admin' = ANY(p_roles)
      OR (p_roles && ARRAY['first-level', 'site-admin']
          AND EXISTS (SELECT 1 FROM user_sites us JOIN sites s ON s.id = us.site_id
                       WHERE us.sub = p_sub AND (s.sees_all OR s.id = p_site)))
$$;

-- Wen betrifft ein Ereignis an dieser Dienststelle? Die zugeordneten Konten. Gibt es dort niemanden (oder hat das Ticket
-- keine Dienststelle), alle, die es sehen dürfen.
CREATE FUNCTION site_support(p_site UUID) RETURNS TABLE (sub TEXT)
LANGUAGE sql STABLE SET search_path = portal AS $$
  WITH staff AS (
    SELECT p.sub, EXISTS (SELECT 1 FROM user_sites us WHERE us.sub = p.sub AND us.site_id = p_site) AS own
      FROM user_profiles p WHERE support_sees_site(p.sub, p.roles, p_site))
  SELECT staff.sub FROM staff WHERE staff.own OR NOT EXISTS (SELECT 1 FROM staff x WHERE x.own)
$$;

-- Darf dieses Konto den Bereich für Personen dieser Dienststelle bearbeiten?
CREATE FUNCTION uhd_may_for(p_sub TEXT, p_roles TEXT[], p_area TEXT, p_home UUID) RETURNS boolean
LANGUAGE sql STABLE SET search_path = portal AS $$
  SELECT 'admin' = ANY(p_roles)
      OR (p_roles && ARRAY['first-level', 'site-admin']
          AND EXISTS (SELECT 1 FROM user_sites us JOIN sites s ON s.id = us.site_id
                       WHERE us.sub = p_sub AND (s.sees_all OR s.id = p_home)
                         AND ('site-admin' = ANY(p_roles) OR s.uhd_rights ->> p_area = 'write')))
$$;

-- Wie in 023, aber: Meldungen gehen an die Zuständigen der Dienststelle (site_support), nicht an alle, die mitlesen dürfen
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
    -- dringende neue Tickets erfährt der UHD der Dienststelle sofort (übrige stehen in der Warteschlange)
    IF t.priority IN ('critical', 'high') THEN
      FOR b IN SELECT sub FROM site_support(t.site_id) LOOP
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
    -- Weitergabe an eine andere Dienststelle: deren UHD und die anfragende Person erfahren es
    FOR b IN SELECT sub FROM site_support(t.site_id) WHERE sub <> t.requester_sub LOOP
      PERFORM notify_user(b.sub, t.id, 'site', NEW.actor_sub, 'An die Dienststelle ' || NEW.to_value || ' weitergegeben von ' || actor_name);
    END LOOP;
    PERFORM notify_user(t.requester_sub, t.id, 'site', NEW.actor_sub, 'Ihre Anfrage bearbeitet jetzt die Dienststelle ' || NEW.to_value);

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

-- Wie in 023, aber: Anträge auf Freischaltung nur an die Zuständigen für die Dienststelle der Person
CREATE OR REPLACE FUNCTION approver_verification_notify() RETURNS trigger
LANGUAGE plpgsql SET search_path = portal AS $$
DECLARE
  who   TEXT;
  home  UUID;
  actor TEXT;
  s     RECORD;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.state = OLD.state AND NEW.department = OLD.department THEN RETURN NEW; END IF;
  SELECT display_name, home_site_id INTO who, home FROM user_profiles WHERE sub = NEW.sub;
  SELECT display_name INTO actor FROM user_profiles WHERE sub = NEW.decided_by_sub;
  CASE NEW.state
  WHEN 'requested' THEN
    FOR s IN SELECT sub FROM user_profiles WHERE sub <> NEW.sub AND uhd_may_for(sub, roles, 'approvers', home) LOOP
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
DROP FUNCTION uhd_may(TEXT, TEXT[], TEXT);
