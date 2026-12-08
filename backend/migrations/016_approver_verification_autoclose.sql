-- =============================================================================
-- 016: Abteilungsleitung erst nach Freischaltung, gelöste Tickets ohne Bestätigung
-- =============================================================================

-- 1) Anfragende bestätigen die Lösung nicht mehr selbst. Gelöste Tickets schließt der Support
--    oder nach AUTO_CLOSE_DAYS automatisch der Hintergrundjob; "erneut öffnen" bleibt bis dahin möglich.
DELETE FROM status_transitions WHERE from_status = 'resolved' AND to_status = 'closed' AND allowed_role = 'user';

-- 2) Freischaltung als Abteilungsleitung (Freigabeberechtigung).
--    Freigaben entscheiden – auch in Vertretung – darf nur ein Konto mit state = 'approved'.
--    Beantragt von der Person selbst, entschieden von UHD oder Administration (nicht von sich selbst).
CREATE TABLE approver_verifications (
  sub              TEXT PRIMARY KEY REFERENCES user_profiles(sub) ON DELETE CASCADE,
  state            TEXT NOT NULL CHECK (state IN ('requested', 'approved', 'rejected', 'revoked')),
  department       TEXT NOT NULL CHECK (char_length(department) BETWEEN 2 AND 120),
  note             TEXT CHECK (char_length(note) <= 500),
  requested_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  decided_by_sub   TEXT REFERENCES user_profiles(sub) ON DELETE SET NULL,
  decided_at       TIMESTAMPTZ,
  decision_comment TEXT CHECK (char_length(decision_comment) <= 500),
  CHECK (decided_by_sub IS NULL OR decided_by_sub <> sub)
);
CREATE INDEX approver_verifications_state_idx ON approver_verifications (state, requested_at);
REVOKE ALL ON approver_verifications FROM PUBLIC;
GRANT SELECT, INSERT, UPDATE ON approver_verifications TO portal_app;
