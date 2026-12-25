#!/usr/bin/env bash
# =============================================================================
# Werkszustand vor dem Go-live – NICHT UMKEHRBAR. Vorher VM-Snapshot anlegen.
#   Löscht:   alle Tickets (inkl. Kommentare, Verlauf, Freigaben, Gruppenanträge), Benachrichtigungen,
#             Fahraufträge, Schäden, Sperren, Raumbuchungen und ihre Zuständigen,
#             Benutzerprofile, Audit-Log, Inaktivitäts-Daten sowie ALLE Konten im Portal-Realm (Keycloak)
#             und dessen Anmelde-/Admin-Ereignisse.
#   Behält:   Katalog & Formulare, Status/Workflow, SLA, Servicezeiten, Standardlösungen, Links, Fahrzeuge, Räume, Zertifikat,
#             Konfiguration (.env, Secrets) und den Keycloak-Master-Admin.
#   Danach:   erstes Admin-Konto mit Personalnummer anlegen (wird abgefragt).
#
#   ./scripts/factory-reset.sh        # als Dienstkonto srp in /srv/srp/app
# =============================================================================
set -euo pipefail
cd "$(dirname "$0")/.."
# shellcheck source=scripts/dc.sh
source scripts/dc.sh   # dc = docker compose bzw. Podman/Quadlet (scripts/quadlet-ctl)
[[ $EUID -ne 0 ]] || { echo "Als Dienstkonto srp ausführen, nicht als root."; exit 1; }
getenv() { grep -E "^$1=" .env 2>/dev/null | head -1 | cut -d= -f2-; }
kc_bootstrap_pw() { if [[ -s secrets/keycloak_admin_password ]]; then tr -d '\n' < secrets/keycloak_admin_password; else getenv KEYCLOAK_ADMIN_PASSWORD; fi; }

pw="$(cat secrets/postgres_superuser_password)"
db="$(getenv PORTAL_DB_NAME)"; db="${db:-portal}"
val() { dc exec -T -e PGPASSWORD="$pw" db psql -U postgres -d "$db" -qtAX -c "$1" </dev/null; }

echo "WERKSZUSTAND – folgendes wird endgültig gelöscht:"
echo "  • $(val 'SELECT count(*) FROM portal.tickets') Tickets mit Kommentaren, Verlauf, Freigaben und Gruppenanträgen"
echo "  • $(val 'SELECT count(*) FROM portal.user_profiles') Benutzerprofile, $(val 'SELECT count(*) FROM portal.audit_log') Audit-Einträge, alle Benachrichtigungen"
echo "  • Fahraufträge, Schäden und Sperren der Fahrzeuge sowie alle Raumbuchungen"
echo "  • ALLE Konten im Portal (Keycloak), auch Admin- und UHD-Konten, sowie deren Anmeldeprotokoll"
echo "Erhalten bleiben: Katalog, Workflow, SLA, Servicezeiten, Standardlösungen, Links, Fahrzeuge, Räume, Zertifikat, Konfiguration."
echo
read -r -p "Zum Bestätigen WERKSZUSTAND eingeben: " ans || ans=""
[[ "$ans" == "WERKSZUSTAND" ]] || { echo "Abgebrochen."; exit 1; }

echo "==> Datenbank"
dc exec -T -e PGPASSWORD="$pw" db psql -U postgres -d "$db" -v ON_ERROR_STOP=1 -q <<'SQL'
BEGIN;
SET LOCAL search_path = portal, public;
TRUNCATE notifications, ticket_feedback, ticket_beneficiaries, ticket_approvals, ticket_comments, ticket_events, tickets,
         account_lifecycle, approval_delegations, approver_verifications, maintenance_windows,
         pilot_users, portal_feedback, user_profiles, admins_on_hold, user_sites, user_view_limits, user_site_views;
TRUNCATE module_managers, room_managers, room_bookings, appointments, appointment_blocks, appointment_staff;
DELETE FROM fleet_blocks;
DELETE FROM fleet_damages;
DELETE FROM fleet_trips;   -- samt PDFs; Fahrzeuge mit Bildern und Räume bleiben
ALTER SEQUENCE fleet_trip_seq RESTART;
ALTER SEQUENCE fleet_damage_seq RESTART;
ALTER SEQUENCE fleet_block_seq RESTART;
TRUNCATE audit_log RESTART IDENTITY;
ALTER SEQUENCE ticket_number_seq RESTART;
INSERT INTO audit_log (actor_name, action, entity_type, details)
  VALUES ('factory-reset.sh (srp)', 'admin.factory_reset', 'system', '{"scope":"tickets, profiles, audit, keycloak users"}');
COMMIT;
SQL
echo "✓ Datenbank zurückgesetzt (nächstes Ticket: SR-$(printf '%06d' "$(val "SELECT start_value FROM pg_sequences WHERE schemaname='portal' AND sequencename='ticket_number_seq'")"))"

echo "==> Keycloak"
KC_ADMIN_USER="${KC_ADMIN_USER:-$(getenv KEYCLOAK_ADMIN_USER)}"; KC_ADMIN_USER="${KC_ADMIN_USER:-kc-bootstrap}"
KC_ADMIN_PASSWORD="${KC_ADMIN_PASSWORD:-$(kc_bootstrap_pw)}"
if [[ -z "$KC_ADMIN_PASSWORD" ]]; then
  read -r -p "Keycloak-Master-Admin: " KC_ADMIN_USER
  read -r -s -p "Passwort: " KC_ADMIN_PASSWORD; echo
fi
KC_REALM="$(getenv KEYCLOAK_REALM)"; KC_REALM="${KC_REALM:-itportal}"
export KC_ADMIN_USER KC_ADMIN_PASSWORD KC_REALM
dc run --rm --no-deps -T -e KC_URL=http://keycloak:8080/auth -e KC_REALM -e KC_ADMIN_USER -e KC_ADMIN_PASSWORD \
  backend --input-type=module - < scripts/factory-reset.mjs

# Zwischengespeicherte Profile/Sitzungen im Backend verwerfen
dc restart backend >/dev/null </dev/null
dc exec -T proxy nginx -s reload >/dev/null 2>&1 </dev/null || true

echo
echo "==> Erstes Admin-Konto anlegen"
read -r -p "Personalnummer (8 Ziffern, leer = später): " pn || pn=""
if [[ -n "$pn" ]]; then
  read -r -p "Dienstliche E-Mail-Adresse: " mail || mail=""
  read -r -p "Vorname: " fn || fn=""
  read -r -p "Nachname: " ln || ln=""
  ./scripts/keycloak-setup.sh "$pn" "$mail" "$fn" "$ln"
else
  echo "Später mit: ./scripts/keycloak-setup.sh <Personalnummer> <E-Mail> <Vorname> <Nachname>"
fi
echo "✓ Werkszustand hergestellt."
