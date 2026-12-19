#!/usr/bin/env bash
# =============================================================================
# NUR TEST: legt für echte Konten einen Satz Test-Tickets in allen Status an – mit Nachrichten,
# internen Notizen, Freigabe, Verlauf und passenden Fristen. Ideal, um Startseite, Ticketansicht,
# Support-Übersicht und Freigaben auszuprobieren. Entfernen jederzeit mit --remove.
#
#   ./scripts/load-test-tickets.sh --list                       # bekannte Konten anzeigen
#   ./scripts/load-test-tickets.sh --user 108214                # Tickets für diese Person anlegen
#   ./scripts/load-test-tickets.sh --user 108214 --support 90001 --approver chef@firma.de
#   ./scripts/load-test-tickets.sh --remove                     # alle Test-Tickets wieder löschen
#
#   --user      Benutzername (Personalnummer) der anfragenden Person – muss sich einmal angemeldet haben
#   --support   Benutzername eines UHD-/Admin-Kontos für die Bearbeitung (Standard: erstes UHD-Konto)
#   --approver  E-Mail der Freigabeperson für die Tickets „Wartet auf Freigabe“ (Standard: E-Mail des Support-Kontos)
#
# Test-Tickets sind markiert (form_data._test, Beschreibung beginnt mit „[Testdaten]“) und werden mit
# --remove vollständig gelöscht (inkl. Nachrichten, Verlauf, Freigaben). Es werden keine
# Benachrichtigungen erzeugt. Mehrfaches Anlegen legt jeweils einen weiteren Satz an.
# Läuft als Dienstkonto srp in /srv/srp/app (oder lokal im Repository bei laufendem Stack).
# =============================================================================
set -euo pipefail
cd "$(dirname "$0")/.."
[[ $EUID -ne 0 ]] || { echo "Als Dienstkonto (z. B. srp) ausführen, nicht als root."; exit 1; }

user="" support="" approver="" mode="load"
while [[ $# -gt 0 ]]; do
  case "$1" in
    --user) user="${2:-}"; shift 2 ;;
    --support) support="${2:-}"; shift 2 ;;
    --approver) approver="${2:-}"; shift 2 ;;
    --remove) mode="remove"; shift ;;
    --list) mode="list"; shift ;;
    -h|--help) sed -n '2,22p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "Unbekannte Option: $1 (siehe --help)"; exit 1 ;;
  esac
done

if command -v podman >/dev/null 2>&1 && ! command -v docker >/dev/null 2>&1; then dc=("$PWD/scripts/quadlet-ctl" compose); elif docker compose version >/dev/null 2>&1; then dc=(docker compose); else dc=(docker-compose); fi
pw="$(cat secrets/postgres_superuser_password)"
db="$(grep -E '^PORTAL_DB_NAME=' .env | cut -d= -f2 || true)"; db="${db:-portal}"
psqlc() { "${dc[@]}" exec -T -e PGPASSWORD="$pw" db psql -U postgres -d "$db" -v ON_ERROR_STOP=1 -qX "$@"; }

if [[ "$mode" == list ]]; then
  psqlc -c "SELECT username AS \"Benutzername\", display_name AS \"Name\", email AS \"E-Mail\", array_to_string(roles, ', ') AS \"Rollen\"
              FROM portal.user_profiles WHERE sub NOT LIKE 'demo-%' ORDER BY roles DESC, display_name" </dev/null
  exit 0
fi

if [[ "$mode" == remove ]]; then
  n=$(psqlc -tA -c "SELECT count(*) FROM portal.tickets WHERE form_data ? '_test'" </dev/null)
  [[ "$n" != 0 ]] || { echo "Keine Test-Tickets vorhanden."; exit 0; }
  read -r -p "$n Test-Tickets (mit Nachrichten und Verlauf) löschen? [j/N] " a
  [[ "$a" =~ ^[jJyY]$ ]] || { echo "Abgebrochen."; exit 1; }
  psqlc <<'SQL'
SET portal.no_notify = 'on';
BEGIN;
DELETE FROM portal.notifications WHERE ticket_id IN (SELECT id FROM portal.tickets WHERE form_data ? '_test');
DELETE FROM portal.tickets WHERE form_data ? '_test';
INSERT INTO portal.audit_log (actor_name, action, entity_type, entity_id, details)
VALUES ('load-test-tickets.sh', 'admin.testdata.remove', 'ticket', NULL, '{}'::jsonb);
COMMIT;
SQL
  echo "✓ Test-Tickets gelöscht."
  exit 0
fi

[[ -n "$user" ]] || { echo "Bitte --user <Benutzername> angeben (bekannte Konten: --list)."; exit 1; }

psqlc -v req="$user" -v sup="$support" -v appr="$approver" < scripts/test-tickets.sql
echo "✓ Fertig. Ansehen unter 'Meine Tickets' (anfragende Person) und 'Support' (Bearbeitung). Entfernen: $0 --remove"
