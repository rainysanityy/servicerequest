-- =============================================================================
-- 017: Administration darf sich selbst als Abteilungsleitung freischalten.
-- Die Regel "nicht über sich selbst" gilt weiter für den UHD – geprüft in der API
-- (routes/approvers.ts), weil die Datenbank die Rolle der entscheidenden Person nicht kennt.
-- =============================================================================
ALTER TABLE approver_verifications DROP CONSTRAINT IF EXISTS approver_verifications_check;
