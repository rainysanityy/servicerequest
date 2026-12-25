-- =============================================================================
-- 029_sites_paused.sql – Dienststellen (023 bis 028) zurückgestellt: Das Portal arbeitet wieder mit einem gemeinsamen Bestand.
--  * Gemeinsame Einstellungen kommen vom Hauptstandort (sees_all): Servicezeiten, Schließtage, SLA-Fristen, Hinweis, Banner,
--    Recht des UHD auf die Seite „Links“. Die Zeilen der übrigen Dienststellen liegen in sites_paused_rows.
--  * Unbenutzt liegen bleiben sites, user_sites, user_view_limits, user_site_views und die Spalten site_id/home_site_id.
--  * Benachrichtigungen (018) und Sichten für Grafana (015) wieder wie vorher.
--  * admins_on_hold: Admins, die nur ihre eigene Dienststelle verwalten durften, bekommen dadurch nicht das ganze Portal.
--    Sie arbeiten als UHD, bis jemand ihre Rolle unter „Benutzer & Rollen“ neu vergibt (backend/src/adminHold.ts).
-- Wieder einbauen: den Commit zurücknehmen, der diese Datei einführt (die Datei selbst behalten), und in einer neuen Migration
-- die drei Tabellen unten wieder je Dienststelle führen (wie 024, dazu sites_paused_rows), die Funktionen und Trigger aus 024
-- und die Sichten aus 025 neu anlegen und admins_on_hold entfernen.
-- =============================================================================
SET search_path = portal;

-- Hilfstabelle, unten wieder gelöscht (temporäre Tabellen darf portal_migrator nicht anlegen)
CREATE TABLE main_site AS
  SELECT * FROM sites ORDER BY sees_all DESC, sort_order, lower(name) LIMIT 1;

-- ---------------------------------------------------------------- Rollen
CREATE TABLE admins_on_hold (
  sub        TEXT PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
REVOKE ALL ON admins_on_hold FROM PUBLIC;
GRANT SELECT, INSERT, DELETE ON admins_on_hold TO portal_app;

-- 'site-admin': Administration nur der eigenen Dienststellen. Ohne jede Dienststelle galt ein Admin als UHD; ob ein solches
-- Konto in Keycloak Admin ist, weiß die Datenbank nicht, für ein UHD-Konto ist der Eintrag ohne Wirkung.
INSERT INTO admins_on_hold (sub)
  SELECT p.sub FROM user_profiles p
   WHERE 'site-admin' = ANY(p.roles)
      OR ('first-level' = ANY(p.roles) AND NOT 'admin' = ANY(p.roles) AND NOT EXISTS (SELECT 1 FROM user_sites us WHERE us.sub = p.sub));
UPDATE user_profiles SET roles = ARRAY['first-level', 'user'] WHERE 'site-admin' = ANY(roles);

-- Nie benutzt (Update in einem Zug): die in 023/024 automatisch angelegten Zuordnungen nicht aufheben
DELETE FROM user_sites
 WHERE NOT EXISTS (SELECT 1 FROM tickets WHERE site_id IS NOT NULL)
   AND NOT EXISTS (SELECT 1 FROM user_profiles WHERE home_site_id IS NOT NULL)
   AND NOT EXISTS (SELECT 1 FROM audit_log WHERE action LIKE 'admin.site.%' OR action IN ('admin.user.sites', 'admin.user.views', 'user.site'));

-- ---------------------------------------------------------------- Einstellungen
CREATE TABLE sites_paused_rows (
  source TEXT  NOT NULL,
  data   JSONB NOT NULL
);
REVOKE ALL ON sites_paused_rows FROM PUBLIC;
INSERT INTO sites_paused_rows (source, data)
  SELECT 'service_hour_ranges', to_jsonb(r) FROM service_hour_ranges r WHERE site_id NOT IN (SELECT id FROM main_site)
  UNION ALL SELECT 'service_closures', to_jsonb(c) FROM service_closures c WHERE site_id NOT IN (SELECT id FROM main_site)
  UNION ALL SELECT 'sla_policies', to_jsonb(p) FROM sla_policies p WHERE site_id NOT IN (SELECT id FROM main_site);

DELETE FROM service_hour_ranges WHERE site_id NOT IN (SELECT id FROM main_site);
ALTER TABLE service_hour_ranges DROP CONSTRAINT service_hour_ranges_pkey, DROP COLUMN site_id;
ALTER TABLE service_hour_ranges ADD PRIMARY KEY (weekday, open_time);

DELETE FROM service_closures WHERE site_id NOT IN (SELECT id FROM main_site);
ALTER TABLE service_closures DROP CONSTRAINT service_closures_pkey, DROP COLUMN site_id;
ALTER TABLE service_closures ADD PRIMARY KEY (day);

DELETE FROM sla_policies WHERE site_id NOT IN (SELECT id FROM main_site);
ALTER TABLE sla_policies DROP CONSTRAINT sla_policies_site_priority_uq, DROP COLUMN site_id;
ALTER TABLE sla_policies ADD CONSTRAINT sla_policies_priority_key UNIQUE (priority);

INSERT INTO portal_settings (key, value)
  SELECT 'service_hours.note', hours_note FROM main_site
  UNION ALL SELECT 'service_hours.holidays', CASE WHEN holidays THEN 'on' ELSE 'off' END FROM main_site
  UNION ALL SELECT 'links.access.first-level', uhd_rights ->> 'links' FROM main_site WHERE uhd_rights ->> 'links' IN ('none', 'read', 'write')
  ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now();
-- Banner: das gemeinsame geht vor, sonst das des Hauptstandorts
INSERT INTO portal_settings (key, value)
  SELECT 'announcement', (announcement - 'updatedAt')::text FROM main_site WHERE coalesce(announcement ->> 'text', '') <> '' AND char_length((announcement - 'updatedAt')::text) <= 500
  ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()
    WHERE coalesce(portal_settings.value::jsonb ->> 'text', '') = '';

DROP TABLE main_site;

-- ---------------------------------------------------------------- Benachrichtigungen wie in 018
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

-- ---------------------------------------------------------------- Sichten für Grafana wie in 015
DROP VIEW stats_backlog_daily, stats_feedback, stats_tickets, site_stats_names;

CREATE VIEW stats_tickets AS
SELECT date_trunc('hour', t.created_at)                                   AS created_at,
       date_trunc('hour', coalesce(t.resolved_at, t.closed_at,
                 CASE WHEN s.is_final THEN t.updated_at END))             AS done_at,
       t.category_id                                                      AS category_id,
       c.name                                                             AS category,
       ci.name                                                            AS catalog_item,
       t.priority                                                         AS priority,
       t.status                                                           AS status,
       s.label                                                            AS status_label,
       s.is_final                                                         AS is_final,
       round(extract(epoch FROM t.first_response_at - t.created_at) / 60)::int AS first_response_min,
       round(extract(epoch FROM t.resolved_at - t.created_at) / 60)::int       AS resolution_min,
       CASE WHEN t.response_due_at IS NULL THEN NULL
            WHEN t.first_response_at IS NULL THEN (CASE WHEN now() > t.response_due_at THEN FALSE END)
            ELSE t.first_response_at <= t.response_due_at END             AS response_sla_met,
       CASE WHEN t.due_at IS NULL THEN NULL
            WHEN t.resolved_at IS NULL THEN (CASE WHEN now() > t.due_at THEN FALSE END)
            ELSE t.resolved_at <= t.due_at END                            AS resolution_sla_met,
       a.state                                                            AS approval,
       round((extract(epoch FROM a.decided_at - a.created_at) / 3600)::numeric, 1) AS approval_wait_h,
       t.beneficiary_mode                                                 AS group_mode,
       (SELECT count(*)::int FROM ticket_beneficiaries b WHERE b.ticket_id = t.id) AS group_size,
       (SELECT count(*)::int FROM ticket_events e WHERE e.ticket_id = t.id AND e.event_type = 'status'
           AND e.from_value = 'resolved' AND e.to_value NOT IN (SELECT code FROM ticket_statuses WHERE is_final)) AS reopened,
       (SELECT count(*)::int FROM ticket_comments m WHERE m.ticket_id = t.id AND NOT m.internal) AS public_messages,
       t.merged_into IS NOT NULL                                          AS merged,
       f.rating                                                           AS rating,
       extract(isodow FROM t.created_at AT TIME ZONE 'Europe/Berlin')::int AS weekday,
       extract(hour FROM t.created_at AT TIME ZONE 'Europe/Berlin')::int   AS hour
  FROM tickets t
  JOIN categories c        ON c.id = t.category_id
  JOIN ticket_statuses s   ON s.code = t.status
  LEFT JOIN catalog_items ci     ON ci.id = t.catalog_item_id
  LEFT JOIN ticket_approvals a   ON a.ticket_id = t.id
  LEFT JOIN ticket_feedback f    ON f.ticket_id = t.id;

-- Offene Tickets je Tag (Stand Tagesende, Ortszeit), letzte 400 Tage
CREATE VIEW stats_backlog_daily AS
SELECT d.day                                                              AS day,
       count(x.*) FILTER (WHERE x.created_at < d.next_day
                          AND (x.done_at IS NULL OR x.done_at >= d.next_day)) ::int AS open_tickets
  FROM generate_series(date_trunc('day', now() AT TIME ZONE 'Europe/Berlin') - interval '400 days',
                       date_trunc('day', now() AT TIME ZONE 'Europe/Berlin'), interval '1 day') AS g(local_day)
  CROSS JOIN LATERAL (SELECT g.local_day AT TIME ZONE 'Europe/Berlin' AS day,
                             (g.local_day + interval '1 day') AT TIME ZONE 'Europe/Berlin' AS next_day) d
  LEFT JOIN stats_tickets x ON NOT x.merged
 GROUP BY d.day, d.next_day;

-- Zufriedenheit: nur Sterne, ohne Freitext
CREATE VIEW stats_feedback AS
SELECT date_trunc('hour', f.created_at) AS rated_at,
       f.rating                          AS rating,
       c.name                            AS category,
       t.priority                        AS priority
  FROM ticket_feedback f
  JOIN tickets t    ON t.id = f.ticket_id
  JOIN categories c ON c.id = t.category_id;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'portal_grafana') THEN
    GRANT SELECT ON stats_tickets, stats_backlog_daily, stats_feedback TO portal_grafana;
    REVOKE EXECUTE ON FUNCTION stats_protected_sites(TIMESTAMPTZ) FROM portal_grafana;
  END IF;
END $$;
