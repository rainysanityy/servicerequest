-- =============================================================================
-- 012_assistant_duplicates.sql – Assistent (Selbsthilfe) und Duplikate zusammenführen
--  * Standardlösungen können als Selbsthilfe-Artikel für Mitarbeitende freigegeben werden
--  * Suchbegriffe für Standardlösungen und Katalogeinträge (Assistent, Suche)
--  * Tickets können als Duplikat in ein anderes Ticket überführt werden (merged_into)
-- =============================================================================
SET search_path = portal;

ALTER TABLE standard_solutions
  ADD COLUMN self_service BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN keywords TEXT NOT NULL DEFAULT '' CHECK (char_length(keywords) <= 500);

ALTER TABLE catalog_items
  ADD COLUMN keywords TEXT NOT NULL DEFAULT '' CHECK (char_length(keywords) <= 500);

ALTER TABLE tickets ADD COLUMN merged_into UUID REFERENCES tickets(id) ON DELETE SET NULL;
CREATE INDEX tickets_merged_into_idx ON tickets(merged_into) WHERE merged_into IS NOT NULL;

ALTER TABLE ticket_events DROP CONSTRAINT IF EXISTS ticket_events_event_type_check;
ALTER TABLE ticket_events ADD CONSTRAINT ticket_events_event_type_check
  CHECK (event_type IN ('created','status','priority','assigned','comment','withdrawn','solution','approval','beneficiary','merged'));

-- Suchbegriffe für die ausgelieferten Katalogeinträge (Umgangssprache → Antrag)
UPDATE catalog_items SET keywords = k.kw, updated_at = now()
  FROM (VALUES
    ('Hardware beantragen',            'maus tastatur monitor bildschirm headset dockingstation docking kabel adapter zubehör notebook laptop rechner'),
    ('Neuinstallation Notebook',       'neu aufsetzen formatieren langsam kaputt virus neuinstallation'),
    ('Umzug',                          'büro umziehen raumwechsel arbeitsplatz wechseln'),
    ('LAN-Port beantragen',            'netzwerkdose netzwerkanschluss kabel lan port dose freischalten'),
    ('Software anfordern',             'programm installieren lizenz anwendung app tool'),
    ('Telefonie beantragen',           'telefon softphone hardphone rufnummer durchwahl festnetz'),
    ('Berechtigungen Mail & Fileservice', 'zugriff rechte laufwerk ordner freigabe postfach funktionspostfach gruppenpostfach netzlaufwerk'),
    ('VPN-Zugang',                     'vpn homeoffice mobiles arbeiten fernzugriff von zuhause'),
    ('Virtuelle Maschine',             'vm server virtuell'),
    ('Zertifikat',                     'zertifikat ssl tls smime signatur verschlüsselung'),
    ('Allgemeine Anfrage',             'störung fehler problem geht nicht funktioniert nicht kaputt frage'),
    ('Onboarding',                     'neuer mitarbeiter neue kollegin einstellung eintritt neuzugang')
  ) AS k(prefix, kw)
 WHERE catalog_items.name LIKE k.prefix || '%' AND catalog_items.keywords = '';

-- Selbsthilfe-Artikel (allgemein gehalten – bitte unter Administration → Standardlösungen an die eigene Umgebung anpassen)
INSERT INTO standard_solutions (category_id, title, body, self_service, keywords) VALUES
  ('general', 'Gerät oder Programm reagiert nicht',
   E'1. Speichern Sie offene Dokumente, soweit möglich.\n2. Starten Sie das Gerät über Start → Ein/Aus → Neu starten neu (nicht nur zuklappen).\n3. Installieren Sie ausstehende Updates im Softwarecenter und starten Sie erneut.\n4. Besteht das Problem weiter, erstellen Sie eine Anfrage und nennen Sie die genaue Fehlermeldung.',
   TRUE, 'hängt eingefroren reagiert nicht langsam absturz abgestürzt neustart fehler friert'),
  ('workplace', 'Kein Netzwerk oder Internet',
   E'1. Prüfen Sie, ob das Netzwerkkabel an Gerät bzw. Dockingstation und an der Netzwerkdose fest steckt.\n2. Am Notebook: WLAN/Flugmodus prüfen.\n3. Gerät neu starten.\n4. Funktioniert es bei Kolleginnen und Kollegen im selben Raum auch nicht, handelt es sich vermutlich um eine Störung – bitte telefonisch beim Service Desk melden.',
   TRUE, 'netzwerk internet offline keine verbindung lan wlan kabel netz'),
  ('hardware', 'Drucker druckt nicht',
   E'1. Prüfen Sie am Drucker Papier, Toner und Fehlermeldungen im Display.\n2. Wählen Sie im Druckdialog den richtigen Drucker aus.\n3. Löschen Sie hängende Aufträge (Einstellungen → Drucker → Warteschlange öffnen) und drucken Sie erneut.\n4. Gerät neu starten. Betrifft es mehrere Personen, bitte als Störung melden und den Druckernamen angeben.',
   TRUE, 'drucker drucken druckt nicht toner papierstau scanner kopierer druckauftrag'),
  ('access', 'Laufwerk oder Ordner fehlt',
   E'1. Melden Sie sich einmal vollständig ab und wieder an – neue Berechtigungen werden erst dann wirksam.\n2. Sind Sie per VPN verbunden? Netzlaufwerke erscheinen erst mit aktiver Verbindung.\n3. Fehlt die Berechtigung, beantragen Sie sie über „Berechtigungen Mail & Fileservice“.',
   TRUE, 'laufwerk ordner fehlt netzlaufwerk zugriff verweigert keine berechtigung s: h:'),
  ('access', 'VPN verbindet nicht',
   E'1. Prüfen Sie, ob eine Internetverbindung besteht (z. B. Webseite öffnen).\n2. Beenden Sie den VPN-Client vollständig und starten Sie ihn neu.\n3. Melden Sie sich mit Ihrem Dienstkonto an; achten Sie auf Großschreibung und Tastaturlayout.\n4. Haben Sie noch keinen VPN-Zugang, beantragen Sie ihn über „VPN-Zugang“.',
   TRUE, 'vpn verbindet nicht homeoffice fernzugriff verbindung getrennt'),
  ('general', 'E-Mail oder Outlook funktioniert nicht',
   E'1. Schließen Sie Outlook vollständig und starten Sie es neu.\n2. Prüfen Sie unten in Outlook, ob „Verbunden“ angezeigt wird.\n3. Ist Ihr Postfach voll, löschen bzw. archivieren Sie alte Nachrichten und leeren Sie „Gelöschte Elemente“.\n4. Betrifft es mehrere Personen, bitte als Störung melden.',
   TRUE, 'mail email e-mail outlook postfach voll senden empfangen kalender'),
  ('hardware', 'Kein Ton oder Headset funktioniert nicht',
   E'1. Headset ab- und wieder anstecken, möglichst direkt am Gerät statt an der Dockingstation.\n2. Klicken Sie unten rechts auf das Lautsprechersymbol und wählen Sie das Headset als Ausgabe- und Eingabegerät.\n3. Stummschaltung am Headset und in der Anwendung prüfen.\n4. Wird ein neues Headset benötigt, beantragen Sie es über „Hardware beantragen“.',
   TRUE, 'ton audio headset kopfhörer mikrofon lautsprecher hören sprechen'),
  ('hardware', 'Bildschirm bleibt schwarz',
   E'1. Prüfen Sie Strom- und Bildschirmkabel sowie die Dockingstation.\n2. Drücken Sie Windows-Taste + P und wählen Sie „Erweitern“ oder „Duplizieren“.\n3. Notebook aus der Dockingstation nehmen, neu starten und wieder einstecken.',
   TRUE, 'bildschirm monitor schwarz kein bild display zweiter bildschirm beamer'),
  ('general', 'Passwort vergessen oder Konto gesperrt',
   E'Für Ihr Windows-/Dienstkonto setzt der Service Desk das Passwort nach Identitätsprüfung zurück – bitte melden Sie sich telefonisch oder persönlich.\nFür dieses Portal: Auf der Anmeldeseite „Passwort vergessen?“ ist ohne Mailserver nicht verfügbar; der Service Desk kann Ihr Portal-Passwort unter „Passwort & 2FA“ zurücksetzen.',
   TRUE, 'passwort kennwort vergessen gesperrt konto login anmelden anmeldung pin entsperren');
