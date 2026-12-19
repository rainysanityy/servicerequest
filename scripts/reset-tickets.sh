#!/usr/bin/env bash
# =============================================================================
# Testdaten vor dem Go-live entfernen: ALLE Tickets (inkl. Kommentare und Verlauf) löschen und
# die Ticketnummern neu beginnen lassen. Katalog, Workflow, SLA, Lösungen und Benutzerkonten bleiben.
#
#   ./scripts/reset-tickets.sh           # Tickets löschen, Audit-Log bleibt (Eintrag "admin.tickets.reset")
#   ./scripts/reset-tickets.sh --audit   # zusätzlich das Audit-Log leeren (nur vor dem Go-live!)
#
# Läuft als Dienstkonto srp in /srv/srp/app. Nicht umkehrbar – vorher VM-Snapshot anlegen.
# =============================================================================
set -euo pipefail
cd "$(dirname "$0")/.."
# shellcheck source=scripts/dc.sh
source scripts/dc.sh   # dc = docker compose bzw. Podman/Quadlet (scripts/quadlet-ctl)
[[ $EUID -ne 0 ]] || { echo "Als Dienstkonto srp ausführen, nicht als root."; exit 1; }

clear_audit=false
[[ "${1:-}" == --audit ]] && clear_audit=true

pw="$(cat secrets/postgres_superuser_password)"
db="$(grep -E '^PORTAL_DB_NAME=' .env | cut -d= -f2 || true)"; db="${db:-portal}"
sql() { dc exec -T -e PGPASSWORD="$pw" db psql -U postgres -d "$db" -v ON_ERROR_STOP=1 -qtAX "$@"; }
# Einzelabfrage ohne stdin (exec -T würde sonst die Eingabe für die Bestätigung verbrauchen)
val() { sql -c "$1" </dev/null; }

tickets=$(val "SELECT count(*) FROM portal.tickets")
comments=$(val "SELECT count(*) FROM portal.ticket_comments")
audit=$(val "SELECT count(*) FROM portal.audit_log")
start=$(val "SELECT start_value FROM pg_sequences WHERE schemaname='portal' AND sequencename='ticket_number_seq'")

echo "Es werden gelöscht:"
echo "  • $tickets Tickets mit $comments Kommentaren und ihrem Verlauf"
echo "  • Ticketnummern beginnen wieder bei SR-$(printf '%06d' "$start")"
if $clear_audit; then echo "  • das komplette Audit-Log ($audit Einträge) – nur vor dem Go-live vertretbar"
else echo "  (Audit-Log mit $audit Einträgen bleibt; mit --audit ebenfalls leeren)"; fi
echo "Erhalten bleiben: Katalog, Workflow, SLA, Standardlösungen, Benutzerkonten."
echo
read -r -p "Zum Bestätigen LÖSCHEN eingeben: " ans
[[ "$ans" == "LÖSCHEN" ]] || { echo "Abgebrochen."; exit 1; }

{
  echo "BEGIN;"
  echo "SET LOCAL search_path = portal, public;"   # Trigger-Funktionen (Hash-Kette) nutzen unqualifizierte Namen
  echo "TRUNCATE portal.notifications, portal.ticket_feedback, portal.ticket_beneficiaries, portal.ticket_approvals, portal.ticket_comments, portal.ticket_events, portal.tickets;"
  echo "ALTER SEQUENCE portal.ticket_number_seq RESTART;"
  # TRUNCATE löst den Zeilen-Trigger (append-only) nicht aus; die Hash-Kette beginnt neu bei GENESIS
  $clear_audit && echo "TRUNCATE portal.audit_log RESTART IDENTITY;"
  echo "INSERT INTO portal.audit_log (actor_name, action, entity_type, details)
        VALUES ('reset-tickets.sh (srp)', 'admin.tickets.reset', 'ticket',
                jsonb_build_object('tickets', $tickets, 'comments', $comments, 'auditCleared', $clear_audit, 'auditEntriesBefore', $audit));"
  echo "COMMIT;"
} | sql

echo "✓ Erledigt: $(val "SELECT count(*) FROM portal.tickets") Tickets vorhanden – das nächste erhält SR-$(printf '%06d' "$start")."
