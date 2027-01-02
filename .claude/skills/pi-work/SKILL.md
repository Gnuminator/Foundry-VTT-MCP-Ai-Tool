---
name: pi-work
description: Rules for any work on the Orange Pi or a Linux host - stage scripts, backups, deployed checks, Plan B. Use before any ssh or Pi script work.
---

# Pi work

Hardware: Orange Pi 5 Pro 16 GB, DietPi, Node 24, reached as `ssh foundry-pi`. Setup and stages:
`docs/dev/PI-SETUP.md` (index to the pages in `docs/dev/pi/`); remote access (Tailscale, Part C tunnel): `docs/dev/REMOTE-ACCESS.md`;
Plan B (game night on the PC): `docs/dev/PLAN-B.md`.

## The rule (the user, 2026-10-04)

- **Read-only commands freely** (status, logs, `df`, `docker ps`, `docker logs`, `systemctl status`, `cat` of our files).
- **Every change only from a reviewed stage script** in `scripts/pi/remote/` (Opus review: Pi
  scripts are a risky category), tested in the ARM64 container first (`scripts/pi/container-test/`),
  each run after the user's explicit OK. Any other change is shown to the user first and runs only
  after an OK. Every OK is asked through `AskUserQuestion`, never in prose or via the planner.
- **Explicit OK every time, never bundled:** deleting outside our folders (`/opt/foundry*`,
  `/opt/node24`, `/var/lib/foundry*`, `/etc/foundry-ai-tool`, `/tmp`), users and groups, disks,
  partitions, filesystems, the bootloader, removing packages, firewall, SSH and network settings,
  reboots. An OK never becomes automatic.
- **Snapshot first:** `/boot/dietpi/dietpi-backup 1` (over non-login ssh it is not on PATH) before
  every stage and before anything on the list above. Snapshots live in `/mnt/dietpi-backup` (3 kept,
  nightly); the PC pulls copies to `E:\PiBackup`.
- Prompts for Pi work carry this rule in full.

## Before a run

- Stage scripts piped over ssh are the repo's copy, but they call helpers an earlier stage
  installed (for example `/opt/foundry-ai-tool/gm-browser/assistant-gm.mjs` from stage 5). If the
  run relies on a new feature, compare the deployed helper with the repo copy (sha256, or grep for
  the new env var) first. Container tests install the repo's stand-in and cannot catch this.
- Look at what is deployed first with `deploy/pi/deployed-state.ps1` (read-only: units, containers, env
  names, libicu, the deployed build against the newest release and the helper hash). It needs no snapshot.
- After the run, read the output for the expected result (for example the `users:` line), not
  just the exit code.
- Stage scripts: `${var:?}` in every `rm -rf`; `node --test .claude/hooks/guard-remote-commands.test.mjs`
  passes before pushing.
- **Deploy order after a new release: stage 5, then stage 33 right after it.** Stage 33
  (`33-obsidian-plugin.sh`) puts the build's Obsidian plugin into the GM vault so Syncthing carries it to the PCs. Stage 5
  ends with stage 33's read-only `CHECK=1` result as a warning line; a warning means run stage 33 (snapshot and the user's OK
  first). The plugin tells the GM "Restart Obsidian" when the synced manifest is newer than the running one.
- Pi deploys go after a green merge-train `live:roundtrip` on main (see the `planner` skill).

## Current state and holds

- **Docker Compose since 2026-11-25 (D-142, D-153):** containers `foundry-ai-tool-pi-<service>-1` for foundry,
  bridge, dashboard, gm-browser (the Assistant GM), discord-bot and tunnel (cloudflared); their units are disabled.
  Logs: `docker logs`, not `journalctl`. Host units stay for Syncthing, Tailscale, the GitHub runners, the
  game-night watch and timers. `docker ps` is the list as it is now.
- Stages use `use_stack`/`svc_*` in `lib-stack.sh` (piped after `lib.sh`, and the stage calls `need_lib_stack`); a
  stage that refuses on Compose is not ported yet. Audit: vault `Design/Compose port audit 2026-12-01.md`.
- **Ways back** (`24-compose.sh`, like any change): `MODE=bot-back`, `MODE=tunnel-back`, `MODE=syncthing-back` return
  one service to its unit and leave the other containers running; `MODE=rollback` takes the whole stack back.
- **Release before cutover:** the Pi's `compose.yml` is the deployed checkout's. A new service or compose change
  needs a release tag (the user's OK) and stage 5 before the `MODE` that uses it.
- With Docker down players get Cloudflare 1033, not 502 (the tunnel is a container).

- Holds in CLAUDE.md "Holds now" apply. The Pi moves to the newest Foundry, dnd5e and tool release
  (D-128, the user, 2026-10-24), in the order written in `docs/dev/pi/worlds-and-trials.md`,
  "The order on the Pi" (trial, PHB through stage 25, test kit, decision, switch, stage 22, stage 13).
- Updates (D-098, D-110, D-128): newest Foundry, dnd5e and module versions, tested first on the PC test
  server (CI, `live:roundtrip`, `live:sweep`, full kit), then the kit on the Pi's `strahd-kit`
  world, then the real world; never on a game-night day; never a beta on the real world.
- **Update sitting (OS packages):** its own item on the sitting list, never on a game-night day or the day before:
  `dietpi-backup` snapshot, then the upgrade through a reviewed stage script or shown to the user and run after an
  OK (an upgrade that removes packages and the reboot each need their own OK, never bundled). Read
  `reference/update-sitting.md` first.
- Stage 12 (tunnel) refuses to run while any Pi world has a GM user with no password.
