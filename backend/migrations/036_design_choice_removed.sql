-- =============================================================================
-- 036_design_choice_removed.sql – Das zweite Design und seine Freigabe je Rolle (035) sind wieder entfallen.
-- Die Einstellungen dazu liest nichts mehr. 035 bleibt als Datei bestehen, weil angewandte Migrationen unveränderlich sind.
-- =============================================================================
SET search_path = portal;

DELETE FROM portal_settings WHERE key = 'module.design' OR key LIKE 'module.design.role.%';
