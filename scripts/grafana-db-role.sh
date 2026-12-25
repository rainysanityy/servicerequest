#!/usr/bin/env bash
# =============================================================================
# Datenbankrolle für Grafana anlegen bzw. abgleichen (idempotent, als PostgreSQL-Superuser).
#   portal_grafana: Anmeldung mit secrets/grafana_db_password, nur SELECT auf die
#   anonymisierten Sichten stats_* (Migration 015), keine Rechte an Tabellen,
#   Transaktionen nur lesend, Abfragen max. 30 s.
# Wird von prod-setup.sh und update.sh nach dem Start aufgerufen.
# =============================================================================
set -euo pipefail
cd "$(dirname "$0")/.."
# shellcheck source=scripts/dc.sh
source scripts/dc.sh   # dc = docker compose bzw. Podman/Quadlet (scripts/quadlet-ctl)

[[ -s secrets/grafana_db_password ]] || { echo "✗ secrets/grafana_db_password fehlt – scripts/init-secrets.sh ausführen"; exit 1; }
pw="$(cat secrets/postgres_superuser_password)"
db="$(grep -E '^PORTAL_DB_NAME=' .env 2>/dev/null | cut -d= -f2 || true)"; db="${db:-portal}"

for _ in $(seq 1 30); do
  dc exec -T db pg_isready -U postgres -d "$db" >/dev/null 2>&1 && break; sleep 2
done

dc exec -T -e PGPASSWORD="$pw" db psql -U postgres -d "$db" -v ON_ERROR_STOP=1 -q \
  -v grafana_pw="$(cat secrets/grafana_db_password)" -v dbname="$db" <<'SQL'
SELECT format('CREATE ROLE portal_grafana LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE CONNECTION LIMIT 10')
 WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'portal_grafana') \gexec
ALTER ROLE portal_grafana LOGIN PASSWORD :'grafana_pw';
GRANT CONNECT ON DATABASE :"dbname" TO portal_grafana;
GRANT USAGE ON SCHEMA portal TO portal_grafana;
ALTER ROLE portal_grafana SET search_path = portal;
ALTER ROLE portal_grafana SET default_transaction_read_only = on;
ALTER ROLE portal_grafana SET statement_timeout = '30s';
-- nur die Sichten, falls Migration 015 schon gelaufen ist
SELECT format('GRANT SELECT ON portal.%I TO portal_grafana', viewname)
  FROM pg_views WHERE schemaname = 'portal' AND viewname LIKE 'stats\_%' \gexec
SELECT 'GRANT EXECUTE ON FUNCTION portal.stats_protected_sites(timestamptz) TO portal_grafana'
 WHERE to_regprocedure('portal.stats_protected_sites(timestamptz)') IS NOT NULL
\gexec
SQL
echo "✓ Datenbankrolle portal_grafana (nur Lesen der Sichten stats_*)"
