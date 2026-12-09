-- Datenschutzerklärung im Portal: Text mit Versionen, Bestätigung je Konto.
-- Beim ersten Login (und nach jeder neuen Version) bestätigt die Person, dass sie die Datenschutzerklärung
-- gelesen hat. Das ist eine Bestätigung der Kenntnisnahme (Art. 13 DSGVO), keine Einwilligung nach
-- Art. 6 Abs. 1 lit. a DSGVO – die Verarbeitung stützt sich weiter auf die Rechtsgrundlagen im Datenschutzkonzept.

CREATE TABLE privacy_notices (
  version     INTEGER PRIMARY KEY CHECK (version > 0),
  body        TEXT NOT NULL CHECK (char_length(body) BETWEEN 20 AND 20000),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by  TEXT
);

ALTER TABLE user_profiles
  ADD COLUMN privacy_version     INTEGER,
  ADD COLUMN privacy_accepted_at TIMESTAMPTZ;

INSERT INTO privacy_notices (version, body) VALUES (1, $notice$Datenschutzerklärung zum IT-Service-Portal

Im IT-Service-Portal verarbeiten wir Ihren Namen, Ihre Benutzerkennung (Personalnummer), Ihre E-Mail-Adresse und Ihre Portal-Rolle aus der zentralen Anmeldung sowie die Angaben, die Sie zu Ihren IT-Anfragen machen, und die Kommunikation mit dem IT-Support.

Zweck ist die Bearbeitung Ihrer Anfragen und die Bereitstellung Ihrer Arbeitsmittel (Art. 6 Abs. 1 lit. b DSGVO) sowie die Sicherheit unserer IT-Systeme (Art. 6 Abs. 1 lit. c i. V. m. Art. 32 DSGVO, Art. 6 Abs. 1 lit. f DSGVO).

Zur Sicherheit protokollieren wir Anmeldungen und Änderungen einschließlich IP-Adresse. IP-Adressen werden nach 90 Tagen, Protokolleinträge nach einem Jahr gelöscht. Abgeschlossene Tickets werden nach drei Jahren anonymisiert. Konten ohne Anmeldung werden nach 90 Tagen gesperrt und nach 180 Tagen gelöscht.

Freiwillig können Sie Ihre Zufriedenheit mit einem gelösten Ticket bewerten und Feedback zum Portal geben – auf Wunsch ohne Namen. Kennzahlen werden nur zusammengefasst ausgewertet; eine Leistungs- oder Verhaltenskontrolle findet nicht statt.

Zugriff haben Sie selbst (eigene Tickets), der IT-Support und die Portal-Administration. Das Portal läuft auf eigenen Servern; eine Weitergabe an Dritte erfolgt nicht. Es werden keine Tracking-Cookies und keine externen Dienste verwendet.

Sie haben das Recht auf Auskunft, Berichtigung, Löschung, Einschränkung der Verarbeitung, Widerspruch sowie Beschwerde bei einer Aufsichtsbehörde.

Kontakt: [Datenschutzbeauftragte/r – bitte unter Administration → Übersicht → Datenschutzerklärung eintragen]$notice$);

REVOKE ALL ON privacy_notices FROM PUBLIC;
GRANT SELECT, INSERT, UPDATE ON privacy_notices TO portal_app;
