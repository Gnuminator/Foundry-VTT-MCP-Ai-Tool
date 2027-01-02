# Setup Screen and Package Installs

Scope: the `/setup` screen and `/auth` admin login: Game Worlds, Game Systems and Add-on Modules
tabs, the Install Package dialog, Backups & Snapshots, Application Configuration, Update Software,
the License Key and EULA screens, setup Tours, and where packages live on disk. Bold labels are
the exact English strings from Foundry's `public/lang/en.json` unless noted.

Every application class below lives in the client bundle `public/scripts/foundry.mjs`
(un-minified), not in `client/`: `SetupMenu`, `SetupPackages`, `WorldCreate`,
`ServerSettingsConfig`, `BackupManager`, `BackupList`, `CompatibilityChecker`, `SetupUpdate`,
`InstallPackage`, `ModuleConfig`, `EULA`, and `Setup extends Game` (the `game` global on these
screens). Server route handlers: `dist/server/views/*.mjs`. Templates: `templates/setup/`.

## How to reach it

| Screen                            | Route      | Shown when                                                                                                  |
| --------------------------------- | ---------- | ----------------------------------------------------------------------------------------------------------- |
| License Key / EULA                | `/license` | `config.license.needsSignature` is true (unsigned/invalid license); every other route redirects here first  |
| Admin Login                       | `/auth`    | No World is running, an admin password is set, and this browser hasn't authenticated as admin               |
| **Setup Configuration and Setup** | `/setup`   | No World is running and this browser is admin-authenticated (or no admin password is set at all)            |
| Create World                      | `/create`  | Reached only via the **Create World** button on the Worlds tab                                              |
| Application Update                | `/update`  | Reached only via the cloud icon in the Setup menu bar                                                       |
| Join                              | `/join`    | A World is running and this session isn't logged in as a User (out of scope here, see `join-auth-users.md`) |
| Quit                              | `/quit`    | After confirming **Shut Down** from the Setup menu bar                                                      |

- With no admin password configured, `/auth` is skipped entirely and `/setup` opens directly.
- From inside a running World, a Gamemaster reaches this territory via **Log Out** (→ `/join`) or
  **Return to Setup** (→ world shutdown, then `/setup`); both are documented in `join-auth-users.md`,
  not here. `templates/setup/parts/join-setup.hbs` is the "Return to Setup" confirmation form
  (posts `action=worldShutdown` to `/setup`).
- Server-side, each route is its own `View` subclass in `dist/server/views/` (`AuthView`,
  `SetupView`, `CreateView`, `ApplicationUpdateView`, `JoinView`, `QuitView`) that redirects you
  through this chain based on `config.license.needsSignature`, `game.world`, and admin-session
  state.

## Admin login (`/auth`)

- **Administrator Username**: text field `#auth-username`, shown only when an admin _username_
  (not just password) has been configured (`globalThis.ADMIN_USERNAME_REQUIRED`). Access: admin.
  Reversible: n/a (no write).
- **Administrator Password**: password field `#auth-password`. Hint text repeats
  **SETUP.AdminPasswordPrompt** and links **SETUP.AdminCredentialsForgot** to
  `https://foundryvtt.com/article/reset-admin-password/`. Access: admin. Reversible: n/a.
- **Log In**: submit button, `name="action" value="adminAuth"`, posts to `/auth`; on success the
  server sets an admin-authenticated session cookie and redirects to `/setup`. Reversible: yes
  (log out again). Automation gotcha: never type the real admin password from an automated
  session (see Safety below).
- **Forgotten password**: delete `admin.txt` from the `Config` subfolder of the data
  path (via "Browse User Data" on the desktop app, or manually) and relaunch; the next `/setup`
  visit lets you set a new one from **Configure**.

## Setup screen shell

Three independent `ApplicationV2` instances render into `<section id="setup">`
(`templates/views/setup.hbs`): `ui.setupMenu`, `ui.setupPackages`, `ui.setupSidebar`. All three
globals are set in `Setup#_setupView` and are the right place to
start when scripting against this screen from the console.

- **Setup menu bar** (`#setup-menu`, class `SetupMenu`): a floating row of icon buttons, rebuilt
  from `game.data` on every render, so buttons can disappear:
  - **Warnings** (`data-action="viewWarnings"`, always shown): opens `SetupWarnings`
    (`#setup-warnings`), a panel titled **Package Warnings** anchored under the icon (it says
    **You have no warnings!** when there are none), listing install/config errors per package with
    **Reinstall**/**Uninstall**/"manage" actions. A pip badge shows `game.issueCount.total`,
    colored red if any are errors. Access: admin. Reversible: uninstall/reinstall are as
    reversible as those actions generally are.
  - **Configure** (`data-action="configure"`, always shown): opens Application Configuration
    (below). Shows a `!` pip when no admin password is set yet.
  - **Update** (`data-action="update"`, always shown): navigates to `/update`. Shows a `!` pip
    when `game.data.coreUpdate.hasUpdate` is true on the testing/stable channel.
  - **Manage Backups** (`data-action="backups"`, hidden entirely if the server was started with
    `noBackups`): opens the Backup Manager (below).
  - **Log Out** and **Shut Down** (`data-action="adminLogout"` / `"shutDown"`): both are shown
    only `if (game.data.options.adminPassword)`, i.e. **with no admin password set, this row has
    no Log Out or Shut Down button at all**. Shut Down asks a confirm dialog, then `POST /quit`.
- **Setup sidebar** (`#setup-sidebar`, class `SetupSidebar`): two read-only panels fetched from
  foundryvtt.com: **Featured Content** (one item, `#featured-content`) and **News**
  (`#news-articles`, a scrollable list). Both show **No content recommendations were received…**
  when offline. Not interactive beyond following external links. GM/player: n/a (admin-only
  screen). Reversible: n/a.
- **Setup Configuration Tabs** (aria-label on the primary tab nav, `SETUP.NavLabel`): the
  Worlds / Systems / Modules tab strip, see next sections.

## Game Worlds tab

Header controls (`setup-packages-worlds.hbs`): a search field (placeholder
**Filter Worlds ({count})**), the **Create World** button, and three view-mode icon buttons
(Gallery / Tiles / Details, see below). Package rows render inside `#worlds-list`.

- **Create World**: button, `data-action="worldCreate"`. If no Game System is installed it
  refuses with a toast (**You must install a game System before you can create a new World**) and
  never navigates. Otherwise it does a full navigation to `/create` (its own page, class
  `WorldCreate`, id `world-create`, **not a dialog**). Access: admin. Reversible: the World isn't
  created until the form is submitted there. Automation: this is a page load, not a modal open, so
  wait for navigation, don't poll for a dialog element.
  - The `/create` page has its own system/adventure tile pickers (`templates/setup/create/systems.hbs`,
    `modules.hbs`) plus the same title/id/background/join-theme/next-session/description fields as
    World Configuration, with the data path shown as fixed prefix **Data/worlds/**. Submitting
    posts `action="createWorld"`; a **Cancel World Creation** button (data-action `cancel`) confirms
    then returns to `/setup`.
- **View mode** buttons: `data-action="viewMode"`, `data-view-mode="GALLERY"|"TILES"|"DETAILS"`,
  localized **Gallery View** / **Tiles View** / **Details View**. The choice is per-tab and
  persisted in the `core.setupViewModes` client setting.
- Each world entry (`.package.world[data-package-id]`) shows a favorite star, a lock icon, a
  system badge, and (per `package-tags.hbs`) URL/author/compendium/version/verified tags. A
  **Launch** control (circle-play icon, `data-action="worldLaunch"`) appears only if the world is
  playable. Right-click opens a context menu built live by `SetupPackages#_setContextMenuItems`:
  - **Launch World** (not shown if locked or unavailable): starts the launch flow below.
  - **World Configuration** (`SETUP.WorldEdit`, not shown if locked): opens `WorldConfig`
    (`#world-config`) pre-filled with the world's title/id/system (id and system are read-only once
    created)/background/join theme/next session/**Reset User Passwords**/**Launch in Safe
    Configuration** (disables modules, deactivates scenes, stops audio)/description. Submits
    `action="editWorld"`. Access: this same app is also reachable from inside a running World by
    its own GM (`ui.setupPackages.render()` is only called back if `game.view === "setup"`), and
    the server only accepts an in-world edit from a User with the **Gamemaster** role specifically.
  - **Mark Favorite** / **Remove Favorite**: toggles a client setting, purely cosmetic sort/pin.
    Reversible: yes.
  - **Lock {type}** / **Unlock {type}**: `PACKAGE.Lock`/`Unlock`, posts `action="lockPackage"`. A
    locked World can't be launched, edited, updated or uninstalled until unlocked. Reversible: yes.
  - **Delete World** (`SETUP.WorldDelete`): posts `action="uninstallPackage"`. The dialog shows
    a random 4-character code that you must type to confirm (a wrong code cancels). **This cannot
    be undone**, so take a backup first.
  - (unless backups are disabled) **Take Backup**, **Restore Latest Backup** (only if a backup
    already exists), **Manage Backups** (see the Backups section).
- **Launching a World** (`SetupPackages#launchWorld`): refuses if locked
  (**PACKAGE.LaunchLocked**). If the World's stamped `coreVersion`/`systemVersion` is older than
  what's installed, it shows a migration-warning dialog (**World Data Migration**) explaining core
  and/or system migration is about to happen, recommends **Create a backup before migrating?**,
  and requires **Begin Migration**; **this step is not reversible without a backup.** It then
  shows a live progress bar over a websocket and finally navigates to `/game`. Automation gotcha:
  a scripted "Launch" click can silently trigger a real, irreversible world-data migration if the
  installed core/system generation moved forward since the world last ran, so check `world.coreVersion`
  first.

## Game Systems and Add-on Modules tabs

Structurally identical to Worlds (search field, view-mode buttons, `.package` rows in
`#systems-list` / `#modules-list`, the same context-menu builder), with these differences:

- **Install System** / **Install Module**: button, `data-action="installPackage"`, calls
  `game.browsePackages(type)` which opens the Install Package dialog (below) filtered to that
  package type. Access: admin. Reversible: nothing happens until you actually install something.
- **Update All**: button, `data-action="updateAll"`, disabled while an update-all run for another
  tab is already in progress (**An "update all" workflow is already in progress…**). Runs each
  unlocked package's update check and installs if newer, showing per-package spinners; if an
  update would make an installed package incompatible with a currently-installed System it prompts
  **This module update is incompatible with the following installed systems, do you want to
  continue?**. Reversible: no built-in rollback beyond restoring a backup.
- **Create Module**: Add-on Modules tab only, gear-code icon button
  (`id="moduleCreate"`, `data-action="moduleCreate"`, tooltip **PACKAGE.ModuleCreate**). Opens
  `ModuleConfig` (`#module-config`), a 4-tab form (**Basic Details**, **Authors**, **Compendium
  Packs**, **Relationships**) for hand-authoring a module manifest; this scaffolds a new folder
  under `Data/modules/`, it does not install from a repository. Access: admin. Reversible: the
  module exists once you submit; deleting it afterwards is the normal Uninstall flow.
- Per-entry: a per-package **update** control (rotate icon, `data-action="updatePackage"`, hidden
  if locked) alongside the same favorite/lock/tags as Worlds. The context menu adds **Edit Module**
  (Modules only, `PACKAGE.ModuleEdit`, opens the same `ModuleConfig` pre-filled) but has **no Edit
  option for Systems**: a System's manifest can only be changed by reinstalling it. Delete for
  both types is labeled **Uninstall**, not **Delete**.
- Systems have no "Create System" button, only **Install System** and **Update All**.

## Install Package dialog

Opened by **Install System** / **Install Module** / **Install World** or a failed search's
**Search Installable Packages** link; class `InstallPackage`, id `#install-package`. Layout: a left category rail, a top filter bar, and a scrolling result
list that loads in **batches of 50** via an `IntersectionObserver`. Automation that reads the DOM
once and stops will miss anything past the first batch; scroll or wait for more `.package` nodes.

- **Search** field (`aria-label` **Filter**, key `PACKAGECONFIG.Filter`) plus, for systems/worlds
  that declare one, a **Providers** filter and a **Systems** filter (**Available for Installed
  Systems** / **No Restriction** / **Requires Specific System**).
- Left rail: one button per category (`data-action="toggleCategory"`) with a live match **count**
  badge; categories come from `PACKAGE.TAGS` (Automation Enhancers, Combat Enhancements, Dice
  Rolling, etc.) plus author/provider groupings. Filter chips add **filterVisibility**
  (all/owned/installed/compatible).
- Each result row (`.package[data-package-id]`): title, one-line description, a **Manifest URL**
  view-page link, tags for author/version/system/**Verified <n>** badge, and a right-hand control
  that is one of: **Installed** (disabled, check icon), **Install** (`data-action="installPackage"`,
  download icon), or a disabled lock icon with a tooltip explaining why (ownership/compatibility).
  Clicking the package label (`data-action="setManifestUrl"`) copies its manifest URL into the
  footer field instead of installing immediately.
- Footer: **Manifest URL** text input + **Install** button (`data-action="installUrl"`): installs
  directly from any manifest JSON URL, the mechanism third-party (non-listed) packages use. Access:
  admin.
- If a manifest is for the wrong package type or fails a compatibility check, a **Compatibility
  Warning** dialog interrupts (**…is not compatible with the current version of Foundry Virtual
  Tabletop. Are you sure you wish to proceed with the installation?**) before continuing.
- Installing a package with required dependencies prompts **Install Package Dependencies**, listing
  required vs. optional dependencies with **Install Dependency Automatically** /
  **Install Dependency Manually** choices; declining leaves a note that they must be installed by
  hand. Reversible: uninstall the package (and its auto-installed dependencies stay behind unless
  removed separately).
- The built-in "Simple Worldbuilding" system's package id is literally `worldbuilding`
  (selector `.package[data-package-id=worldbuilding]`), useful as a stable, always-installable
  test target.

## Backups and snapshots (v12+)

Two entry points, both gated off entirely if the server runs with `noBackups`: the **Manage
Backups** icon in the setup menu bar (`BackupManager`, id `#backup-manager`), and, per package, a
**Manage Backups**/**Take Backup**/**Restore Latest Backup** trio from that package's context menu
(`BackupList`, id `backup-list-<type>-<id>`).

- **Manage Backups**: a `CategoryBrowser` with four categories in this fixed order: **Snapshots**,
  **Worlds**, **Modules**, **Systems** (`SETUP.BACKUPS.TYPE.*`). A titlebar button
  **Create a Snapshot** is added dynamically and hidden if there are zero installed packages to
  snapshot.
  - Per-package rows (Worlds/Modules/Systems categories): **Manage** (opens that package's
    `BackupList`), **Take Backup** (only if the package is still installed), **Restore Latest**,
    disabled with tooltip **This backup cannot be restored as it would render the package
    unusable** if the newest backup fails a compatibility check.
  - **Snapshots** category: checkboxes + **Select All** + **Delete Selected**; each snapshot tags
    its originating core version, colored safe/warning/error depending on whether it's older,
    same, or (impossible to restore) newer than the running core generation; a **Restore** button
    per row.
  - **Create a Snapshot**: confirms a package list, checks disk space first (warns
    **Insufficient Space** if it won't fit), then snapshots every installed World/System/Module in
    one operation. **Snapshots only capture package-directory contents**, not assets
    stored elsewhere. Reversible: no, since restoring one overwrites every package it touches.
  - **Restore Snapshot**: explicit warning: **All versions and world states will be rolled back.
    This process cannot be undone.** Packages installed after the snapshot are left untouched.
- Individual `BackupList` dialog: date-stamped backups for one package, a **Restore** button, and
  (unless every backup is snapshot-only) bulk select + **Delete Selected**.
- Automation-relevant `game` methods: `listBackups()`, `createBackup(pkg, {dialog:true})`,
  `restoreLatestBackup(pkg, {dialog})`, `createSnapshot({dialog:true})`,
  `deleteSnapshots(ids, {dialog:true})`, `restoreSnapshot(data, {dialog:true})`, cached on
  `game.backupsCache`. All are destructive server-side writes, so never call them "just to check".

## Application Configuration

Opened from the **Configure** gear icon; class `ServerSettingsConfig`, id
`#server-settings-config`. All changes require **Save Configuration**, which asks a confirm dialog
(**Modifying these configuration options will require you to restart your server…**) before
POSTing `action="adminConfigure"`; the response's `restart:true` triggers a persistent
notification telling you to restart. **cssTheme changes preview live** (the body's theme class
swaps as you pick a value) and are reverted on close if not saved.

- **Foundry VTT Configuration**: **Administrator Username** / **Administrator Password** (a plain
  input until a password exists, then a **Change Password** button that verifies the old password
  first, then lets you overwrite it before **Save Configuration**); **User Data Path** (relocates
  `Data/{worlds,systems,modules}` and `Config/`, requires restart); **Setup Theme**: **Foundry
  Virtual Tabletop** (`dark`, default), **Classic Fantasy** (`fantasy`), **Science Fiction**
  (`scifi`); **Default World**, **Default Language**.
- **Server Configuration**: **Port** (default **30000**, must be 80/443/1024–65535) + inline
  **Enable UPnP**; **Unix Socket**; **Compress Static Files**/**Compress Web Socket Data**; **SSL
  Certificate**/**Key** paths (the class wires a `configureSSL` "generate self-signed cert" action,
  but the template shows no button for it); **AWS Configuration Path**.
- **Electron Application**: **Full-Screen Mode** (desktop build only). **Other Settings**: **Allow
  Sharing Usage Data** (also prompted once on first load), **Delete Migrated NEDB Files**,
  **Hot-Reload Package Files** (dev-only).
- Not in this form at all (options.json/CLI-only): `hostname`, `routePrefix`, `proxyPort`,
  `proxySSL`; CLI flags include `--port`, `--world`, `--dataPath`, `--noupnp`, `--adminPassword`.
- Access: admin only. Reversible: yes, but a bad **Port** or **Data Path** can make the server
  unreachable until fixed by hand-editing `options.json`.

## Update Software

Reached via the cloud icon (navigates to `/update`, its own page, not a dialog); class
`SetupUpdate`, id `#setup-update`.

- **Current Version**: read-only, `{display} - Build {build}`. **Software Update Channel**:
  **Stable**/**Testing**/**Development** (Prototype is filtered out of this dropdown), each with
  its own hint. **Force Update** checkbox resets to the latest version on that channel, overwriting
  local state; reversible only via a prior snapshot.
- **Check for Update**: disabled unless foundryvtt.com is reachable; posts `action="updateCheck"`.
  A found update opens **Release Notes: {release}** with **Create a Snapshot** (recommended before
  a generational update), **Preview Compatibility**, and **Begin Download**, which streams progress
  and restarts the app when done.
- **Preview Compatibility**: opens `CompatibilityChecker` (`#compatibility-checker`), defaulting
  to the Systems category, forecasting each installed package as Compatible/Risk/Incompatible/
  Unverified against the _next_ release. Read-only; installs nothing.
- **Return to Setup**: back to `/setup`, no state changed. Access: admin. Automation gotcha:
  **Check for Update** and **Begin Download** hit the real foundryvtt.com service, so never run these
  against the shared test install without the GM's go-ahead (see Safety).

## License key and EULA (`/license`)

- **License Key Activation**: plain server-rendered form (no JS class), text field `#key`
  (placeholder `XXXX-XXXX-XXXX-XXXX-XXXX-XXXX`) and **Submit Key**. Skipped once a key is on file.
  Access: admin/owner.
- **End User License Agreement**: class `EULA`, id `#eula`; renders the literal contents of
  `license.html` (present locally, not reproduced here). Checkbox **I agree to these terms** gates
  **Agree**; **Decline** warns and redirects to foundryvtt.com. No close button. Reversible: n/a;
  declining just stops you using the software.
- Neither screen should appear once already accepted; treat an unexpected visit here as a broken
  license state, not a routine screen.

## Setup Tours

Four tours are registered as `SetupTour` instances (`registerTours()`), gated on
`game.view === "setup"`, started from **Show me how** links in empty-state messages or
auto-offered as noted below:

- **Installing a System** (`core.installingASystem`): switches to the Systems tab, warms the
  package cache, opens the Install Package dialog pre-searched for "Simple Worldbuilding".
- **Creating a World** (`core.creatingAWorld`): switches to the Worlds tab, builds a draft World
  in memory, opens `WorldConfig` (the _edit_ dialog, not the full `/create` page) pre-filled with
  "My First World", submits and closes at the last step.
- **Backups Overview** (`core.backupsOverview`): auto-starts once on first `/setup` load if
  backups aren't disabled. **Compatibility Preview Overview**'s registered id is `core.compatOverview`
  (not the longer name its filename suggests) and points at `#compatibility-checker`'s summary,
  filters, and category sidebar.
- All are one-shot (`canBeResumed: false`) and close every open window first. Access: admin.
  Reversible: click-through only; progress resets from Tour Management.

## Where packages live on disk

- `Data/worlds/<world-id>/world.json`: one folder per World, with keys such as `{title, system,
id, coreVersion, compatibility, systemVersion, lastPlayed, playtime, description, flags}`.
- `Data/systems/<system-id>/system.json`: one folder per System (`compatibility`,
  `manifest`/`download` URLs).
- `Data/modules/<module-id>/module.json`: one folder per Module; this project's is
  `Data/modules/foundry-mcp-bridge/module.json`.
- Each of the three top-level folders carries its own one-line `README.txt`.
- The app's own config lives outside `Data/`, under `<dataPath>/Config/`: `options.json`
  (Application Configuration's saved values) and, if a password is set, `admin.txt` (deleting the
  latter is the documented reset mechanism).
- A package's manifest fields (`id`, `title`, `version`, `compatibility.{minimum,verified,maximum}`,
  `authors`, `relationships`) are exactly what the Install Package list and compatibility badges
  read from, regardless of whether it came from the repository or a raw manifest URL.

## Driving it from automation

Read-only console checks (safe, none of these mutate anything):

- `game.view`: the active `SETUP_VIEWS` id (`"auth"|"license"|"setup"|"create"|"update"|"join"|
"players"|"quit"`). Confirms which screen you're actually on.
- `game.data.options`: the server's own config object as sent to this client (password fields are
  redacted to a fixed placeholder string, never the real value).
- `game.systems`, `game.worlds`, `game.modules`: live collections of installed packages, each
  entry exposing `.locked`, `.favorite`, `.availability`, `.compatibility`.
- `game.issueCount`: `{error, warning, total}` package-warning counts shown as the Warnings pip.
- `ui.setupMenu`, `ui.setupPackages`, `ui.setupSidebar`: the three top-level app instances; e.g.
  `ui.setupPackages.changeTab("systems", "primary")` switches tabs without a click, and
  `ui.setupPackages.search("dnd5e")` fills a tab's search box programmatically.
- `ui.installPackage`: set only while the Install Package dialog is open (`game.browsePackages`
  creates it). `ui.context`: the currently-open context menu, if any.

Stable selectors/labels for accessibility-tree or DOM search:

- `[data-tab="worlds"|"systems"|"modules"]`, `[data-action="worldCreate"|"installPackage"|
"updateAll"|"worldLaunch"|"moduleCreate"]`, `[data-action="viewMode"][data-view-mode="GALLERY"|
"TILES"|"DETAILS"]`.
- `#setup-menu [data-action="backups"|"configure"|"update"|"viewWarnings"|"adminLogout"|
"shutDown"]` (Log Out/Shut Down only render when an admin password is set).
- `#world-config [name="title"|"id"|"system"]`, `#world-config [type="submit"]`.
- `#install-package [data-action="installUrl"]`, `#<rootId>-manifestUrl`,
  `.package[data-package-id="worldbuilding"]` (Simple Worldbuilding, a stable test target).
- `#compatibility-checker ul.summary`, `nav.filters`, `aside`.
- `#auth-username`, `#auth-password`, `button[name="action"][value="adminAuth"]`.
- Every list row carries `data-package-id`; every tab section carries `data-package-type`. Every
  side-effect action reduces to `game.post({action, ...})` or a `game.<verb>Package(...)` method, so
  grep `foundry.mjs` around `Setup extends Game` for the full list before scripting.

Gotchas: the Install Package list batches in 50s on scroll, so a one-shot DOM read under-counts;
**Launch World** can silently start an irreversible migration; buttons vanish based on server state
(no admin password → no Log Out/Shut Down; `noBackups` → no backup UI) so "not found" can mean
"not applicable here", not a bug.

## Safety in the test world

- This area needs **server administrator** access, a different credential from any in-world user.
  Never type the real admin password from an automated session.
- Never touch **Update Software** or generate a new **SSL Certificate** on the shared test
  install without asking first; both affect every future test session.
- **Delete World**, **Uninstall**, and any Restore/Delete backup or snapshot action are
  destructive and irreversible.
- Never edit a world's files directly on disk while Foundry is running.
