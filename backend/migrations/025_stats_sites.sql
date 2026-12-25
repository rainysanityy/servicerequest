-- =============================================================================
-- 025_stats_sites.sql – Statistik je Dienststelle (Tabelle sites)
--  * stats_protected_sites / stats_sites_visible: Datenschutz bei kleinen Dienststellen. Leistungswerte (gelöste
--    Tickets, Lösungszeit, SLA, Zufriedenheit) erscheinen nur, wenn im Zeitraum mindestens drei verschiedene Personen
--    Tickets gelöst haben. Damit sich eine kleine Dienststelle nicht als Differenz aus Gesamtzahl und den übrigen
--    errechnen lässt, werden so viele weitere mitgeschützt, bis die geschützten zusammen mindestens drei Personen haben.
--  * Sichten für Grafana mit Spalte site; geschützte Dienststellen erscheinen dort zusammengefasst.
-- Tickets ohne Dienststelle zählen als eigene Gruppe (UUID aus Nullen).
-- =============================================================================
SET search_path = portal;

CREATE FUNCTION stats_site_key(p_site UUID) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$
  SELECT coalesce(p_site, '00000000-0000-0000-0000-000000000000'::uuid)
$$;

-- SECURITY DEFINER: portal_grafana darf die Tabellen nicht lesen; zurück kommen nur IDs, keine Personen
CREATE FUNCTION stats_protected_sites(p_since TIMESTAMPTZ) RETURNS uuid[]
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = portal, pg_temp AS $$
DECLARE
  prot uuid[];
  add  uuid;
BEGIN
  SELECT coalesce(array_agg(k), '{}') INTO prot FROM (
    SELECT stats_site_key(site_id) AS k FROM tickets WHERE resolved_at >= p_since
     GROUP BY 1 HAVING count(DISTINCT assignee_sub) < 3) x;
  WHILE cardinality(prot) > 0
    AND (SELECT count(DISTINCT assignee_sub) FROM tickets WHERE resolved_at >= p_since AND stats_site_key(site_id) = ANY(prot)) < 3
  LOOP
    SELECT stats_site_key(site_id) INTO add FROM tickets
     WHERE resolved_at >= p_since AND NOT stats_site_key(site_id) = ANY(prot)
     GROUP BY 1 ORDER BY count(DISTINCT assignee_sub), 1 LIMIT 1;
    EXIT WHEN add IS NULL;
    prot := prot || add;
  END LOOP;
  RETURN prot;
END $$;

-- Dürfen Leistungswerte für genau diese Auswahl gezeigt werden? NULL = alle Dienststellen zusammen
CREATE FUNCTION stats_sites_visible(p_sites UUID[], p_since TIMESTAMPTZ) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = portal, pg_temp AS $$
DECLARE prot uuid[];
BEGIN
  IF p_sites IS NULL THEN RETURN TRUE; END IF;
  prot := stats_protected_sites(p_since);
  IF NOT prot && p_sites THEN RETURN TRUE; END IF;
  RETURN prot <@ p_sites
     AND (SELECT count(DISTINCT assignee_sub) FROM tickets WHERE resolved_at >= p_since AND stats_site_key(site_id) = ANY(prot)) >= 3;
END $$;

REVOKE ALL ON FUNCTION stats_protected_sites(TIMESTAMPTZ), stats_sites_visible(UUID[], TIMESTAMPTZ) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION stats_protected_sites(TIMESTAMPTZ), stats_sites_visible(UUID[], TIMESTAMPTZ) TO portal_app;

-- ---------------------------------------------------------------- Sichten für Grafana
DROP VIEW stats_backlog_daily, stats_feedback, stats_tickets;

-- Anzeigename je Dienststelle; Schutz nach den letzten 90 Tagen. Nur für die Sichten, nicht für Grafana selbst freigegeben.
CREATE VIEW site_stats_names AS
SELECT x.k AS key,
       CASE WHEN x.k = ANY(p.prot) THEN 'Kleine Dienststellen (zusammengefasst)' ELSE x.name END AS site
  FROM (SELECT id AS k, name FROM sites
        UNION ALL SELECT stats_site_key(NULL), 'Ohne Dienststelle') x
  CROSS JOIN (SELECT stats_protected_sites(now() - interval '90 days') AS prot OFFSET 0) p;

CREATE VIEW stats_tickets AS
SELECT date_trunc('hour', t.created_at)                                   AS created_at,
       date_trunc('hour', coalesce(t.resolved_at, t.closed_at,
                 CASE WHEN s.is_final THEN t.updated_at END))             AS done_at,
       n.site                                                             AS site,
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
  JOIN site_stats_names n  ON n.key = stats_site_key(t.site_id)
  JOIN categories c        ON c.id = t.category_id
  JOIN ticket_statuses s   ON s.code = t.status
  LEFT JOIN catalog_items ci     ON ci.id = t.catalog_item_id
  LEFT JOIN ticket_approvals a   ON a.ticket_id = t.id
  LEFT JOIN ticket_feedback f    ON f.ticket_id = t.id;

-- Offene Tickets je Tag und Dienststelle (Stand Tagesende, Ortszeit), letzte 400 Tage
CREATE VIEW stats_backlog_daily AS
SELECT d.day                                                              AS day,
       n.site                                                             AS site,
       count(x.*) FILTER (WHERE x.created_at < d.next_day
                          AND (x.done_at IS NULL OR x.done_at >= d.next_day)) ::int AS open_tickets
  FROM generate_series(date_trunc('day', now() AT TIME ZONE 'Europe/Berlin') - interval '400 days',
                       date_trunc('day', now() AT TIME ZONE 'Europe/Berlin'), interval '1 day') AS g(local_day)
  CROSS JOIN LATERAL (SELECT g.local_day AT TIME ZONE 'Europe/Berlin' AS day,
                             (g.local_day + interval '1 day') AT TIME ZONE 'Europe/Berlin' AS next_day) d
  CROSS JOIN (SELECT DISTINCT site FROM site_stats_names) n
  LEFT JOIN stats_tickets x ON NOT x.merged AND x.site = n.site
 GROUP BY d.day, d.next_day, n.site;

-- Zufriedenheit: nur Sterne, ohne Freitext
CREATE VIEW stats_feedback AS
SELECT date_trunc('hour', f.created_at) AS rated_at,
       n.site                            AS site,
       f.rating                          AS rating,
       c.name                            AS category,
       t.priority                        AS priority
  FROM ticket_feedback f
  JOIN tickets t    ON t.id = f.ticket_id
  JOIN site_stats_names n ON n.key = stats_site_key(t.site_id)
  JOIN categories c ON c.id = t.category_id;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'portal_grafana') THEN
    GRANT SELECT ON stats_tickets, stats_backlog_daily, stats_feedback TO portal_grafana;
    GRANT EXECUTE ON FUNCTION stats_protected_sites(TIMESTAMPTZ) TO portal_grafana;
  END IF;
END $$;
