-- =============================================================================
-- 034_book_for_others.sql – Verwalter tragen Raumbuchungen und Termine auch für andere ein, wie schon bei den Fahraufträgen.
-- booked_by_sub ist dann leer, booked_by_name nennt die Person. Wer eingetragen hat, steht im Audit-Log.
-- =============================================================================
SET search_path = portal;

ALTER TABLE room_bookings ALTER COLUMN booked_by_sub DROP NOT NULL;
ALTER TABLE appointments ALTER COLUMN booked_by_sub DROP NOT NULL;
