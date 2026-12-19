# shellcheck shell=bash
# Gemeinsame Hilfe der Betriebsskripte: "dc …" statt "docker compose …".
# AlmaLinux + Podman: Aufrufe gehen über scripts/quadlet-ctl an die systemd-Dienste (Quadlet).
# Bestandsserver mit rootless Docker und Entwicklung: unverändert an "docker compose".
# Einbinden NACH dem Wechsel in den Projektordner:  source "$(dirname "$0")/dc.sh"
DC_QC="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/quadlet-ctl"
dc() { "$DC_QC" compose "$@"; }
# Laufzeit: podman oder docker (für cp/inspect, die es in compose nicht gibt)
dc_runtime() {
  if [[ -d "${XDG_CONFIG_HOME:-$HOME/.config}/containers/systemd/srp" ]] || ! command -v docker >/dev/null 2>&1; then
    echo podman
  else
    echo docker
  fi
}
# Zustand aller Dienste, eine Zeile je Dienst: "dienst zustand health" (zustand running|exited, health leer wenn ohne Prüfung)
dc_states() {
  if [[ "$(dc_runtime)" == podman ]]; then
    "$DC_QC" ps | awk 'NR > 1 { h = $2
      if (h == "stopped" || h == "done" || h == "failed" || h == "inactive") print $1, "exited", ""
      else if (h == "none") print $1, "running", ""
      else print $1, "running", h }'
  else
    docker compose ps --format '{{.Service}} {{.State}} {{.Health}}'
  fi
}
