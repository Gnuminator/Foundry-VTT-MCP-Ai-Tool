# Configuration Menus

Scope: the buttons on the **Settings** sidebar tab and every window they open in Foundry 14.371
with dnd5e 6.1.2: **Game Settings** (categories, search, every Core sub-menu, Reset Defaults,
Save Changes, reload prompt), **Controls Configuration**, **Module Management**, **World
Configuration**, **User Management**, **Tour Management**, **Welcome Screen** (dnd5e),
**Support & Issues**, and the **Documentation** / **Community Wiki** links.

Conventions:

- **Bold** text is the exact English label from the core or dnd5e `lang/en.json`.
- "GM" means `game.user.isGM` (Gamemaster or Assistant GM). "Full GM" means the Gamemaster role
  only (`game.user.hasRole("GAMEMASTER")`). "Can modify settings" means the `SETTINGS_MODIFY`
  permission, which defaults to Assistant GM and above.
- Scope: **world** = saved in the world database for everyone; **client** = saved in this browser's
  localStorage only (the default when a setting names no scope); **user** = saved per user.

## How to reach it

See `sidebar-tabs.md` (Settings): the Settings tab, its buttons, their `data-app` values and who
sees them.

## Game Settings window (layout and common controls)

- **Game Settings** - window title; id `settings-config`; 780 x 680, resizable; opened from
  Settings tab > **Game Settings** or `game.settings.sheet.render({force: true})`. Everyone.
- Layout (v14 "category browser"): a left column with a search box and a vertical list of
  category buttons, and a right pane with the entries of the selected category. Opens on
  **Core**.
- Search box - `input[type=search]` with id `settings-config-search-filter`, a magnifier glyph
  as placeholder and aria-label **Filter**. Filters as you type (about 200 ms debounce) across
  all categories: it matches each row's label, hint and any `[data-searchable]` text. Rows that
  do not match are hidden; each category's `[N]` count updates; a category with no match gets the
  class `no-matches` (dimmed). Clearing the box restores everything.
- Category buttons - `nav.tabs button[data-tab="<id>"]`, text = label plus `[N]`:
  **Core** (`core`) first, then the system **Dungeons & Dragons Fifth Edition** (`system`), then
  one per active module that registers visible settings, sorted by title (for example
  **Foundry AI Tool**, id `foundry-mcp-bridge`, if active). Settings from an unknown namespace go
  under **Unmapped**.
- Row types in a category: sub-menu rows come first (a label, a button with icon and text, a
  hint), then plain settings (checkbox, number/range, select, text, or file picker). Input names
  are `<namespace>.<key>`, e.g. `core.chatBubbles`.
- **Reset Defaults** - button at the bottom of the left column (`button.reset-defaults`,
  `data-action="resetDefaults"`). Sets every setting input in the form (all categories, not only
  the shown one) back to its registered default and shows the toast **Reset all settings back to default values. Click "Save Changes"
  to confirm.** Nothing is saved yet; closing the window discards it. Reversible until you save.
- **Save Changes** - submit button at the bottom of the right pane. Writes every changed value
  (world values need the modify-settings permission) and closes the window. If any changed
  setting has `requiresReload`, the **Reload Application?** dialog follows (next section).
  Reversible only by setting the old value again.
- Who sees what: world-scope settings and restricted sub-menus are hidden from users who cannot
  modify settings (Players by default). If the Assistant role has that permission removed,
  Assistant GMs still see a short allow-list (for example **Combat Tracker**,
  **Default Document Sheets**, **Scrolling Status Text**, **Automatic Token Rotation**, **Token
  Drag Vision**, **Animate Roll Tables**, **Grid Diagonals**). **User Permissions** is shown to
  the full GM role only.
- Gotcha: the window is a singleton whose category list is built on first render; categories for
  a module enabled later may not appear until the page reloads.
- Gotcha: the search box sits inside the form. Pressing Enter there may trigger the browser's
  implicit submit (= **Save Changes**, closes the window). Type the query and do not press Enter.

## Reload prompt and confirm dialogs (shared)

- **Reload Application?** - modal dialog (id `reload-world-confirm`), body text starts "Some of
  the changed settings require a reload". Buttons **Yes** and **No**; **No** is the default
  (Enter picks No).
  - **Yes** after a client-scope change reloads this browser only.
  - **Yes** after a world-scope change (and you can modify settings) also tells every connected
    client to reload, including any Player session and the tab running the bridge module.
  - **No** keeps the saved value; it takes effect on the next reload.
  - Who triggers it: Game Settings saves with reload-flagged settings, **Module Management**
    saves, **Audio/Video** conferencing-mode change, **Compendium Art** save, **Default Document
    Sheets** reset, closing **Additional Fonts** after a change, and the dnd5e Welcome window.
- Generic confirms (`DialogV2.confirm`) show **Yes** / **No** with **No** focused by default.

## Game Settings > Core: sub-menu buttons (9 for a full GM)

Order is registration order. Row label and button text are the same string for all core
menus. Keys are `core.<key>` (`button[data-action="openSubmenu"][data-key="core.<key>"]`).

- **User Interface** (`core.uiConfigMenu`) - opens **User Interface Configuration**
  (`#ui-config`). Everyone; client scope. Fieldsets **Theme and Color Scheme** (**Interface**,
  **Applications**: Browser Default / Dark / Light), **Interface Size** (**Interface Scale**,
  **Font Size**), **Interface Fading** (**Inactive Opacity**, **Fade Speed**), **Other Settings**
  (**Chat Notifications**: Chat Cards / Notification Pip, **Chat Background**). Changes preview
  live. Buttons **Reset** (resets the form to defaults, preview only) and **Save Changes**.
  Closing without saving reverts the preview. Reversible.
- **User Permissions** (`core.permissions`) - opens **User Permission Configuration**
  (`#permissions-config`). Full GM only; world scope. A grid: one row per permission (sorted by
  label, with hint), one checkbox column per role **Player**, **Trusted Player**, **Assistant
  Gamemaster**, **Gamemaster** (required roles are read-only). Buttons **Reset Defaults** and
  **Save Configuration**. Gotcha: **Reset Defaults** writes the defaults immediately with no
  confirm (toast "Reset User role permission configuration to default values."). Save shows
  "Updated User role permission configuration." Also reachable from User Management >
  **Configure User Permissions**.
- **Audio/Video** (`core.webrtc`) - opens **Audio/Video Configuration** (`#av-config`).
  Everyone. Tabs **General**, **Devices**, **Server** (Server tab GM only). General holds
  **Conferencing Mode** (world, GM only, needs SSL to change) and client options such as **Voice
  Broadcasting**, **Dock Position**, **Nameplates**. Button **Save Changes**. Changing
  Conferencing Mode triggers the world reload prompt. Do not enable A/V in the test world.
- **Prototype Token Overrides** (`core.prototypeTokenOverrides`) - opens **Prototype Token
  Overrides** (`#prototype-token-overrides`). Restricted (modify settings); world scope. Tabs
  **[All Types]** plus one per actor type (dnd5e types), each with sub-tabs **Basics** and **Turn
  Marker**; a blank field means "no override". Buttons **Reset Defaults** (confirm dialog titled
  **Reset Defaults**, text "Are You Sure? This action will remove all configured overrides.", then
  writes immediately) and **Save Overrides**.
- **Additional Fonts** (`core.fonts`) - opens **Additional Fonts** (`#font-config`). Restricted;
  world scope. A preview line, the list of defined fonts (click to select, x icon titled **Remove
  font**), fields **Font Type** (**File** / **System**), **Font Family**, **Font Weight**, **Font
  Style**, **Font File**, and an **Add font** button. Gotcha: **Add font** and **Remove font** save
  immediately; closing the window after any change asks to reload all clients.
- **Combat Tracker** (`core.combatTrackerConfig`) - opens **Combat Tracker Settings**. Everyone
  sees the button; see `combat-tracker.md` (Combat Tracker Settings window).
- **Dice** (`core.diceConfiguration`) - opens **Dice Configuration** (`#dice-config`). Everyone;
  client scope. **Default Method** plus one select per die (manual vs digital fulfillment).
  Button **Save Changes**. Reversible.
- **Compendium Art** (`core.compendiumArtConfiguration`) - opens **Compendium Art**
  (`#compendium-art-config`). Restricted; world scope. Lists system/module art providers with
  on/off and priority order (may be empty in the test world). Button **Save Configuration**, which
  always triggers the world reload prompt.
- **Default Document Sheets** (`core.sheetClasses`) - opens **Default Document Sheets**
  (`#default-sheets-config`), itself a category browser (one category per document type, one
  select per sub-type). Restricted (Assistant GM allowed); world scope. Left-column **Reset
  Defaults** writes the defaults immediately (no confirm) and then asks to reload all clients;
  **Save Changes** saves.
- A Player sees 4 of these: **User Interface**, **Audio/Video**, **Combat Tracker**, **Dice**.

## Game Settings > Core: plain settings (22 for a full GM)

Listed in on-screen order (after the 9 sub-menu rows). "reload" = `requiresReload`.
Expected Core count for a full GM: **Core [31]**; for a Player: **Core [18]** (4 menus + 14 client
settings). Counts change if a module adds core-namespace settings.

| #   | Label                                                | Key                           | Scope  | Reload |
| --- | ---------------------------------------------------- | ----------------------------- | ------ | ------ |
| 1   | **Universal Keybindings (experimental)**             | `universalKeybindings`        | client | yes    |
| 2   | **Disable Game Canvas**                              | `noCanvas`                    | client | yes    |
| 3   | **Language Preference**                              | `language`                    | client | yes    |
| 4   | **Dynamic Token Rings**                              | `dynamicTokenRing`            | world  | yes    |
| 5   | **Dynamic Token Rings Fit Modes**                    | `dynamicTokenRingFitMode`     | world  | yes    |
| 6   | **Enable Chat Bubbles**                              | `chatBubbles`                 | client | no     |
| 7   | **Pan to Token Speaker**                             | `chatBubblesPan`              | client | no     |
| 8   | **Scrolling Status Text**                            | `scrollingStatusText`         | world  | no     |
| 9   | **Pixel Ratio Resolution Scaling**                   | `pixelRatioResolutionScaling` | client | yes    |
| 10  | **Left-Click to Release Objects**                    | `leftClickRelease`            | client | no     |
| 11  | **Performance Mode** (Low / Medium / High / Maximum) | `performanceMode`             | client | yes    |
| 12  | **Maximum Framerate** (10-60, step 10)               | `maxFPS`                      | client | no     |
| 13  | **Photosensitivity Mode**                            | `photosensitiveMode`          | client | yes    |
| 14  | **Automatic Token Rotation**                         | `tokenAutoRotate`             | world  | no     |
| 15  | **Token Drag Vision**                                | `tokenDragPreview`            | world  | no     |
| 16  | **Token Vision Animation**                           | `visionAnimation`             | client | no     |
| 17  | **Light Source Animation**                           | `lightAnimation`              | client | no     |
| 18  | **Zoomed Texture Antialiasing**                      | `mipmap`                      | client | no     |
| 19  | **Editor Autosave Frequency** (30-300 s)             | `editorAutosaveSecs`          | world  | no     |
| 20  | **Show Toolclips on Hover**                          | `showToolclips`               | client | yes    |
| 21  | **Animate Roll Tables**                              | `animateRollTable`            | world  | no     |
| 22  | **Grid Diagonals**                                   | `gridDiagonals`               | world  | yes    |

- Not in the window in v14 (config off or not registered): **Combat Theme** (in **Combat
  Tracker**), **Font Size** (in **User Interface**), cone/grid template shape settings
  (deprecated), **Show FPS Meter** and **Enable Soft Shadows** (strings remain in `en.json`, no
  setting registered).
- Safest setting to exercise the reload prompt: **Show Toolclips on Hover** (client scope, reload).

## Game Settings > system and module categories

- **Dungeons & Dragons Fifth Edition** - category `system`: see `dnd5e-settings.md`.
- Module categories - one per active module with visible settings (module settings are reached
  only here). This repo's module (**Foundry AI Tool**) has switches such as "Allow Write
  Operations"; this page does not list them.

## Controls Configuration

- **Controls Configuration** - window title; id `controls-config`; 780 x 680, resizable.
  Settings tab > **Controls Configuration**. Everyone; bindings are client scope (setting
  `core.keybindings` in this browser), so edits affect only this browser.
- Layout: the same category browser as Game Settings. Left column: search box (aria-label
  **Filter**), categories **Core Keybindings**, **Core Mouse Controls**, **Dungeons & Dragons Fifth
  Edition**, then modules with keybindings, each with `[N]`; **Reset Defaults** at the bottom. No
  **Save** button: each edit saves on its own.
- Each action row (`div.form-group[data-action-id="<namespace>.<action>"]`): the action name
  (e.g. **Pause Game**, **Toggle Menu / Dismiss All Windows**, **Undo Last Action**), its bindings
  as `<kbd>` chips (aria-label **Bound Key**, or "Potentially conflicts with ..." plus a warning
  icon), and a hint (reserved modifiers, **Gamemaster Only** for restricted actions). Restricted
  actions are hidden from players.
- Per-binding buttons (icon only; use aria-label): **Add Binding** (on the first binding row),
  **Edit Binding**, **Delete Binding**; uneditable bindings show a disabled lock **Uneditable
  Binding**. Double-clicking a `<kbd>` also starts editing.
- While editing: a text input captures the next key combo (every keydown is swallowed) and the
  row shows **Cancel Edit**, **Save Binding**, **Delete Binding**. Cancel restores the row;
  Save writes; Delete removes the binding immediately (no confirm).
- **Core Mouse Controls** is read-only reference (all bindings locked).
- **Reset Defaults** - confirm dialog **Reset Default Keybindings** ("Are You Sure? Do you wish to
  reset all keybindings to their default values?"), **Yes** / **No**. Yes resets all bindings in
  this browser and toasts "All keybindings have been reset to their default values."
- Gotcha: after clicking Edit, the input grabs keys; pressing Escape may be recorded as the
  binding instead of closing anything. Use **Cancel Edit**.

## Module Management

- **Module Management** - window title; id `module-management`; width 680. Settings tab >
  **Module Management** (or **Active Modules** for users without the modify-settings permission,
  which opens the same window read-only with only active modules and no buttons).
- Hint at the top: "Use this form to configure which Modules are active within your current
  World..." (editable) or "The Modules listed below are currently active within this World."
  (read-only).
- Search box - placeholder and aria-label **Filter Modules**. Matches module id, title and
  author as you type. Same Enter caution as Game Settings (the footer holds a submit button).
- Filters (editable view only) - three text anchors, not buttons: **All Modules (N)**, **Active
  Modules (N)**, **Inactive Modules (N)** (`a.filter[data-filter="all|active|inactive"]`). The
  current one has class `active`. Default filter: All.
- Expand/collapse toggle - icon button with aria-label **Expand** / **Collapse**; shows or hides
  each module's description and metadata (**Author(s)**, **URL**, **Documentation**, **Bug or Issue
  Reports**, **Dependencies** tags).
- Module rows (`li.package[data-module-id="<id>"]`) - a checkbox named after the module id, the
  title, a document-count subtitle when the module adds document types, version/compat tags.
  A checkbox is disabled when the world or system requires the module (tooltip **This module is
  required to be active**) or dependencies/system compatibility fail. Only modules compatible with
  dnd5e are listed. In the test world expect **Foundry AI Tool** (`foundry-mcp-bridge`).
- Ticking a box whose module has dependencies opens **Dependency Resolution** (sections
  **Required Dependencies** / **Optional Dependencies**, buttons **Activate** or **Deactivate** and
  **Cancel**). Unticking a module that others require shows the error toast "This module cannot
  be disabled as it is required by the following: ..." and re-ticks it.
- **Deactivate All Modules** - footer button; only unticks every enabled checkbox in the form.
  Nothing is saved until **Save Module Settings**. Closing the window discards it.
- **Save Module Settings** - footer submit. Writes world setting `core.moduleConfiguration`,
  closes the window, and (if anything changed) opens **Reload Application?**. The setting is
  saved whether you answer Yes or No; **Yes** reloads every connected client. If an enabled
  module lacks a required dependency, saving fails with "You have enabled the module ..., but its
  dependencies ... are not enabled!". GM with modify-settings permission only.
- Gotcha: unticking **Foundry AI Tool** and saving cuts the test bridge link for the world.

## World Configuration (Edit World)

See `join-auth-users.md` (World Configuration) for the window, its fields and **Update World**.
In addition:

- Window width 600. **Data Path** and **Game System** are also setup-screen only.
- **Update World** posts to the server's setup route (`action: "editWorld"`), which rewrites the
  world manifest (`world.json`); a spinner shows while it runs, then the window closes, and errors
  appear as toasts. Note the old values first. The world title elsewhere in the UI may update only
  after a reload.

## User Management (/players page)

See `join-auth-users.md` (User Management page). The button navigates the browser to `/players`,
unloading the game client (canvas, sidebar and the bridge module stop in this tab); leave without
saving with browser Back or `/game`.

## Tour Management

- **Tour Management** - window title; id `tours-management`; 780 x 680, resizable. Settings tab >
  **Tour Management**. Everyone (restricted tours hidden from players). Tour progress is client
  scope (`core.tourProgress`).
- Layout: category browser. Search (aria-label **Filter**), categories **Core [N]** then system and
  modules that register tours (dnd5e 6.1.2 registers none). Left-column **Reset Defaults**.
- Core tours (titles from `public/tours/*.json`): **Welcome to Foundry Virtual Tabletop**, **UI
  Overview**, **The Sidebar**, **Canvas Controls**, and four setup-screen tours **Installing a
  System**, **Creating a World**, **Backups Overview**, **Compatibility Preview Overview**.
- Each row: title with status in brackets (**Not Started**, **In Progress - x/y**,
  **Completed**; completed rows are dimmed), a play button (aria-label **Start Tour**, **Resume
  Tour** or **Start Tour from Beginning**) when the tour can start, and a reset button (aria-label
  **Reset Tour Progress**) once started. Setup-screen tours cannot start inside a world (no play
  button); **Canvas Controls** needs a viewed scene.
- Starting a tour minimises the window and shows step popups (title, text, "Step n of m", arrow
  buttons, a close icon); an overlay blocks other input. Escape or the close icon exits and keeps
  the progress.
- **Reset Defaults** - confirm dialog **Reset Tours** ("Do you wish to reset all tour
  progress?"), **Yes** / **No**; Yes toasts "Reset the completion status of all tours."
  Reversible in the sense that it only clears local progress.

## Welcome Screen (dnd5e)

See `dnd5e-settings.md` (Welcome to D&D 5e window). Closing it as GM saves its form.

## Support & Issues

- **Support & Issues** - Settings tab button (label gets ` (N)` when document, package or
  client issues exist). Opens **Support & Issues** (`#support-details`, 780 x 735). Everyone.
- Tabs across the top: **Support Details**, **Document Issues**, **Client Issues**, **Module
  Issues**.
- **Support Details** tab: fieldset **Places To Get Support** (Discord and contact-page links) and
  a report block (OS, client, screen/viewport, GPU, texture sizes, world/system/modules). Buttons
  **Copy Report to Clipboard** (toast **Report Copied**) and **Generate Full Report** (adds world
  and compendium size data; can take a while). Read-only.
- **Document Issues** tab: invalid documents grouped by type, each with **Copy Document UUID** and
  **Delete Document** icons; or "No document issues were found.". Delete asks for confirmation and
  is permanent.
- **Client Issues** / **Module Issues**: lists, or "No client issues were found." / "No module
  issues were found.".

## Documentation and Community Wiki links

- **Documentation** - `<a class="button">` to https://foundryvtt.com/kb/, `target="_blank"`;
  appears as a link (not a button) in the accessibility tree.
- **Community Wiki** - `<a class="button">` to https://foundryvtt.wiki/, new tab.
- Verify by reading `href` rather than clicking; a click opens a new browser-pane tab to an
  external site.

## Driving it from automation

Read-only console snippets for the browser pane's `javascript_tool`. None change state.
Deprecated: `Sidebar#activateTab` (use `changeTab`), `ModuleManagement.CONFIG_SETTING` (use
`SETTING`, `"moduleConfiguration"`), `core.rollMode` (use `core.messageMode`).

Sidebar and Settings tab (v14 has no `ui.sidebar.activeTab`; use `tabGroups.primary`):

```js
({
  expanded: ui.sidebar.expanded,
  tab: ui.sidebar.tabGroups.primary,
  settingsTab: ui.settings.rendered,
});
```

Which application windows are open (ids from this page):

```js
[...foundry.applications.instances.values()].filter(a => a.rendered).map(a => a.id);
```

Game Settings window state and active category:

```js
({ open: game.settings.sheet.rendered, category: game.settings.sheet.tabGroups.categories });
```

Expected Core sub-menus and settings (compare with the window):

```js
[...game.settings.menus.values()]
  .filter(m => m.namespace === 'core')
  .map(m => ({ key: m.key, button: game.i18n.localize(m.label), restricted: !!m.restricted }));
```

```js
[...game.settings.settings.values()]
  .filter(s => s.config && s.namespace === 'core')
  .map(s => ({
    key: s.key,
    name: game.i18n.localize(s.name ?? ''),
    scope: s.scope,
    reload: !!s.requiresReload,
  }));
```

Current user's rights (explains which buttons show):

```js
({
  user: game.user.name,
  role: game.user.role,
  isGM: game.user.isGM,
  fullGM: game.user.hasRole('GAMEMASTER'),
  canModifySettings: game.user.can('SETTINGS_MODIFY'),
});
```

Read a value before and after a test (examples):

```js
({
  chatBubbles: game.settings.get('core', 'chatBubbles'),
  toolclips: game.settings.get('core', 'showToolclips'),
  ui: game.settings.get('core', 'uiConfig'),
  rules: game.settings.get('dnd5e', 'rulesVersion'),
});
```

Modules:

```js
({
  active: game.modules.filter(m => m.active).map(m => m.id),
  saved: game.settings.get('core', 'moduleConfiguration'),
});
```

World fields shown by Edit World:

```js
({
  title: game.world.title,
  background: game.world.background,
  joinTheme: game.world.joinTheme,
  nextSession: game.world.nextSession,
});
```

Tours:

```js
({
  inProgress: foundry.nue.Tour.tourInProgress,
  active: foundry.nue.Tour.activeTour?.id,
  tours: game.tours.contents.map(t => ({
    id: `${t.namespace}.${t.id}`,
    title: t.title,
    status: t.status,
    canStart: t.canStart,
  })),
});
```

Keybindings (client storage):

```js
({
  actions: game.keybindings.actions.size,
  pause: game.keybindings.bindings.get('core.pause'),
  custom: game.settings.get('core', 'keybindings'),
});
```

The `(N)` on **Support & Issues** (same sum the tab computes):

```js
Object.values(game.issues.validationFailures).reduce((n, f) => n + Object.keys(f).length, 0) +
  Object.values(game.issues.packageCompatibilityIssues).reduce(
    (n, { error }) => n + error.length,
    0
  ) +
  Object.keys(game.issues.usabilityIssues).length;
```

Scene-control context (handy when a window changed the canvas):

```js
({ control: ui.controls.control?.name, tool: ui.controls.tool?.name });
```

Stable selectors and accessibility-tree names (use `find` with the name; fall back to the
selector through `read_page` refs):

| Target                                | Accessible name to search                   | Selector                                                                                                 |
| ------------------------------------- | ------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Settings tab icon                     | "Settings"                                  | `#sidebar-tabs button[data-tab="settings"]`                                                              |
| Tab buttons                           | label text                                  | `button[data-action="openApp"][data-app="configure\|controls\|modules\|world\|players\|tours\|support"]` |
| Welcome Screen                        | "Welcome Screen"                            | button right after `section.dnd5e2.sidebar-info`                                                         |
| Game Settings window                  | "Game Settings"                             | `#settings-config`                                                                                       |
| Settings search                       | "Filter"                                    | `#settings-config-search-filter`                                                                         |
| Settings category                     | "Core" / "Dungeons & Dragons Fifth Edition" | `#settings-config button[data-tab="core"\|"system"]`                                                     |
| Sub-menu button                       | e.g. "User Interface"                       | `button[data-action="openSubmenu"][data-key="core.uiConfigMenu"]`                                        |
| A setting input                       | its label                                   | `#settings-config [name="core.chatBubbles"]`                                                             |
| Reset Defaults (any category browser) | "Reset Defaults"                            | `button.reset-defaults`                                                                                  |
| Save Changes                          | "Save Changes"                              | `#settings-config button[type="submit"]`                                                                 |
| Keybinding row                        | action name                                 | `#controls-config [data-action-id="core.pause"]`                                                         |
| Binding buttons                       | "Edit Binding" etc.                         | `[data-action="editBinding\|addBinding\|deleteBinding\|saveBinding\|cancelEdit"]`                        |
| Module filter                         | "Filter Modules"                            | `#module-management input[type=search]`                                                                  |
| Module checkbox                       | module title                                | `#module-management input[name="foundry-mcp-bridge"]`                                                    |
| Module filters                        | "Active Modules (N)" (text)                 | `#module-management a.filter[data-filter="active"]`                                                      |
| Tour row                              | tour title                                  | `#tours-management [data-tour="core.uiOverview"]`                                                        |
| Reload dialog                         | "Reload Application?"                       | `#reload-world-confirm`                                                                                  |

- Window close buttons are icon buttons in the window header (aria-label **Close**).
- Escape (**Toggle Menu / Dismiss All Windows**) closes every open framed window at once; with
  nothing open it opens the main menu. It also exits a running tour. Prefer each window's own
  close button when only one should close.

## Safety in the test world

- Never untick **Foundry AI Tool** (`foundry-mcp-bridge`) in **Module Management**, and never save
  after **Deactivate All Modules**: it cuts the bridge link.
- Answering **Yes** to a world reload also reloads the bridge-module tab. Prefer **No** unless the
  test needs the reload. **Return to Setup** drops the bridge link too.
- Do not delete or change the roles of `Claude` or `Gamemaster` in **User Management**.
- These save at once or with no confirm: **User Permissions** > **Reset Defaults**, **Default
  Document Sheets** > **Reset Defaults**, **Additional Fonts** > **Add font** / **Remove font**,
  **Create Additional User**. **Controls Configuration** > **Reset Defaults** also wipes custom
  bindings in this browser. Tour progress is undone with the per-tour reset button.
- The **Documentation**, **Community Wiki** and dnd5e links open external tabs; read the `href`
  instead of clicking.
