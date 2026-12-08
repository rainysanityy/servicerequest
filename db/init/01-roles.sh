#!/bin/sh
# -----------------------------------------------------------------------------
# Wird von postgres-Entrypoint NUR bei leerem Datenverzeichnis ausgeführt.
# Legt getrennte Rollen an (Least Privilege):
#   portal_migrator : Schema-Owner, führt Migrationen aus (DDL)
#   portal_app      : Laufzeitrolle der API (nur DML, Audit-Log append-only)
# Passwörter stammen aus Docker-Secrets, nicht aus Umgebungsvariablen.
# -----------------------------------------------------------------------------
set -eu

MIGRATOR_PW="$(cat /run/secrets/portal_migrator_db_password)"
APP_PW="$(cat /run/secrets/portal_app_db_password)"

psql -v ON_ERROR_STOP=1 \
     -v migrator_pw="$MIGRATOR_PW" \
     -v app_pw="$APP_PW" \
     --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" <<'EOSQL'
CREATE ROLE portal_migrator LOGIN PASSWORD :'migrator_pw' NOSUPERUSER NOCREATEDB NOCREATEROLE;
CREATE ROLE portal_app      LOGIN PASSWORD :'app_pw'      NOSUPERUSER NOCREATEDB NOCREATEROLE;

-- Öffentliches Schema absichern
REVOKE ALL ON SCHEMA public FROM PUBLIC;
REVOKE ALL ON DATABASE :"DBNAME" FROM PUBLIC;

CREATE SCHEMA IF NOT EXISTS portal AUTHORIZATION portal_migrator;
GRANT CONNECT ON DATABASE :"DBNAME" TO portal_migrator, portal_app;
GRANT USAGE ON SCHEMA portal TO portal_app;

ALTER ROLE portal_migrator SET search_path = portal;
ALTER ROLE portal_app      SET search_path = portal;
ALTER ROLE portal_app      SET statement_timeout = '15s';
ALTER ROLE portal_app      SET idle_in_transaction_session_timeout = '30s';

CREATE EXTENSION IF NOT EXISTS pg_stat_statements;
EOSQL

# Grafana: nur Lesezugriff auf die anonymisierten Sichten stats_* (Rechte vergibt Migration 015).
# Bestehende Installationen: scripts/grafana-db-role.sh (läuft in prod-setup.sh/update.sh).
if [ -s /run/secrets/grafana_db_password ]; then
  psql -v ON_ERROR_STOP=1 -v grafana_pw="$(cat /run/secrets/grafana_db_password)" \
       --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" <<'EOSQL'
CREATE ROLE portal_grafana LOGIN PASSWORD :'grafana_pw' NOSUPERUSER NOCREATEDB NOCREATEROLE CONNECTION LIMIT 10;
GRANT CONNECT ON DATABASE :"DBNAME" TO portal_grafana;
GRANT USAGE ON SCHEMA portal TO portal_grafana;
ALTER ROLE portal_grafana SET search_path = portal;
ALTER ROLE portal_grafana SET default_transaction_read_only = on;
ALTER ROLE portal_grafana SET statement_timeout = '30s';
EOSQL
fi
