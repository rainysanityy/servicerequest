-- =============================================================================
-- 038: Warnung vor Fristablauf (Glocke)
--  * merkt sich je Ticket die Frist, vor der zuletzt gewarnt wurde. Ändert sich die Frist
--    (erste Antwort gegeben, neue Priorität), darf erneut gewarnt werden.
-- =============================================================================
ALTER TABLE tickets ADD COLUMN sla_warned_for TIMESTAMPTZ;
