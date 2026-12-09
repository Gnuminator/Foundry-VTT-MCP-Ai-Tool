#!/usr/bin/env bash
# Stage 25 (scripts/pi/remote/25-modules.sh) in a Debian 13 ARM64 container with no systemd: stand-ins for systemctl,
# curl (/api/status and /join), journalctl and sleep make it take its systemd path. The zips are made by make-zip.mjs
# and pinned in a pinned.json the way `rehearse.mjs archive` writes it. The container-* scenarios simulate a cut-over Pi
# (stage 24: the stack runs as containers, the units are off) with bin/fake-docker. Each scenario prints PASS or FAIL lines:
#   docker run --rm --platform linux/arm64 -v "<repo>:/repo:ro" <IMAGE> bash /repo/scripts/pi/container-test/stage25-scenarios.sh [name ...]
# DESTRUCTIVE: it wipes the Foundry data folder, the import folder and the module mirror and installs the fakes into
# /usr/local/sbin. It refuses to run anywhere but a container.
set -uo pipefail
. "$(dirname "${BASH_SOURCE[0]:-/nonexistent}")/lib.sh" || { echo "REFUSED: container-test/lib.sh not found"; exit 98; }
require_test_container


H=/repo/scripts/pi/container-test
R=/repo/scripts/pi/remote
only=" $* "
mkdir -p /opt/node24/bin /run/systemd/system
ln -sf "$(command -v node)" /opt/node24/bin/node
for f in systemctl curl journalctl sleep logger mv; do install -m 755 "$H/bin/$f" "/usr/local/sbin/$f"; done
eval "$(grep -E '^(FOUNDRY_USER|FOUNDRY_APP|FOUNDRY_DATA|TOOL_DIR|TOOL_ETC|TOOL_DATA)=' "$R/lib.sh")"
id "$FOUNDRY_USER" >/dev/null 2>&1 || useradd --system --home-dir "$FOUNDRY_DATA" --shell /usr/sbin/nologin "$FOUNDRY_USER"
MODS="$FOUNDRY_DATA/Data/modules"
IMPORT=/var/lib/foundry-import
MIRROR=/home/dietpi/module-archive
SRC=/tmp/zipsrc

fail=0
check() { # $1 name, $2 what is expected in the output (grep -E), $3 the output
  if grep -Eq -- "$2" <<<"$3"; then echo "PASS $1: $2"; else
    echo "FAIL $1: wanted /$2/"
    echo "$3" | sed 's/^/    /'
    fail=1
  fi
}
absent() { # $1 name, $2 what must not be in the output, $3 the output
  if grep -Eq -- "$2" <<<"$3"; then
    echo "FAIL $1: did not want /$2/"
    echo "$3" | sed 's/^/    /'
    fail=1
  else echo "PASS $1: no /$2/"; fi
}
same() { # $1 name, $2 what, $3 the value before, $4 the value after
  if [ "$3" = "$4" ]; then echo "PASS $1: $2 unchanged"; else
    echo "FAIL $1: $2 changed"
    fail=1
  fi
}

DK=/tmp/dk # the fake docker's state (bin/fake-docker): installed as docker only by cut_over_pi

fresh_pi() {
  rm -rf "${FOUNDRY_DATA:?}" "${FOUNDRY_APP:?}" "${TOOL_DIR:?}" "${TOOL_ETC:?}" "${TOOL_DATA:?}" "${IMPORT:?}" "${MIRROR:?}" "${SRC:?}" "${DK:?}"
  rm -f /usr/local/sbin/docker /tmp/units-off /tmp/foundry-container-down /tmp/stopfail
  rm -f /tmp/stopped-* /tmp/disabled-* /tmp/calls /tmp/status /tmp/status_rc /tmp/joinfail /tmp/join_fail /tmp/gm-counts /tmp/pins /tmp/mv_fail /tmp/mv_fail_keep /tmp/restart-hook /tmp/gm-nojoin /tmp/gm-stale /tmp/hook-done
  mkdir -p "$MODS" "$FOUNDRY_APP" "$TOOL_DIR/gm-browser" "$TOOL_ETC" "$TOOL_DATA" "$MIRROR/modules" "$SRC"
  chown -R "$FOUNDRY_USER" "$FOUNDRY_DATA"
  echo '{"version":"14.368.0"}' >"$FOUNDRY_APP/package.json"
  echo '// stand-in' >"$TOOL_DIR/gm-browser/assistant-gm.mjs"
  printf '{"active":true,"world":"curse-of-strahd","users":0}' >/tmp/status
  echo 0 >/tmp/status_rc
  echo fake-invocation-1 >/tmp/gm-invocation # the Assistant GM browser has a run whose journal says it joined
  : >/tmp/calls
  : >/tmp/pins
}

# install_old ID VERSION: a module folder as an earlier run left it (a marker file says which build it is).
install_old() {
  mkdir -p "$MODS/$1"
  printf '{"id":"%s","version":"%s"}' "$1" "$2" >"$MODS/$1/module.json"
  echo "old $2" >"$MODS/$1/marker.txt"
  chown -R "$FOUNDRY_USER" "$MODS/$1"
}

# pin ID VERSION [ENTRY...]: makes the zip in the mirror (default: module.json at the root plus a marker) and adds the pin.
pin() {
  local id="$1" version="$2" dir zip
  shift 2
  dir="$MIRROR/modules/$id/$version"
  zip="$dir/$id-$version.zip"
  mkdir -p "$dir"
  if [ "$#" -eq 0 ]; then
    set -- "module.json={\"id\":\"$id\",\"version\":\"$version\"}" "marker.txt=new $version"
  fi
  node "$H/make-zip.mjs" "$zip" "$@"
  echo "$id $version $(sha256sum "$zip" | cut -d' ' -f1)" >>/tmp/pins
}

# write_pins: pinned.json from /tmp/pins, the way rehearse.mjs archive writes the modules part.
write_pins() {
  node -e '
const fs = require("fs");
const modules = {};
for (const l of fs.readFileSync("/tmp/pins", "utf8").split("\n").filter(Boolean)) {
  const [id, version, sha256] = l.split(" ");
  modules[id] = { version, file: `modules/${id}/${version}/${id}-${version}.zip`, sha256 };
}
fs.writeFileSync(process.argv[1] + "/pinned.json", JSON.stringify({ updated: "", foundry: null, systems: {}, modules }, null, 2));
' "$MIRROR"
}

tree_hash() { (cd "$MODS" && find . -type f -exec sha256sum {} + | sort | sha256sum | cut -d' ' -f1); }
marker() { cat "$MODS/$1/marker.txt" 2>/dev/null || echo "(none)"; }

# $1 the environment words (a single string), prints the output and "exit N"
run_stage() {
  local out rc
  out="$(cd /root && cat "$R/lib.sh" "$R/lib-stack.sh" "$R/25-modules.sh" | env NO_SNAPSHOT=1 $1 bash -s 2>&1)"
  rc=$?
  printf '%s\nexit %s\n' "$out" "$rc"
}
want() { [ -z "${only// /}" ] || [[ "$only" == *" $1 "* ]]; }

# two modules to update (one nested in a folder, as zipFolder and GitHub zips do), one new, one already current
base_setup() {
  fresh_pi
  install_old alpha 1.0.0
  install_old beta 2.0.0
  install_old current 3.0.0
  pin alpha 1.1.0
  pin beta 2.1.0 'beta-2.1.0/module.json={"id":"beta","version":"2.1.0"}' 'beta-2.1.0/marker.txt=new 2.1.0'
  pin gamma 0.5.0
  pin current 3.0.0
  write_pins
}

if want dry-run; then
  base_setup
  before="$(tree_hash)"
  out="$(run_stage '')"
  check dry-run 'alpha: 1.0.0 -> 1.1.0' "$out"
  check dry-run 'beta: 2.0.0 -> 2.1.0' "$out"
  check dry-run 'gamma: not installed -> 0.5.0' "$out"
  check dry-run 'current 3.0.0: already installed' "$out"
  check dry-run 'dry run: nothing was changed' "$out"
  check dry-run "room for the run's" "$out"
  check dry-run 'exit 0' "$out"
  [ ! -e "$IMPORT/modules-stage.log" ] && echo "PASS dry-run: no log file" || { echo "FAIL dry-run: log file written"; fail=1; }
  same dry-run 'the module folders' "$before" "$(tree_hash)"
  absent dry-run 'stop foundry' "$(cat /tmp/calls)"
  [ ! -e "$IMPORT/modules-stage.state" ] && echo "PASS dry-run: no state file" || { echo "FAIL dry-run: state file written"; fail=1; }
  [ -z "$(ls -d "$FOUNDRY_DATA"/Data/.stage25-work-* "$IMPORT"/work-* 2>/dev/null)" ] && echo "PASS dry-run: work folder removed" || { echo "FAIL dry-run: work folder left"; fail=1; }
fi

if want apply; then
  base_setup
  out="$(run_stage 'APPLY=1')"
  check apply 'alpha: 1.0.0 -> 1.1.0' "$out"
  check apply 'Foundry is up' "$out"
  check apply 'the Assistant GM browser joined the world' "$out"
  check apply 'alpha 1.1.0' "$out"
  check apply 'gamma 0.5.0' "$out"
  check apply 'done: 3 module\(s\) installed' "$out"
  check apply 'exit 0' "$out"
  check apply 'new 1.1.0' "$(marker alpha)"
  check apply 'new 2.1.0' "$(marker beta)"
  check apply 'new 0.5.0' "$(marker gamma)"
  check apply 'old 3.0.0' "$(marker current)"
  prev="$(ls -d "$IMPORT"/prev-*-modules)"
  check apply 'old 1.0.0' "$(cat "$prev/alpha/marker.txt")"
  [ ! -e "$prev/gamma" ] && echo "PASS apply: gamma had no old folder" || { echo "FAIL apply: gamma in prev"; fail=1; }
  check apply 'phase=installed' "$(cat "$IMPORT/modules-stage.state")"
  check apply-log 'APPLY started' "$(cat "$IMPORT/modules-stage.log" 2>/dev/null)"
  check apply-log 'done: 3 module\(s\) installed' "$(cat "$IMPORT/modules-stage.log" 2>/dev/null)"
  check apply "^$FOUNDRY_USER\$" "$(stat -c %U "$MODS/alpha/module.json")"
  check apply 'stop foundry.service' "$(cat /tmp/calls)"
  check apply 'restart foundry.service' "$(cat /tmp/calls)"
  # a rerun finds everything at its pinned version and changes nothing
  after="$(tree_hash)"
  out="$(run_stage 'APPLY=1')"
  check apply-rerun '0 module\(s\) to change, 4 already' "$out"
  check apply-rerun 'nothing to do' "$out"
  same apply-rerun 'the module folders' "$after" "$(tree_hash)"
fi

if want undo; then
  base_setup
  out="$(run_stage 'APPLY=1')"
  check undo-setup 'exit 0' "$out"
  out="$(run_stage 'UNDO=1')"
  check undo 'alpha: 1.0.0 is back' "$out"
  check undo 'gamma: was not installed before' "$out"
  check undo 'the old module folders are back' "$out"
  check undo 'Foundry is up' "$out"
  check undo 'the Assistant GM browser joined the world' "$out"
  check undo 'alpha 1.0.0' "$out"
  check undo 'gamma: not installed, as before' "$out"
  check undo 'exit 0' "$out"
  check undo 'old 1.0.0' "$(marker alpha)"
  check undo 'old 2.0.0' "$(marker beta)"
  [ ! -e "$MODS/gamma" ] && echo "PASS undo: gamma moved aside" || { echo "FAIL undo: gamma still installed"; fail=1; }
  [ -d "$(ls -d "$IMPORT"/failed-*-modules)/gamma" ] && echo "PASS undo: gamma kept in failed-*" || { echo "FAIL undo: gamma not kept"; fail=1; }
  check undo 'phase=undone' "$(cat "$IMPORT/modules-stage.state")"
  out="$(run_stage 'UNDO=1')"
  check undo-twice 'already undone' "$out"
  check undo-twice 'exit 1' "$out"
fi

if want undo-without-run; then
  fresh_pi
  out="$(run_stage 'UNDO=1')"
  check undo-without-run 'there is no run to undo' "$out"
  check undo-without-run 'exit 1' "$out"
fi

if want join-fails; then
  base_setup
  before="$(tree_hash)"
  touch /tmp/joinfail
  out="$(run_stage 'APPLY=1')"
  check join-fails "Foundry's world did not come back" "$out"
  check join-fails 'the run did not finish' "$out"
  check join-fails 'the run did not finish: the old folders are back, Foundry and the Assistant GM browser are as they were' "$out"
  check join-fails 'alpha: 1.0.0 is back' "$out"
  check join-fails 'exit 1' "$out"
  same join-fails 'the module folders (old ones restored)' "$before" "$(tree_hash)"
  check join-fails 'phase=undone' "$(cat "$IMPORT/modules-stage.state")"
  # the trap started Foundry again as it was before the run: a second restart, after the old folders moved back
  [ "$(grep -c '^restart foundry.service' /tmp/calls)" = 2 ] && echo "PASS join-fails: Foundry restarted twice (the run, the trap)" || { echo "FAIL join-fails: restarts"; fail=1; }
  last_restart="$(grep -n '^restart foundry.service' /tmp/calls | tail -n1 | cut -d: -f1)"
  last_back="$(grep -n '^mv .*prev-.*/alpha ' /tmp/calls | tail -n1 | cut -d: -f1)"
  [ -n "$last_back" ] && [ "$last_restart" -gt "$last_back" ] && echo "PASS join-fails: the last restart is after the folders went back" || { echo "FAIL join-fails: restart order ($last_restart, $last_back)"; fail=1; }
fi

if want stop-fails; then
  # Foundry will not stop: the run dies before any folder moved, so the trap has nothing to put back (restored=1, folders_back=0)
  base_setup
  before="$(tree_hash)"
  touch /tmp/stopfail
  out="$(run_stage 'APPLY=1')"
  rm -f /tmp/stopfail
  check stop-fails 'the run did not finish: Foundry and the Assistant GM browser are as they were' "$out"
  absent stop-fails 'the old folders are back' "$out"
  check stop-fails 'exit 1' "$out"
  same stop-fails 'the module folders' "$before" "$(tree_hash)"
fi

if want gm-browser-never-joins; then
  base_setup
  before="$(tree_hash)"
  touch /tmp/gm-nojoin
  out="$(run_stage 'APPLY=1')"
  check gm-nojoin 'the Assistant GM browser did not join the world again' "$out"
  check gm-nojoin 'alpha: 1.0.0 is back' "$out"
  check gm-nojoin 'exit 1' "$out"
  same gm-nojoin 'the module folders (old ones restored)' "$before" "$(tree_hash)"
  check gm-nojoin 'phase=undone' "$(cat "$IMPORT/modules-stage.state")"
fi

if want partial-move; then
  # the move of beta's old folder fails after alpha was already replaced: the trap puts alpha back
  base_setup
  before="$(tree_hash)"
  echo beta >/tmp/mv_fail
  out="$(run_stage 'APPLY=1')"
  check partial-move 'cannot move' "$out"
  check partial-move 'alpha: 1.0.0 is back' "$out"
  check partial-move 'exit 1' "$out"
  same partial-move 'the module folders (alpha restored, beta untouched)' "$before" "$(tree_hash)"
  check partial-move 'phase=undone' "$(cat "$IMPORT/modules-stage.state")"
fi

if want downgrade-guard; then
  # actor-studio on the Pi is at aitool.13, the pin says aitool.5: refused in a dry run and with APPLY=1, nothing changes
  base_setup
  install_old actor-studio 13.0.0-aitool.13
  pin actor-studio 13.0.0-aitool.5
  write_pins
  before="$(tree_hash)"
  out="$(run_stage '')"
  check downgrade-dry 'actor-studio: refusing a downgrade: installed 13.0.0-aitool.13, pinned 13.0.0-aitool.5' "$out"
  check downgrade-dry '1 module\(s\) would be downgraded' "$out"
  check downgrade-dry 'exit 1' "$out"
  absent downgrade-dry 'dry run: nothing was changed' "$out"
  same downgrade-dry 'the module folders' "$before" "$(tree_hash)"
  [ -z "$(find "$FOUNDRY_DATA/Data" -maxdepth 1 -name '.stage25-work-*' -print -quit)" ] && echo "PASS downgrade-dry: work folder removed" || { echo "FAIL downgrade-dry: work folder left behind"; fail=1; }
  out="$(run_stage 'APPLY=1')"
  check downgrade-apply 'refusing a downgrade: installed 13.0.0-aitool.13' "$out"
  check downgrade-apply 'exit 1' "$out"
  absent downgrade-apply 'stop foundry' "$(cat /tmp/calls)"
  same downgrade-apply 'the module folders' "$before" "$(tree_hash)"
  # ONLY leaves the other module out of the check: the guard looks only at what the run would install
  out="$(run_stage 'ONLY=alpha,beta')"
  check downgrade-only 'dry run: nothing was changed' "$out"
  absent downgrade-only 'refusing a downgrade' "$out"
  # an id that is not the downgraded one does not allow it; an id not in pinned.json is refused
  out="$(run_stage 'ALLOW_DOWNGRADE=alpha')"
  check downgrade-wrong-id 'actor-studio: refusing a downgrade' "$out"
  check downgrade-wrong-id 'exit 1' "$out"
  out="$(run_stage 'ALLOW_DOWNGRADE=nosuch')"
  check downgrade-unknown-id 'refusing a downgrade' "$out"
  out="$(run_stage 'ALLOW_DOWNGRADE=actor-studio,nosuch')"
  check downgrade-unknown-id 'ALLOW_DOWNGRADE names nosuch, which is not in pinned.json' "$out"
  check downgrade-unknown-id 'exit 1' "$out"
  out="$(run_stage 'ALLOW_DOWNGRADE=bad/id')"
  check downgrade-bad-id 'ALLOW_DOWNGRADE must be comma separated module ids' "$out"
  # the allow path: dry run says so and goes on, the real run installs the older build
  out="$(run_stage 'ALLOW_DOWNGRADE=actor-studio')"
  check downgrade-allow-dry 'actor-studio: DOWNGRADE allowed by ALLOW_DOWNGRADE: installed 13.0.0-aitool.13, pinned 13.0.0-aitool.5' "$out"
  check downgrade-allow-dry 'dry run: nothing was changed' "$out"
  same downgrade-allow-dry 'the module folders' "$before" "$(tree_hash)"
  out="$(run_stage 'APPLY=1 ALLOW_DOWNGRADE=actor-studio')"
  check downgrade-allow-apply 'actor-studio 13.0.0-aitool.5' "$out"
  check downgrade-allow-apply 'exit 0' "$out"
  check downgrade-allow-apply 'new 13.0.0-aitool.5' "$(marker actor-studio)"
  # a pair that cannot be compared (a letter in the core) is refused too, and the allow path lets it through
  base_setup
  install_old actor-studio 1.4.2b
  pin actor-studio 1.4.2a
  write_pins
  before="$(tree_hash)"
  out="$(run_stage '')"
  check downgrade-uncomparable 'actor-studio: refusing: cannot compare installed 1.4.2b with pinned 1.4.2a' "$out"
  check downgrade-uncomparable 'exit 1' "$out"
  same downgrade-uncomparable 'the module folders' "$before" "$(tree_hash)"
  out="$(run_stage 'ALLOW_DOWNGRADE=actor-studio')"
  check downgrade-uncomparable-allow 'DOWNGRADE allowed by ALLOW_DOWNGRADE: installed 1.4.2b, pinned 1.4.2a' "$out"
  check downgrade-uncomparable-allow 'dry run: nothing was changed' "$out"
  # aitool.13 pinned over an installed aitool.5 is an ordinary update (numbers compare by value, not as text)
  base_setup
  install_old actor-studio 13.0.0-aitool.5
  pin actor-studio 13.0.0-aitool.13
  write_pins
  out="$(run_stage '')"
  check upgrade-prerelease 'actor-studio: 13.0.0-aitool.5 -> 13.0.0-aitool.13' "$out"
  absent upgrade-prerelease 'refusing a downgrade' "$out"
fi

if want version-mismatch; then
  # something changes alpha's module.json while Foundry starts: the read-back refuses and the old folders come back
  base_setup
  before="$(tree_hash)"
  cat >/tmp/restart-hook <<'HOOK'
#!/usr/bin/env bash
if grep -q 'new 1.1.0' /var/lib/foundry/Data/modules/alpha/marker.txt 2>/dev/null; then
  echo '{"id":"alpha","version":"9.9.9"}' >/var/lib/foundry/Data/modules/alpha/module.json
fi
HOOK
  chmod +x /tmp/restart-hook
  out="$(run_stage 'APPLY=1')"
  check version-mismatch "alpha: .*module.json says '9.9.9', not the pinned 1.1.0" "$out"
  check version-mismatch 'exit 1' "$out"
  same version-mismatch 'the module folders (old ones restored)' "$before" "$(tree_hash)"
  # UNDO reads the old versions back too
  base_setup
  out="$(run_stage 'APPLY=1')"
  check undo-mismatch-setup 'exit 0' "$out"
  cat >/tmp/restart-hook <<'HOOK'
#!/usr/bin/env bash
if grep -q 'old 1.0.0' /var/lib/foundry/Data/modules/alpha/marker.txt 2>/dev/null; then
  echo '{"id":"alpha","version":"9.9.9"}' >/var/lib/foundry/Data/modules/alpha/module.json
fi
HOOK
  chmod +x /tmp/restart-hook
  out="$(run_stage 'UNDO=1')"
  check undo-mismatch "alpha: .*module.json says '9.9.9', the run changed it from 1.0.0" "$out"
  check undo-mismatch 'do not match the state' "$out"
  check undo-mismatch 'exit 1' "$out"
fi

if want crashed-run; then
  # a run that died mid-way leaves phase=installing: a new APPLY must not rotate that state away
  base_setup
  out="$(run_stage 'APPLY=1')"
  check crashed-run-setup 'exit 0' "$out"
  sed -i 's/^phase=.*/phase=installing/' "$IMPORT/modules-stage.state"
  state_before="$(cat "$IMPORT/modules-stage.state")"
  out="$(run_stage 'APPLY=1')"
  check crashed-run 'did not finish' "$out"
  check crashed-run 'Run UNDO=1 first' "$out"
  check crashed-run 'exit 1' "$out"
  same crashed-run 'the state file' "$state_before" "$(cat "$IMPORT/modules-stage.state")"
  [ ! -e "$IMPORT/modules-stage.state.last" ] && echo "PASS crashed-run: state not rotated" || { echo "FAIL crashed-run: state rotated to .last"; fail=1; }
  out="$(run_stage '')"
  check crashed-run-dry 'WARNING: .*did not finish' "$out"
  check crashed-run-dry 'exit 0' "$out"
  out="$(run_stage 'UNDO=1')"
  check crashed-run-undo 'alpha: 1.0.0 is back' "$out"
  check crashed-run-undo 'exit 0' "$out"
  check crashed-run-undo 'old 1.0.0' "$(marker alpha)"
fi

if want foundry-stopped; then
  base_setup
  touch /tmp/stopped-foundry.service
  out="$(run_stage 'APPLY=1')"
  check foundry-stopped 'foundry.service is not running' "$out"
  check foundry-stopped 'exit 1' "$out"
  absent foundry-stopped 'stop foundry' "$(cat /tmp/calls)"
fi

if want undo-foundry-stopped; then
  # a run killed after it stopped Foundry: phase=installing, Foundry down. UNDO must work and start Foundry again.
  base_setup
  out="$(run_stage 'APPLY=1')"
  check undo-foundry-stopped-setup 'exit 0' "$out"
  sed -i 's/^phase=.*/phase=installing/' "$IMPORT/modules-stage.state"
  touch /tmp/stopped-foundry.service /tmp/stopped-foundry-ai-tool-gm-browser.service # a killed run left both down
  : >/tmp/calls
  out="$(run_stage 'UNDO=1')"
  check undo-foundry-stopped 'alpha: 1.0.0 is back' "$out"
  check undo-foundry-stopped 'Foundry is up' "$out"
  check undo-foundry-stopped 'the Assistant GM browser joined the world' "$out"
  check undo-foundry-stopped 'exit 0' "$out"
  check undo-foundry-stopped 'old 1.0.0' "$(marker alpha)"
  check undo-foundry-stopped 'restart foundry.service' "$(cat /tmp/calls)"
  check undo-foundry-stopped 'start foundry-ai-tool-gm-browser.service' "$(cat /tmp/calls)"
fi

if want undo-gm-browser-disabled; then
  # the Assistant GM browser is stopped and not enabled (switched off on purpose): UNDO leaves it alone
  base_setup
  out="$(run_stage 'APPLY=1')"
  check undo-gm-disabled-setup 'exit 0' "$out"
  touch /tmp/stopped-foundry.service /tmp/stopped-foundry-ai-tool-gm-browser.service /tmp/disabled-foundry-ai-tool-gm-browser.service
  : >/tmp/calls
  out="$(run_stage 'UNDO=1')"
  check undo-gm-disabled 'alpha: 1.0.0 is back' "$out"
  check undo-gm-disabled 'Foundry is started again \(the Assistant GM browser was not enabled\)' "$out"
  check undo-gm-disabled 'exit 0' "$out"
  absent undo-gm-disabled 'start foundry-ai-tool-gm-browser' "$(cat /tmp/calls)"
fi

if want apply-gm-browser-stopped; then
  # the Assistant GM browser was stopped before the run: the run does not start it, and does not wait for its join
  base_setup
  touch /tmp/stopped-foundry-ai-tool-gm-browser.service
  out="$(run_stage 'APPLY=1')"
  check apply-gm-stopped 'done: 3 module\(s\) installed' "$out"
  check apply-gm-stopped 'exit 0' "$out"
  absent apply-gm-stopped 'the Assistant GM browser joined' "$out"
  absent apply-gm-stopped 'start foundry-ai-tool-gm-browser' "$(cat /tmp/calls)"
fi

if want undo-no-world; then
  # Foundry runs but no world is open (a module kept it from launching): UNDO does not wait 120 s for one
  base_setup
  out="$(run_stage 'APPLY=1')"
  check undo-no-world-setup 'exit 0' "$out"
  touch /tmp/join_fail
  out="$(run_stage 'UNDO=1')"
  check undo-no-world 'alpha: 1.0.0 is back' "$out"
  check undo-no-world 'no world answered before the restart' "$out"
  check undo-no-world 'exit 0' "$out"
  check undo-no-world 'old 1.0.0' "$(marker alpha)"
fi

if want undo-restore-fails; then
  # a move fails while UNDO puts the folders back: no "is back" for it, exit 1, the phase is not undone, a second UNDO finishes
  base_setup
  out="$(run_stage 'APPLY=1')"
  check undo-restore-fails-setup 'exit 0' "$out"
  # the failure stays for the whole run: UNDO's exit trap retries the restore, and a one-shot failure would let it succeed
  echo alpha >/tmp/mv_fail
  touch /tmp/mv_fail_keep
  out="$(run_stage 'UNDO=1')"
  rm -f /tmp/mv_fail /tmp/mv_fail_keep
  check undo-restore-fails 'cannot move' "$out"
  check undo-restore-fails 'putting the folders back did not finish' "$out"
  absent undo-restore-fails 'alpha: 1.0.0 is back' "$out"
  check undo-restore-fails 'NOT every old folder is back' "$out"
  absent undo-restore-fails 'are as they were' "$out"
  absent undo-restore-fails 'the old folders are back' "$out"
  check undo-restore-fails 'exit 1' "$out"
  absent undo-restore-fails 'phase=undone' "$(cat "$IMPORT/modules-stage.state")"
  check undo-restore-fails 'phase=installing' "$(cat "$IMPORT/modules-stage.state")"
  : >/tmp/calls
  out="$(run_stage 'APPLY=1')"
  check undo-restore-fails-apply 'Run UNDO=1 first' "$out"
  absent undo-restore-fails-apply 'stop foundry' "$(cat /tmp/calls)"
  check undo-restore-fails-apply 'exit 1' "$out"
  out="$(run_stage 'UNDO=1')"
  check undo-restore-second 'alpha: 1.0.0 is back' "$out"
  check undo-restore-second 'exit 0' "$out"
  check undo-restore-second 'old 1.0.0' "$(marker alpha)"
  check undo-restore-second 'phase=undone' "$(cat "$IMPORT/modules-stage.state")"
fi

if want undo-restore-oneshot; then
  # a move fails once while UNDO puts the folders back: the exit trap does not retry on its own, the messages stay true
  # (phase=installing, a new APPLY refused) and the second UNDO does the whole job, read-back included
  base_setup
  out="$(run_stage 'APPLY=1')"
  check undo-restore-oneshot-setup 'exit 0' "$out"
  echo alpha >/tmp/mv_fail
  out="$(run_stage 'UNDO=1')"
  check undo-restore-oneshot 'cannot move' "$out"
  check undo-restore-oneshot 'exit 1' "$out"
  absent undo-restore-oneshot 'alpha: 1.0.0 is back' "$out"
  check undo-restore-oneshot 'phase=installing' "$(cat "$IMPORT/modules-stage.state")"
  out="$(run_stage 'UNDO=1')"
  check undo-restore-oneshot-second 'alpha: 1.0.0 is back' "$out"
  check undo-restore-oneshot-second 'exit 0' "$out"
  check undo-restore-oneshot-second 'Foundry is up' "$out"
  check undo-restore-oneshot-second 'old 1.0.0' "$(marker alpha)"
  check undo-restore-oneshot-second 'phase=undone' "$(cat "$IMPORT/modules-stage.state")"
fi

if want trap-restore-fails; then
  # the run fails (no world after the restart) and a move fails in the exit trap: the phase stays installing, a new APPLY is
  # refused, and UNDO=1 finishes the restore
  base_setup
  touch /tmp/joinfail
  cat >/tmp/restart-hook <<'HOOK'
#!/usr/bin/env bash
[ -f /tmp/hook-done ] && exit 0
touch /tmp/hook-done
echo alpha >/tmp/mv_fail
HOOK
  chmod +x /tmp/restart-hook
  out="$(run_stage 'APPLY=1')"
  check trap-restore-fails "Foundry's world did not come back" "$out"
  check trap-restore-fails 'NOT every old folder is back' "$out"
  check trap-restore-fails 'exit 1' "$out"
  check trap-restore-fails 'phase=installing' "$(cat "$IMPORT/modules-stage.state")"
  rm -f /tmp/joinfail
  out="$(run_stage 'APPLY=1')"
  check trap-restore-fails-rerun 'Run UNDO=1 first' "$out"
  check trap-restore-fails-rerun 'exit 1' "$out"
  out="$(run_stage 'UNDO=1')"
  check trap-restore-fails-undo 'alpha: 1.0.0 is back' "$out"
  check trap-restore-fails-undo 'exit 0' "$out"
  check trap-restore-fails-undo 'old 1.0.0' "$(marker alpha)"
fi

if want stale-join-line; then
  # the Assistant GM browser's journal has the joined line only from the run before the restart: it must not count
  base_setup
  before="$(tree_hash)"
  touch /tmp/gm-stale
  out="$(run_stage 'APPLY=1')"
  check stale-join-line 'the Assistant GM browser did not join the world again' "$out"
  check stale-join-line 'alpha: 1.0.0 is back' "$out"
  check stale-join-line 'exit 1' "$out"
  same stale-join-line 'the module folders (old ones restored)' "$before" "$(tree_hash)"
fi

if want only-awk; then
  base_setup
  out="$(run_stage 'ONLY=alpha,nosuch')"
  check only-awk 'ONLY names nosuch, which is not in pinned.json' "$out"
  check only-awk 'exit 1' "$out"
  out="$(run_stage 'ONLY=alpha')"
  check only-awk-ok '1 module\(s\) to change' "$out"
  check only-awk-ok 'exit 0' "$out"
fi

if want bad-sha; then
  base_setup
  printf 'tampered' >>"$MIRROR/modules/alpha/1.1.0/alpha-1.1.0.zip"
  before="$(tree_hash)"
  out="$(run_stage 'APPLY=1')"
  check bad-sha "alpha: the zip's sha256 is" "$out"
  check bad-sha 'Nothing was changed' "$out"
  check bad-sha 'exit 1' "$out"
  same bad-sha 'the module folders' "$before" "$(tree_hash)"
  absent bad-sha 'stop foundry' "$(cat /tmp/calls)"
fi

if want bad-entry; then
  base_setup
  pin delta 1.0.0 'module.json={"id":"delta","version":"1.0.0"}' '../escape.txt=x'
  write_pins
  out="$(run_stage 'APPLY=1')"
  check bad-entry 'delta: the zip has an entry outside its folder' "$out"
  check bad-entry 'exit 1' "$out"
  # the entry is refused before anything is unpacked: no escape.txt anywhere under the Foundry data or the import folder
  [ -z "$(find "$FOUNDRY_DATA" "$IMPORT" -name escape.txt 2>/dev/null)" ] && echo "PASS bad-entry: nothing written outside" || { echo "FAIL bad-entry: escape.txt exists"; fail=1; }
  absent bad-entry 'stop foundry' "$(cat /tmp/calls)"
fi

if want link-in-zip; then
  base_setup
  pin delta 1.0.0 'module.json={"id":"delta","version":"1.0.0"}' 'L:evil=/etc/passwd'
  write_pins
  out="$(run_stage 'APPLY=1')"
  check link-in-zip 'delta: the zip holds a link' "$out"
  check link-in-zip 'exit 1' "$out"
  absent link-in-zip 'stop foundry' "$(cat /tmp/calls)"
fi

if want link-in-large-zip; then
  # the link comes first among thousands of entries: a check that stops reading early (grep -q under pipefail) failed open
  base_setup
  entries=('L:evil=/etc/passwd' 'module.json={"id":"delta","version":"1.0.0"}')
  for i in $(seq 1 3000); do entries+=("f$i.txt=x"); done
  pin delta 1.0.0 "${entries[@]}"
  write_pins
  out="$(run_stage 'APPLY=1')"
  check link-in-large-zip 'delta: the zip holds a link' "$out"
  check link-in-large-zip 'exit 1' "$out"
  absent link-in-large-zip 'stop foundry' "$(cat /tmp/calls)"
fi

if want wrong-version; then
  base_setup
  pin delta 1.0.0 'module.json={"id":"delta","version":"9.9.9"}'
  write_pins
  out="$(run_stage 'APPLY=1')"
  check wrong-version "delta: the zip's module.json says version '9.9.9', the pin says 1.0.0" "$out"
  check wrong-version 'exit 1' "$out"
  absent wrong-version 'stop foundry' "$(cat /tmp/calls)"
fi

if want wrong-id; then
  base_setup
  pin delta 1.0.0 'module.json={"id":"other","version":"1.0.0"}'
  write_pins
  out="$(run_stage 'APPLY=1')"
  check wrong-id "delta: the zip holds module 'other'" "$out"
  check wrong-id 'exit 1' "$out"
fi

if want bad-pin; then
  base_setup
  node -e '
const fs = require("fs");
const p = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
p.modules["../evil"] = { version: "1.0.0", file: "modules/../evil/1.0.0/x.zip", sha256: "0".repeat(64) };
fs.writeFileSync(process.argv[1], JSON.stringify(p));
' "$MIRROR/pinned.json"
  out="$(run_stage 'APPLY=1')"
  check bad-pin "'../evil' is not a safe module id" "$out"
  check bad-pin 'exit 1' "$out"
  absent bad-pin 'stop foundry' "$(cat /tmp/calls)"
  base_setup
  node -e '
const fs = require("fs");
const p = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
p.modules.alpha.file = "../../etc/passwd";
fs.writeFileSync(process.argv[1], JSON.stringify(p));
' "$MIRROR/pinned.json"
  out="$(run_stage 'APPLY=1')"
  check bad-pin-file "alpha: the pin's file is" "$out"
  check bad-pin-file 'exit 1' "$out"
fi

if want skipped; then
  base_setup
  pin foundry-mcp-bridge 9.0.0
  pin aitool-content 1.0.0
  write_pins
  out="$(run_stage '')"
  check skipped 'foundry-mcp-bridge is pinned, but it is not installed by this stage' "$out"
  check skipped 'aitool-content is pinned, but it is not installed by this stage' "$out"
  check skipped 'exit 0' "$out"
fi

if want only; then
  base_setup
  out="$(run_stage 'APPLY=1 ONLY=alpha')"
  check only '1 module\(s\) to change' "$out"
  check only 'new 1.1.0' "$(marker alpha)"
  check only 'old 2.0.0' "$(marker beta)"
  out="$(run_stage 'ONLY=nosuch')"
  check only-unknown 'ONLY names nosuch' "$out"
  check only-unknown 'exit 1' "$out"
fi

if want players-online; then
  base_setup
  printf '{"active":true,"world":"curse-of-strahd","users":3}' >/tmp/status # the joined Assistant GM browser is one of them
  before="$(tree_hash)"
  out="$(run_stage 'APPLY=1')"
  check players-online '2 player\(s\) are online' "$out"
  check players-online 'exit 1' "$out"
  same players-online 'the module folders' "$before" "$(tree_hash)"
  absent players-online 'stop foundry' "$(cat /tmp/calls)"
  # the dry run does not care who is online
  out="$(run_stage '')"
  check players-online-dry 'dry run: nothing was changed' "$out"
fi

if want no-mirror; then
  fresh_pi
  rm -rf "${MIRROR:?}"
  out="$(run_stage '')"
  check no-mirror "no folder $MIRROR" "$out"
  check no-mirror 'exit 1' "$out"
  fresh_pi
  out="$(run_stage '')"
  check no-pinned-file "no $MIRROR/pinned.json" "$out"
  fresh_pi
  echo '{"modules":{}}' >"$MIRROR/pinned.json"
  out="$(run_stage '')"
  check no-pins 'pins no module' "$out"
fi

if want zip-missing; then
  base_setup
  rm "$MIRROR/modules/alpha/1.1.0/alpha-1.1.0.zip"
  out="$(run_stage 'APPLY=1')"
  check zip-missing 'alpha: no file' "$out"
  check zip-missing 'exit 1' "$out"
fi

if want kit-up; then
  base_setup
  echo up >"$TOOL_DATA/kit-session.env"
  out="$(run_stage 'APPLY=1')"
  check kit-up 'a kit session is up' "$out"
  check kit-up 'exit 1' "$out"
fi

if want bad-env; then
  base_setup
  out="$(run_stage 'APPLY=yes')"
  check bad-apply 'APPLY must be 1 or left out' "$out"
  out="$(run_stage 'APPLY=1 UNDO=1')"
  check both 'pick one' "$out"
  out="$(run_stage 'MIRROR=relative/path')"
  check bad-mirror 'MIRROR must be an absolute path' "$out"
fi

if want old-driver; then
  base_setup
  echo '{"version":"14.369.0"}' >"$FOUNDRY_APP/package.json"
  out="$(run_stage 'APPLY=1')"
  check old-driver 'only types the name' "$out"
  check old-driver 'exit 1' "$out"
  absent old-driver 'stop foundry' "$(cat /tmp/calls)"
  echo 'await name.selectOption({ label: user });' >"$TOOL_DIR/gm-browser/assistant-gm.mjs"
  out="$(run_stage '')"
  check new-driver 'dry run: nothing was changed' "$out"
fi

# ---- a cut-over Pi (stage 24): the stack runs as containers, the units are off ------------------------------------------
# bin/fake-docker answers ps by label and records stop, start, restart, inspect and logs in /tmp/calls next to systemctl's.
# The stage must never start, restart, stop or enable a unit there, and must put the containers back as they were.
cut_over_pi() {
  base_setup
  install -m 755 "$H/bin/fake-docker" /usr/local/sbin/docker
  mkdir -p "$DK/c"
  local s
  for s in foundry bridge dashboard gm-browser; do echo running >"$DK/c/$s"; done
  echo "1 [assistant-gm] joined world curse-of-strahd as Assistant GM (GM: true, module active: true)" >"$DK/log-gm-browser"
  : >"$DK/log-foundry"
  touch /tmp/units-off
}
cstate() { cat "$DK/c/$1" 2>/dev/null || echo none; }
line_of() { grep -n -- "$1" /tmp/calls | head -n1 | cut -d: -f1; }
unit_changes() { grep -E '^(start|restart|stop|enable|try-restart|daemon-reload) ' /tmp/calls || true; }
container_changes() { grep -E '^docker (stop|start|restart|rm|compose|update|kill|run)' /tmp/calls || true; }

if want container-dry-run; then
  cut_over_pi
  before="$(tree_hash)"
  out="$(run_stage '')"
  check container-dry-run 'alpha: 1.0.0 -> 1.1.0' "$out"
  check container-dry-run 'dry run: nothing was changed' "$out"
  check container-dry-run 'exit 0' "$out"
  same container-dry-run 'the module folders' "$before" "$(tree_hash)"
  absent container-dry-run 'docker (stop|start|restart)' "$(cat /tmp/calls)"
  absent container-dry-run '.' "$(unit_changes)"
  [ ! -e "$IMPORT/modules-stage.state" ] && echo "PASS container-dry-run: no state file" || { echo "FAIL container-dry-run: state file written"; fail=1; }
fi

if want container-apply; then
  cut_over_pi
  out="$(run_stage 'APPLY=1')"
  check container-apply 'alpha: 1.0.0 -> 1.1.0' "$out"
  check container-apply 'Foundry is up' "$out"
  check container-apply 'the Assistant GM browser joined the world' "$out"
  check container-apply 'alpha 1.1.0' "$out"
  check container-apply 'done: 3 module\(s\) installed' "$out"
  check container-apply 'exit 0' "$out"
  check container-apply 'new 1.1.0' "$(marker alpha)"
  check container-apply 'new 0.5.0' "$(marker gamma)"
  check container-apply 'phase=installed' "$(cat "$IMPORT/modules-stage.state")"
  check container-apply 'docker stop cid-gm-browser' "$(cat /tmp/calls)"
  check container-apply 'docker stop cid-foundry' "$(cat /tmp/calls)"
  check container-apply 'docker restart cid-foundry' "$(cat /tmp/calls)"
  check container-apply 'docker start cid-gm-browser' "$(cat /tmp/calls)"
  [ "$(line_of 'docker stop cid-gm-browser')" -lt "$(line_of 'docker stop cid-foundry')" ] && echo "PASS container-apply: the browser stops before Foundry" || { echo "FAIL container-apply: stop order"; fail=1; }
  [ "$(line_of 'docker stop cid-foundry')" -lt "$(line_of 'docker restart cid-foundry')" ] && echo "PASS container-apply: Foundry restarts after it stopped" || { echo "FAIL container-apply: restart order"; fail=1; }
  [ "$(line_of 'docker restart cid-foundry')" -lt "$(line_of 'docker start cid-gm-browser')" ] && echo "PASS container-apply: the browser starts after Foundry" || { echo "FAIL container-apply: start order"; fail=1; }
  absent container-apply '.' "$(unit_changes)"
  absent container-apply 'docker (rm|compose|update|kill|run)' "$(container_changes)"
  absent container-apply 'cid-(bridge|dashboard)' "$(container_changes)"
  same container-apply 'the foundry container' running "$(cstate foundry)"
  same container-apply 'the gm-browser container' running "$(cstate gm-browser)"
  # a rerun changes nothing and leaves the containers alone
  : >/tmp/calls
  out="$(run_stage 'APPLY=1')"
  check container-apply-rerun 'nothing to do' "$out"
  absent container-apply-rerun '.' "$(container_changes)"
fi

if want container-gm-stopped; then
  # the Assistant GM browser container was stopped before the run: the run leaves it stopped and does not wait for its join
  cut_over_pi
  echo exited >"$DK/c/gm-browser"
  out="$(run_stage 'APPLY=1')"
  check container-gm-stopped 'done: 3 module\(s\) installed' "$out"
  check container-gm-stopped 'exit 0' "$out"
  absent container-gm-stopped 'the Assistant GM browser joined' "$out"
  absent container-gm-stopped 'docker start' "$(cat /tmp/calls)"
  same container-gm-stopped 'the gm-browser container' exited "$(cstate gm-browser)"
fi

if want container-join-fails; then
  # Foundry's world does not come back: the old folders return and both containers are started as they were
  cut_over_pi
  before="$(tree_hash)"
  touch /tmp/joinfail
  out="$(run_stage 'APPLY=1')"
  check container-join-fails "Foundry's world did not come back" "$out"
  check container-join-fails 'the old folders are back, Foundry and the Assistant GM browser are as they were' "$out"
  check container-join-fails 'alpha: 1.0.0 is back' "$out"
  check container-join-fails 'docker logs --tail 50' "$out"
  check container-join-fails 'exit 1' "$out"
  same container-join-fails 'the module folders (old ones restored)' "$before" "$(tree_hash)"
  check container-join-fails 'phase=undone' "$(cat "$IMPORT/modules-stage.state")"
  [ "$(grep -c '^docker restart cid-foundry' /tmp/calls)" = 2 ] && echo "PASS container-join-fails: Foundry restarted twice (the run, the trap)" || { echo "FAIL container-join-fails: restarts"; fail=1; }
  last_restart="$(grep -n '^docker restart cid-foundry' /tmp/calls | tail -n1 | cut -d: -f1)"
  last_back="$(grep -n '^mv .*prev-.*/alpha ' /tmp/calls | tail -n1 | cut -d: -f1)"
  [ -n "$last_back" ] && [ "$last_restart" -gt "$last_back" ] && echo "PASS container-join-fails: the last restart is after the folders went back" || { echo "FAIL container-join-fails: restart order ($last_restart, $last_back)"; fail=1; }
  [ "$(cstate foundry)" = running ] && [ "$(cstate gm-browser)" = running ] && echo "PASS container-join-fails: both containers run again" || { echo "FAIL container-join-fails: container states"; fail=1; }
  absent container-join-fails '.' "$(unit_changes)"
  absent container-join-fails 'docker (rm|compose|update|kill|run)' "$(container_changes)"
fi

if want container-readback-fails; then
  # a module.json that changed while Foundry started: the read-back refuses, the old folders and both containers come back
  cut_over_pi
  before="$(tree_hash)"
  cat >/tmp/restart-hook <<'HOOK'
#!/usr/bin/env bash
if grep -q 'new 1.1.0' /var/lib/foundry/Data/modules/alpha/marker.txt 2>/dev/null; then
  echo '{"id":"alpha","version":"9.9.9"}' >/var/lib/foundry/Data/modules/alpha/module.json
fi
HOOK
  chmod +x /tmp/restart-hook
  out="$(run_stage 'APPLY=1')"
  check container-readback-fails "alpha: .*module.json says '9.9.9', not the pinned 1.1.0" "$out"
  check container-readback-fails 'alpha: 1.0.0 is back' "$out"
  check container-readback-fails 'as they were' "$out"
  check container-readback-fails 'exit 1' "$out"
  same container-readback-fails 'the module folders (old ones restored)' "$before" "$(tree_hash)"
  [ "$(grep -c '^docker restart cid-foundry' /tmp/calls)" = 2 ] && echo "PASS container-readback-fails: Foundry restarted again by the trap" || { echo "FAIL container-readback-fails: restarts"; fail=1; }
  [ "$(cstate foundry)" = running ] && [ "$(cstate gm-browser)" = running ] && echo "PASS container-readback-fails: both containers run again" || { echo "FAIL container-readback-fails: container states"; fail=1; }
  absent container-readback-fails '.' "$(unit_changes)"
fi

if want container-stop-fails; then
  # Foundry's container cannot be stopped: nothing moved, the trap starts the containers as they were
  cut_over_pi
  before="$(tree_hash)"
  touch /tmp/stopfail
  out="$(run_stage 'APPLY=1')"
  rm -f /tmp/stopfail
  check container-stop-fails 'the run did not finish: Foundry and the Assistant GM browser are as they were' "$out"
  check container-stop-fails 'exit 1' "$out"
  same container-stop-fails 'the module folders' "$before" "$(tree_hash)"
  absent container-stop-fails '.' "$(unit_changes)"
  [ "$(cstate foundry)" = running ] && [ "$(cstate gm-browser)" = running ] && echo "PASS container-stop-fails: both containers run again" || { echo "FAIL container-stop-fails: container states"; fail=1; }
fi

if want container-gm-nojoin; then
  cut_over_pi
  before="$(tree_hash)"
  touch /tmp/gm-nojoin
  out="$(run_stage 'APPLY=1')"
  check container-gm-nojoin 'the Assistant GM browser did not join the world again' "$out"
  check container-gm-nojoin 'docker logs --tail 50' "$out"
  check container-gm-nojoin 'alpha: 1.0.0 is back' "$out"
  check container-gm-nojoin 'exit 1' "$out"
  same container-gm-nojoin 'the module folders (old ones restored)' "$before" "$(tree_hash)"
fi

if want container-undo; then
  cut_over_pi
  out="$(run_stage 'APPLY=1')"
  check container-undo-setup 'exit 0' "$out"
  : >/tmp/calls
  out="$(run_stage 'UNDO=1')"
  check container-undo 'alpha: 1.0.0 is back' "$out"
  check container-undo 'gamma: was not installed before' "$out"
  check container-undo 'Foundry is up' "$out"
  check container-undo 'the Assistant GM browser joined the world' "$out"
  check container-undo 'alpha 1.0.0' "$out"
  check container-undo 'exit 0' "$out"
  check container-undo 'old 1.0.0' "$(marker alpha)"
  check container-undo 'phase=undone' "$(cat "$IMPORT/modules-stage.state")"
  check container-undo 'docker stop cid-gm-browser' "$(cat /tmp/calls)"
  check container-undo 'docker stop cid-foundry' "$(cat /tmp/calls)"
  check container-undo 'docker restart cid-foundry' "$(cat /tmp/calls)"
  [ "$(line_of 'docker stop cid-foundry')" -lt "$(line_of 'docker restart cid-foundry')" ] && echo "PASS container-undo: Foundry restarts after the folders went back" || { echo "FAIL container-undo: order"; fail=1; }
  absent container-undo '.' "$(unit_changes)"
  absent container-undo 'docker (rm|compose|update|kill|run)' "$(container_changes)"
  # a killed run left both containers down (phase=installing): UNDO starts them again
  out="$(run_stage 'APPLY=1')"
  check container-undo-killed-setup 'exit 0' "$out"
  sed -i 's/^phase=.*/phase=installing/' "$IMPORT/modules-stage.state"
  echo exited >"$DK/c/foundry"
  echo exited >"$DK/c/gm-browser"
  touch /tmp/foundry-container-down
  : >/tmp/calls
  out="$(run_stage 'UNDO=1')"
  check container-undo-killed 'alpha: 1.0.0 is back' "$out"
  check container-undo-killed 'Foundry is up' "$out"
  check container-undo-killed 'the Assistant GM browser joined the world' "$out"
  check container-undo-killed 'exit 0' "$out"
  check container-undo-killed 'docker restart cid-foundry' "$(cat /tmp/calls)"
  check container-undo-killed 'docker start cid-gm-browser' "$(cat /tmp/calls)"
  absent container-undo-killed '.' "$(unit_changes)"
fi

if want container-players-online; then
  cut_over_pi
  printf '{"active":true,"world":"curse-of-strahd","users":3}' >/tmp/status # the joined Assistant GM browser is one of them
  before="$(tree_hash)"
  out="$(run_stage 'APPLY=1')"
  check container-players-online '2 player\(s\) are online' "$out"
  check container-players-online 'exit 1' "$out"
  same container-players-online 'the module folders' "$before" "$(tree_hash)"
  absent container-players-online 'docker (stop|start|restart)' "$(cat /tmp/calls)"
  # UNDO is refused the same way, before anything stops
  printf '{"active":true,"world":"curse-of-strahd","users":0}' >/tmp/status
  out="$(run_stage 'APPLY=1')"
  check container-players-online-undo-setup 'exit 0' "$out"
  printf '{"active":true,"world":"curse-of-strahd","users":3}' >/tmp/status
  : >/tmp/calls
  out="$(run_stage 'UNDO=1')"
  check container-players-online-undo '2 player\(s\) are online' "$out"
  check container-players-online-undo 'exit 1' "$out"
  absent container-players-online-undo 'docker (stop|start|restart)' "$(cat /tmp/calls)"
fi

if want container-foundry-stopped; then
  cut_over_pi
  echo exited >"$DK/c/foundry"
  touch /tmp/foundry-container-down
  out="$(run_stage 'APPLY=1')"
  check container-foundry-stopped 'the foundry container is not running' "$out"
  check container-foundry-stopped 'exit 1' "$out"
  absent container-foundry-stopped 'docker (stop|start|restart)' "$(cat /tmp/calls)"
fi

if want container-module-problem; then
  cut_over_pi
  touch "$DK/badline"
  out="$(run_stage 'APPLY=1')"
  check container-module-problem "Foundry's log since the start mentions a module problem" "$out"
  check container-module-problem 'module foo failed to load' "$out"
  check container-module-problem 'exit 0' "$out"
fi

if want container-mixed; then
  # a unit running next to the containers (a mixed state) is refused first thing
  cut_over_pi
  rm -f /tmp/units-off
  before="$(tree_hash)"
  out="$(run_stage 'APPLY=1')"
  check container-mixed 'runs next to the containers' "$out"
  check container-mixed 'exit 1' "$out"
  same container-mixed 'the module folders' "$before" "$(tree_hash)"
  absent container-mixed 'docker (stop|start|restart)' "$(cat /tmp/calls)"
fi

[ "$fail" = 0 ] && echo "ALL PASSED" || echo "FAIL: see above"
exit "$fail"
