---
title: Running the kit
description: Commands, sizes, running it live and on the Pi, the three test servers and the kit run command.
---

# Running the kit

Part of [TEST-KIT](../TEST-KIT.md).

## Commands

```text
node scripts/test-kit/kit.mjs <command> [options]
```

| Command | What it does                                                                                                            |
| ------- | ----------------------------------------------------------------------------------------------------------------------- |
| `init`  | Creates the kit world's files and its users (Kit GM, Claude, Kit Player; passwordless, kept as test data). Run it once. |
| `build` | Opens the GM session and builds the kit. Writes the manifest.                                                           |
| `run`   | Runs the scenarios against the built kit and writes a report.                                                           |
| `all`   | `build`, then `run`.                                                                                                    |
| `check` | Loads and validates every scenario against the tool catalog. Needs no Foundry.                                          |

| Option                     | Meaning                                                                                                                                                                                                                                            |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--size smoke\|full\|long` | How big the kit is and which scenarios run. Default `smoke`. See "Sizes".                                                                                                                                                                          |
| `--profile <id>`           | The content profile. Default `srd`. It also picks the kit world.                                                                                                                                                                                   |
| `--classes a,b`            | Build only these classes (identifier or name). A development filter.                                                                                                                                                                               |
| `--no-coverage`            | Skip the coverage pass (see "Pick coverage").                                                                                                                                                                                                      |
| `--coverage-cap <n>`       | The most coverage heroes one run builds. Default 40.                                                                                                                                                                                               |
| `--only a,b`               | Run only these scenario ids.                                                                                                                                                                                                                       |
| `--scenarios <dir>`        | An extra scenario folder (repeatable). The repo's own folder is always on.                                                                                                                                                                         |
| `--world <id>`             | Only a check: it must match the profile's world, or the run stops.                                                                                                                                                                                 |
| `--report-dir <dir>`       | Where the report goes. Default `<kit home>/reports/<time>-<size>`.                                                                                                                                                                                 |
| `--fake`                   | Use the in-process fake instead of Foundry (this is what CI does).                                                                                                                                                                                 |
| `--stopped-bridge`         | `run --fake` only: the negative control. Every scenario runs with the dashboard answering as if the module were not linked (GM actions still run; the GM page and browser are dead) and must fail. CI runs sizes full and long; smoke is a subset. |
| `--headed`                 | Show the GM browser window instead of running it hidden.                                                                                                                                                                                           |
| `--target local\|pi`       | Where to run. Default `local` (this PC's test server). `pi`: see "Running it on the Pi".                                                                                                                                                           |
| `--not-game-night`         | Pi target only: you confirm today is not a game night. Required.                                                                                                                                                                                   |

`npm run kit` is a short way to start it. `npm run kit:test` runs the kit's own unit tests.

### Sizes

| Size    | Heroes                                                                         | Scenarios                       |
| ------- | ------------------------------------------------------------------------------ | ------------------------------- |
| `smoke` | every class once, at level 5, with its first subclass                          | the scenarios that list `smoke` |
| `full`  | every class at 1, 5, 11 and 17, and every subclass at 20, plus coverage heroes | the scenarios that list `full`  |
| `long`  | the same heroes as `full`                                                      | scenarios that list `long`      |

The monster scenarios also read the size (`t.size`): `smoke` probes a sample of the monsters (see "The monsters"), `full` and
`long` probe every one.

The plan is `HERO_PLAN` in `lib/contract.mjs`. A class gets its subclass from the level its own
Subclass advancement says (level 3 for most classes, earlier for a few). Below that level the
hero has none.

### Running it live

The local test environment must be up with the kit world of the profile. One world at a time:
stop Foundry before you start it on the other world.

```powershell
pwsh scripts/test-env/sync-module.ps1
pwsh scripts/test-env/start.ps1 -World ai-tool-kit-srd
node scripts/test-kit/kit.mjs all --profile srd
pwsh scripts/test-env/stop.ps1
```

The `srd` profile lists the Actor Studio module under `modules`; run `kit init` once on a kit world to
enable it (the `heroes-studio` scenario fails with that advice when the module is not active).

The kit opens its own GM page first. The bridge only has a Foundry link while that page is open.
Each test server is shared: run one live job at a time on it. See the `foundry-test-env` skill.

### The scene fixture

`node scripts/test-kit/kit.mjs fixture --profile strahd` adds a scene ("Kit Fixture Scene"), two named
tokens and a party group to the kit world through the Kit GM's browser, so the canvas probes
(`canvas-tools-headless`) have inputs in a world with no campaign scene. It is kit-flagged (the next
`kit build` wipe removes it), edits no existing document except that the fixture scene becomes the active one, and a second run changes nothing. Local
target only: `--target pi` refuses it (a scene needs a canvas, which the Pi's GM browser lacks).

### Running it on the Pi

`--target pi` runs the scenarios that only call bridge tools against the Orange Pi's throwaway
world `strahd-kit` (I-028: which bridge tools need a canvas that the Pi's headless GM browser, set to
Foundry's "Disable Canvas", does not have). It is a first slice: no clicking, no build.

1. **The Pi side.** A kit session must be up (docs/dev/PI-SETUP.md, "Kit session"): after a
   `dietpi-backup 1` snapshot and your OK, `kit-session.sh MODE=up` launches `strahd-kit`, makes the
   GM user `Kit GM` with a generated password, makes it the module's bridge user, and starts a
   headless browser that joins as `Kit GM` and holds the bridge link. The real Assistant GM browser
   stays stopped, so the Claude Desktop connectors see the test world until `MODE=down`.
2. **The targets file**, outside the repo, `%LOCALAPPDATA%\foundry-ai-tool\kit-targets.json`
   (`KIT_TARGETS_FILE` overrides the path). Host and ports, and the paths of two files on this PC;
   no secret is in it, and any other key is refused:

   ```json
   {
     "pi": {
       "host": "foundry-pi.your-tailnet.ts.net",
       "dashboardPort": 3000,
       "foundryPort": 30000,
       "forwardPort": 30500,
       "dashboardTokenFile": "C:\\Users\\you\\AppData\\Local\\foundry-ai-tool\\dashboard-token.txt",
       "kitGmPasswordFile": "C:\\Users\\you\\AppData\\Local\\foundry-ai-tool\\kit-gm-password.txt"
     }
   }
   ```

   `host` must be the Pi's full Tailscale name (`tailscale status` on the Pi, or the address of the
   dashboard link; the Pi's is `foundry-pi.tailf949aa.ts.net`), not the short name `foundry-pi` (which is what the kit
   falls back to when `host` is missing, so always set it): the
   Pi dashboard only answers the host names in its `DASHBOARD_ALLOWED_HOSTS` and refuses any other with
   HTTP 421 (`host-not-allowed`), which the kit reports as "answered HTTP 421".

   `dashboardTokenFile` is optional. It holds the dashboard's GM token, for a dashboard that has one
   (`GM_DASHBOARD_TOKEN` set, as it will be after Part C; the kit sends it as `X-CoGM-Token`).
   Leave it out while the Pi dashboard runs in single-user mode, as it did on 2026-10-13. `kitGmPasswordFile` is the
   per-session `Kit GM` password: `pwsh scripts/pi/fetch-kit-login.ps1` copies it from the Pi with
   one read-only command, never prints it, and limits the file to your Windows user;
   `pwsh scripts/pi/fetch-kit-login.ps1 -Remove` deletes it after `MODE=down`. The kit reads both
   files only where it needs them and never prints them. This slice sends the token (when there is one) only; the
   password is for the later clicking slice (`lib/gm.mjs` can already type it into the join form of
   the kit's own throwaway `Kit GM`).

3. **The run:**

   ```powershell
   node scripts/test-kit/kit.mjs run --target pi --not-game-night --only canvas-tools-headless
   ```

   `canvas-tools-headless` calls ten read or plan tools (`list-scenes`, `get-current-scene`,
   `get-token-positions`, `measure-distance`, `get-targets`, `get-token-details`, `get-party`,
   `plan-party-change`, `plan-scene-change`, `open-in-foundry`), applies nothing, and logs one line per
   tool: `canvas-probe <tool>: ok`, `FAILED needs-canvas` (the error mentions the canvas),
   `FAILED other: <message>` or `skipped (<why>)`. A failed probe makes the run exit 1, which is the
   point; the report lists which tools failed. The same scenario also runs in a normal local kit run,
   where the canvas exists, so that report is the baseline to compare with.

4. **A player builds a character (standard array).** While the kit session is up, a headless browser
   can join as `Kit Player` and make a level 1 character in Actor Studio (the table's players then
   level it up to 3 by hand; the kit does not), the way a player at the
   table does, with the standard array arranged by the row arrows (the kit's own player flow types
   scores into manual-input fields, which a standard-array-only table setup turns off). The kit's
   sheet checks (`judgeSheet`) judge the result:

   ```powershell
   node scripts/test-kit/player-run.mjs http://127.0.0.1:30500 "Kit Player" Wizard "Elf, High" Sage --out $env:TEMP\player-run
   ```

   That address is an ssh port forward to the Pi, opened first and left running in another window:

   ```powershell
   ssh -N -L 127.0.0.1:30500:127.0.0.1:30000 foundry-pi
   ```

   With `proxySSL` on (the Pi has it), Foundry 14.371 marks the session cookie `Secure`, so a
   sign-in over `http://<pi-host>:30000` reloads the join page for ever; `127.0.0.1` works, and the
   forward stays off the public name and its login. `pi-soak.mjs` opens and closes its own forward
   on the same port (`pi.forwardPort` in the targets file, default 30500; the live bridge, test server
   and local Foundry ports are refused).

   Class, species and background are optional (those are the defaults). It refuses a GM user, the
   `curse-of-strahd` world and the live bridge ports; `result.json` and `sheet.png` go to `--out`
   (or a new temp folder), never into the repo, and the exit code is 1 when the sheet has problems.
   A Player may not delete actors, so the `Pi Test <class>` actor stays until `kit-session.sh
MODE=down` (which deletes the actors made after `up`). Unit tests cover the argument parsing,
   the arrow moves and the refusals; the live run needs a running kit session (the next Pi day) or
   the PC test world with Actor Studio set to standard array only.

### The Strahd layer (this PC only, in the G1 kit list)

Four licensed scenarios in `<kit home>\licensed\scenarios` (`strahd-barovia`, `strahd-boss`, `strahd-handouts`,
`strahd-tarokka`) run on `strahd-kit`, the throwaway copy of the campaign world. They are part of the full kit
before each gate and the G1 list, run after every refresh of the campaign copy or change of the live module set.

1. Pull a fresh copy: `pwsh scripts/test-env/campaign-copy.ps1 refresh` (or `-Root <folder> -Port <free port>` for a
   private copy when the shared one is running).
2. On a test server on the Pi's dnd5e version (6.1.1, the same as the Pi since the switch; check `systems\dnd5e\system.json` under the server's data folder), with its lock: replace
   `worlds\strahd-kit` with the copy of `curse-of-strahd` (world.json: id `strahd-kit`, the kit title,
   `flags.foundry-ai-tool.kitOf` = `curse-of-strahd`, pack package names and the join background path), copy the
   copy's `modules` over the server's (keep its `foundry-mcp-bridge`), then `sync-module.ps1`.
3. `start.ps1 -Server <X> -World strahd-kit`, then `kit.mjs init --profile strahd` and `kit.mjs build --profile strahd --size full`
   (the boss scenario needs the kit arena scene), with `FOUNDRY_TEST_SERVER` set to that server.
4. `kit.mjs run --profile strahd --size full --scenarios <kit home>\licensed\scenarios --only strahd-barovia,strahd-boss,strahd-handouts,strahd-tarokka`.
   Close every other browser joined to the server first: a second GM tab holds a second bridge link and the
   "open a page" check goes to it.

Last run: 2026-11-23 on server C at `8d9f31959`, 4 of 4 green (before the pin repoint below; on 2026-11-24 `strahd-barovia`
alone ran green on a fresh copy). What the live world looks like to the scenarios:
the castle floors are not in the world yet (their checks say so and skip until the castle import); the book pin
counts are a minimum because the world carries GM prep pins, and a pin may name one of five GM prep journals
(Campaign Structure, The Thistlebottom Brothers, Death House, Bromdur Stonehide, Side Quests & Treasure); the 14 pins
to journals that no longer existed were repointed on 2026-11-24, so the scenario allows no dangling pin; handout reveals are an ordinary write with Undo since
2026-10-30. The Tarokka scenario also checks the flip ceremony: the overlay turns the card on the GM screen, shows
that card and no other name, Escape closes it, and an undo plays nothing.

### Three test servers

This PC has three test servers (C is described below) with the same Foundry install and licence
(`scripts/test-env/servers.json`). Server A (`C:\FoundryTest`, Foundry 30001, bridge 31514 and
31515, dashboard 3100) is for quick checks and `npm run live:roundtrip`. Server B
(`C:\FoundryTestB`, Foundry 30002, bridge 31524 and 31525, dashboard 3101) is for kit runs and
soak runs, so a 70-minute kit run never blocks a roundtrip (`node scripts/live-roundtrip.mjs
--server B` runs the roundtrip on B while you hold B's lock (`scripts/test-env/lock.ps1`); it refuses 31414 to 31416 and any port that
is not that server's dashboard or control port). Each has its own data folder, module
copy, vault, logs and lock (`<Root>\lock.json`). Nobody plays on B.

Server C (`C:\FoundryTestC`, Foundry 30003, bridge 31534 and 31535, dashboard 3102) is B's twin
for a third parallel live check: `pwsh scripts/test-env/server-b.ps1 -Server C` sets it up from A.
B and C stay owner-only on localhost (the licence allows one instance reachable by others, and
that is the Pi). Measured 2026-10-19 with A, B and C all running `ai-tool-test` (idle, one browser
client): per server the Foundry node process is about 130 MB, the test bridge about 70 MB and the
dashboard about 63 MB (about 265 MB each, about 0.8 GB for three) on a 32 GB PC; each browser
client adds more on top.

Every test-env script takes `-Server A|B|C` (default A, or the `FOUNDRY_TEST_SERVER` environment
variable); the kit (`kit.mjs`) reads `FOUNDRY_TEST_SERVER` and talks to that server's dashboard and
Foundry. `npm run kit:run` uses B unless `--server A`. The kit home stays shared (reports,
`last-run.json`, licensed profiles); the kit manifests are per server (`<kit home>\worlds` for A,
`<kit home>\worlds-B` for B), because each server has its own copy of the kit worlds.

`pwsh scripts/test-env/server-b.ps1` sets B up from A and refreshes it: A's licence, admin login and
packages (systems, modules, assets; mirrored, so B gets A's versions), the everyday world and the
kit worlds B does not have yet, with their manifests. `-World <id>` copies one world again (after a
`kit init` or a fresh licensed import on A). It refuses while B's Foundry runs and skips a world
A's Foundry has open. Run it after a package update on A (D-098 keeps the newest versions).

```powershell
$env:FOUNDRY_TEST_SERVER = 'B'
pwsh scripts/test-env/start.ps1 -World ai-tool-kit-srd   # -Server B from the variable
node scripts/test-kit/kit.mjs all --profile srd
pwsh scripts/test-env/stop.ps1
Remove-Item Env:FOUNDRY_TEST_SERVER   # later commands in this shell go back to server A
```

### The kit run command

`npm run kit:run` does all of the above in one go, on demand or overnight (D-102 line 5), on test
server B unless `--server A` (every step below acts on that server):

1. takes the test server's lock (`scripts/test-env/lock.ps1`; with `--wait <minutes>` it queues and
   waits, otherwise a taken lock ends the run with exit code 3),
2. runs `npm run build` and copies the module into the test Foundry (`sync-module.ps1 -NoBuild`),
3. stops the test environment and starts it again on the profile's kit world, so the bridge and the
   dashboard run this checkout's code,
4. runs `kit.mjs all` (build, then the scenarios) with the report in `<kit home>/reports/`,
5. stops the test environment again and releases the lock (also after a failure; Ctrl+C,
   Ctrl+Break, a closed console or a kill signal stops the current step and cleans up the same way,
   a second Ctrl+C exits at once and may leave the lock held),
6. records the result in `<kit home>/last-run.json` (the control center's versions panel shows it)
   and as a row in the vault note `Dev/Foundry AI Tool/Test kit runs.md`, through the vault
   wrapper. Only counts, failing scenario ids and the local report folder go there.

```powershell
npm run kit:run                              # smoke, srd profile
npm run kit:run -- --size full --wait 30     # full; queue for up to 30 minutes
npm run kit:run -- --nightly                 # the overnight run: full, waits up to 2 hours
```

| Option             | Meaning                                                                               |
| ------------------ | ------------------------------------------------------------------------------------- |
| `--server A\|B\|C` | The test server (default B; A stays free for quick checks).                           |
| `--size`           | `smoke` (default), `full` or `long`.                                                  |
| `--profile <id>`   | The content profile (default `srd`); it picks the kit world.                          |
| `--wait <minutes>` | Queue for the lock and wait this long. Default 0.                                     |
| `--nightly`        | `--size full --wait 120`, a skipped run is recorded, a stale kit run lock taken over. |
| `--daily`          | `--nightly`, but does nothing when a full nightly run finished today (logon task).    |
| `--session <id>`   | The lock's session id. Pass your own when you already hold the lock: it stays yours.  |
| `--holder <name>`  | The name on the lock (default `kit run`).                                             |
| `--no-build`       | Skip `npm run build`; the last build is still copied into Foundry.                    |
| `--keep-up`        | Leave the test environment running afterwards.                                        |
| `--no-vault`       | Write `last-run.json` only.                                                           |

Exit codes: 0 all passed, 1 a scenario failed or a step broke (build, module copy), 2 the
environment was not ready, 3 the lock was not free. An on-demand run that found the lock taken
leaves no record. Run it from a checkout with its own `npm ci` (the main checkout for the nightly
run); it tests that checkout's code.

**Once a day:** `pwsh scripts/test-kit/register-nightly.ps1` registers the Windows scheduled task
"Foundry AI Tool kit run" (`-Remove` to take it away, `-WhatIf` to see what it would register).
This PC is not on all night, so by default the task fires 10 minutes after every logon, again at
12:00 each day (it catches up on wake when missed, for a PC that stays logged on) and runs
`kit-run.mjs --daily`: the full nightly kit run, but it does nothing when a run already finished
today, so it runs at most once a day. It takes test server **B**'s lock (A stays free for lanes),
waits up to 2 hours when a lane holds it, then records a skipped run and the next logon or the 12:00 start tries
again. It runs in the main checkout with the portable Node 24, in a hidden console, and appends
its output to `<kit home>\nightly.log`. `-At 03:30` registers a fixed daily time instead (a PC that
is off then skips the day; a missed run is not started later). The task stops a run after 6 hours
without warning, which leaves its lock behind: the next nightly run takes over a kit run lock
older than 7 hours, and the start alerts hook shows it until then.

**Reading the result:** `<kit home>\last-run.json` has `last` (the latest attempt, including a
skip), `lastNightlyRun` (the latest finished run of the scheduled task) and `lastRun` (the latest run that got to a report: `state`, `passed`, `failed`, `failing`
scenario ids, `at`, `git`, `reportDir`). `node scripts/backlog.mjs status --planner` prints it as
one "Kit:" line (latest run, age, failing ids, a later skip), so the planner reads it at each
sitting. No schedule is expected, so there is no stale or missing-nightly warning.
