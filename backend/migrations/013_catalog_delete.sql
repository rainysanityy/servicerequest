-- =============================================================================
-- 013_catalog_delete.sql – Kategorien und Katalogeinträge endgültig löschen (Administration)
-- Gelöscht wird nur, was von keinem (nicht anonymisierten) Ticket mehr verwendet wird; die Prüfung
-- macht das Backend (routes/admin.ts), die Fremdschlüssel sichern zusätzlich ab.
-- =============================================================================
SET search_path = portal;

GRANT DELETE ON categories, catalog_items TO portal_app;
