#!/usr/bin/env bash
# Rebuild drill helper (docs/dev/pi/backups-and-storage.md, "Rebuild drill"), runs inside the drill container.
# Starts Syncthing for stages 20, 21 and 31, the way the Pi runs it:
#   unit     the host unit that stage 7 wrote (run-unit.sh), as the Pi does until stage 24 MODE=syncthing
#   compose  the Compose service `syncthing` (deploy/pi/compose.yml): the same flags, environment and home, as the foundry user.
#            The drill container has no Docker, so the daemon is started by hand from the compose command, not from a unit
#            file (stage 7 writes none when Syncthing is a container). The flags must equal compose.yml's command: a test
#            (scripts/pi/drill-start-syncthing.test.mjs) compares them.
# Usage: start-syncthing.sh unit|compose        DRY_RUN=1 prints the command and starts nothing.
set -euo pipefail

side="${1:?usage: start-syncthing.sh unit|compose}"
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
tool_data="${TOOL_DATA:-/var/lib/foundry-ai-tool}"
user="${FOUNDRY_USER:-foundry}"

case "$side" in
unit)
  if [ "${DRY_RUN:-}" = 1 ]; then
    echo "run-unit.sh foundry-ai-tool-syncthing"
    exit 0
  fi
  exec bash "$here/run-unit.sh" foundry-ai-tool-syncthing
  ;;
compose)
  cmd=(runuser -u "$user" -- env "HOME=$tool_data" STNOUPGRADE=1 STGUIADDRESS=127.0.0.1:8384
    syncthing serve --no-browser --no-restart --no-default-folder --skip-port-probing --no-upgrade
    "--home=$tool_data/syncthing" --gui-address=127.0.0.1:8384)
  if [ "${DRY_RUN:-}" = 1 ]; then
    echo "${cmd[*]}"
    exit 0
  fi
  mkdir -p /drill
  nohup "${cmd[@]}" >/drill/syncthing.out 2>&1 </dev/null &
  echo "started Syncthing the Compose way as $user (pid $!), log /drill/syncthing.out"
  ;;
*)
  echo "usage: start-syncthing.sh unit|compose" >&2
  exit 2
  ;;
esac
