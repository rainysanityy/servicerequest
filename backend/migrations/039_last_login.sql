-- =============================================================================
-- 039: Inaktive Konten – Anmeldungen an allen Anwendungen zählen
--  * Portal, Admin-Werkbank und vCenter-Bastion können sich den Realm teilen. Der tägliche Job
--    merkt sich hier die letzte Anmeldung laut Keycloak (gleich an welcher Anwendung), weil
--    Keycloak seine Anmeldeereignisse nur eine begrenzte Zeit aufbewahrt.
-- =============================================================================
ALTER TABLE account_lifecycle ADD COLUMN last_login TIMESTAMPTZ;
