-- =============================================================================
-- NUR TEST: Test-Tickets in allen Status (Aufruf über scripts/load-test-tickets.sh).
-- psql-Variablen: req (Benutzername anfragend), sup (Benutzername Support, leer = automatisch),
-- appr (E-Mail Freigabeperson, leer = E-Mail des Support-Kontos). Markierung: form_data._test
-- =============================================================================
\set ON_ERROR_STOP on
SET portal.no_notify = 'on';
\o /dev/null
SELECT set_config('srp.req', :'req', false), set_config('srp.sup', :'sup', false), set_config('srp.appr', :'appr', false);
\o
SET search_path = portal;
DO $t$
DECLARE
  req TEXT; req_name TEXT; sup TEXT; sup_email TEXT; appr TEXT; cat TEXT;
  s RECORD; c JSONB; t_id UUID; item UUID; created TIMESTAMPTZ; resp_h NUMERIC; res_h NUMERIC; n INT := 0;
BEGIN
  SELECT sub, display_name INTO req, req_name FROM user_profiles WHERE lower(username) = lower(current_setting('srp.req'));
  IF req IS NULL THEN RAISE EXCEPTION 'Konto „%“ unbekannt – die Person muss sich einmal im Portal angemeldet haben (Liste: --list).', current_setting('srp.req'); END IF;
  IF current_setting('srp.sup') <> '' THEN
    SELECT sub, email INTO sup, sup_email FROM user_profiles WHERE lower(username) = lower(current_setting('srp.sup'));
    IF sup IS NULL THEN RAISE EXCEPTION 'Support-Konto „%“ unbekannt.', current_setting('srp.sup'); END IF;
  ELSE
    SELECT sub, email INTO sup, sup_email FROM user_profiles
     WHERE roles && ARRAY['first-level','admin'] AND sub <> req AND sub NOT LIKE 'demo-%' ORDER BY ('first-level' = ANY(roles)) DESC, last_seen DESC NULLS LAST LIMIT 1;
    IF sup IS NULL THEN RAISE EXCEPTION 'Kein UHD-/Admin-Konto gefunden – bitte mit --support angeben.'; END IF;
  END IF;
  appr := lower(coalesce(nullif(current_setting('srp.appr'), ''), sup_email, 'vorgesetzte@example.local'));

  -- Szenarien: Kategorie, Titel, Status, Priorität, Alter (h), zugewiesen, Frist überschritten, Verlauf
  -- Verlauf je Eintrag: who = r (anfragend) / s (Support) / n (interne Notiz), h = vor wie vielen Stunden
  FOR s IN SELECT * FROM jsonb_to_recordset($j$[
    {"cat":"general","title":"Kein Zugriff auf Netzlaufwerk S:","status":"new","prio":"critical","age":0.4,"assigned":false},
    {"cat":"hardware","title":"Monitor flackert am Arbeitsplatz","status":"new","prio":"high","age":1.5,"assigned":false},
    {"cat":"software","title":"Lizenz für Visio benötigt","status":"new","prio":"medium","age":5,"assigned":false},
    {"cat":"general","title":"Outlook startet nicht mehr","status":"in_progress","prio":"critical","age":2,"assigned":true,
     "log":[{"who":"s","h":1.6,"text":"Wir schauen uns das gleich per Fernwartung an. Sind Sie am Platz?"},
            {"who":"r","h":1.4,"text":"Ja, bin da. Die Meldung lautet „Ordner kann nicht geöffnet werden“."},
            {"who":"n","h":1.2,"text":"OST-Datei vermutlich defekt – Profil neu anlegen, falls Reparatur nicht hilft."}]},
    {"cat":"hardware","title":"Headset und Dockingstation für Notebook","status":"in_progress","prio":"medium","age":30,"assigned":true,
     "log":[{"who":"s","h":28,"text":"Danke für die Anfrage! Headset und Dockingstation sind bestellt."},
            {"who":"r","h":27,"text":"Super, danke! Wann ungefähr kommt die Lieferung?"},
            {"who":"s","h":26.5,"text":"Voraussichtlich Donnerstag. Wir melden uns, sobald alles da ist."}]},
    {"cat":"vm","title":"VM für Build-Server (8 vCPU / 32 GB)","status":"in_progress","prio":"high","age":60,"assigned":true,"overdue":true,
     "log":[{"who":"n","h":40,"text":"Kapazität im Cluster knapp – Rücksprache mit Rechenzentrum läuft."}]},
    {"cat":"access","title":"Zugriff auf Laufwerk Vertrieb/Angebote","status":"waiting_for_user","prio":"medium","age":20,"assigned":true,
     "log":[{"who":"s","h":3,"text":"Benötigen Sie Lese- oder auch Schreibrechte? Und für welchen Unterordner genau?"}]},
    {"cat":"telephony","title":"Softphone mit Headset einrichten","status":"waiting_for_user","prio":"low","age":75,"assigned":true,
     "log":[{"who":"s","h":70,"text":"Softphone ist freigeschaltet. Welche Rufnummer soll angezeigt werden – Ihre Durchwahl oder die Zentrale?"},
            {"who":"r","h":50,"text":"Meine Durchwahl bitte."},
            {"who":"s","h":4,"text":"Erledigt. Funktioniert der Anruf nach außen? Bitte kurz testen und Bescheid geben."}]},
    {"cat":"access","title":"Berechtigung Mail-Postfach Einkauf","status":"waiting_for_approval","prio":"medium","age":8,"assigned":true,"approval":true},
    {"cat":"accounts","title":"Onboarding neue Kollegin Vertrieb Süd","status":"waiting_for_approval","prio":"high","age":30,"assigned":true,"approval":true,
     "log":[{"who":"n","h":20,"text":"Hardware ist reserviert, Konten werden nach Freigabe angelegt."}]},
    {"cat":"hardware","title":"Neuinstallation Notebook","status":"resolved","prio":"medium","age":96,"assigned":true,"resolved_h":5,
     "log":[{"who":"s","h":90,"text":"Bitte das Notebook am IT-Service-Point abgeben, Daten vorher auf OneDrive sichern."},
            {"who":"r","h":80,"text":"Habe es heute früh abgegeben."},
            {"who":"s","h":5,"text":"Neuinstallation abgeschlossen – Sie können das Notebook abholen."}]},
    {"cat":"software","title":"Adobe Reader aktualisieren","status":"resolved","prio":"low","age":150,"assigned":true,"resolved_h":48,
     "log":[{"who":"s","h":48,"text":"Update wurde verteilt, bitte einmal neu starten."}]},
    {"cat":"workplace","title":"Umzug ins Büro 2.14","status":"closed","prio":"medium","age":480,"assigned":true,"resolved_h":300,"closed_h":130,
     "log":[{"who":"s","h":400,"text":"Umzug ist für Freitag 8 Uhr eingeplant."},{"who":"s","h":300,"text":"Arbeitsplatz ist eingerichtet, LAN-Dose B2.14-03 aktiv."}]},
    {"cat":"certificates","title":"Zertifikat intranet.example.com verlängern","status":"closed","prio":"high","age":960,"assigned":true,"resolved_h":900,"closed_h":730},
    {"cat":"software","title":"Privates Spiel installieren","status":"rejected","prio":"low","age":240,"assigned":true,"closed_h":230,
     "log":[{"who":"s","h":230,"text":"Private Software dürfen wir auf Dienstgeräten leider nicht installieren (IT-Richtlinie, Abschnitt 4)."}]},
    {"cat":"general","title":"Drucker im 2. OG druckt nicht","status":"withdrawn","prio":"low","age":72,"assigned":false,"closed_h":70,
     "log":[{"who":"r","h":70,"text":"Hat sich erledigt – Papierstau, selbst behoben."}]}
  ]$j$::jsonb) AS x(cat TEXT, title TEXT, status TEXT, prio TEXT, age NUMERIC, assigned BOOLEAN, overdue BOOLEAN,
                    approval BOOLEAN, resolved_h NUMERIC, closed_h NUMERIC, log JSONB)
  LOOP
    cat := s.cat;
    SELECT id INTO item FROM catalog_items WHERE category_id = cat AND active ORDER BY sort_order, name LIMIT 1;
    IF item IS NULL THEN SELECT id, category_id INTO item, cat FROM catalog_items WHERE active ORDER BY sort_order LIMIT 1; END IF;
    created := now() - make_interval(secs => s.age * 3600);
    resp_h := CASE s.prio WHEN 'critical' THEN 1 WHEN 'high' THEN 2 WHEN 'medium' THEN 8 ELSE 24 END;
    res_h  := CASE s.prio WHEN 'critical' THEN 4 WHEN 'high' THEN 8 WHEN 'medium' THEN 72 ELSE 120 END;
    IF coalesce(s.overdue, false) THEN res_h := s.age - 6; END IF;

    INSERT INTO tickets (requester_sub, category_id, catalog_item_id, title, description, form_data, status, priority, assignee_sub,
                         response_due_at, due_at, first_response_at, resolved_at, closed_at, created_at, updated_at)
    VALUES (req, cat, item, s.title, '[Testdaten] ' || s.title || ' – automatisch angelegt für Tests.',
            jsonb_build_object('_test', true), s.status, s.prio, CASE WHEN s.assigned THEN sup END,
            created + make_interval(secs => resp_h * 3600), created + make_interval(secs => res_h * 3600),
            CASE WHEN s.assigned THEN created + make_interval(secs => least(s.age * 0.1, resp_h * 0.5) * 3600) END,
            CASE WHEN s.resolved_h IS NOT NULL THEN now() - make_interval(secs => s.resolved_h * 3600) END,
            CASE WHEN s.closed_h IS NOT NULL THEN now() - make_interval(secs => s.closed_h * 3600) END,
            created, now() - make_interval(secs => least(s.age, coalesce(s.closed_h, s.resolved_h, 0.2)) * 3600))
    RETURNING id INTO t_id;

    INSERT INTO ticket_events (ticket_id, actor_sub, event_type, to_value, created_at) VALUES (t_id, req, 'created', 'new', created);
    IF s.assigned THEN
      INSERT INTO ticket_events (ticket_id, actor_sub, event_type, to_value, created_at)
      VALUES (t_id, sup, 'assigned', sup, created + make_interval(secs => least(s.age * 0.1, resp_h * 0.5) * 3600));
    END IF;
    IF s.status <> 'new' THEN
      INSERT INTO ticket_events (ticket_id, actor_sub, event_type, from_value, to_value, created_at)
      VALUES (t_id, CASE WHEN s.status = 'withdrawn' THEN req ELSE sup END, 'status', 'new',
              CASE WHEN s.status IN ('resolved','closed','rejected','withdrawn','waiting_for_user','waiting_for_approval') AND s.assigned THEN 'in_progress' ELSE s.status END,
              created + make_interval(secs => least(s.age * 0.1, resp_h * 0.5) * 3600));
      IF s.assigned AND s.status IN ('waiting_for_user','waiting_for_approval','resolved','closed','rejected') THEN
        INSERT INTO ticket_events (ticket_id, actor_sub, event_type, from_value, to_value, created_at)
        VALUES (t_id, sup, 'status', 'in_progress', CASE WHEN s.status = 'closed' THEN 'resolved' ELSE s.status END,
                coalesce(now() - make_interval(secs => s.resolved_h * 3600), now() - make_interval(secs => s.closed_h * 3600),
                         now() - make_interval(secs => coalesce((s.log -> -1 ->> 'h')::numeric, s.age * 0.3) * 3600)));
      END IF;
      IF s.status = 'closed' THEN
        INSERT INTO ticket_events (ticket_id, actor_sub, event_type, from_value, to_value, created_at)
        VALUES (t_id, sup, 'status', 'resolved', 'closed', now() - make_interval(secs => s.closed_h * 3600));
      END IF;
    END IF;
    IF coalesce(s.approval, false) THEN
      INSERT INTO ticket_approvals (ticket_id, approver_email, state, created_at) VALUES (t_id, appr, 'pending', created + interval '10 minutes');
      INSERT INTO ticket_events (ticket_id, actor_sub, event_type, to_value, created_at) VALUES (t_id, sup, 'approval', 'requested', created + interval '10 minutes');
    END IF;
    FOR c IN SELECT * FROM jsonb_array_elements(coalesce(s.log, '[]'::jsonb)) LOOP
      INSERT INTO ticket_comments (ticket_id, author_sub, author_role, body, internal, created_at)
      VALUES (t_id, CASE WHEN c->>'who' = 'r' THEN req ELSE sup END,
              CASE WHEN c->>'who' = 'r' THEN 'user' ELSE 'first-level' END,
              c->>'text', c->>'who' = 'n', now() - make_interval(secs => (c->>'h')::numeric * 3600));
    END LOOP;
    n := n + 1;
  END LOOP;

  INSERT INTO audit_log (actor_name, action, entity_type, entity_id, details)
  VALUES ('load-test-tickets.sh', 'admin.testdata.load', 'ticket', NULL, jsonb_build_object('tickets', n, 'requester', req_name));
  RAISE NOTICE '% Test-Tickets für % angelegt (Bearbeitung: %, Freigabe: %).', n, req_name, sup, appr;
END
$t$;
