# The Pi stack in containers

`compose.yml` runs Foundry, the bridge, the co-GM dashboard and the Assistant GM browser as containers on the
Orange Pi, next to the systemd units that run them today. Nothing here changes the Pi by itself: the stage scripts
`scripts/pi/remote/23-docker.sh` (install Docker, build the images) and `scripts/pi/remote/24-compose.sh` do that,
each only with a `dietpi-backup` snapshot and an OK first (see the `pi-work` skill).

## What runs where

| In a container                                                                                                   | Stays on the host                             |
| ---------------------------------------------------------------------------------------------------------------- | --------------------------------------------- |
| foundry (`node:24.22.3-trixie-slim`, the host's `/opt/foundry` mounted read-only, nothing licensed in the image) | Syncthing                                     |
| bridge (control 31414, Foundry link 31415)                                                                       | cloudflared (the tunnel)                      |
| dashboard (port 3000)                                                                                            | Tailscale and `tailscale serve`               |
| gm-browser (Chromium with `--no-sandbox` through `/usr/local/bin/chromium-nosandbox`, low CPU weight, I-098)     | the GitHub runner, the stage scripts, backups |
| discord-bot (the recorder; compose profile `discord-bot`, only after `24-compose.sh` `MODE=bot`)                 |                                               |
| tunnel (cloudflared; compose profile `tunnel`, only after `24-compose.sh` `MODE=tunnel`)                         |                                               |

Every container uses `network_mode: host`, so the loopback ports are the same ones as under systemd and Tailscale
serve, the tunnel and Plan B need no change. The env files in `/etc/foundry-ai-tool/` are read as they are. The app
containers (foundry, bridge, dashboard, gm-browser, discord-bot) set `TZ` from `PI_TZ` (default `Europe/Copenhagen`) and
mount the host's `/etc/localtime` read-only, so timestamps and recording folder names use the Pi's local time, not UTC.
`TZ` does the work for Node and Chromium; set `PI_TZ` in `deploy/pi/.env` only if the Pi's zone is ever not Copenhagen.

## Settings

Defaults are the live values. Put overrides in `deploy/pi/.env` (stage 23 writes it) or the shell.

| Variable                       | Default                    | Meaning                                                                  |
| ------------------------------ | -------------------------- | ------------------------------------------------------------------------ |
| `FOUNDRY_UID`, `FOUNDRY_GID`   | required                   | the foundry user's ids; every container runs as it                       |
| `FOUNDRY_HTTP_PORT`            | 30000                      | Foundry's port                                                           |
| `BRIDGE_CONTROL_PORT`          | 31414                      | the bridge control port (`MCP_CONTROL_PORT`)                             |
| `BRIDGE_LINK_PORT`             | 31415                      | the Foundry link (the bridge reads it as `FOUNDRY_PORT`)                 |
| `DASHBOARD_PORT`               | 3000                       | the dashboard                                                            |
| `DASHBOARD_ALLOWED_HOSTS`      | empty                      | the Pi's tailnet name, then the hosts stage 30 added (kept by stage 23)  |
| `DASHBOARD_REQUIRE_SPLIT`      | 1                          | the dashboard refuses to start without a GM/player split (see below)     |
| `FOUNDRY_AI_PLAYER_VAULTS_DIR` | empty                      | the player vaults folder (stage 21's drop-in, copied by stage 23)        |
| `DASHBOARD_BOT_STATUS_URL`     | empty                      | the recorder's status URL (stage 27's drop-in, copied by stage 23)       |
| `FOUNDRY_APP_DIR`              | `/opt/foundry`             | Foundry's program files                                                  |
| `FOUNDRY_DATA_DIR`             | `/var/lib/foundry`         | Foundry's data                                                           |
| `TOOL_DATA_DIR`                | `/var/lib/foundry-ai-tool` | vault, dashboard state, browser profile; mounted at the same path inside |
| `TOOL_ETC_DIR`                 | `/etc/foundry-ai-tool`     | the four env files (all optional to compose)                             |

An env file must not set the ports or the folder variables above: `environment:` in the compose file wins over it.

`dashboard-access.env` stays optional to compose, but the dashboard needs what it holds: with neither
`GM_DASHBOARD_TOKEN` nor `GM_EMAILS` it logs `REFUSING TO START` and exits, so its container restarts and never turns
healthy, instead of making every visitor the GM. `scripts/pi/remote/set-dashboard-access.sh` writes the file and
recreates the dashboard. Stage 24 (`up`, `cutover`) and stage 5 on a container stack check for the split first and
refuse with nothing changed, so on a new Pi run it before the cutover, or set `DASHBOARD_REQUIRE_SPLIT=0` in
`deploy/pi/.env` until it has run (stage 23 keeps the line; remove it afterwards). `compose.test.yml` sets `0`, because
the test stack has no access file.

## Rehearse beside the live stack

Use other ports and your own data folders, never the live `FOUNDRY_DATA_DIR` (two Foundrys on one data folder
corrupt it). `test.env` holds the rehearsal ports 30100, 31614, 31615 and 3300 (D-119). Both data folders must be
absolute paths for `up` and `cutover` (compose and the stage script would resolve a relative one against different
folders); `down` and `rollback` ignore that rule so the way out is never blocked. Write the plain value in an env file:
`up` and `cutover` refuse a `$` or a backslash in the four ports, `FOUNDRY_DATA_DIR`, `TOOL_DATA_DIR` and
`FOUNDRY_APP_DIR` (compose would expand or read them differently from the script), and they name the key, not the value.

On the Pi use stage 24, never a raw `docker compose up`: it asks for the snapshot, refuses a clash with the units, runs the
rehearsal as its own project (`foundry-ai-tool-pi-rehearsal`) and checks the result. Same variables as in `test.env`:

No stage creates the two rehearsal data folders and `up` refuses without them. Make them once first, owned by the
Foundry user: `ssh foundry-pi 'install -d -m 0750 -o foundry /var/lib/foundry-rehearsal /var/lib/foundry-ai-tool-rehearsal'`
(a change on the Pi: ask for the OK like any other).

```bash
ssh foundry-pi 'MODE=up FOUNDRY_HTTP_PORT=30100 BRIDGE_CONTROL_PORT=31614 BRIDGE_LINK_PORT=31615 DASHBOARD_PORT=3300 \
  FOUNDRY_DATA_DIR=/var/lib/foundry-rehearsal TOOL_DATA_DIR=/var/lib/foundry-ai-tool-rehearsal bash -s' < stage24-with-lib.sh
```

(`stage24-with-lib.sh` is `lib.sh`, `lib-stack.sh` and `24-compose.sh` joined, as in the stage header.) On a PC or laptop without the Pi's
folders, plain `docker compose --env-file deploy/pi/test.env -f deploy/pi/compose.yml up -d --build --wait` with the two
data folders exported works.

Without Foundry's files (CI, a laptop) add `-f deploy/pi/compose.test.yml`: it swaps Foundry for a stand-in and keeps
gm-browser out unless `--profile gm-browser` is given. `.github/workflows/pi-images.yml` runs exactly that on an ARM
runner.

## Cutover and rollback

`24-compose.sh` takes `MODE=up|down|cutover|rollback|bot|bot-restart|bot-back|tunnel|tunnel-restart|tunnel-back`. Run it like the other stages, after the snapshot and the OK.

- `MODE=up` starts a **rehearsal** stack on other ports and its own data folders. On the live ports (any one of them) or
  the live data folders it is refused: the live stack is started by `MODE=cutover` only.
- `MODE=cutover` is the switch: it stops and disables the four units, starts the live project on the live ports and
  waits for healthy; an unhealthy stack rolls back by itself. It asks for a quiet table and a snapshot from today.
- `MODE=rollback` stops every container of the live project and starts the units again: one command, nothing to rebuild.
- `MODE=down` stops the stack and leaves the units as they are.
- `MODE=bot` moves the Discord recorder bot from its systemd unit into the stack (see below). `MODE=bot-restart`
  recreates its container after a token or settings change.
- `MODE=tunnel` moves the Cloudflare tunnel from its systemd unit into the stack (see "The Cloudflare tunnel as a service"). `MODE=tunnel-restart`
  recreates the container after a token change, `MODE=tunnel-back` puts only the tunnel back on its unit.
- `MODE=syncthing` moves Syncthing (the GM vault's sync) from its systemd unit into the stack (see below). `MODE=syncthing-back`
  puts only Syncthing back on its unit.

### Syncthing as a service

`compose.yml` has a service `syncthing` behind the compose profile of the same name. The GM vault's sync runs as the host
unit `foundry-ai-tool-syncthing.service` until `24-compose.sh` `MODE=syncthing` moves it into the container, and a
rehearsal never starts it. Two Syncthings on one device ID or one home folder corrupt the index and make the peers flip
between them: never start the container by hand next to the unit.

- **Switch:** `MODE=syncthing` on a cut-over Pi, with a snapshot from today, a quiet table and not on a game-night day or the
  day before. It reads the unit's device ID, folders and options first, refuses unless every folder is idle with nothing left
  to fetch and no `.sync-conflict-*` file exists, writes `compose-syncthing.state` in the tool folder, stops and disables the
  unit and starts the container. Then every recorded value is read again inside the container and must match; if one does not,
  or the container is not healthy in time, it goes back to the unit by itself. The PCs see the Pi disconnect for a few seconds
  and reconnect with no new pairing: the device ID lives in the `syncthing` home folder, which stays where it is.
- **Back:** `MODE=syncthing-back` puts only Syncthing back on its unit (the other containers keep running); it is also the way
  out of a `MODE=syncthing` that was cut off. `MODE=rollback` brings Syncthing back to its unit too when the state file exists,
  and it stops the container before it starts the unit, so the two never run together.
- **Stages work on either side:** stages 7, 20, 21, 31, `sync-check.sh` and the rest reach Syncthing only through `st_cli`
  (and `st_exec`, `st_active`) in `lib-stack.sh`, which runs `syncthing cli` inside the container or as the foundry user on
  the host. Run them with `lib.sh`, `lib-stack.sh` and the stage joined, as everywhere else on this page. Stage 7 on a Pi where
  Syncthing is a container writes no unit.
- **What reports it:** `deployed-state.sh` shows the `syncthing` container (health, restarts, image tag) or the unit, and
  fails when both run; `MODE=status` does the same. The Pi soak watches whichever side runs it, and the rebuild drill's
  `-SyncthingSide Compose` starts it the Compose way.

- **Image:** official `syncthing/syncthing:1.29.5`, pinned by tag and the multi-arch index digest (`linux/arm64` is in it).
  1.29.5 is the Pi's own version, so the move changes only where it runs (same index, the way back is the unit); v2 is a
  later item of its own. Stage 23 pulls it by digest after the build, so a re-tagged copy is never used; a checkout
  from before the service just warns.
- **As the unit runs it:** the same flags (`serve --no-browser --no-restart --no-default-folder --skip-port-probing
--no-upgrade`), the home `$TOOL_DATA_DIR/syncthing` and the GUI on `127.0.0.1:8384` only (`STGUIADDRESS` too, the image
  defaults to all interfaces), the foundry user (`FOUNDRY_UID:FOUNDRY_GID`), host networking (22000 TCP and QUIC, 21027
  local discovery), `cpu_shares: 256` (the unit's `Nice=10`), 30 s to stop.
- **Mounts:** only `$TOOL_DATA_DIR/syncthing` and `$TOOL_DATA_DIR/obsidian`, same path inside and out so `config.xml` needs
  no edit, plus `/etc/localtime` read-only. A missing folder is a start error (`create_host_path: false`).
- **Health:** `/rest/noauth/health` with the image's own curl. No `depends_on`, no gate service.
- **Test:** `bash scripts/pi/container-test/syncthing-image.sh` runs the real image as `linux/arm64` with a home the image
  made and no network (needs a Docker daemon, so not part of the Pi test image): the profile, the pin, uid 988 under
  `no-new-privileges`, a missing folder, the health endpoint and Docker's verdict, and that a recreated container keeps the
  device ID, the folder and the GUI address. `pi-images.yml` runs it; the text checks are in
  `scripts/pi/compose-port-enforcement.test.mjs`, the stage 23 pull in `container-test/stage23-scenarios.sh`.

### The Discord bot as a container

The bot and voice recorder is the fifth service, `discord-bot`, behind the compose profile of the same name, so nothing
starts it by itself and a rehearsal never does (two bots on one token would both answer `/record`). It is its own image
target (`deploy/pi/Dockerfile`, `discord-bot`), uses host networking (voice is UDP), reads the same
`/etc/foundry-ai-tool/discord-bot.env` as the unit and writes to the same `$TOOL_DATA_DIR/recordings` folder with
`umask 0007`, so the PC's pull over SSH still works. It stops on SIGINT with 60 s to finish and convert a recording, like
the unit. It is no gate service: a bot that is down never rolls the stack back.

- **Switch:** `MODE=bot` on a cut-over Pi, with a snapshot from today and no recording in progress. It stops and disables
  the unit (left installed), writes `COMPOSE_PROFILES=discord-bot` into `deploy/pi/.env`, starts the container and waits
  for its "Logged in as" line. A bot that does not log in goes back to the unit by itself. Needs the image (stage 23, or
  stage 5 with a release that has it) and `discord-bot.env` with a token.
- **After a settings or token change:** `set-discord-token` writes the file and recreates the container itself (then shows the login line); stage 26 does the same for its settings. Stage 8 on a bot container keeps the folders and the host copy and leaves the unit off.
  `MODE=bot-restart` stays for a recreate by hand. Stage 27 leaves the container alone and points to `MODE=bot-restart`.
- **Game-night watch:** with the unit off the watch reads the recorder through its status address, so `MODE=bot` adds
  `FOUNDRY_AI_BOT_STATUS_PORT` (default 3110) to `discord-bot.env` and `WATCH_RECORDER_STATUS_URL` to
  `gamenight-watch.env` when they are missing (append only).
- **Back:** `MODE=bot-back` puts only the bot back on its unit (the other four containers keep running); it is also the
  way out of a `MODE=bot` that was cut off (a rerun of `MODE=bot` continues it too). `MODE=rollback` brings the whole
  stack back to units, the bot unit included, and takes the profile out of `.env`.
- **A silent Docker daemon** refuses stages 8, 26 and `set-discord-token` (the container would come back with the daemon).
- **Check:** `deploy/pi/bot-container-check.mjs` runs in CI (`pi-images.yml`, ARM64 image, no token): the voice libraries load,
  UDP works, and a synthetic recording converts into the recordings folder with group write. `deploy/pi/deployed-state.sh`
  fails when the unit and the container run together.

### The Cloudflare tunnel as a service

`compose.yml` has a sixth service, `tunnel`, behind the compose profile of the same name. **Nothing starts it by itself:** the
tunnel runs as the host unit `foundry-ai-tool-cloudflared.service` until `24-compose.sh` `MODE=tunnel` moves it, and a
rehearsal (`MODE=up`) never starts it, because two connectors on one token both take traffic and both want
`127.0.0.1:20241`. Do not start it by hand next to the unit.

- **Switch:** `MODE=tunnel` on a cut-over Pi, with a snapshot from today, a quiet table (no players online, no recording)
  and the token file in the shape of a tunnel token (checked, never printed). It pulls the pinned image first (a failed
  pull changes nothing), writes the record `compose-tunnel.state`, stops and disables the unit (left installed), adds
  `tunnel` to `COMPOSE_PROFILES` in `deploy/pi/.env` next to `discord-bot`, starts the container and waits up to
  `TUNNEL_WAIT` (default 90) seconds for a healthy container and `127.0.0.1:20241/ready` = 200. Otherwise it goes back to the
  unit by itself. Expect 10 to 20 seconds without the tunnel. A rerun on a Pi where the tunnel already is a container only
  checks it; one that was cut off after the unit stopped continues from the record.
- **Back:** `MODE=tunnel-back` puts only the tunnel back on its unit (the other containers keep running); it is also the
  way out of a cut-off `MODE=tunnel`. `MODE=rollback` brings the whole stack back to units, the cloudflared unit included
  when the record exists, and takes the profile out of `.env`. `MODE=tunnel-restart` recreates the container (after a token
  change). `MODE=status` shows the unit and the container and fails when both run (two connectors on one token). `set-tunnel-token.sh` and stage 12 see the container (`cftunnel_mode` in the shared helpers): the script writes the token file and recreates the container, stage 12 keeps its refusals and the apt install, writes, enables and starts no unit and checks the container's health and `/ready`. A cloudflared unit that is active or enabled next to the container, or a cut-off `MODE=tunnel` (its record, no container), makes both refuse.

- **Image:** official `cloudflare/cloudflared`, pinned by release tag and the multi-arch index digest (`linux/arm64` is in
  it). Bump both together by PR; the container test below follows the pin in the file. The image is distroless (no
  shell), so every command is exec form.
- **Network:** `network_mode: host`, like the rest of the stack, so the routes set at Cloudflare (`http://localhost:30000`,
  `http://localhost:3000`, `tcp://localhost:31414`) reach the other containers and **nothing changes at Cloudflare**.
  Metrics on `127.0.0.1:20241` only.
- **Token:** the file the unit reads, `/etc/foundry-ai-tool/cloudflared-token` (root, 0600), mounted read-only and read
  with `--token-file`. It is never an environment value, so `docker inspect`, `docker logs` and compose output never hold
  it. A missing file is a start error (`create_host_path: false`), never an empty root-owned folder. The container runs
  as uid 0 with every capability dropped, a read-only root and `no-new-privileges`.
- **Restart and health:** `restart: always` (back after a reboot or a daemon restart, like Foundry), no `depends_on`
  (cogm and the player hosts must answer while Foundry is down), no gate service. The healthcheck is the binary's own
  `cloudflared tunnel --metrics 127.0.0.1:20241 ready` (non-zero until connected).
- **Test:** `bash scripts/pi/container-test/tunnel-image.sh` runs the real pinned image as `linux/arm64` with a made-up
  token and no network (Docker Desktop with emulation, or an ARM host; it needs a Docker daemon, so it is not part of the
  Pi test image): the profile, the hardening, the missing token, the root 0600 file, `tunnel ready` exit codes, and the
  token's absence from every output. `pi-images.yml` runs it. The text checks are in `scripts/pi/compose-port-enforcement.test.mjs`.

### What changes after the cutover

- **Day two works on the containers (D-149).** Stage 5 (a new release), stage 7 (the vault: a changed bridge.env or dashboard.env recreates only that container; Syncthing is a host unit until `MODE=syncthing` moves it, and stage 7 works on either side), stage 11 (worlds, also Plan B's push-back), stage 19 (join page look), stage 21 (player vaults), stage 25 (modules), `gm-script` (and so stages 22 and 34: the Assistant GM container is stopped and started around a run with the host's Chromium),
  `switch-world` and `kit-session` run on a cut-over Pi through `use_stack` in `lib.sh`: they stop and start the existing
  containers (`docker stop|start|restart`, never a recreate), except where a container has to change. Stage 5 builds the
  host checkout as before, copies the old `deploy/pi/.env` into it, builds the images first (the running containers stay
  untouched while that builds) and then recreates only the containers whose image or settings changed, on a quiet Pi.
  Stage 21 keeps `FOUNDRY_AI_PLAYER_VAULTS_DIR` in `deploy/pi/.env` and recreates only the dashboard when it changes. The
  kit session's Kit GM browser is a plain container named `foundry-ai-tool-kit-gm-browser` (same image as the Assistant GM,
  not in the compose project). A release update, a module update, a world switch or a kit run no longer needs a rollback.
- **Every other stage refuses.** A stage that would start, restart or enable `foundry.service`, the bridge, the dashboard
  or the Assistant GM (3, 5-check-world) stops at once with "the stack runs as containers", before it changes anything, because it would
  start a second copy next to the containers. `FORCE=1` does not lift it. It looks for any container of the live
  project, a stopped one too, and a Docker daemon that does not answer counts as "containers may exist". The way back is
  `MODE=rollback`. The read-only modes of the guarded stages (30 `CHECK=1`, kit-session `MODE=status`)
  are refused too: after the cutover look at the stack with stage 24 `MODE=status` and
  `deploy/pi/deployed-state.sh`. The cutover itself is refused while a dnd5e system trial (stage 14) or a kit session is
  open, so finish those first. The Discord bot stays its systemd unit after the cutover until `MODE=bot` moves it; from then
  stages 8, 26 and `set-discord-token` work on the container (they recreate it, never the unit); stage 27 writes the settings and points to `MODE=bot-restart`.
- **The nightly backup follows the stack.** `6-backup.sh` writes a nightly script that, after the cutover, stops the
  Foundry **container** (not `foundry.service`), checks that it is stopped, copies the worlds with restic and starts it
  again. The Assistant GM container is not counted as a player. If the daemon is silent and `foundry.service` is not
  running either, the backup reports an error instead of copying a data folder that may be in use. Run stage 6 again
  **before** the cutover so the Pi has the new nightly script (it is a file on the Pi, not in the checkout): `MODE=cutover`
  refuses, dry run too, while the installed script does not know the containers.

### Two sittings

Never on a game-night day, never with players online, a `dietpi-backup` snapshot first and the OK each time
(`pi-work`). Commands go over `ssh foundry-pi` with `lib.sh`, `lib-stack.sh` and `24-compose.sh` joined (see above).

1. **Rehearsal.** Stage 23 (Docker, `.env`, images), then `MODE=up` on the `test.env`
   ports with its own data folders (command above), then look at `deploy/pi/deployed-state.sh`, open the rehearsal
   dashboard on port 3300 and join the rehearsal Foundry on 30100 from the Tailscale name. End with `MODE=down` and the
   same ports. The live units never stop in this sitting.
2. **Cutover**, at least 7 days before session 0, otherwise after G2 (D-142). A snapshot (quiet table), then stage 6 again (it needs both itself), then `MODE=cutover DRY_RUN=1` (prints the plan, changes nothing), then `MODE=cutover`. Check
   `MODE=status` and `deploy/pi/deployed-state.sh` (no unit and container running together), join Foundry, and let one
   backup run (`systemctl start foundry-backup.service`, on a quiet table; it stops the Foundry container for the copy)
   before calling it done. **Rollback** at any
   time: `MODE=rollback` (no quiet table needed), then the units run as before.

`deploy/pi/deployed-state.sh` (or `deployed-state.ps1` from the PC) shows which side is running and fails when a
unit and its container both run.

## Checks

- Each container has a health check (`healthcheck.mjs`): Foundry `/api/status`, the bridge control port, the dashboard
  `/api/health`, and for gm-browser the bridge's `link_status` (the module's socket is connected). gm-browser is
  reported but is not part of the gate that decides whether the stack is up: it needs the world, its login and the module.
  The Discord bot (profile `discord-bot`) asks its own status endpoint, `/status` on `FOUNDRY_AI_BOT_STATUS_PORT` from its
  env file (host `FOUNDRY_AI_BOT_STATUS_HOST`, default loopback), and checks only the process while that port is unset.
  The check fails when `/status` says `"loggedIn": false` (the reason shows the bot's `loginError`, for example
  `getaddrinfo EAI_AGAIN discord.com`); a build without the field counts as fine. `start_period` is 120 s for a slow
  first login. Docker does not restart an unhealthy container by itself, so the bot exits itself (code 1) when the Discord
  client has been not ready for 10 minutes with no recording running, and `restart: unless-stopped` starts a fresh one.
  A failed login at startup is retried for ever (5 s growing to 60 s, one log line each); an invalid token or disallowed
  intents exit at once with one clear line instead (`docker logs`).
- `restart: unless-stopped` restarts a container that exits, also after a clean exit; the foundry service uses `restart:
always`, because the nightly backup stops that container with `docker stop` and a reboot in that window must still bring
  it back (the backup's own exit path starts it again otherwise). If Foundry is ever down after a cutover night:
  `docker start $(docker ps -aq --filter label=com.docker.compose.service=foundry)`. A restart count of 5 or more
  is a crash loop in `deployed-state.sh`.

## Docker on the host

Stage 23 sets `live-restore` in `/etc/docker/daemon.json` (only when that file does not exist), so containers survive a daemon
restart such as a `docker.io` upgrade. Docker also sets the iptables FORWARD policy to DROP (nothing on the Pi forwards
traffic; the containers use host networking) and `/var/lib/docker` sits on the root file system, so the nightly
`dietpi-backup` snapshot includes it (the images are rebuilt by stage 23, nothing in there is needed to restore).

## Image sizes

From the ARM64 `pi-images` run: app 296 MB, foundry 253 MB, gm-browser 981 MB (a build takes about 8 minutes on the runner).
