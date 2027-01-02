# The In-World Layout

Scope: everything on screen in `/game` for a GM and for a player in Foundry 14: the
overall screen skeleton, scene controls column, scene navigation, the right sidebar's tab
column (mechanics only), players list, hotbar, chat input (layout only), notifications, the
pause overlay, camera (A/V) views, the Esc main menu, context menus, window header controls,
keyboard shortcuts, pings, and canvas pan/zoom. The scene-control **tools** themselves, the
sidebar **tab contents**, and document-sheet **header controls** are covered in depth by
`scene-controls-and-layers.md`, `sidebar-tabs.md`, `chat-and-rolls.md` and `document-sheets.md`
in this same folder; this page cross-references them rather than repeating them. Labels in
**bold** are exact English strings from `C:/FoundryTest/app/public/lang/en.json`.

## How to reach it

- **Where**: after joining a world from the Setup screen (a different area, see
  `join-auth-users.md`), the client loads the `/game` route and renders this whole layout.
  There is no separate "game view" toggle; it is simply what you see once a world is running
  and you're logged in.
- **Top-level DOM**: `<div id="interface">` holds four regions: `#ui-left` (scene controls +
  players, then scene navigation), `#ui-middle` (a vertical strip: `#ui-top` for the loading
  bar, `#ui-bottom` for the hotbar and camera dock), and `#ui-right` (the sidebar). The pause
  banner, the Token/Tile/Drawing HUD, and the canvas board are siblings of `#interface`, not
  children.
- **GM vs player**: the Scenes sidebar tab, most scene-control groups (Tiles, Walls,
  Lighting, Sounds), scene navigation's drag-to-reorder and right-click menu, the "Return to
  Setup" and "User Management" main-menu items, and several context-menu entries (Kick, Ban,
  Pull to Scene) are GM-only. The Drawings and Regions groups depend on the `DRAWING_CREATE`
  (default Trusted Player) and `REGION_CREATE` (default Player) permissions. Everything else
  (chat, hotbar, players list, notifications, pause banner, pings, camera views, main menu
  Reload/Logout) is shared.
- **Nothing renders without a viewed scene**: scene controls and the canvas layers do nothing
  until `canvas.ready` is true. A brand-new world with no scene shows sidebar, hotbar, players
  and chat, but an inert control column.

## Scene controls column (left)

Full per-layer tool inventory lives in `scene-controls-and-layers.md`. Here: only the column
itself as a piece of screen furniture.

- **Scene Controls** (`<aside id="scene-controls">`, inside `#ui-left-column-1`, top-aligned
  above the players list), a two-menu widget: `#scene-controls-layers` (one icon per canvas
  layer group, e.g. **Token Controls**, **Wall Controls**) and `#scene-controls-tools` (the
  active group's tools, appearing as a second column to its right). Click a layer icon to
  switch groups; click a tool icon to switch tools or fire a button/toggle tool. GM and player
  (fewer groups for players). Reversible (just re-click). Automation: buttons are
  `button.control[data-control="<name>"]` and `button.tool[data-tool="<name>"]`, both with
  `aria-label` = the localized title and `aria-pressed` reflecting active state, a good
  accessibility-tree search target. Gotcha: the tool column's width is set dynamically
  (`--control-columns` CSS var) from the tool count, so it can wrap into 2+ columns for groups
  with many tools (Walls, Regions).
- **Toolclips**: hovering a tool shows either a plain tooltip or (if the client setting **Show
  Toolclips on Hover** is enabled) a short instructional video with key-binding hints, loaded
  lazily on first hover. GM and player. Not a state change, so reversible by nature.
- **Default on load**: group **Token Controls**, tool **Select Tokens**.

## Scene navigation (top-left cluster)

Not covered elsewhere in this skill, so full detail is here.

- **Scene Navigation** (`<nav id="scene-navigation">`, `#ui-left-column-2`, immediately to the
  right of the control-icon column, **not** centered across the top of the screen in v14)
  lists scene "tabs". Always shown: the scene you are viewing, the active scene, and any other
  navigation-enabled scene a user is viewing. The other scenes with **Navigation** enabled and visible ownership (sorted
  by `navOrder`) stay hidden until you click the expand arrow. Clicking a tab views that scene for you
  (does not change what others see). GM and player. Reversible (click another tab).
  Automation: each tab is `li.scene[data-scene-id]` with `data-action="viewScene"`, tooltip =
  the scene's nav name.
- **Expand/collapse arrow** (`#scene-navigation-expand`, caret icon, only present when there
  are hidden/inactive scenes), toggles showing scenes that aren't active or currently viewed
  by anyone. Label toggles **Expand Navigation** / **Collapse Navigation**. GM and player.
  Reversible.
- **Scene Levels row**: if the viewed scene has more than one Level (a v14 concept), a second
  row (`#scene-navigation-levels`) lists level names to switch the visible Level without
  changing scene.
- **User pips**: colored initials on a tab/level show which connected users are currently
  viewing it (their first-letter avatar in their user color). Read-only indicator.
- **GM right-click menu** on a scene tab (GM only): **View**, **Activate** (sets it as the
  world's active scene, changes what "Play" defaults to for new joins), **Pull Everyone**
  (forces every connected user's view to this scene/level; not reversible per-user, they can
  navigate away again), **Edit** (opens Scene Config, a document sheet, out of scope here),
  **Scene Notes** (opens the scene's linked Journal entry, if any), **Preload** (pre-caches
  scene assets for everyone; a performance action, not a state change), **Toggle Navigation**
  (removes/adds it from this bar for everyone).
- **GM drag-and-drop**: dragging a scene tab onto another reorders `navOrder`. Reversible by
  dragging again.

## Right sidebar tab column

See `sidebar-tabs.md` (How to reach it, Tab strip): the sidebar (`#sidebar`, `#ui-right`)
starts collapsed, expands over the canvas's right edge, and a right-click on a tab icon pops
the tab out. While collapsed, chat still shows as a floating feed and input (see
`chat-and-rolls.md`).

## Players list (bottom-left)

The list (`<aside id="players">`, `#ui-left-column-1`, under the scene controls), its
inactive tray, name format and right-click menu are in `join-auth-users.md` (Players list).
Layout and automation extras: connected users sort self first, then GMs/Assistant GMs, then
players, alphabetically; `.idle` on a `li.player` marks an AFK user.

- **Performance stats row**: **Latency** (`#latency`, color-coded good/fair/poor at 250 ms /
  1000 ms thresholds, computed from `game.time.averageLatency`) and **FPS** (`#fps`,
  color-coded at 50%/80% of max FPS, computed from `canvas.fps`). Both self-only, read-only,
  refreshed on an interval. Not present/meaningful before the canvas is ready (FPS shows
  `--`).

## Hotbar / macro bar (bottom-center)

- **Hotbar** (`<aside id="hotbar">`, `#ui-bottom`, centered at the bottom of the screen) shows
  10 macro slots per page (keys **1**–**9** then **0**), 5 pages total (50 macro slots).
  Left-click a filled slot to execute its Macro; left-click an empty slot to create a new chat
  Macro. GM and player (players can only use/create macros they own). Reversible in the sense
  that executing a macro is whatever the macro does, not itself a UI state change.
  Automation: `li.slot[data-slot]`, `.full` class = occupied, key badge shown in `.key`.
- **Next Page** / **Previous Page** (up/down triangle + page number, right side) cycle the 5
  pages. Also bound to **Alt+1**…**Alt+5**. Reversible.
- **Lock Hotbar** / **Unlock Hotbar** (padlock icon, left of page number): when locked,
  macros can't be dragged/dropped/removed from the bar (prevents accidental rearranging); shows
  a warning notification if you try. Toggle, reversible, per-client setting
  (`core.hotbarLock`).
- **Clear Hotbar** (trash icon): confirmation dialog **Clear Hotbar**
  ("Clear all assigned Macros from your hotbar?"), then empties every slot on your hotbar.
  Confirmable/cancelable before the click; **not reversible** afterward (macros themselves
  aren't deleted, just unassigned from slots).
- **Mute Volume** / **Unmute Volume** (speaker icon, far left): toggles
  `game.audio.globalMute`, silencing all world/system audio for you only. Reversible,
  self-only.
- **Main Menu** (bars icon, far left, next to Mute): opens the Esc main menu (see below).
- **Right-click a filled slot**: context menu with **Edit Macro** (owner only), **Remove
  Macro** (unassign; always available), **Delete Macro** (owner only, deletes the Macro
  document itself; not reversible without recreating it).
- **Responsive sizing**: the bar shrinks its slot size/spacing at narrower effective viewport
  widths (breakpoints differ depending on whether the camera dock is docked vertically beside
  it). Automation gotcha: don't assume a fixed pixel layout when scripting clicks by
  coordinate; use the `data-slot` selectors instead.

## Chat input (layout only)

Full behavior (rich-text input, roll-mode buttons, message rendering, rolls) is in
`chat-and-rolls.md`. As a layout element:

- When the sidebar is **expanded** on the Chat tab, the message input sits at the bottom of
  the sidebar panel, right edge of the screen. When the sidebar is **collapsed** (the default
  on load) or another tab is active, a slimmer floating copy of the log + input
  (`#chat-notifications`) appears over the canvas near the bottom, so you can still read and
  send chat without opening the sidebar. GM and player.
- The input itself is a rich-text `<prose-mirror id="chat-message">` element, not a plain
  `<textarea>`, so click into `.editor-content` before typing when scripting it.
- A **Jump to Bottom** arrow button appears above the input only when you've scrolled the log
  away from the newest message.

## Notifications (toast queue)

- **Notifications** (`<ol id="notifications">`, prepended to `<body>`, so it floats above
  everything including sidebar/hotbar, typically top-of-screen depending on theme CSS) queues
  short messages from the client, other modules, or the server (permission errors, save
  confirmations, etc.). Up to 5 shown at once; each auto-dismisses after 5 seconds unless
  marked permanent or a progress bar. Click any notification to dismiss it early. GM and
  player. Notifications are always local/self only; nothing here is broadcast. Reversible in
  that dismissing just removes it from your own screen. Automation: styled by type as
  `li.notification.info|warning|error|success`, optionally `.permanent` or `.progress`.
- Progress-style notifications (used for e.g. asset preloading) expose a `--pct` CSS variable
  and update in place rather than queuing a new toast each tick.

## Pause overlay and unpausing

- **Game Paused banner** (`<figure id="pause">`) is a horizontal band fixed vertically at
  screen-center (not a full-screen dim/overlay), with a pulsing spin icon and the caption
  **GAME PAUSED**, shown to every connected client the instant `game.paused` becomes true.
  **`pointer-events: none`**, so it never blocks clicks on the canvas or UI underneath it, and
  automation does not need to dismiss it before continuing to interact.
- **Toggling pause**: Spacebar (keybinding `core.pause`, **restricted to GM/Assistant GM**;
  the keybinding does nothing for a plain player) or a module/macro calling
  `game.togglePause()`. Fully reversible (press Space again).
- **Effect on players while paused**: a non-GM cannot move tokens, use doors, move or rotate
  placeables, or draw shapes; they get the warning **"You cannot take this action while the
  game is currently paused."** A GM can still act normally. Chat, opening sheets you own and
  sidebar browsing are not blocked.

## Camera views (A/V)

- **Camera dock** (`ui.webrtc`, template slot `#camera-views`, docked to one edge of the
  screen: Top/Right/Bottom/Left, GM-configurable in World A/V settings, client can override
  position) shows a tile per connected user with an active camera/mic, only when A/V mode is
  enabled for the world (disabled by default). GM and player.
- **Per-tile controls** (hover a tile): **Toggle video**, **Configure Settings** (opens your
  A/V settings), **Send to Dock** / **Pop out** (pops that one camera into its own floating
  window, `CameraPopout`), plus GM-only moderation: **Block User Video**, **Block User Audio**,
  **Hide User**. All reversible.
- **Self controls**: **Enable/Disable Your Video**, **Enable/Disable Your Audio (Mute)**,
  **Mute/Unmute Others' Audio**. Reversible, self-scoped except muting others (which only
  affects your own playback, not what others hear).
- **Push-to-talk**: default key **`** (backquote), held while speaking, if the world's voice
  mode is set to Push-to-Talk.
- **Dock hides itself** automatically when every camera is popped out individually.

## The Esc main menu

**Main Menu** (`<dialog id="menu">`, native, dark theme) opens on **Escape** (as a fallback,
see "Escape's cascading behavior" below) or from the hamburger icon on the hotbar. Items and
roles: see `join-auth-users.md` (Log Out and the Main Menu). **Reload Application** reloads
without confirmation, so in-progress input can be lost. Escape or a click outside closes it.

## Context menus (general mechanics)

Applies to scene-navigation tabs, players, hotbar slots, sidebar directory entries, and
(elsewhere in this skill) document-sheet header controls.

- Default trigger is the browser's native `contextmenu` event (**right-click**); the header
  "Toggle Controls" button on windowed apps opens its menu on a normal left-click instead (see
  `document-sheets.md`).
- The menu expands upward or downward from the click point depending on available vertical
  space (`expand-up` / `expand-down` classes); it closes on outside click, on **Escape** (see
  below), or after choosing an entry. GM and player, entries filtered per-item by a
  `visible()` check (e.g. GM-only rows simply aren't rendered for players).

## Window header controls (generic)

Document-sheet-specific header buttons are covered in `document-sheets.md`. Every framed
`ApplicationV2` window (config dialogs, popouts, image viewers; not the frameless UI pieces
above, which set `window.frame: false`) shares this chrome:

- **Title bar** (`.window-header`): icon, title text, drag to move the window; **double-click
  the title bar** to minimize/maximize (collapses to just the header). Reversible.
- **Toggle Controls** (ellipsis icon, `APPLICATION.TOOLS.ToggleControls`): opens a context
  menu of app-specific actions plus, on every window, **Detach Window** / **Re-attach Window**
  (moves the window into its own browser window and back).
- **Close Window** (x icon): closes the window. Reversible by reopening from wherever it's
  launched (sidebar, sheet button, etc.); unsaved form edits may be lost depending on the app.
- **Resize handle** (bottom-right corner): only present when the app declares itself
  resizable.

## Keyboard shortcuts overview

These are the **default** core key bindings relevant to the in-world screen (namespace
`core`); see `configuration-menus.md` for the **Controls Configuration** editor that changes
them. All are per-client and player-editable unless marked GM-only.

| Key(s)                         | Action                               | Notes                                         |
| ------------------------------ | ------------------------------------ | --------------------------------------------- |
| `Escape`                       | Toggle Menu / Dismiss All Windows    | see cascading behavior below; uneditable      |
| `Space`                        | Pause Game                           | **GM/Assistant GM only**                      |
| `Tab`                          | Cycle Canvas View or Movement Action | repeatable                                    |
| `Delete` / `Backspace`         | Delete Objects                       | selected placeables on the active layer       |
| `Ctrl+A`                       | Select All Objects                   | active layer; uneditable                      |
| `Ctrl+Z`                       | Undo Last Action                     | uneditable                                    |
| `Ctrl+X` / `Ctrl+C` / `Ctrl+V` | Cut / Copy / Paste Objects           | uneditable                                    |
| `Alt` (hold)                   | Highlight Objects                    | shows/hides layer highlight while held        |
| `[` / `]`                      | Send to Back / Bring to Front        | selected placeables                           |
| `T`                            | Target Token                         | hovered token; Shift = keep other targets     |
| `R`                            | Toggle Distance Ruler                | Token layer only                              |
| `U`                            | Toggle Unconstrained Movement        | GM-oriented (tool hidden for players)         |
| `C`                            | Toggle Character Sheet               | your assigned actor or selected token         |
| `Shift+C`                      | Focus Chat                           | switches to Chat tab and focuses the input    |
| `W A S D` (+ diagonals)        | Move controlled token                | Shift = rotate instead of move; repeatable    |
| `E` / `Q`                      | Ascend / Descend Vertically          | repeatable                                    |
| Arrow keys / Numpad            | Pan Canvas                           | Shift = half-speed pan; repeatable            |
| `PageUp`/`+` , `PageDown`/`-`  | Zoom In / Out                        | Shift = finer zoom step; repeatable           |
| `F`                            | Place Ruler Waypoint                 | while dragging a token or the ruler is active |
| `1`-`9`, `0`                   | Execute Hotbar Slot _n_              | current hotbar page                           |
| `Alt+1`...`Alt+5`              | Swap to Hotbar Page _n_              |                                               |
| `` ` `` (backquote)            | Push-to-Talk / Push-to-Mute          | only if world voice mode uses PTT             |

### Escape's cascading behavior

A single **Escape** press does the first applicable of, in order: cancel an in-progress
drag/measurement; save pending fog-of-war and commit it; close the main menu if open; close an
open context menu; exit an active Tour; close open windowed apps (one Escape can close several
at once); release your controlled/targeted placeables; **then**, only if nothing above applied,
open the main menu. This means Escape is not a reliable single-purpose "close everything" key
for automation, so check what's open first.

## Pings

- **Trigger**: click-and-hold (long-press) the left mouse button on the canvas **while a Token
  Controls tool is active** (not on other layers) and you have the `PING_CANVAS` permission
  (granted to players by default in most worlds). Holding **Ctrl** suppresses it (reserved for
  other drag behavior). GM and player.
- **Styles**: plain long-press = pulsing circle in your user color (**Pulse**); **Alt**+hold =
  a red pulsing triangle, an attention/warning ping (**Alert**); **Shift**+hold = a circle with
  a downward arrow (**Pull**) that also recenters the canvas, but only the GM's Pull ping
  recenters _other_ players' cameras; a player's own Pull ping only recenters their own view.
- **Off-screen pings** from other users draw a small arrow at the edge of your viewport
  pointing toward the ping's real location instead of the ping itself.
- Not reversible/undoable (purely visual, auto-fades); no world-data change.

## Canvas pan/zoom

- **Pan**: right-click-drag anywhere on the canvas; or arrow keys / numpad (Shift = half
  speed, repeatable while held). A plain right-click (no drag) is passed to the active layer
  instead (e.g. cancels a ruler waypoint) rather than panning.
- **Zoom**: mouse wheel (±5% per tick, centered roughly on the cursor via the interaction
  layer) or `PageUp`/`NumpadAdd` and `PageDown`/`NumpadSubtract` (Shift = finer step,
  repeatable).
- Both are self-only, instantaneous, and fully reversible (there's no "camera state" saved
  anywhere by default beyond your own session, aside from a GM's Pull ping/"Pull Everyone"
  forcing other clients' views).

## Driving it from automation

Read-only console checks (run in the client's dev console, F12); none of these change state:

```js
ui.controls.control.name; // active scene-control group, e.g. "tokens"
ui.controls.tool.name; // active tool, e.g. "select"
ui.nav.expanded; // scene navigation expanded?
ui.sidebar.expanded; // sidebar panel open?
ui.sidebar.tabGroups.primary; // active sidebar tab id
ui.players.expanded; // inactive-players tray open?
ui.hotbar.page; // current hotbar page, 1-5
game.paused; // pause state
ui.menu.rendered; // is the Esc main menu open?
game.user.isGM; // GM vs player
canvas.ready; // is a scene loaded?
canvas.stage.scale.x; // current zoom
canvas.stage.pivot; // current pan center {x, y}
game.settings.get('core', 'hotbarLock');
game.webrtc.hidden; // camera dock auto-hidden?
```

Stable selectors/labels for accessibility-tree search (role/name pairs a browser-automation
tool can match on, taken straight from `aria-label`/tooltip strings above): **Token Controls**,
**Select Tokens**, **Scene Navigation**, **Expand Navigation** / **Collapse Navigation**,
**Latency**, **FPS**, **Action Bar** (hotbar's own `aria-roledescription`), **Lock Hotbar** /
**Unlock Hotbar**, **Clear Hotbar**, **Mute Volume** / **Unmute Volume**, **Main Menu**
(`Escape`), **Toggle Controls**, **Close Window**, **Expand** / **Collapse** (sidebar caret).
Element IDs that don't change across renders: `#scene-controls`, `#scene-navigation`,
`#sidebar`, `#players`, `#hotbar`, `#notifications`, `#pause`, `dialog#menu`,
`#camera-views`.
