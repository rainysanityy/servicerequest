-- =============================================================================
-- 015: Anonymisierte Kennzahlen-Sichten für Grafana
-- Grafana liest mit der eigenen Rolle portal_grafana NUR diese Sichten (keine Tabellen).
-- Sichten laufen mit den Rechten ihres Eigentümers (portal_migrator), daher braucht
-- portal_grafana keinerlei Rechte an den Basistabellen.
-- Bewusst nicht enthalten (wie beim XML-Export): Ticketnummer, IDs, Personen (anfragend,
-- bearbeitend, freigebend), E-Mail-Adressen, Titel, Beschreibung, Formularangaben, Nachrichten,
-- Freitext der Zufriedenheitsabfrage. Zeitpunkte auf volle Stunden gerundet.
-- Die Rolle selbst legt db/init/01-roles.sh (Neuinstallation) bzw. scripts/grafana-db-role.sh an.
-- =============================================================================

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
       count(x.*) FILTER (WHERE x.created_at < d.day + interval '1 day'
                          AND (x.done_at IS NULL OR x.done_at >= d.day + interval '1 day')) ::int AS open_tickets
  FROM generate_series(date_trunc('day', now() AT TIME ZONE 'Europe/Berlin') - interval '400 days',
                       date_trunc('day', now() AT TIME ZONE 'Europe/Berlin'), interval '1 day') AS g(local_day)
  CROSS JOIN LATERAL (SELECT g.local_day AT TIME ZONE 'Europe/Berlin' AS day) d
  LEFT JOIN stats_tickets x ON NOT x.merged
 GROUP BY d.day;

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
  END IF;
END $$;
