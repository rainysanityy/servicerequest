-- =============================================================================
-- 035_design_choice.sql – Designwahl (Standard oder Apple) je Rolle ein- und ausschalten (Admin → Bereiche je Rolle).
--  * 'module.design' und 'module.design.role.<rolle>' = on | off wie bei den übrigen Bereichen (backend/src/modules.ts).
--  * Ohne Zutun dürfen alle wählen; wer nicht wechselt, behält das Design Standard.
-- =============================================================================
SET search_path = portal;

INSERT INTO portal_settings (key, value)
  VALUES ('module.design', 'on'), ('module.design.role.user', 'on'), ('module.design.role.first-level', 'on'), ('module.design.role.admin', 'on')
  ON CONFLICT (key) DO NOTHING;
