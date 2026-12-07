-- =============================================================================
-- 008_account_lifecycle.sql – Inaktive Konten sperren und löschen
-- Der tägliche Job (backend/src/accountLifecycle.ts) sperrt Konten nach ACCOUNT_LOCK_AFTER_DAYS
-- ohne Anmeldung im Portal und löscht sie nach ACCOUNT_DELETE_AFTER_DAYS. Hier steht nur, was der
-- Job dafür braucht: seit wann ein Konto beobachtet wird (Schonfrist ab Einführung) und ob die
-- Sperre vom Job stammt (nur solche Konten werden gelöscht – manuell gesperrte nie).
-- =============================================================================
SET search_path = portal;

CREATE TABLE account_lifecycle (
  sub           TEXT PRIMARY KEY CHECK (char_length(sub) <= 64),
  username      TEXT NOT NULL CHECK (char_length(username) <= 255),
  tracked_since TIMESTAMPTZ NOT NULL DEFAULT now(),
  locked_at     TIMESTAMPTZ,            -- vom Job wegen Inaktivität gesperrt
  unlocked_at   TIMESTAMPTZ             -- danach wieder entsperrt -> Frist beginnt neu
);

REVOKE ALL ON account_lifecycle FROM PUBLIC;
GRANT SELECT, INSERT, UPDATE, DELETE ON account_lifecycle TO portal_app;
