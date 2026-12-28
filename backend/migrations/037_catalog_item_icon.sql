-- =============================================================================
-- 037_catalog_item_icon.sql – Eigenes Symbol je Katalogeintrag (Admin → Katalog & Formulare).
--  * catalog_items.icon = Symbolname aus dem Symbolsatz des Portals; leer = Symbol der Kategorie.
--  * Die ausgelieferten Einträge, die sich bisher ein Symbol teilten, bekommen ein eigenes. Umbenannte Einträge behalten das der Kategorie.
-- =============================================================================
SET search_path = portal;

ALTER TABLE catalog_items ADD COLUMN icon TEXT NOT NULL DEFAULT '' CHECK (icon ~ '^([a-z][a-z0-9_]{1,39})?$');

UPDATE catalog_items ci SET icon = v.icon
  FROM (VALUES ('hardware', 'Neuinstallation Notebook', 'refresh'),
               ('workplace', 'Umzug (Bürowechsel)', 'truck'),
               ('workplace', 'LAN-Port beantragen', 'plug_connected'),
               ('access', 'VPN-Zugang', 'vpn')) AS v(category_id, name, icon)
 WHERE ci.category_id = v.category_id AND ci.name = v.name;

-- Das bisherige Symbol (Schild mit Haken) steht im Katalog schon für „Freigabe nötig“
UPDATE categories SET icon = 'certificate', updated_at = now() WHERE id = 'certificates' AND icon = 'verified';
