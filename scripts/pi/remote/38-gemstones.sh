#!/usr/bin/env bash
# Stage 38: the Gemstones pack (backlog gem-pack; the user, 2026-12-17). Adds the player-visible world pack world.gemstones
# ("Gemstones") to the running world: the 52 PHB 2014 gems (the seven-book filter keeps DDB Importer's copies out, so players
# found no Diamond) plus Diamond (300 gp), Diamond (500 gp), Diamond (1,000 gp) and Diamond dust (100 gp) for the spell
# components of Revivify, Raise Dead, Resurrection, Greater Restoration and Stoneskin. Names, prices and icons only.
# It is the checks in front of gm-script.sh, which runs scripts/pi/remote/gemstones.js in the running world as the Assistant
# GM (a dry run first, the same file for the real run). It only adds: it creates one world pack and its items, opens the pack
# to Player and Trusted, and touches nothing else (not the seven-book packs, not the module packs). A second run changes
# nothing; an item that is there is never overwritten.
#
# Copy the GM script first, then pipe the stage together with gm-script.sh (the stage only checks and sets GM_SCRIPT and
# DRY_RUN for it; the order matters, lib.sh first):
#   scp scripts/pi/remote/gemstones.js foundry-pi:/root/
#   cat scripts/pi/remote/lib.sh scripts/pi/remote/lib-stack.sh scripts/pi/remote/38-gemstones.sh scripts/pi/remote/gm-script.sh | ssh foundry-pi 'bash -s'
# Env (in front of bash): WORLD (curse-of-strahd); MODE=add (default) or check (read-only: fails when the pack or an item is
# missing or the pack is closed to players; no snapshot, no OK); APPLY=1 for a real run (without it the stage does a dry run,
# which prints and changes nothing; any other APPLY value is refused); FORCE=1 overrides the players and recording checks
# (never the snapshot). The undo is the snapshot, or deleting the pack by hand in Foundry (nothing links to it).
# Take a snapshot first (/boot/dietpi/dietpi-backup 1) and get the user's OK before APPLY=1. gm-script.sh refuses a real run
# of a file without a passed dry run of the same sha256. Not on a game night or the day before.

require_root
trap '' HUP PIPE # a dropped ssh (HUP, closed pipe) must not kill the stage halfway through a step

WORLD="${WORLD:-curse-of-strahd}"
MODE="${MODE:-add}"
[[ "$WORLD" =~ ^[a-z0-9-]+$ ]] || die "'$WORLD' is not a valid world id (lowercase letters, digits, dashes). Nothing was changed"
case "${APPLY:-}" in "" | 1) ;; *) die "APPLY must be 1 or left out (got '${APPLY}'). Nothing was changed" ;; esac
case "$MODE" in add | check) ;; *) die "MODE must be add or check (got '$MODE'). Nothing was changed" ;; esac
[ "$MODE" = check ] || require_recent_snapshot

# GM_SCRIPT comes from MODE alone (a GM_SCRIPT in the environment is ignored).
unset GM_SCRIPT
[ -f /root/gemstones.js ] && [ ! -L /root/gemstones.js ] ||
  die "no /root/gemstones.js: scp scripts/pi/remote/gemstones.js to /root/ first (see the header). Nothing was changed"
case "$MODE" in
  add) GM_SCRIPT=/root/gemstones.js ;;
  check)
    [ -z "${APPLY:-}" ] || die "MODE=check only reads and takes no APPLY. Nothing was changed"
    # The same file with CHECK_ONLY in front: always a dry run, fails when the pack is not complete.
    GM_SCRIPT=/root/gemstones-check.js
    { printf 'const CHECK_ONLY = true;\n'; cat /root/gemstones.js; } >"$GM_SCRIPT.new" &&
      mv -f -- "$GM_SCRIPT.new" "$GM_SCRIPT" ||
      die "could not write $GM_SCRIPT. Nothing was changed"
    ;;
esac
have_systemd || die "needs systemd (the Pi, not a test container). Nothing was changed"

[ -x "$NODE_DIR/bin/node" ] || die "no Node at $NODE_DIR: run stage 2 first"
running="$(curl -fs --max-time 5 http://127.0.0.1:30000/api/status 2>/dev/null |
  "$NODE_DIR/bin/node" -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{const w=JSON.parse(s).world;process.stdout.write(typeof w==="string"?w:"")}catch{}})' 2>/dev/null || true)"
[ -n "$running" ] || die "cannot read which world runs (/api/status on port 30000 has no world): start $WORLD first. Nothing was changed"
[ "$running" = "$WORLD" ] || die "world $running is running, not $WORLD: the pack belongs in $WORLD. Nothing was changed"
ok "world $WORLD is running"

require_quiet "the Gemstones pack"

if [ -z "${APPLY:-}" ]; then
  DRY_RUN=1
  say "dry run of $GM_SCRIPT (APPLY=1 for the real run)"
else
  DRY_RUN=""
  say "REAL run of $GM_SCRIPT in $WORLD"
fi
export GM_SCRIPT DRY_RUN
