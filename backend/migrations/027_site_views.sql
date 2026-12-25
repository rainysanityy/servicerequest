-- Einsicht je Person: Konten einer Dienststelle, die alle anderen einsieht (sites.sees_all), lassen sich auf einzelne
-- Dienststellen beschränken. Ohne Eintrag bleibt alles wie bisher.
--  * user_view_limits: Das Konto ist beschränkt. Es sieht die eigenen Dienststellen und die in user_site_views.
--  * Neue Dienststellen und Tickets ohne Dienststelle sieht ein beschränktes Konto nicht.
SET search_path = portal;

CREATE TABLE user_view_limits (
  sub        TEXT PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE user_site_views (
  sub     TEXT NOT NULL REFERENCES user_view_limits(sub) ON DELETE CASCADE,
  site_id UUID NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
  PRIMARY KEY (sub, site_id)
);
CREATE INDEX user_site_views_site_idx ON user_site_views (site_id);

-- Zuordnungen mit wirksamer Einsicht: sees_all = alles, sonst site_id und also. Einzige Stelle, die beides verrechnet;
-- Zugriffsprüfungen fragen diese Sicht ab, nicht sites.sees_all.
CREATE VIEW staff_sites AS
  SELECT us.sub, us.site_id, s.name, s.sort_order, s.uhd_rights,
         s.sees_all AND l.sub IS NULL AS sees_all,
         CASE WHEN s.sees_all AND l.sub IS NOT NULL
              THEN ARRAY(SELECT v.site_id FROM user_site_views v WHERE v.sub = us.sub) ELSE '{}'::uuid[] END AS also
    FROM user_sites us JOIN sites s ON s.id = us.site_id LEFT JOIN user_view_limits l ON l.sub = us.sub;

REVOKE ALL ON user_view_limits, user_site_views, staff_sites FROM PUBLIC;
GRANT SELECT, INSERT, UPDATE, DELETE ON user_view_limits, user_site_views TO portal_app;
GRANT SELECT ON staff_sites TO portal_app;

-- Wie in 024, mit der Einsicht je Person. Gegenstück: siteAccess.ts (seesSite)
CREATE OR REPLACE FUNCTION support_sees_site(p_sub TEXT, p_roles TEXT[], p_site UUID) RETURNS boolean
LANGUAGE sql STABLE SET search_path = portal AS $$
  SELECT 'admin' = ANY(p_roles)
      OR (p_roles && ARRAY['first-level', 'site-admin']
          AND EXISTS (SELECT 1 FROM staff_sites s
                       WHERE s.sub = p_sub AND (s.sees_all OR s.site_id = p_site OR p_site = ANY(s.also))))
$$;

CREATE OR REPLACE FUNCTION uhd_may_for(p_sub TEXT, p_roles TEXT[], p_area TEXT, p_home UUID) RETURNS boolean
LANGUAGE sql STABLE SET search_path = portal AS $$
  SELECT 'admin' = ANY(p_roles)
      OR (p_roles && ARRAY['first-level', 'site-admin']
          AND EXISTS (SELECT 1 FROM staff_sites s
                       WHERE s.sub = p_sub AND (s.sees_all OR s.site_id = p_home OR p_home = ANY(s.also))
                         AND ('site-admin' = ANY(p_roles) OR s.uhd_rights ->> p_area = 'write')))
$$;
