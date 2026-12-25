-- =============================================================================
-- 022_links.sql – Links für Mitarbeitende (Navigation → Links), Aufbau wie die Abteilungs-Links der Admin-Werkbank.
-- Kategorien mit höchstens einer Ebene Unterkategorien (das prüft die API). Wer lesen bzw. bearbeiten darf,
-- steht in portal_settings 'links.access.<rolle>' (none | read | write); Administration darf immer alles.
-- Wer etwas geändert hat, steht nur im Audit-Log (keine Namen in diesen Tabellen).
-- =============================================================================
SET search_path = portal;

CREATE TABLE link_categories (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  parent_id   UUID REFERENCES link_categories(id) ON DELETE CASCADE,
  name        TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 60),
  -- '' = automatisch (aus dem Namen bzw. von der übergeordneten Kategorie), Farbton des Designs oder #rrggbb
  color       TEXT NOT NULL DEFAULT '' CHECK (color ~ '^(|primary|secondary|tertiary|success|warning|error|#[0-9a-f]{6})$'),
  sort_order  INTEGER NOT NULL DEFAULT 0,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (parent_id IS NULL OR parent_id <> id)
);
CREATE UNIQUE INDEX link_categories_name_uq ON link_categories (coalesce(parent_id::text, ''), lower(name));

CREATE TABLE links (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  category_id UUID REFERENCES link_categories(id) ON DELETE SET NULL,
  title       TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 80),
  url         TEXT NOT NULL CHECK (char_length(url) <= 1000 AND url ~* '^https?://'),
  note        TEXT NOT NULL DEFAULT '' CHECK (char_length(note) <= 200),
  -- Name aus dem Symbolsatz der Oberfläche, leer = Anfangsbuchstabe
  icon        TEXT NOT NULL DEFAULT '' CHECK (icon ~ '^[a-z0-9_]{0,40}$'),
  sort_order  INTEGER NOT NULL DEFAULT 0,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX links_category_idx ON links (category_id, sort_order);

REVOKE ALL ON link_categories, links FROM PUBLIC;
GRANT SELECT, INSERT, UPDATE, DELETE ON link_categories, links TO portal_app;

INSERT INTO portal_settings (key, value) VALUES ('links.access.user', 'read'), ('links.access.first-level', 'write')
  ON CONFLICT (key) DO NOTHING;
