-- =============================================================================
-- 007_personnel_no.sql
--  Personalnummer einheitlich: 8 Ziffern, beginnt mit 1, 6 oder 9.
--  Alle Formularfelder "personnelNo" erhalten Muster, Länge und Hinweis.
--  Ohne eigenen Hilfetext (= Personalnummer der antragstellenden Person) zusätzlich
--  Vorbelegung aus dem Anmeldenamen (prefill personnelNo, änderbar).
-- =============================================================================
SET search_path = portal;

UPDATE catalog_items c
   SET form_schema = jsonb_set(c.form_schema, '{fields}', (
         SELECT jsonb_agg(
                  CASE WHEN f->>'name' = 'personnelNo' THEN
                    f || jsonb_build_object('pattern', '^[169][0-9]{7}$', 'maxLength', 8)
                      || CASE WHEN f ? 'help'
                              THEN jsonb_build_object('help', (f->>'help') || ' (8 Ziffern, beginnt mit 1, 6 oder 9)')
                              ELSE jsonb_build_object('help', '8 Ziffern, beginnt mit 1, 6 oder 9', 'prefill', 'personnelNo') END
                  ELSE f END
                  ORDER BY t.ord)
           FROM jsonb_array_elements(c.form_schema->'fields') WITH ORDINALITY AS t(f, ord))),
       updated_at = now()
 WHERE c.form_schema->'fields' @> '[{"name": "personnelNo"}]';
