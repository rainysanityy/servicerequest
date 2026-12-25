-- Nur eine Dienststelle, der Hauptstandort, sieht andere ein (sites.sees_all). Der Schalter dafür entfällt.
SET search_path = portal;

-- War er bei weiteren eingeschaltet: behalten wird die, über die jemand das ganze Portal verwaltet, sonst die erste
UPDATE sites SET sees_all = FALSE
 WHERE sees_all AND id <> (
   SELECT s.id FROM sites s WHERE s.sees_all
    ORDER BY EXISTS (SELECT 1 FROM staff_sites x JOIN user_profiles p ON p.sub = x.sub
                      WHERE x.site_id = s.id AND x.sees_all AND 'admin' = ANY(p.roles)) DESC, s.sort_order, lower(s.name) LIMIT 1);
CREATE UNIQUE INDEX sites_one_main_idx ON sites (sees_all) WHERE sees_all;

-- Wirksame Rolle und Zuweisungen der Konten nachziehen, die dadurch nicht mehr alles sehen (wie syncAccess in sites.ts)
UPDATE user_profiles p SET roles = ARRAY['site-admin', 'first-level', 'user']
 WHERE 'admin' = ANY(p.roles) AND EXISTS (SELECT 1 FROM user_sites us WHERE us.sub = p.sub)
   AND NOT EXISTS (SELECT 1 FROM staff_sites x WHERE x.sub = p.sub AND x.sees_all);
UPDATE tickets t SET assignee_sub = NULL, version = t.version + 1, updated_at = now()
  FROM user_profiles p, ticket_statuses s
 WHERE p.sub = t.assignee_sub AND s.code = t.status AND NOT s.is_final
   AND p.roles && ARRAY['first-level', 'site-admin'] AND EXISTS (SELECT 1 FROM user_sites us WHERE us.sub = p.sub)
   AND NOT support_sees_site(p.sub, p.roles, t.site_id);
