#!/usr/bin/env bash
# =============================================================================
# Holt die von der CI gebauten Bündel (Branch "prebuilt") für Netze ohne npm-Zugang.
#   backend/prebuilt.tar.gz  – dist + Produktions-node_modules (Build + Tests liefen in der CI)
#   frontend/prebuilt.tar.gz – fertiges dist
# Die Bündel passen nur, wenn backend/ und frontend/ exakt dem Stand entsprechen, aus dem
# die CI gebaut hat (Vergleich der Git-Tree-Hashes). Bezug über github.com wie git pull.
#   ./scripts/fetch-prebuilt.sh          # holen
#   ./scripts/fetch-prebuilt.sh --clean  # entfernen (wieder mit npm bauen)
# =============================================================================
set -euo pipefail
cd "$(dirname "$0")/.."

if [[ "${1:-}" == "--clean" ]]; then
  rm -f backend/prebuilt.tar.gz frontend/prebuilt.tar.gz
  exit 0
fi

git fetch -q --depth 1 origin prebuilt
ref=FETCH_HEAD
want_backend=$(git rev-parse HEAD:backend)
want_frontend=$(git rev-parse HEAD:frontend)
have_backend=$(git show "$ref:backend.tree")
have_frontend=$(git show "$ref:frontend.tree")

if [[ "$want_backend" != "$have_backend" || "$want_frontend" != "$have_frontend" ]]; then
  echo "FEHLER: Das CI-Bündel passt nicht zum lokalen Stand." >&2
  echo "        Lokal:  backend $want_backend, frontend $want_frontend" >&2
  echo "        Bündel: backend $have_backend, frontend $have_frontend (aus $(git show "$ref:SOURCE_COMMIT"))" >&2
  echo "        Nach einem neuen Commit braucht die CI einige Minuten – 'git pull' und erneut versuchen." >&2
  exit 1
fi

git show "$ref:backend.tar.gz"  > backend/prebuilt.tar.gz
git show "$ref:frontend.tar.gz" > frontend/prebuilt.tar.gz
( cd backend && sha256sum -c --quiet <(git show "$ref:backend.tar.gz.sha256") )
( cd frontend && sha256sum -c --quiet <(git show "$ref:frontend.tar.gz.sha256") )
echo "CI-Bündel geholt (Stand $(git show "$ref:SOURCE_COMMIT" | cut -c1-7))."
