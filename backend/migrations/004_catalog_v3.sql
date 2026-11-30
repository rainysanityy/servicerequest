-- =============================================================================
-- 004_catalog_v3.sql – Bestellprozess v3 (Formulare nach Fachvorgabe)
--  * Onboarding
--  * Berechtigungen Mail & Fileservice (Postfach/Laufwerk, Lesen/Schreiben)
--  * Umzug (Bürowechsel), LAN-Port
--  * Neuinstallation Notebook, Hardware (Zubehör oder neues Notebook)
--  * Zertifikate (SSL/TLS oder Mail-Verschlüsselung: neu, sperren, verloren)
--  * Telefonie (Softphone/Hardphone, neue Nummer oder Wunschnummer)
-- Jedes Formular fragt Personalnummer, E-Mail Antragsteller/in (vorbelegt) und Abteilung ab.
-- Abgelöste Einträge aus v2 werden gelöscht, sofern keine Tickets darauf verweisen,
-- sonst deaktiviert (Historie bleibt erhalten; in der Administration reaktivierbar).
-- =============================================================================
SET search_path = portal;

-- ---------------------------------------------------------------- Kategorien
UPDATE categories SET description = 'Hardware und Zubehör, neues Notebook, Neuinstallation', updated_at = now() WHERE id = 'hardware';
UPDATE categories SET name = 'Berechtigungen & VPN', description = 'Mail-Postfächer, Fileservice (Laufwerke), VPN-Zugang', updated_at = now() WHERE id = 'access';
UPDATE categories SET name = 'Onboarding', description = 'Neue Mitarbeitende: Hardware und Berechtigungen in einem Antrag', updated_at = now() WHERE id = 'accounts';
UPDATE categories SET description = 'Softphone oder Hardphone, neue Rufnummer oder Wunschnummer', updated_at = now() WHERE id = 'telephony';
UPDATE categories SET description = 'SSL/TLS- und Mail-Verschlüsselungszertifikate: neu, sperren, Verlust melden', updated_at = now() WHERE id = 'certificates';
INSERT INTO categories (id, name, description, icon, sort_order) VALUES
  ('workplace', 'Arbeitsplatz & Netzwerk', 'Umzug (Bürowechsel) melden, LAN-Port beantragen', 'lan', 15)
ON CONFLICT (id) DO NOTHING;
UPDATE categories SET sort_order = 5,  updated_at = now() WHERE id = 'accounts';
UPDATE categories SET sort_order = 10, updated_at = now() WHERE id = 'hardware';
UPDATE categories SET sort_order = 30, updated_at = now() WHERE id = 'access';

-- ---------------------------------------------------------------- Abgelöste Einträge
DELETE FROM catalog_items ci
 WHERE ci.name IN ('Hardware-Bundle (mehrere Geräte)', 'APC', 'Monitor', 'Mobiltelefon', 'Tablet', 'Maus', 'Tastatur', 'Webcam',
                   'Netzlaufwerk-Zugriff', 'Mail-Postfach-Zugriff', 'Neues Benutzerkonto', 'Telefon bestellen (Softphone / Hardphone)',
                   'SSL/TLS-Serverzertifikat', 'E-Mail-Zertifikat (S/MIME)')
   AND NOT EXISTS (SELECT 1 FROM tickets t WHERE t.catalog_item_id = ci.id);
UPDATE catalog_items SET active = FALSE, popular = FALSE, updated_at = now()
 WHERE name IN ('Hardware-Bundle (mehrere Geräte)', 'APC', 'Monitor', 'Mobiltelefon', 'Tablet', 'Maus', 'Tastatur', 'Webcam',
                'Netzlaufwerk-Zugriff', 'Mail-Postfach-Zugriff', 'Neues Benutzerkonto', 'Telefon bestellen (Softphone / Hardphone)',
                'SSL/TLS-Serverzertifikat', 'E-Mail-Zertifikat (S/MIME)');

-- ---------------------------------------------------------------- Neue Formulare
-- Gemeinsame Felder: personnelNo, requesterEmail (prefill), department
INSERT INTO catalog_items (category_id, name, description, default_priority, requires_approval, popular, sort_order, form_schema) VALUES
('accounts', 'Onboarding', 'Neue Mitarbeiterin / neuer Mitarbeiter: Hardware sowie Berechtigungen für Mail und Fileservice', 'high', TRUE, TRUE, 10,
 '{"fields":[
   {"name":"personnelNo","label":"Personalnummer","type":"text","required":true,"maxLength":20,"pattern":"^[A-Za-z0-9-]{2,20}$","help":"Personalnummer der neuen Person"},
   {"name":"requesterEmail","label":"E-Mail Antragsteller/in","type":"email","required":true,"maxLength":254,"prefill":"email"},
   {"name":"department","label":"Abteilung","type":"text","required":true,"maxLength":80},
   {"name":"hwApc","label":"APC","type":"checkbox","section":"Benötigte Hardware"},
   {"name":"hwNotebook","label":"Notebook","type":"checkbox","section":"Benötigte Hardware"},
   {"name":"hwMonitor","label":"Monitor","type":"checkbox","section":"Benötigte Hardware"},
   {"name":"hwPhone","label":"Mobiltelefon","type":"checkbox","section":"Benötigte Hardware"},
   {"name":"hwTablet","label":"Tablet","type":"checkbox","section":"Benötigte Hardware"},
   {"name":"hwHeadset","label":"Headset","type":"checkbox","section":"Benötigte Hardware"},
   {"name":"hwMouseKeyboard","label":"Maus und Tastatur","type":"checkbox","section":"Benötigte Hardware"},
   {"name":"hwWebcam","label":"Webcam","type":"checkbox","section":"Benötigte Hardware"},
   {"name":"hwOther","label":"Weitere Hardware","type":"text","maxLength":200,"section":"Benötigte Hardware"},
   {"name":"mailAccess","label":"Berechtigungen Mail","type":"textarea","maxLength":2000,"section":"Berechtigungen","help":"Postfächer mit Recht, je Zeile z. B. vertrieb@firma.de – Schreiben"},
   {"name":"fileAccess","label":"Berechtigungen Fileservice","type":"textarea","maxLength":2000,"section":"Berechtigungen","help":"Laufwerke/Ordner mit Recht, je Zeile z. B. S:\\Vertrieb – Lesen"},
   {"name":"notes","label":"Sonstige Anmerkungen","type":"textarea","maxLength":2000,"section":"Sonstiges"}
 ]}'::jsonb),

('access', 'Berechtigungen Mail & Fileservice', 'Zugriff auf ein Mail-Postfach und/oder ein Laufwerk im Fileservice – Lesen oder Schreiben', 'medium', TRUE, TRUE, 5,
 '{"requireOneOf":["needMail","needFile"],"requireOneOfHint":"Bitte Mail-Postfach und/oder Laufwerk auswählen.",
   "fields":[
   {"name":"personnelNo","label":"Personalnummer","type":"text","required":true,"maxLength":20,"pattern":"^[A-Za-z0-9-]{2,20}$"},
   {"name":"requesterEmail","label":"E-Mail Antragsteller/in","type":"email","required":true,"maxLength":254,"prefill":"email"},
   {"name":"department","label":"Abteilung","type":"text","required":true,"maxLength":80},
   {"name":"needMail","label":"Berechtigung für ein Mail-Postfach","type":"checkbox","section":"Mail-Postfach"},
   {"name":"mailbox","label":"Briefkasten (Postfach-Adresse)","type":"email","required":true,"maxLength":254,"section":"Mail-Postfach","when":{"field":"needMail","equals":true}},
   {"name":"mailRight","label":"Rechte Postfach","type":"select","required":true,"section":"Mail-Postfach","when":{"field":"needMail","equals":true},"options":[
      {"value":"read","label":"Lesen"},
      {"value":"write","label":"Schreiben (inkl. Lesen)"}]},
   {"name":"needFile","label":"Berechtigung für ein Laufwerk (Fileservice)","type":"checkbox","section":"Fileservice"},
   {"name":"drive","label":"Laufwerk / Ordner","type":"text","required":true,"maxLength":260,"section":"Fileservice","when":{"field":"needFile","equals":true},"help":"z. B. S:\\Vertrieb\\Angebote oder \\\\fileserver\\vertrieb"},
   {"name":"fileRight","label":"Rechte Laufwerk","type":"select","required":true,"section":"Fileservice","when":{"field":"needFile","equals":true},"options":[
      {"value":"read","label":"Lesen"},
      {"value":"write","label":"Schreiben (inkl. Lesen)"}]},
   {"name":"notes","label":"Anmerkungen","type":"textarea","maxLength":1000,"section":"Sonstiges"}
 ]}'::jsonb),

('workplace', 'Umzug (Bürowechsel)', 'Umzug an einen neuen Arbeitsplatz melden – Geräte und Netzanschluss werden umgezogen', 'medium', FALSE, TRUE, 10,
 '{"fields":[
   {"name":"personnelNo","label":"Personalnummer","type":"text","required":true,"maxLength":20,"pattern":"^[A-Za-z0-9-]{2,20}$"},
   {"name":"requesterEmail","label":"E-Mail Antragsteller/in","type":"email","required":true,"maxLength":254,"prefill":"email"},
   {"name":"department","label":"Abteilung","type":"text","required":true,"maxLength":80},
   {"name":"multipleDevices","label":"Sind mehrere Geräte betroffen?","type":"select","required":true,"options":[
      {"value":"no","label":"Nein, ein Gerät"},
      {"value":"yes","label":"Ja, mehrere Geräte"}]},
   {"name":"serials","label":"Seriennummer(n) der Geräte","type":"textarea","required":true,"maxLength":1000,"help":"Eine Seriennummer pro Zeile (Aufkleber auf der Geräteunterseite)"},
   {"name":"newRoom","label":"Neuer Raum","type":"text","required":true,"maxLength":80,"help":"Liegenschaft, Gebäude und Raumnummer, z. B. Hauptstraße 1, Geb. B, Raum 2.14"},
   {"name":"lanPort","label":"LAN-Dose im neuen Raum","type":"text","required":true,"maxLength":30,"help":"Nummer auf der Netzwerkdose, z. B. B2.14-03"}
 ]}'::jsonb),

('workplace', 'LAN-Port beantragen', 'Freischaltung einer Netzwerkdose', 'medium', FALSE, FALSE, 20,
 '{"fields":[
   {"name":"personnelNo","label":"Personalnummer","type":"text","required":true,"maxLength":20,"pattern":"^[A-Za-z0-9-]{2,20}$"},
   {"name":"requesterEmail","label":"E-Mail Antragsteller/in","type":"email","required":true,"maxLength":254,"prefill":"email"},
   {"name":"department","label":"Abteilung","type":"text","required":true,"maxLength":80},
   {"name":"site","label":"Liegenschaft","type":"text","required":true,"maxLength":80,"section":"Standort"},
   {"name":"building","label":"Gebäude","type":"text","required":true,"maxLength":40,"section":"Standort"},
   {"name":"room","label":"Raum","type":"text","required":true,"maxLength":40,"section":"Standort"},
   {"name":"lanPort","label":"Dosennummer","type":"text","required":true,"maxLength":30,"section":"Standort","help":"Nummer auf der Netzwerkdose, z. B. B2.14-03"}
 ]}'::jsonb),

('hardware', 'Neuinstallation Notebook', 'Notebook neu aufsetzen lassen (z. B. bei Defekt, Weitergabe oder Problemen)', 'medium', FALSE, TRUE, 20,
 '{"fields":[
   {"name":"personnelNo","label":"Personalnummer","type":"text","required":true,"maxLength":20,"pattern":"^[A-Za-z0-9-]{2,20}$"},
   {"name":"requesterEmail","label":"E-Mail Antragsteller/in","type":"email","required":true,"maxLength":254,"prefill":"email"},
   {"name":"department","label":"Abteilung","type":"text","required":true,"maxLength":80},
   {"name":"serial","label":"Seriennummer des Notebooks","type":"text","required":true,"maxLength":40,"pattern":"^[A-Za-z0-9-]{3,40}$"},
   {"name":"phone","label":"Telefonnummer für Rückfragen","type":"text","required":true,"maxLength":30,"pattern":"^[0-9+ ()/-]{3,30}$"}
 ]}'::jsonb),

('hardware', 'Hardware beantragen', 'Zusätzliche Hardware für das aktuelle Notebook (z. B. Headset) oder ein neues Notebook', 'medium', TRUE, TRUE, 10,
 '{"fields":[
   {"name":"personnelNo","label":"Personalnummer","type":"text","required":true,"maxLength":20,"pattern":"^[A-Za-z0-9-]{2,20}$"},
   {"name":"requesterEmail","label":"E-Mail Antragsteller/in","type":"email","required":true,"maxLength":254,"prefill":"email"},
   {"name":"department","label":"Abteilung","type":"text","required":true,"maxLength":80},
   {"name":"requestType","label":"Was wird benötigt?","type":"select","required":true,"options":[
      {"value":"accessory","label":"Zusätzliche Hardware für mein aktuelles Notebook"},
      {"value":"notebook","label":"Neues Notebook"}]},
   {"name":"currentSerial","label":"Seriennummer aktuelles Notebook","type":"text","required":true,"section":"Zusätzliche Hardware","maxLength":40,"pattern":"^[A-Za-z0-9-]{3,40}$","when":{"field":"requestType","equals":"accessory"}},
   {"name":"accHeadset","label":"Headset","type":"checkbox","section":"Zusätzliche Hardware","when":{"field":"requestType","equals":"accessory"}},
   {"name":"accMonitor","label":"Monitor","type":"checkbox","section":"Zusätzliche Hardware","when":{"field":"requestType","equals":"accessory"}},
   {"name":"accDock","label":"Dockingstation","type":"checkbox","section":"Zusätzliche Hardware","when":{"field":"requestType","equals":"accessory"}},
   {"name":"accMouse","label":"Maus","type":"checkbox","section":"Zusätzliche Hardware","when":{"field":"requestType","equals":"accessory"}},
   {"name":"accKeyboard","label":"Tastatur","type":"checkbox","section":"Zusätzliche Hardware","when":{"field":"requestType","equals":"accessory"}},
   {"name":"accWebcam","label":"Webcam","type":"checkbox","section":"Zusätzliche Hardware","when":{"field":"requestType","equals":"accessory"}},
   {"name":"accOther","label":"Weitere Hardware","type":"text","maxLength":200,"section":"Zusätzliche Hardware","when":{"field":"requestType","equals":"accessory"}},
   {"name":"dienstposten","label":"Dienstposten","type":"text","required":true,"maxLength":60,"section":"Neues Notebook","when":{"field":"requestType","equals":"notebook"}},
   {"name":"site","label":"Liegenschaft","type":"text","required":true,"maxLength":80,"section":"Standort"},
   {"name":"building","label":"Gebäude","type":"text","required":true,"maxLength":40,"section":"Standort"},
   {"name":"room","label":"Raum","type":"text","required":true,"maxLength":40,"section":"Standort"},
   {"name":"lanPort","label":"LAN-Dose","type":"text","required":true,"maxLength":30,"section":"Standort"}
 ]}'::jsonb),

('certificates', 'Zertifikat beantragen, sperren oder Verlust melden', 'SSL/TLS-Serverzertifikat oder Mail-Verschlüsselungszertifikat (S/MIME)', 'medium', TRUE, TRUE, 10,
 '{"fields":[
   {"name":"personnelNo","label":"Personalnummer","type":"text","required":true,"maxLength":20,"pattern":"^[A-Za-z0-9-]{2,20}$"},
   {"name":"requesterEmail","label":"E-Mail Antragsteller/in","type":"email","required":true,"maxLength":254,"prefill":"email"},
   {"name":"department","label":"Abteilung","type":"text","required":true,"maxLength":80},
   {"name":"certType","label":"Zertifikatsart","type":"select","required":true,"options":[
      {"value":"ssl","label":"SSL/TLS-Zertifikat (Server, Webseite)"},
      {"value":"mail","label":"Mail-Verschlüsselungszertifikat (S/MIME)"}]},
   {"name":"action","label":"Anliegen","type":"select","required":true,"options":[
      {"value":"new","label":"Neues Zertifikat"},
      {"value":"revoke","label":"Zertifikat sperren"},
      {"value":"lost","label":"Zertifikat verloren"}]},
   {"name":"fqdn","label":"Servername(n)","type":"text","required":true,"maxLength":300,"pattern":"^[A-Za-z0-9.*, -]{3,300}$","when":{"field":"certType","equals":"ssl"},"help":"Vollständige Namen, kommagetrennt, z. B. intranet.firma.de, www.intranet.firma.de"},
   {"name":"reason","label":"Begründung","type":"textarea","required":true,"maxLength":2000,"help":"Bei Sperrung oder Verlust: was ist passiert und seit wann?"}
 ]}'::jsonb),

('telephony', 'Telefonie beantragen', 'Softphone oder Hardphone – mit neuer Rufnummer oder Wunschnummer', 'low', TRUE, TRUE, 10,
 '{"fields":[
   {"name":"personnelNo","label":"Personalnummer","type":"text","required":true,"maxLength":20,"pattern":"^[A-Za-z0-9-]{2,20}$"},
   {"name":"requesterEmail","label":"E-Mail Antragsteller/in","type":"email","required":true,"maxLength":254,"prefill":"email"},
   {"name":"department","label":"Abteilung","type":"text","required":true,"maxLength":80},
   {"name":"service","label":"Telefon-Service","type":"select","required":true,"options":[
      {"value":"softphone","label":"Softphone (Telefonie am Rechner)"},
      {"value":"hardphone","label":"Hardphone (Tischtelefon)"}]},
   {"name":"numberChoice","label":"Rufnummer","type":"select","required":true,"options":[
      {"value":"new","label":"Neue Rufnummer"},
      {"value":"wish","label":"Wunschnummer"}]},
   {"name":"wishNumber","label":"Wunschnummer","type":"text","required":true,"maxLength":30,"pattern":"^[0-9+ ()/-]{2,30}$","when":{"field":"numberChoice","equals":"wish"},"help":"Eine Wunschnummer kann nicht garantiert werden."}
 ]}'::jsonb);
