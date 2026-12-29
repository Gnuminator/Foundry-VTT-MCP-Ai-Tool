# Plan B: the Pi is down on game night

If the Orange Pi dies on game night, you run Foundry on your own PC from last night's backup
(decision D-097, item 6). This page has the steps for you. The GM's side (what Danni sees and does)
is in the [game night runbook](../gm/game-night-runbook.md#the-server-is-down).

**Plan B works at the table only.** Online players cannot reach your PC: there is no tunnel on the PC
yet (the [spare tunnel](#spare-tunnel-finished-once-part-c-is-live) is not set up).

What you get: the Curse of Strahd world as it was at the Pi's last nightly backup (04:30), with
the same users and passwords, the same modules and maps, the bridge, the dashboard and the
Assistant GM. What is lost: everything played on the Pi after that backup. The GM sets hit points,
spell slots and items back by hand.

Measured on this PC (2026-10-12, [rehearsal record](#rehearsal-record)): restoring the backup takes
10 to 15 seconds, starting everything about 20 seconds, and the Assistant GM has joined the world
within 40 seconds of that. Budget 15 minutes for the whole switch, including telling the players.

## What it touches

Everything lives in `C:\FoundryPlanB` (or `FoundryPlanB` inside the data folder `FVTT_DATA_DIR`
once it has been moved there; the scripts find it with `Get-RootFolder`, and `-Root` overrides it).
The paths below say `C:\FoundryPlanB` for short. The scripts never write to the test server
(`C:\FoundryTest`, only its licence file is read once), never contact the Pi except to check that it
is down, and read the backup copies in `E:\PiBackup\restic` without locking them.

| Folder                       | What                                                                    |
| ---------------------------- | ----------------------------------------------------------------------- |
| `C:\FoundryPlanB\app`        | Foundry itself, the same version as on the Pi                           |
| `C:\FoundryPlanB\node`       | A portable Node.js for Plan B, when the PC's own is too old (optional)  |
| `C:\FoundryPlanB\data`       | Foundry's data: worlds, modules, maps from the backup; its own settings |
| `C:\FoundryPlanB\tool`       | The bridge vault (change history) and the dashboard state               |
| `C:\FoundryPlanB\secrets`    | The Assistant GM login from the backup, readable by you only            |
| `C:\FoundryPlanB\logs`       | One log per service                                                     |
| `C:\FoundryPlanB\state.json` | What was restored and started                                           |
| `restored-files.tsv`         | What the backup held (file, size, time); `push-back.ps1` reads it       |

Two port sets:

| Mode                      | Foundry | Bridge control | Foundry link | Dashboard |
| ------------------------- | ------- | -------------- | ------------ | --------- |
| Rehearsal (the default)   | 30100   | 31614          | 31615        | 3300      |
| Game night (`-GameNight`) | 30000   | 31414          | 31415        | 3000      |

Game night uses the Pi's own ports, so the world, the module and the tunnel need no changes.
`start.ps1 -GameNight` refuses while the Pi's Foundry still answers, on Tailscale or on the home
network: two copies of the world must never run at once. There is no switch past that: unplug the
Pi. The check needs this PC's Tailscale connected (away from home it is the only way to see the
Pi); with Tailscale off, unplug the Pi and add `-PiUnplugged`. Every start refuses a port that is taken, or one that belongs to the test server
(30001, 31514 to 31516, 3100) or the Control Center (3200). The game-night ports include the
live bridge ports 31414 and 31415, an exception to the PC rule that the user granted for
`-GameNight` only (2026-10-09).

**Licence:** Plan B uses the test server's licence file (one key may run several test servers at
once). Real players never join the test server, and they join Plan B only on a game night
(`-GameNight`). A rehearsal is for you alone, so it may run beside the test server.

## Ready in advance (once, and after each Pi update)

- [ ] The daily backup copy runs: `E:\PiBackup\restic-last-success.txt` shows today or yesterday
      (task "Foundry Pi restic copy", [Orange Pi setup](pi/backups-and-storage.md#restic-copies-on-this-pc)).
- [ ] The restic password is in your password manager (Waiting item 11).
- [ ] Node.js 24.22.3 or newer is available (Foundry 14.371 needs it; 14.370 needs 24.22.1): installed on the PC, or
      unpacked from nodejs.org's Windows zip (check it against `SHASUMS256.txt`) into
      `C:\FoundryPlanB\node\node-v24.x.y-win-x64`, which the scripts try first and which leaves the PC's Node as it is.
- [ ] restic is installed (`winget install restic.restic`).
- [ ] The repo's main checkout is built (`npm ci`, `npm run build`): Plan B runs the bridge and the
      dashboard from it.
- [ ] Foundry's zip for the Pi's version is in `Downloads` (`FoundryVTT-Node-14.370.zip` while the Pi runs 14.370, `FoundryVTT-Node-14.371.zip` once it runs 14.371; update the Plan B app at the same time).
      **After every Foundry update on the Pi, download the new version's Node.js zip too.**
      `restore.ps1` installs it when the world needs it, and refuses a mismatch: a newer Foundry
      would migrate the world so the Pi could not open it again.
- [ ] One rehearsal (below) since the last Pi update.

## On the night

At the table only: online players cannot reach the PC (no tunnel on it yet). Open PowerShell 7 in the
repo's main checkout.

1. **Is the Pi really down?** Open the game's address yourself. Try one power cycle of the Pi (pull
   the plug, wait 10 seconds, plug in, wait 3 minutes). If Foundry is not back, **unplug the Pi and
   leave it unplugged for the night**, so it cannot come back halfway through and run the old world
   beside Plan B. Tell the GM to announce a 15-minute break.
2. **Restore last night's backup:**

   ```powershell
   .\scripts\plan-b\restore.ps1
   ```

   It names the backup it uses and its age. Older than 36 hours means the backups had stopped, and
   the script refuses. If you still want that older point, run `restore.ps1 -List` to see the
   snapshots and then `restore.ps1 -AllowOld`; you continue from the older point, tell the GM.
   Naming a snapshot yourself (`restore.ps1 -Snapshot <id>`) skips this age check: you chose that
   point on purpose.

3. **Start everything:**

   ```powershell
   .\scripts\plan-b\start.ps1 -GameNight
   ```

   It refuses a copy from a backup more than 36 hours old, and a copy played before yesterday that
   was never pushed back; a copy played today or yesterday resumes. `-AllowOld` starts it anyway.
   An old backup you chose at restore (`-AllowOld` or `-Snapshot`) is not asked about again for 24
   hours; after that it is refused like any other old copy.
   It warns when the restored module and the tool on your PC differ in version.

4. **Check:**

   ```powershell
   .\scripts\plan-b\check.ps1
   ```

   It ends with "Plan B is up." or names each problem and what to do. Right after the start it waits
   up to 90 seconds for the Assistant GM to join the world (it says so); that is normal.

5. **Tell the players at the table** the address: `http://<your PC's address>:30000` on your home
   network (`ipconfig` shows the address; Windows asks once whether Node.js may use private
   networks: allow it). Same user names and passwords as always.
6. **Claude for you (optional).** Your Claude Desktop connectors point at the Pi. To point them at
   Plan B: quit Claude Desktop from the tray icon first (it rewrites its settings when it quits),
   run `.\scripts\plan-b\connectors.ps1 -To planb` in a terminal, then start Claude Desktop again
   (quitting also ends any Claude Code session in the app). The GM's own Claude
   (D-095) does not reach Plan B; the GM plays by hand.

The dashboard runs at `http://localhost:3000` on your PC only. The GM does not get it on a Plan B
night; changes made by hand in Foundry need no dashboard.

**Do not upload player portraits or make AI art or handouts with the tool on a Plan B night.** Those
files (`assets/players/` and `assets/ai-art/`) are not carried back to the Pi and stop the push-back.
If one was made, copy the files the push-back lists somewhere else before `stop.ps1 -Clean`.

## After the night

1. **Stop:** `.\scripts\plan-b\stop.ps1`. The data stays.
2. **Claude back to the Pi:** quit Claude Desktop, run `.\scripts\plan-b\connectors.ps1 -To pi`,
   then start Claude Desktop again.
3. **The world goes back to the Pi before anyone plays there again.** Otherwise the Pi starts from
   its old backup and the Plan B night is lost. Until it is back, tell the players not to use the
   Pi's address. First build and check the bundle on your PC (nothing goes to the Pi):

   ```powershell
   .\scripts\plan-b\push-back.ps1
   ```

   It refuses while Plan B still runs (run `stop.ps1` first) and when the copy was never played on
   a game night. On its own it:
   - names the world's active modules that came with the restore as already on the Pi (only
     aitool-content, the Player's Handbook and Actor Studio are shipped);
   - reads `restored-files.tsv`: asset files the Pi already has, or lacks too, do not stop it;
   - stops on a file you added or changed on the PC that the bundle does not carry (it carries the
     world, the shipped modules and the `ddb-images` and `tokenizer` folders the world uses). Upload
     it into the world folder in Foundry and point the world at that copy, or copy it to the Pi by
     hand (a Pi change, your OK) and run with `-AllowNewFiles`. Compendium databases (`packs/`) of
     modules that are not shipped are not compared;
   - warns about a path whose letter case differs from its file: check those on the Pi.

   **A night that `restore.ps1 -Force` moved aside** is in `C:\FoundryPlanB\previous\<time>\`. It can
   still go back: `.\scripts\plan-b\push-back.ps1 -Root C:\FoundryPlanB\previous\<time>` (it reads
   the world with the test server's Foundry). The same change check on the Pi applies.

   The rest is a Pi change, so a session does it after your OK (the Pi rule in
   CLAUDE.md): it takes a `dietpi-backup 1` snapshot, runs `push-back.ps1 -Upload`, and then runs
   the stage 11 command that prints (`REPLACE_WORLD=1 KIT_WORLD=`: the Pi's world is replaced, the
   kit world is left for the next normal push). Foundry on the Pi stops for a few minutes.
   The command works on both stacks: on the Pi's units and, after the Docker cutover (D-142), on the containers (stage 11 stops the
   Foundry and Assistant GM containers, reads them back as stopped before it replaces the world folder, then starts Foundry again and
   then the Assistant GM container); it does not refuse on a cut-over Pi any more.
   **Rule for the push-back:** it refuses when the Pi's world changed after the backup Plan B
   restored (`snapshot.time` in `C:\FoundryPlanB\state.json`). Someone may have played or prepared
   on the Pi after it came back, and that work would be lost. Stage 11 then lists up to five of the
   changed documents (collection, name, time) and replaces nothing. Expect it often: the Pi usually
   runs for some hours after its 04:30 backup, and the GM's prep through the AI tools counts. You
   decide: only with your OK does the session run it again with `REPLACE_NEWER=1`. Starting the
   world alone changes nothing (measured 2026-10-09: Foundry started, the Assistant GM joined and
   the bridge linked, and none of the world's 11,032 documents changed), so the list shows real
   work; a module added later that writes a setting at start could show up too. A document that
   was only deleted on the Pi leaves no trace and is not seen, and neither is a file in the world
   folder outside its databases (an image uploaded into `worlds/<id>/`, an edit to `world.json`);
   such a change usually comes with a document change, which is seen. The Pi's old copy is kept in
   `/var/lib/foundry-import/prev-<time>` either way.
   If the run fails after the world was swapped in (for example the Assistant GM cannot join),
   stage 11 says so: the pushed world is installed and Foundry runs it. Fix the cause and run the
   same command again. The change check then passes without `REPLACE_NEWER=1`: it skips documents
   that are the same in the bundle and the users and setting stage 11 provisions itself (the GM
   named in the world's `world-<id>.env` and the Assistant GM). Those two user documents are
   skipped whole, so a change the GM made to them on the Pi after the backup (hotbar, user flags)
   is replaced without a notice; the old copy is in `prev-<time>`. Restore
   Plan B fresh for each night; a second push-back of a world that was changed again on the PC
   lists those changes.
   **The bridge vault does not go back.** The bundle holds the world only. All of the night's bridge data
   (Undo list, session log, Tarokka, omens, downtime, handout reveals) stays in `C:\FoundryPlanB\tool\vault`,
   and the Pi's vault (`/var/lib/foundry-ai-tool/vault`) does not get it; `push-back.ps1` says so in its last
   lines. Step 4 (`stop.ps1 -Clean`) deletes that folder. To keep it, copy it on the PC first, no Pi change:
   `Copy-Item -Recurse <root>\tool\vault <root>-vault-<date>-<time>` (`push-back.ps1` prints this command with your root and
   the time filled in; `C:\FoundryPlanB` is the default root; the time keeps a second copy on the same day from nesting
   inside the first). Merging it into the Pi's
   vault by hand is not advised (the Pi bridge writes it all the time); that needs a stage script with a
   snapshot and a stopped bridge, which does not exist yet.

   **Modules:** the bundle carries the shipped modules as Plan B restored them from the Pi backup. One that was
   updated on the Pi after that backup (a higher version in its `module.json`) is kept and named
   in the output; a push-back never downgrades a module. When either version cannot be read as
   numbers (a missing `version`, `beta`, a broken `module.json`), the Pi's copy is kept too and the
   output says so: install the bundle's copy by hand if it is the right one.
   For a world other than the campaign (a drill on the training world, say) the bundle ships no
   modules by default; stage 11 checks that the Pi has each active one at the same or a newer version
   (versions that cannot be compared only warn). The stage 11 command printed for such a world
   carries `LAUNCH=curse-of-strahd`, the world Foundry keeps launching.

4. **Clean up once the world is back on the Pi:** `.\scripts\plan-b\stop.ps1 -Clean -PushedBack`.
   It keeps Foundry and the licence for next time. Without `-PushedBack` it refuses to delete a
   world a night was played on.

## Rehearsal

A rehearsal never touches the Pi, the test server or Claude Desktop. It uses the rehearsal ports,
so it can run while the Pi and the test server run.

```powershell
.\scripts\plan-b\restore.ps1
.\scripts\plan-b\start.ps1
.\scripts\plan-b\check.ps1
# open http://localhost:30100 and log in: the world, the maps and the characters are there
.\scripts\plan-b\stop.ps1 -Clean
```

Log in as the GM or, once the players have accounts, as a player. The Pi's backup of 2026-10-12 holds
two users, both GMs (the Gamemaster and the Assistant GM) and no player. The Assistant GM's login is
the restored one, and `check.ps1` showing the module link proves it works. A person logging in
needs the user name and password from the Pi, which Claude never types. `stop.ps1` without `-Clean`
keeps the restored data (about 1.7 GB) for a look afterwards.

Drill for the way back (build only, nothing goes to the Pi): after `stop.ps1`, set `"played": true`
and `"playedAt": "<date>"` in `C:\FoundryPlanB\state.json`, run `.\scripts\plan-b\push-back.ps1`
(27 seconds; it leaves a 1.35 GB tar and a staged copy, about 2.7 GB, in
`%TEMP%\foundry-world-bundle-<time>`. Delete that whole folder afterwards: both hold the world's
password hashes), and set `played` back to `false`. A rehearsal never sets it, so `push-back.ps1` refuses
a plain rehearsal copy by design.

The full rehearsal before the first online night (G2) also tests the tunnel with a phone off
Wi-Fi. It keeps the rehearsal ports and uses the tunnel's rehearsal route, so the Pi keeps running:
`start.ps1 -Tunnel -PublicHost plan-b-test.<domain>`, log in from the phone at
`https://plan-b-test.<domain>`, then `stop.ps1 -Clean`. The game-night route (`plan-b`, port 30000)
is the same tunnel; only the port differs.

### Rehearsal record

2026-10-12, this PC, ports 30100 / 31614 / 31615 / 3300, Foundry 14.368, dnd5e 6.0.5, backup
`d292b2bc` of 2026-10-12 04:30 (nothing written to the Pi, the restic copy or the test server):

| Step                                                      | Time                                             |
| --------------------------------------------------------- | ------------------------------------------------ |
| `restore.ps1` (1.7 GB from `E:\PiBackup\restic`)          | 15 s first run, 10 s second                      |
| `start.ps1` (Foundry, bridge, dashboard, Assistant GM)    | 16 s first run, 6 s second                       |
| Assistant GM joined, module link up                       | about 25 s after the start                       |
| `check.ps1` right after the start                         | all OK (it waited 21 s for the link)             |
| AI Tool through the bridge (dashboard 3300, read tools)   | world, scenes, journals, compendium: 2 to 52 ms  |
| `stop.ps1`                                                | 2 s, ports free                                  |
| `push-back.ps1` build and check (played flag set by hand) | 27 s                                             |
| `connectors.ps1 -To planb -Rehearsal -DryRun`             | 5 connector values would change, nothing written |

2026-11-23, this PC, same ports, tool v0.31.0, Foundry 14.370, dnd5e 6.0.6, backup `6932416a` of
2026-11-23 04:30 (14.6 hours old; nothing written to the Pi, the restic copy or the test server):
`restore.ps1` restored 3.7 GB in about a minute and installed Foundry 14.370 from the zip, `start.ps1`
brought up Foundry, bridge, dashboard and the Assistant GM, `check.ps1` was all OK (module link up
through port 31615, world `curse-of-strahd` active), `stop.ps1` freed every port. The join page lists
seven users, all with passwords, so no GM login was done (Claude never types one). No spare tunnel
(decision 2026-11-20: if the Pi is down, the GM cannot play either).

Not rehearsed on 2026-10-12 or 2026-11-23: a person logging in (Claude has no credentials, and every
user has a password), `-GameNight` (game night only), `-Tunnel` (Part C is not live), changing Claude
Desktop's connectors for real, and the rollback on the Pi itself (a snapshot and your OK first).

## Restoring one scene from the backup (I-128, off by default)

For a map the GM broke by hand: walls, lights, tiles and tokens of one scene go back to how the
last backup had them. Foundry's Undo covers AI changes only; this is the step for the rest.

- **Where the backups are:** the Pi's nightly restic backup (04:30) is copied to
  `E:\PiBackup\restic` every day. `scripts/plan-b/extract-scenes.ps1` pulls out just one world's
  scenes (the quick way for this tool); `scripts/plan-b/restore.ps1` restores everything into
  `C:\FoundryPlanB\data`, and the world is then in
  `C:\FoundryPlanB\data\Data\worlds\<world>`; a scene's documents are in its `data\scenes` LevelDB
  folder. Any copy of a world folder works the same way.
- **Switch on:** module setting "AI Tool: Scene restore (writes)" (off by default).
- **Use:** ask Claude to plan a scene restore (tool `plan-scene-restore`, play set; the scene id
  defaults to the scene being viewed; `backupPath` defaults to `FOUNDRY_AI_SCENE_BACKUP_DIR`, else
  the Plan B folder; `parts` narrows it). The plan counts what is added back, removed, moved and
  changed. Apply it with `apply-planned-change` (deleting needs the second confirmation); take it
  back with `undo-change`.
- **How it works:** the backend copies the backup's `scenes` folder to a temp folder (the backup is
  never opened in place), reads it with the `classic-level` package inside Foundry's app folder
  (`FOUNDRY_AI_FOUNDRY_APP_DIR`, else `C:\FoundryPlanB\app`, `C:\FoundryTest\app`), compares by
  document id and plans create (old id kept), delete or update ops. Nothing in the backup or on
  the Pi is changed.
- **Size and the Plan B folder:** one plan holds at most 200 changes. A bigger restore (a whole
  castle map has over 2,000 walls) is planned as a chain: the plan holds the first 200 changes and
  says how many are left (`batch`); apply it, then ask for the plan again and it holds the next
  200, until nothing is left. Each batch is its own plan and is undone on its own with
  `undo-change`. On Windows a folder Foundry has open is always refused. A folder that changed in the last 5
  minutes is refused too, unless it is a copy of the world you made by hand a moment ago and
  Foundry does not have open: then set `recentCopyOk`. On a Plan B night the
  default folder is the running world, so run `.\scripts\plan-b\extract-scenes.ps1`: it restores
  only that world's scenes database from the newest snapshot into a folder of its own (read-only
  on restic, a few megabytes), says how old the snapshot is and prints the folder to give as
  `backupPath`. Its folders in `C:\FoundrySceneBackup` can be deleted when you are done.
- **Limits:** an update only sets fields the backup holds and never unsets one; a token's own
  hit points, effects and items (its `delta`) are not restored, and a token put back comes with
  its world actor's current stats; other embedded documents (drawings, notes, regions, sounds)
  and the scene's own settings are left as they are.

## Spare tunnel (finished once Part C is live)

> **Not set up yet.** This step needs your domain in Cloudflare (Waiting item 13, Part C in
> [Remote access](REMOTE-ACCESS.md#part-c-players-and-the-gm-reach-the-orange-pi-through-cloudflare)).
> Until then Plan B works for players on your home network only.

A second Cloudflare tunnel, `foundry-pc`, runs on your PC only while Plan B runs. It has its own
names, so on the night nothing in Cloudflare has to change: `plan-b` reaches the game-night port,
`plan-b-test` the rehearsal port.

1. **The tunnel.** Zero Trust, Networks, Connectors, Create a tunnel, type `Cloudflared`, name it
   `foundry-pc`, pick Windows and 64-bit. **Do not run the command it shows** (it would install an
   always-on Windows service). Leave the page open.
2. **Its names.** In that tunnel add two published application routes, service `HTTP` each:
   subdomain `plan-b`, URL `localhost:30000` (game night), and subdomain `plan-b-test`, URL
   `localhost:30100` (rehearsal). As for the Pi, never set "HTTP Host Header".
3. **Who may open them.** Zero Trust, Access controls, Applications, `Foundry players`: add
   `plan-b.<domain>` and `plan-b-test.<domain>` as more domains of the same application, so the
   same people get in.
4. **cloudflared on this PC:** `winget install Cloudflare.cloudflared`.
5. **The token (you, in your own PowerShell window; Claude never sees it):**

   ```powershell
   .\scripts\plan-b\set-tunnel-token.ps1
   ```

   Paste the token or the whole install command from the tunnel page. It is saved encrypted for
   your Windows user on this PC.

6. **Test it** with the full rehearsal above. Players may need a new email code on the first
   visit to `plan-b.<domain>`.

## If something goes wrong

| Problem                                        | What to do                                                                                                                                        |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `restore.ps1`: not a restic repository         | Drive E: is not connected, or the copy task never ran.                                                                                            |
| `restore.ps1`: REFUSED, backup over 36 hours   | The Pi's nightly backup or the PC's copy task stopped. Check the logs in `E:\PiBackup\logs`; restore the old one anyway with `-AllowOld`.         |
| `start.ps1`: REFUSED, old restore              | Run `restore.ps1` again; a played copy is pushed back first. To play this copy anyway, `start.ps1 -GameNight -AllowOld`.                          |
| `start.ps1`: FAIL, one line                    | The line says what is missing (not restored, not built, no login, no Edge, no tunnel token). Fix that and start again.                            |
| `restore.ps1`: Foundry x is needed             | Download that version's Node.js zip from foundryvtt.com and give it with `-FoundryZip`.                                                           |
| `start.ps1`: REFUSED, a port is in use         | The line names the port. Close what holds it, or (rehearsal only) stop the test server.                                                           |
| `start.ps1`: REFUSED, the Pi's Foundry answers | The Pi is up. If it is up but broken, unplug it and start again.                                                                                  |
| `start.ps1`: REFUSED, Tailscale not connected  | Connect Tailscale on this PC (tray icon) and start again. Or unplug the Pi and add `-PiUnplugged`.                                                |
| Foundry asks for a licence key                 | The licence file is missing: copy `C:\FoundryTest\data\Config\license.json` to `C:\FoundryPlanB\data\Config`.                                     |
| `check.ps1`: module link down after 2 minutes  | See `C:\FoundryPlanB\logs\assistant-gm.out.log`. Or log in to Foundry as the Gamemaster in a browser on your PC: the module there holds the link. |
| Players get a Cloudflare error                 | `check.ps1` shows whether the tunnel is connected; see `C:\FoundryPlanB\logs\tunnel.err.log`.                                                     |

The scripts are in `scripts/plan-b/` and say more in their own help (`Get-Help .\scripts\plan-b\start.ps1 -Full`).
