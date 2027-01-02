---
title: Game-night watch and guards
description: The game-night watch, the assistant GM hang watchdog, the crash guard and the clock sync.
---

# Game-night watch and guards

Part of [PI-SETUP](../PI-SETUP.md).

## Game-night watch (I-145)

`scripts/gamenight-watch.mjs` runs on this PC (nothing is installed on the Pi). Every minute it calls
Foundry's `/api/status` and posts to a Discord channel when Foundry does not answer, answers slowly, or
is back. One message when it goes down or slow, one when it recovers; a single miss or slow answer
posts nothing (defaults: 2 misses in a row for "down", 3 slow answers in a row for "slow", over 3 s;
2 good answers in a row for "back").

```powershell
node scripts/gamenight-watch.mjs --url http://<pi-address>:30000            # dry run: log only
node scripts/gamenight-watch.mjs --url http://<pi-address>:30000 --post     # post to Discord
```

Posting is opt-in (`--post`). It uses the bot token already in `%APPDATA%\foundry-ai-tool\discord-bot.env`
(never printed) plus `GAMENIGHT_WATCH_CHANNEL_ID=<channel>` in the same file, and optionally
`GAMENIGHT_WATCH_MENTION_IDS=<your id>,<GM id>` to ping you both. The bot must be in that server and
allowed to post in the channel. Another env file: `--env-files a.env,b.env` (comma separated, a later file wins; the old
`--env-file` still works but warns, because Node itself reads `--env-file` from the whole command line and stops on a
file it cannot open). Tune with `--interval`, `--slow-ms`, `--timeout-ms`, `--fail`, `--slow`,
`--recover`. For a test, point `--url` at the test server (`http://localhost:30001`) and stop it with
`scripts/test-env/stop.ps1 -Only foundry`.

The message names no address (the log line shows it without user name, password, query string or fragment). A message that Discord
refuses is kept and tried again at every check, so a short Discord outage does not lose the "down"
message; a late message says when the problem was noticed. With `--post` the watch first asks Discord
whether the bot can see the channel and stops with an error if not. Foundry counts as up only when
`/api/status` answers 200 with a running world (`active: true`); a redirect, the setup screen or a login
page counts as a miss. Use the Pi's own address (`http://<pi-address>:30000`): the players' Cloudflare
address is not checked. A Foundry that stays slow gets no second reminder, and a link that flaps posts a
down and back pair each time.

`--once` makes one check and exits with 1 if Foundry is not healthy or a post is unsent. One check
alone never posts "down" (it takes `--fail` misses in a row), so to test posting use
`--once --post --fail 1` against a stopped test server.

This PC copy only works while the PC is on and can reach the Pi. The same watch runs on the Pi itself as a
service with more checks: see [Game-night watch on the Pi (stage 29)](game-night-watch.md#game-night-watch-on-the-pi-stage-29).

## Clock sync (stage 18)

DietPi's default time sync (`CONFIG_NTP_MODE=2` in `/boot/dietpi.txt`) is "boot + daily": systemd-timesyncd
syncs once, then DietPi stops it again. `timedatectl` still says "System clock synchronized: yes" (the kernel
flag stays set for some hours) but "NTP service: inactive", and the clock drifts between syncs. Cloudflare Access tokens and
the board's hourly report need a correct clock. Stage 18 (`scripts/pi/remote/18-time-sync.sh`) sets DietPi's
mode 4 (daemon + drift) with `dietpi-set_software ntpd-mode 4`, so timesyncd stays enabled and running and a
later DietPi update keeps it. DietPi's tool also rewrites `/etc/systemd/timesyncd.conf` from `CONFIG_NTP_MIRROR` (default: removes it;
a hand edit would be lost, the snapshot has it). Nothing else is touched and nothing restarts.

- **Look first (changes nothing):** `cat scripts/pi/remote/lib.sh scripts/pi/remote/18-time-sync.sh | ssh foundry-pi 'DRY_RUN=1 bash -s'`
- **Run:** after a `dietpi-backup` snapshot and the user's OK,
  `cat scripts/pi/remote/lib.sh scripts/pi/remote/18-time-sync.sh | ssh foundry-pi 'bash -s'`.
  It ends by waiting (up to 90 seconds) for "NTP service: active" and "System clock synchronized: yes".
- **Check later:** `... | ssh foundry-pi 'CHECK=1 bash -s'` or `timedatectl`.
- **Undo:** the same pipe with `UNDO=1` (back to DietPi's mode 2).
- Tests: `scripts/pi/time-sync.test.mjs` (the stage in bash with stand-ins for systemctl, timedatectl and DietPi's tool).

## Assistant GM hang watchdog (in the driver; stage 28 retired)

A frozen Assistant GM page keeps its module socket for a while, so the 2 minute no-socket restart never sees it. The driver
(`scripts/pi/remote/assistant-gm.mjs`) asks its own page for a trivial value every 15 s; a page that has not answered
within 10 s counts as silent, and 120 s of silence restarts the browser (the driver exits 1 and Docker's `restart: unless-stopped`,
the Kit GM unit's `Restart=always` or Plan B's loop starts it again). It is on for every caller of the driver, including the Kit GM and
the Assistant GM during stage 14's dnd5e migration; the 120 s and the cap of three restarts bound a slow migration. It has the same cap
as the link check (three restarts in six hours) but counts its own restarts in `page-restarts.json` in the browser profile, apart from
the link check's `link-restarts.json`. It is on by default; `GM_PAGE_WATCH=0` turns it off. No module change.

- **Compose:** the driver is baked into the `gm-browser` image, so a new driver reaches the Pi with the image: stage 5 rebuilds it
  (D-153). Stage 28, which swapped the driver file on a units Pi and refused on Compose, is retired (the user, 2026-12-01).
  `deploy/pi/deployed-state.ps1` still compares the deployed driver's hash; the fix for "behind" is stage 5.
- **Tests:** `scripts/pi/assistant-gm-watchdog.test.mjs` (the ping decision and the real driver against a stand-in `playwright-core`
  whose page freezes).
- **Real-Chromium check (a Pi sitting, only with the user's OK, drops the bridge link):** freeze the Assistant GM's Chromium
  processes but not the driver and watch for `the page has not answered a ping for 120 s; restarting the browser` and the rejoin,
  about 2.5 minutes later. First read-only preconditions: `page-restarts.json` in the browser profile has fewer than 3 entries from
  the last 6 h, and nobody is online. On Compose, freeze the container's Chromium pids (`docker top`, `kill -STOP` all but the driver)
  and, if it does not come back, `docker restart` the gm-browser container (ask for the user's OK first).

## Game-night watch on the Pi (stage 29)

`scripts/pi/remote/29-gamenight-watch.sh` (backlog `watch-on-pi`) installs the watch as the service
`foundry-ai-tool-gamenight-watch` so the GM gets the `#gm-bot` alerts without the PC being on. It reuses the PC
watch's state machine and posting (`scripts/gamenight-watch.mjs`) through `scripts/gamenight-watch-pi.mjs`.

**When it runs:** the service is always on but idle. It asks the bridge every minute whether a play session is
marked (`get-play-session`, the same marker `mark-play-session` writes). While one is open it checks, every minute:

| Check          | How                                                                                                                                             |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Foundry        | `/api/status` on the Pi answers 200 with a running world, slow over 3 s                                                                         |
| Dashboard      | `/api/health` answers `ok`, `controlChannel: connected` and not `splitEnabled: false`                                                           |
| Bridge link    | the bridge's `link_status` says the Foundry module socket is connected                                                                          |
| Recorder       | the Discord bot's unit is active (as a container: its status address answers), with no fault listed there (a quiet speaker or nudge is not one) |
| Public address | `/api/status` on the public address, with a Cloudflare Access service token; off until configured                                               |

It posts to `#gm-bot` when it starts ("Game-night watch started", with each check's first result), when a check
is down for 2 probes in a row, slow for 3 in a row, or back after 2 good ones, and when the session is marked
ended (2 closed readings in a row) or the service stops. A bridge that does not answer changes nothing about the
session (watch on stays on, off stays off), but the bridge check itself then reports. Posts hold no address, no
query string and no token; the log shows host names only.

A session that is still marked open but has had no event for 2 hours, with Foundry or the bridge's link to Foundry's module down (the 04:30
backup on a late night), raises no alarm and no start post. A session whose last event came between 02:30 and 04:30 is
not quiet yet at 04:30, so the backup can still raise an alarm that night. The end post reads "the session has ended or has gone quiet", because
nobody may have marked the end. A recorder check that cannot read `systemctl` as the `foundry` user counts as "cannot
tell" in the log, not as a down recorder. A settings problem (a bad number or address, no token, Discord refusing the
channel, or a public address on plain http while the Access token is set) exits 2 and the service stays stopped;
fix the file, then restart it. `set-discord-token.ps1` and stage 26 restart the watch for you (stage 26 also on a rerun
when its settings file is newer than the running watch) and warn when no "watching" line follows; stage 29 waits for
that line after a start or restart and fails when it never comes. A stop signal while a round runs waits for the round
and posts "the service is stopping" once.

**Install (user OK and a `dietpi-backup` snapshot first; never on a game night).** Step 1, read-only, before anything
else: check that the `foundry` user can ask systemd about the recorder, the way the watch does:

```bash
ssh foundry-pi 'runuser -u foundry -- systemctl is-active foundry-ai-tool-discord-bot.service; echo exit=$?'
```

This is the unit path. Once the bot runs as a container (stage 24 `MODE=bot`) the unit is off and `inactive` is expected; the watch
then reads the recorder through its status address (`WATCH_RECORDER_STATUS_URL`, which `MODE=bot` adds), and the bot's log is
`docker logs foundry-ai-tool-pi-discord-bot-1`. `MODE=bot-back` returns the bot to the unit.

`active`/exit 0 or `inactive`/exit 3 are both fine; anything else means the recorder check will report "cannot tell".

```bash
scp scripts/gamenight-watch.mjs scripts/gamenight-watch-pi.mjs foundry-pi:/root/
cat scripts/pi/remote/lib.sh scripts/pi/remote/29-gamenight-watch.sh | ssh foundry-pi 'DRY_RUN=1 bash -s'
cat scripts/pi/remote/lib.sh scripts/pi/remote/29-gamenight-watch.sh | ssh foundry-pi 'bash -s'
cat scripts/pi/remote/lib.sh scripts/pi/remote/lib-gm-passwords.sh scripts/pi/remote/29-gamenight-watch.sh | ssh foundry-pi 'CHECK=1 bash -s'
```

After the five checks, `CHECK=1` also reads (read-only, by name) whether Foundry has an administrator password and whether any
world has a Gamemaster or Assistant GM without a password, the same check as stage 12 and `gm-passwords.sh`. It prints
`FOUND: no administrator password` or `FOUND: <world>: Gamemaster "<name>" has no password` and exits 1; without
`lib-gm-passwords.sh` in the pipe it fails and says so. Run it before a game night.

It needs stage 8 and 26 done (the bot token and `GAMENIGHT_WATCH_CHANNEL_ID` in `discord-bot.env`; it checks the names only).
It restarts nothing but itself, and itself also when `discord-bot.env` changed or is newer than the running watch. `UNDO=1` removes the service and the files and keeps the settings file.

The files come from the PC, not from the release build: copy them from a clean checkout of `main` at the merge commit. The stage
writes `SHA256SUMS` next to them (and `CHECK=1` prints it) so the hashes can be compared with
`git show aitool/main:scripts/gamenight-watch.mjs | sha256sum` and
`git show aitool/main:scripts/gamenight-watch-pi.mjs | sha256sum` (both files). A paper night (`mark-play-session` with `mode: "paper"`) is not
watched, because Foundry is closed on those. That needs a bridge build whose `get-play-session` reports `mode`; on an older bridge
a paper night would look like a live one and alarm, so run stage 5 with the release that has it before the first real session.

**The public check:** on the first run the stage creates `/etc/foundry-ai-tool/gamenight-watch.env`
(`root:foundry` 0640, every line commented out). To switch the public check on, the user (not Claude) adds
`WATCH_PUBLIC_URL`, `CF_ACCESS_CLIENT_ID` and `CF_ACCESS_CLIENT_SECRET` to it and restarts the service. The
Access application must allow that service token (policy "Service Auth") for the public address. The stage never
reads or prints the values. Other settings (ports, the recorder unit and status address, mention ids) are listed
in the template.

## Crash guard and clock check (stage 32)

`scripts/pi/remote/32-crash-guard.sh` (backlog `pi-crash-loops-clock`) makes a crash loop and a drifting clock visible.
Drop-ins `10-crash-guard.conf` on `foundry`, the bridge, the dashboard and the
Assistant GM browser (each only while it is an enabled systemd unit, not after a compose cut-over) set a start limit (Foundry 10 starts in 300 s, the Assistant GM browser 10 in 600 s, bridge and
dashboard 30 in 600 s), `RestartMode=direct` and `OnFailure=foundry-ai-tool-alert@%n.service`; Foundry also gets
`Restart=always`, so a clean exit no longer leaves it down. When a unit trips its limit, the alert unit (as `foundry`,
bot token from `discord-bot.env`) posts one fixed line to #gm-bot. A timer runs the clock check every 15 minutes: two
bad checks in a row post once, the first good one posts "synchronized again".

**On Docker Compose (after the stage 24 cutover) the containers are guarded too.** The four drop-ins above sit on units that
are then disabled, so the stage skips them. When a container of the live project exists (or the Docker daemon does not
answer), it installs `foundry-ai-tool-container-guard.timer` instead: every minute, as root, it reads `docker inspect`
(read-only, never a stop or a restart) for the foundry, bridge, dashboard and gm-browser containers, and the discord-bot and tunnel containers when they exist. A minute is bad when
the container is restarting, its restart count went up since the last look, or its health check says unhealthy. Five bad
minutes post one line to #gm-bot ("the bridge container is not steady: ...", with the `docker ps` and `docker logs`
lines to look at), the same alert script and channel as the units path; the count starts over only after five good minutes
in a row, so a crash every few minutes still reaches the alert, and those five good minutes are also when it posts "steady
again". A container stopped on purpose (the nightly backup stops Foundry) is exited, not restarting, and its health check is
not read, so it posts nothing. A Docker daemon that is stopped or silent is not judged here, and the guard never asks a stopped
`docker.service` (that would wake it through its socket and bring the stack back); the game-night watch on the PC covers a
Foundry that does not answer. A Pi rolled back with `FORCE=1` (Docker off for good) needs no container guard.
`CHECK=1` on a cut-over Pi fails when this guard is missing, when its timer has not run, or when a container is restarting
or unhealthy right now; on a Pi without containers it asks for nothing new. Run the stage again after the cutover so the
guard gets installed. The backup and clock parts are the same on both. Tests: `scripts/pi/container-test/stage32-stack-scenarios.sh`
(the shared fake docker, runs on any machine with bash) and `stage32-scenarios.sh` (the units path, ARM64 container).

**A missed nightly backup is announced too** (backlog `backup-miss-alert`). When stage 6's `foundry-backup.service` exists,
the stage adds `foundry-backup.service.d/10-backup-alert.conf` (`OnFailure=` only: the backup is a oneshot, no start limit).
The 04:30 restic backup exits 1 both when it fails and when it skips the night (players still online after the waits,
critical disk space), and also when it ends with Foundry still down (the backup stops Foundry and could not start it
again), so any of the three posts "last night's backup failed, was skipped, or left Foundry down afterwards" to #gm-bot the
same morning (the last wait ends about 07:30). The line names the first look (`journalctl -u foundry-backup -n 50`), the
fix when Foundry is down (`systemctl start foundry.service` on units; on the Docker stack `docker start foundry-ai-tool-pi-foundry-1`) and the rerun when it is quiet. Run stage 32 again after stage 6 if the backup unit was not there the first time. The
dietpi-backup snapshot at 01:25 is not covered, and a night where the timer never fires (the Pi was off at 04:30; the timer has `Persistent=false`) posts nothing; the PC's pull record (PB-06) and the bot watch the copies.

**A tripped unit stays down (units only; on the Docker stack the container guard above posts a crash loop, and `docker ps` is the check).** Before this stage a Foundry fault of a few minutes cleared by itself; now, after the limit,
Foundry stays failed until someone runs this over ssh (the alert text says so):

```bash
systemctl reset-failed foundry.service && systemctl start foundry.service
```

On the Docker stack there is no `reset-failed`: `docker start foundry-ai-tool-pi-foundry-1`.

Manual `systemctl restart foundry.service` chains (stages 11, 13, 14 and `kit-session.sh`) count toward Foundry's start
limit (10 in 300 s): a stage that restarts Foundry several times in a row can trip it, and the unit then stays failed
until the `reset-failed` line above.

On the Docker stack the Cloudflare tunnel is a container too, so with Docker down players get Cloudflare's
error 1033, not a 502.

On game night with Foundry down, Plan B (`docs/dev/PLAN-B.md`) is the fallback while that is fixed. Systemd 257 also has
`RestartSteps=` and `RestartMaxDelaySec=` (a back-off that never gives up) if the user prefers that for Foundry.

The sitting, after the user's OK, on a day without a game: `DRY_RUN=1`, a `dietpi-backup` snapshot, the real run (it
restarts nothing, runs the clock service (the timer also fires once on enable) and posts one test line to #gm-bot, plus a
clock alert if the clock is not synchronized), then `CHECK=1`. `UNDO=1` removes
everything it installed.
