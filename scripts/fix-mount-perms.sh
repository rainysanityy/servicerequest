#!/usr/bin/env bash
# Rootless Docker: Container-Benutzer (postgres 70, keycloak 1000, nginx 101) erscheinen auf dem Host als
# fremde Sub-UIDs und brauchen Lese-Rechte "other" auf die eingebundenen Repo-Verzeichnisse. Mit der
# gehärteten umask 027 legt git diese aber ohne o+r an. Inhalt ist nicht vertraulich (SQL-Init, Realm-Vorlage);
# /srv/srp ist für andere Host-Benutzer ohnehin gesperrt. Secrets/Zertifikate setzen eigene Skripte (0444 in 0700-Ordnern).
set -euo pipefail
cd "$(dirname "$0")/.."
chmod -R o+rX db/init keycloak/import
