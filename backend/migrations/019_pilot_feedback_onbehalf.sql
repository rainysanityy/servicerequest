-- =============================================================================
-- 019: Pilotgruppe, Feedback zum Portal, Tickets im Auftrag
-- =============================================================================

-- Pilotgruppe: Bei gesperrtem Zugang (Modus „nur Pilotgruppe“) dürfen diese Konten trotzdem hinein.
-- Erfasst über die Personalnummer (= Benutzername), auch bevor das Konto existiert.
CREATE TABLE pilot_users (
  username     TEXT PRIMARY KEY CHECK (username ~ '^[A-Za-z0-9._@-]{2,64}$' AND username = lower(username)),
  note         TEXT CHECK (char_length(note) <= 200),
  added_by_sub TEXT REFERENCES user_profiles(sub) ON DELETE SET NULL,
  added_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
REVOKE ALL ON pilot_users FROM PUBLIC;
GRANT SELECT, INSERT, UPDATE, DELETE ON pilot_users TO portal_app;

-- Feedback zum Portal (nicht zu einem Ticket): Stimmung, Text, Seite; auf Wunsch ohne Namen.
CREATE TABLE portal_feedback (
  id          BIGSERIAL PRIMARY KEY,
  author_sub  TEXT REFERENCES user_profiles(sub) ON DELETE SET NULL,
  mood        TEXT NOT NULL CHECK (mood IN ('good', 'neutral', 'bad')),
  message     TEXT NOT NULL CHECK (char_length(message) BETWEEN 3 AND 2000),
  page        TEXT CHECK (page ~ '^/[A-Za-z0-9/_.-]{0,120}$'),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  done_at     TIMESTAMPTZ,
  done_by_sub TEXT REFERENCES user_profiles(sub) ON DELETE SET NULL
);
CREATE INDEX portal_feedback_open_idx ON portal_feedback (created_at DESC) WHERE done_at IS NULL;
REVOKE ALL ON portal_feedback FROM PUBLIC;
GRANT SELECT, INSERT, UPDATE, DELETE ON portal_feedback TO portal_app;
GRANT USAGE ON SEQUENCE portal_feedback_id_seq TO portal_app;

-- Ticket im Auftrag: wer es angelegt hat, wenn nicht die anfragende Person selbst (z. B. UHD nach Anruf)
ALTER TABLE tickets ADD COLUMN created_by_sub TEXT REFERENCES user_profiles(sub) ON DELETE SET NULL;
