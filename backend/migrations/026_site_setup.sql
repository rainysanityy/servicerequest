-- =============================================================================
-- 026_site_setup.sql – Einrichtung je Dienststelle (Administration → Dienststellen)
--  Servicezeiten und SLA-Fristen einer Dienststelle beginnen mit den Werten der ersten. hours_checked/sla_checked
--  halten fest, ob sie jemand für diese Dienststelle gespeichert oder bestätigt hat; bis dahin erinnert die Übersicht daran.
-- =============================================================================
SET search_path = portal;

ALTER TABLE sites
  ADD COLUMN hours_checked BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN sla_checked   BOOLEAN NOT NULL DEFAULT FALSE;

-- Die erste Dienststelle hatte die bisherigen gemeinsamen Werte, die übrigen haben nur Kopien davon (Migration 024)
UPDATE sites SET hours_checked = TRUE, sla_checked = TRUE
 WHERE id = (SELECT id FROM sites ORDER BY sort_order, lower(name) LIMIT 1);
