---
title: The stack, runners and where things live
description: Board status report, GitHub Actions runners, the stack in containers and where everything lives on the Pi.
---

# The stack, runners and where things live

Part of [PI-SETUP](../PI-SETUP.md).

## Board status report (stage 16)

The Pi reports its own health to the PM board once an hour, because the PC is not always on. Stage 16
(`scripts/pi/remote/16-board-status.sh`) installs `/opt/foundry-ai-tool/status/board-status.sh` and a
systemd timer `foundry-board-status.timer` (minute 07 of every hour, and 5 minutes after boot). The script only reads the Pi and sends one JSON object: up and uptime,
disk free (the disk with Foundry's data), the last nightly backup (the result of
`foundry-backup.service` and the time of the newest restic snapshot, read with `--no-lock`), and
the time of the newest `dietpi-backup` snapshot (`backup.snapshotAt`, from the mtime of its stats
file), whether Foundry itself is running (`foundry.serviceActive`: the Foundry container on a cut-over Pi, else `foundry.service`), the clock (`clock.ntpSynced`
and the last measured NTP `clock.offsetMs`, null when systemd-timesyncd does not run), and
Foundry up or down with the Foundry and dnd5e versions from `localhost:30000/api/status`, and
an `os` object (`upgradable`: packages with an update in apt's cached lists, no `apt update` is run; `rebootPending`: `/var/run/reboot-required` exists; `modulesMatchKernel`: `/lib/modules/<uname -r>` exists, false when the running kernel's folder is gone, for example after a version change or a removed kernel; a same-version rebuild is not detected, so reboot after any kernel upgrade; `upgradable` is null when apt fails; counts and flags only, no package names), and
a `deployed` object (the ref from `.tool-ref`, the missing environment variables as `file:NAME`, whether
libicu is present, the compose container state, its health and restart count, `containers` null
while docker.service is stopped; names and states only; `stageFilesDiffer` and `differingStageFiles`: how many files a stage copied from the repo, listed in `deploy/pi/stage-files.txt`, differ from the same file in the deployed build, and their file names; null when the deployed build predates the list). No log lines, no world or user names, no host name but `foundry-pi`. The board stores it and shows it on
Today, red when the backup is older than 30 hours or no report came for 3 hours.

- **Token file (the user creates it, once):** `/etc/foundry-ai-tool/board-status.conf`, owner root,
  mode 0600, exactly two lines: `header = "CF-Access-Client-Id: <id>"` and
  `header = "CF-Access-Client-Secret: <secret>"` (the Cloudflare Access service token `pi-status`;
  board side: the PM board README, "Pi status on Today"). The stage refuses without it, refuses any
  other line, and never prints it; curl reads it with `-K`, so the values are not in the process list.
- **Run:** after a `dietpi-backup` snapshot,
  `cat scripts/pi/remote/lib.sh scripts/pi/remote/16-board-status.sh | ssh foundry-pi 'bash -s'`.
  It ends with one report; a board that is not deployed yet (or a wrong token) fails that first report
  with the HTTP code, and the timer stays installed.
- **Check later:** `systemctl list-timers foundry-board-status.timer`, `journalctl -u foundry-board-status -n 5`
  (it prints `sent (HTTP 204)` or the HTTP code).
- Tests: `scripts/pi/board-status.test.mjs` (the script against a local server) and, with
  `PI_STAGE16_CONTAINER=1` (Docker), `scripts/pi/container-test/stage16-scenarios.sh` in the ARM64 container.

## GitHub Actions runners for the PM board (stage 17)

The PM board is rebuilt by GitHub Actions on every vault push, which used up the free hosted minutes
(2026-10-28). Stage 17 (`scripts/pi/remote/17-gh-runner.sh`) puts two self-hosted runners (linux-arm64, pinned
release and sha256) on the Pi: `vault` for `Gnuminator/obsidian-vault` (workflow `board`) and `board` for
`Gnuminator/foundry-ai-tool-pm-board` (workflow `deploy board`). A repo-level runner serves one repo, hence two.

- **Fenced from the game:** the user `ghrunner` (no login, no sudo, no foundry group); each runner's unit allows
  writes only in `/opt/gh-runner/<name>`, cannot see `/etc/foundry-ai-tool`, `/var/lib/foundry*` or `/mnt`, cannot
  list other processes, cannot reach loopback, Tailscale or the LAN (the router stays reachable for DNS and the way
  out), and has 2 GB and a low CPU weight. IPv6 is denied as a whole (`::/0`; the runner reaches GitHub over IPv4).
  The IPv4 nameservers in `/etc/resolv.conf` are allowed along with the router; a nameserver in `127.0.0.0/8`, a Tailscale
  address (`100.64.0.0/10`) or one of the Pi's own addresses cannot be, so the stage stops and names it. The stage
  proves the address rules before it starts anything: a control probe without the rules must reach sshd (otherwise
  the fence cannot be tested and the stage stops), and a probe service with the rules must be refused at sshd on
  loopback and on the Pi's LAN address. If that probe still connects (a kernel without cgroup BPF firewalling), the
  stage turns the gate timer off and stops; runners that already run keep running until they are stopped. A workflow
  on any branch of these repos runs on the Pi, so both repos must stay private (checked 2026-10-28: both are).
- **Gate:** `foundry-ai-tool-gh-runner-gate.timer` (every minute) runs `/opt/gh-runner/gate.sh`. While a play
  session is marked (the newest `session-start`/`session-end` marker over the 3 newest `sessions/<date>.jsonl` of a
  world vault is a start, so a session over midnight counts; a start older than 14 hours is stale) **or a non-GM
  player is connected** (an unmarked night: the newest `user-join`/`user-leave` per user in the 3 newest
  `sessions/<date>.play.jsonl`; a join younger than 14 hours with no later leave counts; the GM and the TV table
  viewer do not; a record with no `isGM` field counts as a player, so the board runner stays stopped when in doubt; a join
  older than the newest `session-end` of that world is ignored, since a Foundry stop or a world switch can end a
  session without a leave) it stops the
  `board` runner when it runs no job. The `vault` runner (it rebuilds the PM board on every vault push) is never held: the
  gate starts it when it is stopped, whatever the state (`GATE_KEEP_UNITS`, tests only, names the kept units). A job is found through the unit's cgroup (a `Runner.Worker` process), and a running job
  is left alone, so it can delay the stop until it ends. Board-repo builds wait on GitHub's side and run when the session ends; vault pushes keep building.
  Nothing marks a session by itself: it relies on `mark-play-session`. If the state cannot
  be read, the board runner stays stopped for up to 14 hours in a row, then the gate lets it run and logs it. The runners are
  not enabled at boot: the gate starts the vault runner within a minute in every state, and the board runner when no session is marked. A rerun that changes a unit
  file does not touch a running runner: stop it (`systemctl stop`) and the gate starts it with the new file.
- **Tokens:** the Cloudflare token stays in the `board` environment secrets on GitHub (the workflow already reads it;
  nothing of it is on the Pi). A runner is registered with a one-hour registration token that
  `scripts/pi/remote/put-runner-token.sh vault|board` (on the PC) pipes from `gh` into
  `/etc/foundry-ai-tool/gh-runner-<name>.reg` (root only) without printing it; the stage deletes the file after
  registering. A runner that is registered needs no token on a rerun.
- **Run:** after a `dietpi-backup` snapshot and both token files,
  `cat scripts/pi/remote/lib.sh scripts/pi/remote/17-gh-runner.sh | ssh foundry-pi 'bash -s'`. It does not touch Foundry
  or any of its services.
- **libicu:** the runner's .NET needs ICU, and GitHub's `config.sh` stops without it (it reports on stdout, not stderr).
  Only when no libicu is in the library cache, the stage refreshes the apt lists (`apt-get update`, as stages 1, 4 and 12
  do), installs the newest `libicuNN` package apt then knows (`libicu72` on Debian 12), says so, and removes nothing. This
  comes before the runner user is created. If registering still fails, the last lines of `config.sh`'s output are
  printed, minus any line that could hold the token.
- **Check later:** `systemctl list-timers foundry-ai-tool-gh-runner-gate.timer`,
  `journalctl -u foundry-ai-tool-gh-runner-gate -n 10`, each repo's Settings > Actions > Runners shows `foundry-pi`.
  To stop everything: `systemctl disable --now foundry-ai-tool-gh-runner-gate.timer` and stop the two runner units.
- Tests: `scripts/pi/gh-runner.test.mjs` (the gate against fake vaults, the stage as text, the allow list against fake `resolv.conf` files); with `PI_STAGE17_CONTAINER=1` (Docker) also `scripts/pi/container-test/stage17-scenarios.sh`, the libicu check and the registration step in the ARM64 container, with no ICU installed and started from a folder the runner user cannot enter (`config.sh` checks `ldd ./bin/...` relative to the cwd).

## The stack in containers (stages 23 and 24)

Backlog `pi-docker-compose`. `deploy/pi/compose.yml` runs Foundry, the bridge, the dashboard and the Assistant GM browser
as containers on the same loopback ports; the systemd units stay installed (disabled since the cutover) until the cutover is trusted. Everything about
the images, settings, rehearsal and the checks is in [`deploy/pi/README.md`](../../../deploy/pi/README.md). Two stages do the Pi
side, each only after a `dietpi-backup` snapshot and the user's OK. Since 2026-11-25 (D-142) the Pi runs on the containers and the four stack units (Foundry, bridge, dashboard, Assistant GM) are disabled; `24-compose.sh MODE=rollback` is the way back. Host units (Syncthing, cloudflared, the Discord bot, timers) stay.

- **Stage 23** (`scripts/pi/remote/23-docker.sh`): Debian 13's own `docker.io`, `docker-cli` (the `docker` command; docker.io
  only Recommends it and the stage installs without recommends), the compose plugin (`docker-compose`, or
  `docker-compose-v2` where the archive has that name) and `docker-buildx`; enables `docker.service`; writes
  `deploy/pi/.env` in the deployed checkout (`/opt/foundry-ai-tool/app`: the foundry user's ids, the tailnet name and the player
  vaults folder from stage 21); builds the three images. Starts nothing. `DRY_RUN=1` prints the plan, `SKIP_BUILD=1` skips the
  build. On the systemd units, run it again after every stage 5 build (the checkout, and its `.env`, is replaced); on the cut-over stack stage 5 carries the `.env` over and builds the images itself.
- **Going back one tool build:** run stage 5 again with `TOOL_REF=<the older tag>` (quiet table, snapshot and the user's OK
  first, like any stage 5 run), then stage 33 (the Obsidian plugin follows the build). That is the supported way: it takes the
  same stops, copies the module of that build and runs the same checks. `/opt/foundry-ai-tool/app.prev` (the checkout before
  the last swap, kept until the next build) is only the fast way back if the older tag cannot be fetched: stop the three units
  (systemd stack only), `mv app app.bad && mv app.prev app`, start them again, then run `deploy/pi/deployed-state.ps1`; on the
  containers the images of the old build are gone, so use `TOOL_REF` there.
- **Stage 24** (`scripts/pi/remote/24-compose.sh`, `MODE=status|up|down|rollback`): `up` and `down` start and stop the stack
  for a rehearsal (`up` is refused next to a running or enabled unit on the live ports or data folders; a rehearsal on other
  ports is its own compose project and never touches the live containers); `rollback` is the one command back (every container
  of the live project stopped, found by label, then the units enabled and started in order). `status` is read-only. Containers
  are always found by label, and a Docker daemon that does not answer makes the stage refuse. **`MODE=cutover`** (Backlog
  `pi-compose-cutover`) switches the live stack to containers. It is two sittings: a rehearsal (snapshot, stage 23, `MODE=up`
  on the `test.env` ports, `MODE=down`), then the cutover, at least 7 days before session 0, otherwise after G2 (D-142): a snapshot
  (quiet table), stage 6 again (the cutover refuses while the installed nightly script does not know the containers), `MODE=cutover DRY_RUN=1`,
  `MODE=cutover`, a nightly backup run by hand, `MODE=rollback` at any time. The exact steps are in `deploy/pi/README.md`, "Cutover
  and rollback".
- **After a cutover the stages that release, update or test things work on the containers (day two, D-149):** stage 5 (a new
  release: host build, images built before anything stops, only the changed containers recreated, on a quiet Pi), stage 21
  (the player vault switch lives in `deploy/pi/.env`; only the dashboard container is recreated, and only when the value
  changed), stage 25 (modules: stop and start of the existing containers), `gm-script` and so stages 22 and 34 (the Assistant GM container is stopped and started around the script, which still runs with the host Chromium), stage 7 (the vault: a changed `bridge.env` or `dashboard.env` recreates only the bridge or the dashboard container, Foundry and the Assistant GM are not touched; Syncthing stays a host unit), stage 12 (the tunnel: the cloudflared host unit as before, or no unit at all and a health read of the tunnel container once stage 24 `MODE=tunnel` moved it, and Foundry stopped and started as its container when the public hostname changes), stage 14 (the dnd5e system trial: Foundry and the Assistant GM stopped and started, the dnd5e folder and the worlds swapped between them), stage 11 (worlds: Foundry and the Assistant GM stopped and read back as stopped before any world folder is touched, Foundry started again, the Assistant GM container started again; also Plan B's push-back, `docs/dev/PLAN-B.md`), `set-dashboard-access` (it writes `dashboard-access.env`, puts the allowed hosts into `deploy/pi/.env` and recreates only the dashboard container), stage 13 (player creation: Foundry and the Assistant GM stopped and started, the settings driver on the host's Chromium), stage 5's check world (`5-check-world.sh`, the throwaway world `pi-check`: Foundry stopped and started as its container when options.json changes, the Assistant GM container stopped around provisioning and brought up through compose, the join and the bridge connection read from `docker logs`), stage 19 (the join page look: Foundry and the Assistant GM stopped and read back as stopped before world.json or the picture is touched, then started again; a kit session is the Kit GM container), `switch-world` and `kit-session` (the Kit GM browser is
  a plain container named `foundry-ai-tool-kit-gm-browser`, not part of the compose project). They call `use_stack` in `lib-stack.sh` and
  drive the four services through the `svc_*` helpers: the same commands on the units side, `docker stop|start|restart` on the
  existing containers on the stack side, never a recreate except where written above.
- **Stage 24 moves Syncthing:** `MODE=syncthing` refuses unless the stack runs as containers, a snapshot from today exists, the pinned image is on the Pi, the table is quiet, every folder is idle with nothing left to fetch and no `.sync-conflict-*` file waits under `obsidian/`; it records the unit's settings (device ID, GUI address, options, devices, every folder's path, type and devices) in `compose-syncthing.state`, stops and disables the unit, switches the `syncthing` profile on, waits for a healthy container and compares every recorded value inside it (back to the unit by itself on any difference). A container next to an active or enabled unit is refused (two copies of one device ID). `MODE=syncthing-back` returns only Syncthing to its unit and checks its CLI answers the recorded device ID; `MODE=rollback` stops the container before it starts the unit; `MODE=status` exits 1 when both run.
- **Stage 24 moves the Cloudflare tunnel:** `MODE=tunnel` pulls the pinned image, stops the host cloudflared unit, switches the `tunnel` profile on and waits for a healthy container and `/ready` 200 (back to the unit by itself otherwise); `MODE=tunnel-restart` recreates the container, `MODE=tunnel-back` returns only the tunnel to its unit, `MODE=rollback` also starts the unit when `compose-tunnel.state` exists. Details: `deploy/pi/README.md`, "The Cloudflare tunnel as a service". The Pi run is a later sitting (pi-compose-cloudflared-cutover).
- **Stage 3 (a new Foundry program) works on the containers too:** it stops the foundry container, swaps `/opt/foundry` (the old
  program stays as `.prev`), starts the container through compose and waits for it to be healthy, and puts the old program back
  when Foundry does not come up. It never writes or enables `foundry.service` there, and needs no host Node. A newer
  Foundry may not start a world last verified on the older one by itself: launch each such world once by hand.
- **No stage refuses after a cutover any more** (`compose-port-enforcement.test.mjs` fails for one that calls `refuse_when_cut_over`;
  a stage that cannot tell whether the stack runs as containers, because the Docker daemon does not answer, still refuses, also with `FORCE=1`). The Discord bot stays a unit until stage 24 `MODE=bot` moves it into the stack (fifth service, compose profile `discord-bot`, `deploy/pi/README.md`, "The Discord bot as a container"); from then on stages 8, 26 and `set-discord-token` work on the container (stage 26 and the token script write the settings file, recreate the bot container and show the bot's own login line; stage 8 keeps the folders and the host copy current and leaves the unit off; none starts the unit next to it); stage 27 writes the status port and points to `MODE=bot-restart`, and `MODE=rollback` brings the bot unit back too. Go back with
  `MODE=rollback` first. `scripts/pi/cutover-guard.test.mjs` fails for a new stage that starts a unit without `refuse_when_cut_over`
  or `use_stack`, and for a `use_stack` stage that still calls `systemctl` on a stack unit directly.
- The nightly backup (stage 6) stops and starts the Foundry **container** when the stack runs as containers, verifies it is stopped
  before restic copies the worlds, and reports an error when the daemon is silent and `foundry.service` is not running either. Run
  stage 6 again before the cutover so the Pi has the new script; `MODE=cutover` refuses until it does.
- Tests: `scripts/pi/docker-compose.test.mjs` (both stages as text; with `PI_STAGE23_CONTAINER=1` the scenario scripts
  `scripts/pi/container-test/stage23-scenarios.sh` and `stage24-scenarios.sh` in an ARM64 container; CI runs them as the required `pi-container` shard "stage 23 and 24"). The scenarios use stand-ins
  for apt, docker, systemctl and ss, so they also run in Git Bash. The guard in the other stages has `scripts/pi/cutover-guard.test.mjs`
  and, with `PI_CUTOVER_CONTAINER=1`, `cutover-guard-container.test.mjs` (`container-test/cutover-guard-scenarios.sh`: each guarded
  stage refuses next to a running or stopped container, a silent daemon and `FORCE=1`); CI runs it on ARM.

## Porting a stage to the stack (D-153)

Every stage was ported by its own lane, one stage per PR (none calls `refuse_when_cut_over` now). The lanes share the helpers in
`scripts/pi/remote/lib-stack.sh` and write no docker code of their own. A stage that uses them is run as
`cat scripts/pi/remote/lib.sh scripts/pi/remote/lib-stack.sh scripts/pi/remote/<stage>.sh | ssh foundry-pi 'bash -s'` and calls
`need_lib_stack` (in `lib.sh`) before `require_root`, so a run without the file stops before it changes anything;
`scripts/pi/lib-stack-split.test.mjs` fails for a stage that uses the helpers without it and for a command, doc or script that
runs one without `lib-stack.sh`. The table at the end of the `svc_gm_joined` helper block in
`lib-stack.sh` maps each old `systemctl` or `journalctl` line to its helper; the units path of every helper runs the same commands the
stage ran before.

| Need                                                       | Helper                                                                                                    |
| ---------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| start, stop, restart, is it running                        | `svc_start`, `svc_stop`, `svc_restart`, `svc_try_restart`, `svc_active`, `svc_wanted`                     |
| make sure it runs and apply a changed file (`enable_unit`) | `svc_up_or_enable SERVICE [DEPENDENCY_FILE...]`                                                           |
| apply a changed setting                                    | `svc_recreate SERVICE`, or `stack_env_apply SERVICE NAME VALUE` for a `deploy/pi/.env` key (containers)   |
| wait until it is up                                        | `svc_wait_healthy SERVICE [SECONDS]`                                                                      |
| read its log                                               | `svc_logs SERVICE [SINCE]`, `svc_gm_joined SINCE [WORLD]`, `svc_logs_hint SERVICE` for messages           |
| run a command in it                                        | `svc_exec SERVICE COMMAND [ARG...]` (never reads stdin; `svc_exec_stdin` for a caller that pipes data in) |

**Per-stage checklist** (every port lane and the full audit use it):

- `use_stack "<stage>"` right after `require_root`; no `refuse_when_cut_over`; the four services only through `svc_*`.
- Units path byte for byte as before (the same `systemctl` commands), covered by the existing test.
- No `docker restart` after an env-file change: recreate (`svc_recreate`, `stack_env_apply`). No `docker compose config` (it prints secrets).
- `require_quiet` before anything that stops or recreates a service, and before the file it depends on is written; `require_recent_snapshot` unchanged.
- "Joined world" from `svc_gm_joined SINCE`, never a fixed "last 3 minutes" journal window.
- A failed run puts the containers back as they were (the stage's `on_exit`), tested with a fake docker that fails.
- A containers scenario in `scripts/pi/container-test/` next to the units one, using the one fake docker `container-test/bin/fake-docker` (its header lists the state files and the failure switches: `startfail-<service>`, `upfail`, `badhealth-<service>`, `crashloop-<service>`, `/tmp/stopfail`). Helper behaviour itself is tested once, in `stack-helpers-scenarios.sh`.
- The stage's own file `scripts/pi/stack-stages.d/<stage>.txt` goes from `refuse` to `use_stack`. That folder is the one place the lists live, one small file per stage: `cutover-guard.test.mjs` (who may call `stack_docker`, who must keep a guard) and `cutover-guard-scenarios.sh` (the stages that must refuse) read every file in it. A port lane adds or edits only its own stage file there, so parallel port PRs never conflict on a shared list. `pi-stage-safety.test.mjs` pins strings a port removes: change that pin with the port.
- Messages name the right log (`svc_logs_hint`), and the docs line for the stage is updated.
- Opus review (Pi scripts), container test green on ARM64, then the Pi run in a sitting with a snapshot and the user's OK.

## Where things live on the Pi

| What                                                             | Where                                                                                                                                          |
| ---------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Foundry program                                                  | `/opt/foundry`                                                                                                                                 |
| Foundry data (worlds, modules, assets)                           | `/var/lib/foundry`                                                                                                                             |
| Node.js                                                          | `/opt/node24`                                                                                                                                  |
| The tool (release builds)                                        | `/opt/foundry-ai-tool`                                                                                                                         |
| Settings and secrets for the tool                                | `/etc/foundry-ai-tool/.env` (readable by root and the service only)                                                                            |
| The tool's storage (bridge vault)                                | `/var/lib/foundry-ai-tool`                                                                                                                     |
| Backups                                                          | restic repository `/var/lib/foundry-backup/restic` (the PC copy: `E:\PiBackup\restic`)                                                         |
| Recorder bot                                                     | `/opt/foundry-ai-tool/discord-bot` (container `foundry-ai-tool-pi-discord-bot-1` after `MODE=bot`, else service `foundry-ai-tool-discord-bot`) |
| Recordings (until this PC has copied them, then 7 more days)     | `/var/lib/foundry-ai-tool/recordings`                                                                                                          |
| GM vault (Syncthing shares it)                                   | `/var/lib/foundry-ai-tool/obsidian/gm`                                                                                                         |
| Player vaults (one folder per player, Send Only; stage 21)       | `/var/lib/foundry-ai-tool/obsidian/players/<Player name>`                                                                                      |
| Space check status (hourly)                                      | `/var/lib/foundry-ai-tool/space/status.json`                                                                                                   |
| Board status report (stage 16): script, token file, timer        | `/opt/foundry-ai-tool/status/board-status.sh`, `/etc/foundry-ai-tool/board-status.conf`, `foundry-board-status.timer`                          |
| GitHub runners for the PM board (stage 17): runners, gate        | `/opt/gh-runner/{vault,board}`, `/opt/gh-runner/gate.sh`, `foundry-ai-tool-gh-runner-{vault,board}.service`, `-gate.timer`                     |
| Game-night watch (stage 29): files, settings, service            | `/opt/foundry-ai-tool/gamenight-watch`, `/etc/foundry-ai-tool/gamenight-watch.env`, `foundry-ai-tool-gamenight-watch.service`                  |
| Who uses what note (stage 35): files, state, timer               | `/opt/foundry-ai-tool/who-uses-what` (no state folder, no key), `foundry-ai-tool-who-uses-what.timer`                                          |
| Player connector (stage 30): login table, switch file            | `/etc/foundry-ai-tool/player-connector.json` (foundry, 0600), `/etc/foundry-ai-tool/player-connector.env`                                      |
| Player connector: unit drop-ins, table waiting to be installed   | `/etc/systemd/system/foundry-ai-tool-{dashboard,bridge}.service.d/player-connector.conf`, `/root/player-connector.json.new`                    |
| Player connector on the stack: the containers' copy of the table | `/var/lib/foundry-ai-tool/player-connector/player-connector.json` (foundry, 0600), the allowed hosts also in `deploy/pi/.env`                  |
| Copy of the allowed hosts before stage 30 changed them           | `/etc/foundry-ai-tool/dashboard-access.env.before-player-connector`                                                                            |
| Crash guard (stage 32): drop-ins, alert unit, clock timer        | `/etc/systemd/system/<unit>.service.d/10-crash-guard.conf`, `foundry-ai-tool-alert@.service`, `foundry-ai-tool-clock-check.{service,timer}`    |
| Crash guard: scripts, clock state                                | `/opt/foundry-ai-tool/crash-guard`, `/var/lib/foundry-ai-tool-crash-guard`                                                                     |
| Crash guard on Compose (stage 32): container timer, its state    | `foundry-ai-tool-container-guard.{service,timer}`, `/var/lib/foundry-ai-tool-crash-guard-containers`                                           |
| When this PC last copied the backups (restic, snapshot)          | `/var/lib/foundry-backup-pulls/<kind>.json`                                                                                                    |
| A dnd5e trial (the old version, world copies; stage 14)          | `/var/lib/foundry-import/system-trial`                                                                                                         |

## Sources

Checked on 2026-10-04 (details in the vault research note for the Pi setup):
[DietPi hardware list](https://dietpi.com/docs/hardware/),
[DietPi images](https://dietpi.com/downloads/images/) (the Orange Pi 5 Pro image and its `.sha256`),
[DietPi `dietpi.txt`](https://github.com/MichaIng/DietPi/blob/master/dietpi.txt),
[Foundry requirements](https://foundryvtt.com/article/requirements/) (Node 24 for Foundry 14),
[Foundry installation](https://foundryvtt.com/article/installation/),
[Node.js downloads](https://nodejs.org/en/download),
[Tailscale on Linux](https://tailscale.com/kb/1031/install-linux),
[Cloudflare Tunnel downloads](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/),
[Cloudflare Access one-time PIN](https://developers.cloudflare.com/cloudflare-one/identity/one-time-pin/),
[Debian chromium package](https://packages.debian.org/trixie/chromium).
