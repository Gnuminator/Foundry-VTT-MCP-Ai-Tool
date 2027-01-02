# Join, Users and Permissions

Scope: the `/join` page and administrator login, Log Out and Return to Setup, Invitation Links,
the User Management page (`/players`), user roles, the Players list, User Configuration, the
User Permissions matrix, document ownership and the Configure Ownership dialog, and what a GM
sees compared with a player. Labels in **bold** are the exact English strings from
`C:/FoundryTest/app/public/lang/en.json` (or the dnd5e `lang/en.json`). Related pages:
`sidebar-tabs.md` (the Settings tab), `dnd5e-settings.md` (dnd5e player-permission settings).

The join page and User Management classes (`JoinGameForm`, `UserManagement`) only exist in the
bundle `public/scripts/foundry.mjs`, not in `client/`; their templates are in
`templates/setup/parts/`.

## How to reach it

| What                                      | Path                                                                                                                                                                   | Who                                                                                     |
| ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Join page                                 | Open `http://localhost:30001/join`. Log Out also lands here.                                                                                                           | anyone                                                                                  |
| Game Access buttons                       | Sidebar > **Settings** tab (gear icon, last in the strip) > section **Game Access** (at the bottom, may need a scroll)                                                 | Log Out: everyone. Invitation Links: GM and Assistant. Return to Setup: Gamemaster only |
| Main Menu                                 | Press Esc when nothing else is open                                                                                                                                    | everyone (items vary by role)                                                           |
| User Management                           | Settings tab > **User Management**, or Main Menu > **User Management**. The browser navigates to `/players`                                                            | Gamemaster and Assistant                                                                |
| User Configuration                        | Right-click a name in the Players list (bottom-left) > **User Configuration**                                                                                          | GM for anyone; a player for themself                                                    |
| User Permissions                          | Settings tab > **Game Settings** > category **Core** > row **User Permissions** > button **User Permissions**. Also `/players` > **Configure User Permissions**        | Gamemaster only                                                                         |
| Configure Ownership                       | Right-click a document or folder in a sidebar directory > **Configure Ownership**. Or open a document sheet > header ⋮ (**Toggle Controls**) > **Configure Ownership** | GM and Assistant                                                                        |
| World Configuration (feeds the join page) | Settings tab > **World Configuration**                                                                                                                                 | Gamemaster only                                                                         |

- Clicking any sidebar tab icon also expands a collapsed sidebar
  (`C:/FoundryTest/app/client/applications/sidebar/sidebar.mjs`).
- In the Settings tab, which buttons show depends on the role. The rules are in
  `Settings#_prepareContext`, `C:/FoundryTest/app/client/applications/sidebar/tabs/settings.mjs`
  (template `C:/FoundryTest/app/templates/sidebar/tabs/settings.hbs`).

## Join page (`/join`)

- **Loading `/join` logs you out of the world.** On every GET of `/join` the server ends this
  browser's world session (`sessions.logoutWorld` in `C:/FoundryTest/app/dist/server/views/join.mjs`).
  Treat "navigate to /join" as the same thing as Log Out.
- Page title = the world title. The page is made of framed panels over the world background
  image. The page can look empty in a screenshot while it animates in; read the accessibility
  tree instead (see the test-env skill).
- Panel **Join Game Session** (form `name="join"`, part `#join-game-form`):
  - User field (`#join-username`, accessible name **Select User**, user icon): a dropdown,
    `<select name="userId">`, with an empty first option, option value = user id and option text =
    user name. Users who are already connected are `disabled` options.
  - Password field (`#join-password`, accessible name **User Password**, placeholder
    **Password**). Leave it empty for a user without a password (Claude, Player).
  - Button **Join Game Session** (`button[name="join"]`, check icon). On success, toast
    **Login as {user} successful, joining game!**, then a redirect to `/game` after about 0.5 s.
  - Error toasts: no user chosen gives **You must select a User in order to log in.** A user
    id that no longer exists gives **The requested User, "{user}", does not exist.** A wrong
    password gives **Invalid password provided for {user}!** A user with role None gives
    **{user} does not have permission to access this World!**
  - A user is only pre-selected when the browser is admin-authenticated, nobody is connected
    and the world has exactly one user.
- Panel **Game Details** (`#join-game-details`): **Next Session** (localised date and time;
  blank when unset) and **Current Players** as "connected / total users".
- Panel **World Description** (`#join-game-world`, scrollable `#world-description`): the
  world's description HTML.
- Panel **Return to Setup** (`#join-game-setup`): see the next section.
- With **Join Page Theme** = **Minimal** (World Configuration), only the Join Game Session and
  Return to Setup panels render (`JoinGameForm#_configureRenderOptions`).
- GM and players see the same page. Joining is reversible (Log Out).

## Administrator login and Return to Setup

- Join page panel **Return to Setup**:
  - If this browser session is already admin-authenticated, it shows only the hint
    **You are authenticated as a server administrator.** and the button.
  - Otherwise it shows an **Administrator Password** field (`#auth-password`,
    `name="adminPassword"`). If the server has an admin user name configured (a v14 option),
    it also shows **Administrator Username** (`#auth-username`). Then the button
    **Return to Setup** (lock icon).
  - **Never type into these fields.** The admin password stays with the GM.
- If other users are connected, Return to Setup first opens a confirm dialog titled
  **Return to Setup**, saying how many users will be disconnected.
- Page `/auth` (no world running): heading **Administrator Access Required**, password field,
  button **Log In**. It belongs to the setup flow and is out of scope here; never type into
  it.
- In the game: Settings tab > Game Access > **Return to Setup** (house icon), or Main Menu >
  **Return to Setup**. Gamemaster role only (not Assistant). It needs no password. It asks for
  confirmation only when other users are connected (`Game#shutDown`,
  `C:/FoundryTest/app/client/game.mjs`).
- Effect: shuts the world down for everyone and disconnects the test bridge. Only the setup
  screen (admin) can undo it by launching the world again. In the test world, do this only at
  the very end of a session, as the test-env skill says.

## Log Out and the Main Menu

- **Log Out** (Settings tab > Game Access, door icon, `[data-action="openApp"][data-app="logout"]`):
  navigates straight to `/join`, with no confirmation (`Game#logOut`). Reversible: join again.
  Everyone has it.
- Main Menu (`dialog#menu`, opened with Esc):
  - **Reload Application**: everyone; reloads the page and keeps the session.
  - **Log Out**: everyone.
  - **User Management**: GM and Assistant (hidden in demo mode); goes to `/players`.
  - **Return to Setup**: Gamemaster only.
  - Close it with Esc or the X button (**Close Main Menu**). Esc first closes context menus,
    tours and windows. The menu only opens when there is nothing else for Esc to dismiss.
- Browser Back while on `/game` raises a native `confirm()` (**Are you sure you want to exit
  the Foundry Virtual Tabletop game?**). Automation should never use history "back" from
  `/game`.

## Invitation Links

- Settings tab > Game Access > **Invitation Links** (wifi icon). GM and Assistant only. Opens
  the window **Game Invitation Links** (`#invitation-links`).
- A hint paragraph explains the two kinds of link.
- **Local Network**: the LAN URL, or "Unknown".
- **Internet**: the public URL, masked like a password. The label has a status icon (open,
  closed or unknown; tooltips **Your connection appears to be open** / **...closed** /
  **We couldn't detect your connection status**) and a refresh link that re-checks. An eye
  icon shows or hides the URL.
- **Internet (IPv6)**: only shown when an IPv6 address was found.
- Clicking a link field copies it to the clipboard and shows the toast
  **Game invitation link copied to clipboard**.
- Read-only: nothing is saved. The refresh asks the server to detect its addresses again, which
  may call an outside IP service.
- Gotcha: do not unmask or screenshot the Internet link (it contains the public IP). Do not
  click refresh in tests.

## User Management page (`/players`)

Reach it from Settings tab > **User Management** (users icon), or Main Menu >
**User Management**. It is a full page, not a window: the browser leaves `/game`. Heading
**User Management**, container `#manage-players` (a `<form>`).

- Column headers: **User Name**, **Password**, **User Role**.
- One row per user (`#player-list li.player[data-user-id]`):
  - A name text input (`users.<id>.name`).
  - A password input (`users.<id>.password`). It always holds a fixed placeholder string,
    whatever the real password is, so the page cannot tell you whether a password exists.
    Focusing the field selects all of it. Any key other than Shift, Ctrl, Alt or Tab reveals an
    eye button **Show Password**. Unchanged, the password is kept. Emptied and saved, the
    password becomes blank.
  - A role select (`users.<id>.role`) with options **None**, **Player**, **Trusted Player**,
    **Assistant Gamemaster**, **Gamemaster** (values 0-4).
  - Icon buttons **Login as User** (`[data-action="loginAsUser"]`) and **Delete User**
    (`[data-action="deleteUser"]`, trash icon). Their names are aria-labels, not visible text.
  - A world on first launch shows a warning under the first row:
    **Setting a password for the Gamemaster account is strongly recommended.**
- **Create Additional User** (`[data-action="createUser"]`): **creates the User document at
  once**, before any Save, named `Player<N>` with role Player, and adds a row. Undo: that row's
  trash button.
- **Delete User**: a confirm dialog titled **Delete User: {name}** with **Are You Sure?**, a
  permanent-deletion warning, and an extra warning when the user is a GM. Buttons **Delete**
  and **Cancel**. Deletion is immediate and cannot be undone.
- **Configure User Permissions** (`[data-action="configurePermissions"]`): only for a
  Gamemaster (or on first launch). Opens the User Permission Configuration window over the
  page.
- **Save and Return** (**Save and Continue** on first launch; submit button): saves every
  changed name, password and role in one batch. At least one row must have the Gamemaster
  role, or you get **You must have at least one Game Master user within your World.** On
  success, toast **Game users updated successfully, returning to the game World.**, then
  `/game` after about 1 s.
- **Login as User**: saves the pending edits first, then switches this browser to that user.
  The caller must be a Gamemaster (or an admin session); otherwise the error is
  **You must be a Gamemaster to log in as another user.** The GM session in this tab ends; to
  get it back, Log Out and join as Claude.
- Assistant Gamemaster: sees the Settings button, but the data model does not let them raise
  anyone above their own role or change a Gamemaster's password, and they get no Configure
  User Permissions button.
- A player (role below Assistant) cannot reach this page from the UI.

## User roles

| Value | Label in v14             | What it means (from the source)                                                                                                                   |
| ----- | ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0     | **None**                 | Cannot join (join error, see above). This is how "ban" works.                                                                                     |
| 1     | **Player**               | Normal player.                                                                                                                                    |
| 2     | **Trusted Player**       | Player plus the Trusted defaults in the matrix below (drawing, file browser, journal creation...).                                                |
| 3     | **Assistant Gamemaster** | `isGM` is true: sees every document as Owner, sees GM-only UI. No User Permissions, no World Configuration, no Return to Setup, no Login as User. |
| 4     | **Gamemaster**           | Full control of the world. The world needs at least one.                                                                                          |

- `user.isGM` is true for both Assistant and Gamemaster. Code that needs the full GM uses
  `user.hasRole("GAMEMASTER")`.
- The players-list tooltip and `user.roleLabel` show the labels above.
- A user may also carry per-user permission overrides (`user.permissions`); core has no UI for
  them.

## Players list (bottom-left)

- Element `aside#players`. Connected users are always listed (`#players-active`). Other users
  sit in `#players-inactive` and only show once the caret button `#players-expand` sets the
  `expanded` class. That button has no text or aria-label, so find it by selector. The panel
  also shows **Latency** and **FPS**.
- Name format: `Name (pronouns) [GM]` for GM and Assistant users. `Name [Character name]` for a
  player with an assigned character. The dot uses the user's colour (grey when not
  connected). Hovering shows the role label. Your own row is listed first.
- Right-click a row to get the context menu. Entries by visibility rule:
  - **User Configuration**: a GM for any row; a player only for their own row.
  - **View Player Avatar**: anyone, when that user's avatar is not the default image. An empty
    avatar falls back to the assigned character's image, so a player with a character usually
    gets this entry (`C:/FoundryTest/app/client/documents/user.mjs`).
  - **Pull To Scene**: GM only; the target is connected and not you. Moves their view to your
    current scene.
  - **Kick Player**: GM only; the target is connected and not you. **No confirmation.** Sets the
    role to None and straight back, which disconnects them. Toast "User {user} has been kicked
    from the World."
  - **Ban Player**: GM only; not you; the target's role is not None. **No confirmation.** Sets
    the role to None.
  - **Un-Ban Player**: GM only; the target's role is None. Sets the role to **Player**, not to
    whatever role they had before.
  - **Show User**: only when you have hidden that user's A/V feed.
- Players see every user in this list (connected always, others when expanded).

## User Configuration window

- Title **User Configuration: {name}**. Window class `.user-config`, app id
  `UserConfig-User-<userId>`.
- Fieldset **Player Information**:
  - **Player Name**: disabled here; rename in User Management.
  - **Player Avatar**: image path. The file-picker button only appears when the viewing user
    has **Use File Browser** (Trusted and up by default).
  - **Player Color**: colour picker. Used for cursor, ruler and the players-list dot.
  - **Player Pronouns**: free text. Shown in the players list as `(pronouns)`.
- Fieldset **Player Character**: a select (`name="character"`) listing actors that the
  _configured_ user can at least observe. Options are grouped **Owner** / **Observer** based on
  _your own_ ownership, so a GM sees them all under Owner. Actors already assigned to another
  user are disabled. The blank option means no character. When a character is set, a portrait
  and a **Release Character** button (ban icon; the name is its tooltip) appear. The button
  clears the select, and the change is kept only when you save.
- Footer **Save Player Configuration** saves and closes. Closing with the X discards changes.
  Reversible: edit again.
- Rights: a Gamemaster can edit anyone. An Assistant can edit other users but not a
  Gamemaster's password. A player can edit only themself and never the name or role.

## User Permissions matrix

- Reach it from Settings tab > **Game Settings** > category **Core** (left list) > row
  **User Permissions** > button **User Permissions** (shield icon). The Game Settings filter
  box also finds it. Or use `/players` > **Configure User Permissions**. **Gamemaster only**:
  `core.permissions` is a GM-only key, so the row is hidden for Assistants and players.
- Window **User Permission Configuration** (`#permissions-config`, width 660). A hint at the top
  says that some GM permissions cannot be removed and some changes need a reload.
- Header columns: **Permission**, **Player**, **Trusted Player**, **Assistant Gamemaster**,
  **Gamemaster** (there is no None column). One row per permission, sorted by label, each
  with a hint line. Checkbox names are `<KEY>.<roleValue>`, for example
  `FILES_UPLOAD.3`.
- Cells for roles that always have a permission are `readonly` and look greyed.
- **Reset Defaults** (`[data-action="reset"]`): **writes the defaults straight away**, with no
  confirmation. Toast "Reset User role permission configuration to default values."
- **Save Configuration**: stores the world setting `core.permissions`, closes the window, shows
  the toast "Updated User role permission configuration." and re-renders the controls and
  sidebar for everyone.
- A fresh world holds the full default map: the server writes the defaults the first time it
  reads the setting (`C:/FoundryTest/app/dist/database/documents/setting.mjs`).

Default matrix (from `CONST.USER_PERMISSIONS`; "default from" is the lowest role ticked by
default; "locked" roles always have it):

| Row label                                                    | Key             | Default from | Locked for    |
| ------------------------------------------------------------ | --------------- | ------------ | ------------- |
| **Broadcast Audio**                                          | BROADCAST_AUDIO | Trusted      | -             |
| **Broadcast Video**                                          | BROADCAST_VIDEO | Trusted      | -             |
| **Configure Token Settings**                                 | TOKEN_CONFIGURE | Trusted      | Assistant, GM |
| **Create Actors**                                            | ACTOR_CREATE    | Assistant    | Assistant, GM |
| **Create and Control Playlists**                             | PLAYLIST_CREATE | Assistant    | Assistant, GM |
| **Create Cards**                                             | CARDS_CREATE    | Assistant    | Assistant, GM |
| **Create Items**                                             | ITEM_CREATE     | Assistant    | Assistant, GM |
| **Create Journal Entries**                                   | JOURNAL_CREATE  | Trusted      | Assistant, GM |
| **Create Map Notes**                                         | NOTE_CREATE     | Trusted      | Assistant, GM |
| **Create Regions**                                           | REGION_CREATE   | Player       | Assistant, GM |
| **Create Tokens**                                            | TOKEN_CREATE    | Assistant    | Assistant, GM |
| **Delete Tokens**                                            | TOKEN_DELETE    | Assistant    | Assistant, GM |
| **Display Mouse Cursor**                                     | SHOW_CURSOR     | Player       | -             |
| **Display Ruler Measurement**                                | SHOW_RULER      | Player       | -             |
| **Make Manual Rolls**                                        | MANUAL_ROLLS    | Trusted      | -             |
| **Modify Configuration Settings**                            | SETTINGS_MODIFY | Assistant    | GM            |
| **Modify Script Macros and Execute Script Region Behaviors** | MACRO_SCRIPT    | Player       | GM            |
| **Open and Close Doors**                                     | WALL_DOORS      | Player       | Assistant, GM |
| **Ping the Canvas**                                          | PING_CANVAS     | Player       | -             |
| **Query Users**                                              | QUERY_USER      | Player       | Assistant, GM |
| **Upload Files**                                             | FILES_UPLOAD    | Assistant    | GM            |
| **Use Drawing Tools**                                        | DRAWING_CREATE  | Trusted      | Assistant, GM |
| **Use File Browser**                                         | FILES_BROWSE    | Trusted      | Assistant, GM |
| **Whisper Private Messages**                                 | MESSAGE_WHISPER | Player       | Assistant, GM |

- The table is in key order; the window sorts rows by label.
- Measured templates are Regions in v14: the deprecated TEMPLATE_CREATE permission maps to
  **Create Regions**, which defaults to Player.
- For this repo: **Query Users** is on for players by default. The bridge's M0 lockdown relies
  on its handlers not being in `CONFIG.queries`, not on this permission (see the test-env
  smoke checklist).
- dnd5e adds player-permission switches of its own in Game Settings > **Dungeons & Dragons
  Fifth Edition** (**Allow Player Damage Application**, **Allow Player Effect Application**,
  **Allow Individual Rests**, **Allow Transformation**, **Allow Summoning**) and a
  **Configure Visibility** sub-menu. See `dnd5e-settings.md`.

## Document ownership levels

| Level         | Value         | Meaning in the UI                                                                                                                 |
| ------------- | ------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| **Inherit**   | -1            | Embedded documents only (for example journal pages): use the parent's level.                                                      |
| **None**      | 0             | Hidden: not listed in the sidebar directory, the sheet cannot be opened.                                                          |
| **Limited**   | 1             | Listed; the sheet opens in a reduced form chosen by the sheet/system. dnd5e actor: portrait, name, public description, biography. |
| **Observer**  | 2             | Full sheet, read-only. Enough to be picked as a Player Character.                                                                 |
| **Owner**     | 3             | Can edit; for actors, controls their tokens.                                                                                      |
| **Default**   | UI only (-20) | Per-user row: fall back to the **All Players** level.                                                                             |
| **No Change** | UI only (-10) | Folder dialog and the journal Show Players dialog: leave as is.                                                                   |

- How a user's level is worked out: GM and Assistant are always Owner; role None is always
  None. Otherwise the user's own entry applies, else the `default` entry, else None. Inherit
  defers to the parent document.
- Deleting is set per document type, not by ownership alone. Core defaults let only GM or
  Assistant delete most world documents (for example Actors). Items and Journal Entries can be
  deleted by their owners.
- Compendium packs use role-based ownership instead (see the next section).

## Configure Ownership dialog

Ways in (GM and Assistant only):

- Right-click an entry in the Actors, Items, Journal, Rollable Tables, Card Stacks, Macros or
  Playlists directory > **Configure Ownership** (user-lock icon).
- Right-click a folder header in those directories > **Configure Ownership**.
- Document sheet header ⋮ (**Toggle Controls**) > **Configure Ownership**. It shows only for a
  GM or Assistant, on an editable world document that has ownership. dnd5e 6 actor and item sheets inherit
  it.
- A journal sheet's page list: right-click a page > **Configure Ownership**.
- **Scenes** is the exception: the Scenes directory removes Configure Ownership from both entry
  and folder menus.

The dialog:

- Title **Ownership Configuration: {name}**. Window class `.document-ownership`, app id
  `DocumentOwnershipConfig-<Type>-<id>`.
- A hint line (one text for documents, another for folders).
- Checkbox **Show GM Users** (`input[data-show-gm-toggle]`). GM and Assistant rows are hidden
  until it is ticked; they carry a crown icon.
- Row **All Players** (`select[name="default"]`): **None**, **Limited**, **Observer**,
  **Owner** (plus **Inherit** for embedded documents).
- One row per user (`select[name="<userId>"]`): **Default** plus the same levels. The row of
  the document's author shows the text **Author** instead of a select, so it cannot be changed
  here.
- Folder version: every select also offers **No Change**, which is the per-user starting
  value. Saving writes the chosen levels into every document directly in that folder (not
  sub-folders). There is no undo beyond setting the levels back by hand.
- **Save Changes** saves and closes. Closing with the X discards changes.

Related (changes ownership as a side effect): the journal **Show Players** dialog (title
**Show {name}**) has a **Configure Ownership** select, default **No Change**, that raises
ownership when set.

Compendium packs: Compendium Packs tab > right-click a pack > **Configure Ownership** opens a
dialog titled **Ownership Configuration: {pack}** with one select per role
(**Assistant Gamemaster**, **Trusted Player**, **Player**; choices **Inherit from below**,
None to Owner). Buttons: **Reset to Default** and **Configure Ownership**.

## World Configuration (what the join page shows)

- Settings tab > **World Configuration** (globe icon). Gamemaster only. Window
  **Edit World: {world}** (`#world-config`).
- Fields: **World Title**, **Background Image** (join page background), **Join Page Theme**
  (**Default** / **Minimal**), **Next Session** (`datetime-local` input; clear it to remove),
  **World Description** (rich text).
- Button **Update World** saves through the server (world metadata, not a document).
  Reversible by editing again.
- **Reset User Passwords** and **Launch in Safe Configuration** only exist in the setup-screen
  version of this dialog. **Never use Reset User Passwords**: it clears every password,
  including the GM's own account.

## What a GM sees compared with a player

- Sidebar: the **Scenes** tab is GM and Assistant only. Directories list only documents the
  user can see at Limited or above.
- Settings tab, player view:
  - **Game Settings** (client-scope settings only).
  - **Controls Configuration**.
  - **Active Modules**: a read-only list; a user with Modify Configuration Settings sees
    **Module Management** instead.
  - **Tour Management**, **Support & Issues**, **Documentation**, **Community Wiki**.
  - **Log Out**.
  - Not shown: **World Configuration**, **User Management**, **Invitation Links**,
    **Return to Setup**.
- Game Settings for a player: world-scope settings and the **User Permissions** row are hidden.
  An Assistant sees world settings (with Modify Configuration Settings) but still not User
  Permissions.
- Main Menu for a player: only **Reload Application** and **Log Out**.
- Players list for a player: right-click on someone else offers at most **View Player Avatar**;
  on their own row, **User Configuration**.
- Configure Ownership entries and header controls: GM and Assistant only.
- dnd5e: a Limited actor opens as the limited sheet (see ownership levels). dnd5e's
  **Configure Visibility** settings decide what players see of attack results, DCs and NPC
  item descriptions (see `dnd5e-settings.md`).
- To check the player view: Log Out, join as **Player** (no password), check, Log Out, join as
  **Claude**. One browser session holds one user.

## Driving it from automation

Read-only console snippets (paste into the page console; none of them change data):

```js
// Which view, which user
({view: game.view, user: game.user?.name, role: game.user?.role,
  roleLabel: game.user?.roleLabel, isGM: game.user?.isGM,
  fullGM: game.user?.hasRole("GAMEMASTER")})

// All users (works on /join, /players and /game)
game.users.map(u => ({id: u.id, name: u.name, role: u.role, active: u.active,
  character: u.character?.name ?? null, pronouns: u.pronouns, color: u.color?.css}))

// UI state in /game
({sidebarTab: ui.sidebar.tabGroups.primary, sidebarExpanded: ui.sidebar.expanded,
  playersExpanded: ui.players.expanded, mainMenuOpen: !!ui.menu?.rendered,
  gameSettingsOpen: game.settings.sheet.rendered,
  gameSettingsCategory: game.settings.sheet.tabGroups?.categories})

// Open application windows (ids): look for "permissions-config", "invitation-links",
// "world-config", "settings-config", "UserConfig-User-<id>", "DocumentOwnershipConfig-..."
[...foundry.applications.instances.values()].map(a => [a.id, a.title, a.rendered])

// Role permission matrix as stored, and what the current user may do
game.settings.get("core", "permissions")
Object.fromEntries(Object.keys(CONST.USER_PERMISSIONS).map(k => [k, game.user.can(k)]))

// Ownership of a document and the level a given user gets
(() => { const d = game.actors.contents[0] ?? game.journal.contents[0];
  const p = game.users.getName("Player");
  return d && {name: d.name, ownership: d.ownership, playerLevel: d.getUserLevel(p),
    playerCanObserve: d.testUserPermission(p, "OBSERVER")}; })()

// Join-page content
({title: game.world.title, joinTheme: game.world.joinTheme ?? "default",
  nextSession: game.world.nextSession, admin: game.data.isAdmin})

// On /join: form state (password not read)
({selected: game.users.get(document.forms.join?.elements.userId.value)?.name ?? null,
  connected: game.users.filter(u => u.active).map(u => u.name)})

// On /players: rows as currently edited (password not read)
[...document.querySelectorAll('#player-list li.player')].map(li => ({id: li.dataset.userId,
  name: li.querySelector('input[name$=".name"]').value,
  role: li.querySelector('select').value}))
```

Do not print `game.data.addresses` (it holds the public IP).

Stable selectors and accessibility-tree names:

| Element                      | Selector                                                                                                                         | Accessible name / text                                                                 |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| Join user field              | `#join-username` (`<select name="userId">`; value = user id)                                                                     | "Select User"                                                                          |
| Join password                | `#join-password`                                                                                                                 | "User Password"                                                                        |
| Join button                  | `button[name="join"]`                                                                                                            | "Join Game Session"                                                                    |
| Admin password (do not type) | `#auth-password`                                                                                                                 | "Administrator Password"                                                               |
| Return to Setup on /join     | `#join-game-setup button[type=submit]`                                                                                           | "Return to Setup"                                                                      |
| Settings tab button          | `button[data-tab="settings"]`                                                                                                    | "Settings"                                                                             |
| Settings-tab actions         | `[data-action="openApp"][data-app="configure\|controls\|modules\|world\|players\|tours\|support\|invitations\|logout\|setup"]`   | button text as in "How to reach it"                                                    |
| Main Menu                    | `dialog#menu li.menu-item[data-menu-item="reload\|logout\|players\|world"]`                                                      | item text                                                                              |
| Players list                 | `#players`, `#players-active li.player`, `#players-inactive li.player`, `li.player[data-user-id]`                                | name text                                                                              |
| Players expand caret         | `#players-expand`                                                                                                                | none (no label)                                                                        |
| User Management              | `#manage-players`, `[data-action="createUser\|configurePermissions\|loginAsUser\|deleteUser"]`, `select[name="users.<id>.role"]` | "Create Additional User", "Configure User Permissions", "Login as User", "Delete User" |
| Permissions window           | `#permissions-config`, `input[name="<KEY>.<role>"]`, `[data-action="reset"]`                                                     | "Reset Defaults", "Save Configuration"                                                 |
| Game Settings entry          | `button[data-action="openSubmenu"][data-key="core.permissions"]`                                                                 | "User Permissions"                                                                     |
| Ownership dialog             | `.document-ownership`, `select[name="default"]`, `input[data-show-gm-toggle]`                                                    | "All Players", "Show GM Users", "Save Changes"                                         |
| User Configuration           | `.user-config`, `select[name="character"]`, `[data-action="releaseCharacter"]`                                                   | "Save Player Configuration"                                                            |
| Invitation Links             | `#invitation-links`, `#invitation-links-local`, `#invitation-links-internet`                                                     | "Local Network", "Internet"                                                            |
| App header controls          | `button[data-action="toggleControls"]`                                                                                           | "Toggle Controls"                                                                      |

Driving gotchas:

- To pick a user on `/join`, select the option by its label (or set the user id), then click
  **Join Game Session**.
- Context menus open on right-click. They close on Esc or on a click elsewhere.
- `/join` and `/players` are separate page loads. After each navigation, wait for the page,
  then read the tree again.
- Toasts fade after a few seconds. Read them right after the action, or check the resulting
  state with the snippets above.
- Confirm dialogs (Delete User, Return to Setup with others connected) are DialogV2 windows
  inside the page, not native dialogs. The only native dialog in this area is the history-back
  `confirm()`.

## Safety in the test world

Actions that change world data:

- User Management: **Save and Return**, **Login as User** (it saves pending edits),
  **Create Additional User** (immediate), **Delete User** (immediate, permanent).
- Players list: **Kick Player**, **Ban Player**, **Un-Ban Player** (User role writes, no
  confirmation).
- **Save Player Configuration** in User Configuration.
- **Save Configuration** and **Reset Defaults** in User Permission Configuration (a world
  setting that applies to everyone).
- **Save Changes** in Configure Ownership (folders: every document in the folder).
- The **Configure Ownership** field of the journal **Show Players** dialog.
- **Update World** in World Configuration (world metadata).
- **Return to Setup** (shuts the world down).

Never do:

- Anything to the **Gamemaster** row or user (the GM's own account): no password, role, name
  or delete, no Login as User, no joining as it.
- Type any password: admin fields on `/join` or `/auth`, and user passwords in User
  Management. Tab through password fields without typing.
- **Reset User Passwords** (setup-screen Edit World).
- Kick or ban **Claude** from another session, or remove the last Gamemaster.
- Unmask or screenshot the Internet invitation link.
- **Return to Setup** in the middle of a test run (it stops the bridge's world); only at the
  end.

How to undo (record users, `core.permissions` or a document's `ownership` first, with the
snippets above):

- Created user: its trash button on `/players` > **Delete**.
- Changed role: set it back on `/players` > **Save and Return**. **Un-Ban Player** always
  restores to Player, so fix other roles on `/players`.
- User Configuration: open it again and restore colour, pronouns and character.
- Permissions: tick the recorded values back. **Reset Defaults** is a valid undo only if the
  recorded map equals the defaults.
- Ownership: reopen the dialog and set **All Players** and each user back to the recorded
  values (a user with no entry = **Default**).
