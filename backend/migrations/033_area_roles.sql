-- =============================================================================
-- 033_area_roles.sql – Bereiche je Rolle ein- und ausschalten (Admin → Bereiche je Rolle).
--  * portal_settings 'module.<bereich>' = on | off gilt für alle; neu auch für links, stats, assistant und feedback.
--  * 'module.<bereich>.role.<rolle>' = on | off gilt für Mitarbeitende, UHD und Administration einzeln (backend/src/modules.ts).
--  * 'links.access.first-level' = read | write legt nur noch fest, ob der UHD die Links bearbeitet. Wer die Seite sieht,
--    steht jetzt bei den Bereichen; ein bisheriges „Aus“ wird dorthin übernommen.
--  * 'module.<buchung>.sidebar': Die Buchungen stehen ab jetzt nur im Katalog, außer der Menüpunkt wurde ausdrücklich eingeblendet.
--  * Verwalterrollen (Fahrzeugverwalter, Raumverwalter, Terminverwalter) stehen alle in module_managers und lassen sich mit
--    'module.<buchung>.role.manager' ein- und ausschalten. Wer schon einen Raum verwaltet, bekommt die Rolle Raumverwalter.
-- Sonst ändert die Migration an der Sichtbarkeit nichts.
-- =============================================================================
SET search_path = portal;

INSERT INTO portal_settings (key, value)
  SELECT 'module.' || a, 'on' FROM unnest(ARRAY['links', 'stats', 'assistant', 'feedback']) AS a
  ON CONFLICT (key) DO NOTHING;

INSERT INTO portal_settings (key, value)
  SELECT 'module.' || a || '.role.' || r, 'on'
    FROM unnest(ARRAY['fleet', 'rooms', 'appointments', 'links', 'stats', 'assistant', 'feedback']) AS a,
         unnest(ARRAY['user', 'first-level', 'admin']) AS r
  ON CONFLICT (key) DO NOTHING;

INSERT INTO portal_settings (key, value)
  SELECT 'module.' || a || '.sidebar', 'off' FROM unnest(ARRAY['fleet', 'rooms', 'appointments']) AS a
  ON CONFLICT (key) DO NOTHING;

UPDATE portal_settings t SET value = 'off', updated_at = now()
  FROM portal_settings s
 WHERE s.key IN ('links.access.user', 'links.access.first-level') AND s.value NOT IN ('read', 'write')
   AND t.key = 'module.links.role.' || substr(s.key, length('links.access.') + 1);

DELETE FROM portal_settings WHERE key = 'links.access.user';
INSERT INTO portal_settings (key, value) VALUES ('links.access.first-level', 'write') ON CONFLICT (key) DO NOTHING;
UPDATE portal_settings SET value = 'read', updated_at = now() WHERE key = 'links.access.first-level' AND value NOT IN ('read', 'write');

ALTER TABLE module_managers DROP CONSTRAINT module_managers_module_check;
ALTER TABLE module_managers ADD CONSTRAINT module_managers_module_check CHECK (module IN ('fleet', 'rooms', 'appointments'));

INSERT INTO module_managers (module, sub, name, username, created_at)
  SELECT DISTINCT ON (sub) 'rooms', sub, name, username, created_at FROM room_managers ORDER BY sub, created_at;

INSERT INTO portal_settings (key, value)
  SELECT 'module.' || a || '.role.manager', 'on' FROM unnest(ARRAY['fleet', 'rooms', 'appointments']) AS a
  ON CONFLICT (key) DO NOTHING;
