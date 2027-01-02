# Sidebar Tabs

Scope: every tab of the right-hand sidebar in Foundry 14.371 with dnd5e 6.1.2, in on-screen
order. Labels in **bold** are the exact English strings from the core or dnd5e `lang/en.json`.
The chat log and the combat tracker have their own pages.

## How to reach it

- The sidebar lives on the right edge of the `/game` view (`<aside id="sidebar">`). Its tab
  strip is a vertical column of icon buttons (`#sidebar-tabs`), one per tab, plus a caret button
  at the bottom.
- **The sidebar starts collapsed** after every page load: only the icon column shows. Clicking
  any tab icon selects that tab and expands the panel.
- The caret button at the bottom of the strip toggles the panel. Its label reads **Expand** while
  collapsed and **Collapse** while expanded.
- Clicking the tab that is already active does not collapse the panel.
- **Right-click** (aux click) on a tab icon pops the tab out into its own window, titled
  e.g. **Actor Directory** (`SIDEBAR.DirectoryTitle` = "{type} Directory"). Close it with the
  window's close button.
- Every directory has a matching `ui.*` application: `ui.chat`, `ui.combat`, `ui.scenes`,
  `ui.placeables`, `ui.actors`, `ui.items`, `ui.journal`, `ui.tables`, `ui.cards`, `ui.macros`,
  `ui.playlists`, `ui.compendium`, `ui.settings`. `ui.<tab>.activate()` selects and expands it.

## Tab strip (order, labels, visibility)

Each tab button is `button[data-action="tab"][data-tab="<id>"]` with `role="tab"`,
`aria-pressed` set on the active one, and the tooltip text as `aria-label`.

| #   | `data-tab`   | Tooltip / aria-label  | Icon class        | Who sees it                                                                   |
| --- | ------------ | --------------------- | ----------------- | ----------------------------------------------------------------------------- |
| 1   | `chat`       | **Chat Messages**     | `fa-comments`     | everyone                                                                      |
| 2   | `combat`     | **Combat Encounters** | `fa-swords`       | everyone                                                                      |
| 3   | `scenes`     | **Scenes**            | `fa-map`          | GM only (`gmOnly: true`)                                                      |
| 4   | `placeables` | **Placeables**        | `fa-puzzle-piece` | hidden when core setting "Disable Game Canvas" (`noCanvas`) is on; new in v14 |
| 5   | `actors`     | **Actors**            | `fa-user`         | everyone                                                                      |
| 6   | `items`      | **Items**             | `fa-suitcase`     | everyone                                                                      |
| 7   | `journal`    | **Journal**           | `fa-book-open`    | everyone                                                                      |
| 8   | `tables`     | **Rollable Tables**   | `fa-table-list`   | everyone                                                                      |
| 9   | `cards`      | **Card Stacks**       | `fa-cards`        | everyone                                                                      |
| 10  | `macros`     | **Macros**            | `fa-code`         | everyone                                                                      |
| 11  | `playlists`  | **Playlists**         | `fa-music`        | everyone                                                                      |
| 12  | `compendium` | **Compendium Packs**  | `fa-book-atlas`   | everyone                                                                      |
| 13  | `settings`   | **Settings**          | `fa-gears`        | everyone                                                                      |

- Tooltips come from each Document's plural label, except Journal (**Journal**), Compendium
  (**Compendium Packs**), Placeables and Settings, which have fixed strings.
- A tab whose app refuses to render has its `<li>` set `hidden` (for example Scenes for a
  player).
- A small notification pip next to the Chat icon lights up when a message arrives while the chat
  tab is not showing.

## Common directory layout (Scenes, Actors, Items, Journal, Rollable Tables, Card Stacks, Macros, Playlists)

All eight document tabs share one class (`DocumentDirectory`) and one header template.

### Header buttons

- **Create <Document>** - opens the create dialog for that tab. Exact labels: **Create Scene**,
  **Create Actor**, **Create Item**, **Create Entry** (Journal), **Create Table** (Rollable
  Tables), **Create Card Stack**, **Create Macro**, **Create Playlist**. Path: tab > header, first
  button (`button.create-entry`). Shown only if the user may create that document type (GM
  always; players depend on permissions). Creates world data if confirmed; closing the dialog
  creates nothing.
- **Create Folder** - opens a folder form (fields **Folder Name**, **Folder Color**, **Sorting
  Mode** with radios **Alphabetical** / **Manual**; submit button **Create Folder**). GM only.
  Closing the window without submitting creates nothing. Max nesting depth 4
  (`CONST.FOLDER_MAX_DEPTH`).
- Core create dialog (Scenes, Journal, Tables, Cards, Macros, Playlists): fields **Name**,
  **Type** (only if the document has subtypes), **Folder** (only if folders exist); the confirm
  button repeats the title, e.g. **Create Scene**. On confirm the document is created at once and
  its sheet opens. An empty name gets a default like "New Scene".
- dnd5e create dialog (Actors and Items): a name field at the top, a folder select, and a grid of
  type cards with radio inputs; confirm button **Create Actor** / **Create Item**. dnd5e Actor
  types: **Player Character**, **Non-Player Character**, **Vehicle**, **Group**, **Encounter**.
- Card Stacks create dialog adds **Preset Config** (a select with **Poker Deck (Dark)** and
  **Poker Deck (Light)**); types **Deck**, **Hand**, **Pile**.

### Search and filter row (`<search>` element)

- Search-mode toggle (left of the input) - aria-label shows the current mode: **Search by Name
  only** (magnifier icon) or **Full Text Search** (file-magnifier icon). Click to switch.
  Stored per browser in client setting `core.collectionSearchModes`; default is name-only.
  Reversible.
- Search input - `input[type=search][name=search]`, placeholder **Search <Types>**, e.g.
  **Search Actors**, **Search Journal Entries**, **Search Rollable Tables**, **Search Card
  Stacks**. Filters as you type; matching folders auto-expand; clearing the text restores the
  list. No data change.
- Sort toggle - aria-label **Sort Alphabetically** or **Sort Manually** (shows the current
  mode). Click to switch. Stored per browser in `core.collectionSortingModes`; default is
  alphabetical (`"a"`). Reversible.
- **Collapse All Folders** - folder-tree icon at the right end; closes every open folder. UI
  state only.
- Footer (GM only, only when invalid documents exist): a warning button such as **1 unavailable
  Actor document**; it opens **Support & Issues** on the Documents tab.

### Entries

- Each entry is `li.directory-item.entry[data-entry-id="<id>"]` with an optional thumbnail and a
  name link (`a.entry-name`, action `activateEntry`).
- Left-click the name - opens the document's sheet (Scene: the scene config sheet). Exceptions:
  Playlists toggle open/closed instead; dnd5e Items open in play or edit mode depending on the
  sheet's last mode.
- Folder rows are `li.directory-item.folder[data-folder-id][data-uuid]`; click the
  `header.folder-header` to expand or collapse. Expanded state is kept per browser in
  `game.folders._expanded`.
- Hovering a folder header shows two small buttons: create a subfolder (aria-label **Create
  Folder**, GM, only below max depth) and create an entry inside it (aria-label **Create
  <Document>**).

### Entry context menu (right-click an entry)

Base order from `DocumentDirectory#_getEntryContextOptions`; hidden items are skipped. The menu
renders as `#context-menu` containing `li.context-item` rows; system items from dnd5e appear in
a separate group (`li.context-group`) at the end.

- **Edit** - opens the sheet. Anyone who can view it. No data change.
- **Configure Ownership** - opens the ownership form (per-user levels None / Limited / Observer
  / Owner plus a default). GM only. Saving changes world data; closing does not.
- (tab-specific extras are inserted here, see each tab)
- **Export Data** - downloads the document as a JSON file. Owner only. Triggers a browser
  download (no data change).
- **Import Data** - opens **Import Data: <name>** with a file picker; importing overwrites the
  document and cannot be undone. Owner only.
- **Clear Folder** - moves the entry to the directory root. GM only, only when the entry is in a
  folder. Reversible by dragging back.
- **Delete** - opens a confirm dialog titled **Delete <Type>: <name>** with **Yes** / **No**;
  **No** is the default button. Yes permanently deletes. Needs delete permission.
- **Duplicate** - immediately creates a copy named "<name> (Copy)". Owner who can also create
  that type. Creates world data.

### Folder context menu (right-click a folder header)

- **Edit Folder** - opens the folder form (submit **Update Folder**). GM only.
- **Configure Ownership** - ownership for the folder's documents. GM only; not offered in the
  Scenes tab.
- **Create Rollable Table** - asks for confirmation, then builds a new table whose results are
  the folder's documents. Offered for compendium-capable types. Creates world data.
- **Export to Compendium** - opens **Export Content** (destination pack, **Keep Document IDs**,
  **Merge By Name**, **Keep Folder Structure**). Writes into an unlocked pack.
- **Remove Folder** - confirm dialog; deletes only the folder and moves its contents to the
  parent. GM only.
- **Delete All** - confirm dialog titled **Delete All: <name>**; deletes the folder, subfolders
  and every document inside. GM only. Not reversible.

### Drag and drop

- Drag an entry onto another entry or into a folder to move it; in manual sort mode the drop
  position also sets `sort`. Moving changes world data (`folder`, `sort`).
- Drag a folder onto another folder to nest it (blocked past depth 4 with **You may not nest
  Folders more than 4 levels deep.**)
- Dropping a document from a compendium into a matching tab imports a copy.
- Actors: dragging to the canvas creates a token (needs the Create Tokens permission). Items:
  drag onto an actor sheet to give the actor a copy. Macros: drag to the hotbar. Journal: drag to
  the canvas to place a map note.
- Automation gotcha: HTML5 drag events are hard to synthesise from a browser tool; prefer
  checking drop results in JS, or skip drag checks.

## Chat Log (`chat`)

The message log and input: see `chat-and-rolls.md` (Chat log, Chat input, Message visibility
modes, Message controls and context menu).

## Combat Tracker (`combat`)

Encounter list, turn order and round controls: see `combat-tracker.md`.

## Scenes (`scenes`) - GM only

- Purpose: list of all world scenes. Players never see this tab.
- Header: **Create Scene**, **Create Folder**, search (**Search Scenes**), sort, collapse.
- Entries show a wide thumbnail with the name over it. Click opens the scene config sheet.
- Entry context menu, in order (hidden items skipped):
  - **View** - loads the scene for you only. Hidden for the scene you are already viewing.
    Local only.
  - **Activate** - makes it the active scene and pulls every connected user to it. Hidden if
    already active. World data.
  - **Edit** - opens the scene config sheet.
  - **Scene Notes** - opens the linked journal page; only if the scene has one.
  - **Preload** - tells all clients to preload the scene's assets. No data change.
  - **Toggle Navigation** - adds or removes the scene from the top navigation bar. Hidden for
    the active scene. World data; reversible by toggling again.
  - **Generate Thumbnail Image** - renders and uploads a new thumbnail file and saves it on the
    scene; success toast **Generated thumbnail image for Scene {name}.** Needs a background
    image and the canvas enabled. Writes a file and world data.
  - **Export Data**, **Import Data**, **Clear Folder**, **Delete**, **Duplicate** as in the
    common menu. There is no **Configure Ownership** for scenes.
- Folder menu: as common, minus **Configure Ownership**.

## Placeables (`placeables`) - new in v14

- Purpose: lists the placeable objects on the viewed scene by type. Sub-tab row (icons) in this
  order: Tokens, Tiles, Drawings, Walls, Lights, Sounds, Regions, Notes (order values 100-800 in
  `CONFIG.<Doc>.sidebar`). Sub-tabs are disabled when no scene is viewed.
- Switching a sub-tab also switches the left scene-control layer (`ui.controls.activate`).
  Changes the active tool; no data change.
- Each sub-tab has a filter input (placeholder **Filter {name}**), filter buttons (e.g. **Viewed
  Only**, an **Advanced Filter** button: "Advanced Filters. Right-click to clear.") and a **+**
  create button when allowed.

## Actors (`actors`)

- Purpose: all world actors (PCs, NPCs, vehicles, groups, encounters). Players see actors they
  have at least Limited ownership of.
- Header: **Create Actor** (dnd5e dialog, see above), **Create Folder**, **Search Actors**,
  sort, collapse.
- Entry context menu extras (inserted after **Configure Ownership**):
  - **View Character Artwork** - image popout of the portrait; only if it is not the default
    art.
  - **View Token Artwork** - image popout of the prototype token image; only if non-default and
    not random.
  - dnd5e group: **Restore Transformation** (polymorphed actors), **Set as Primary Party** (GM,
    group actors that are not the primary party), **Remove as Primary Party** (GM, the current
    primary party). Primary party changes the world setting `dnd5e.primaryParty`.
- dnd5e marks the primary party entry with the CSS class `primary-party`.
- Drag to canvas creates a token (world data).

## Items (`items`)

- Purpose: world items not owned by an actor.
- Header: **Create Item** (dnd5e dialog; types include weapon, equipment, consumable, tool,
  loot, species/race, background, class, subclass, spell, feat, container, facility),
  **Create Folder**, **Search Items**, sort, collapse.
- Entry context menu extras: **View Item Artwork** (non-default image only); dnd5e group:
  **Create Scroll** (spells only, needs item-create permission; creates a new scroll item).
- dnd5e replaces the directory class (`ItemDirectory5e`): drops from other directories can move
  rather than copy an item, and a dropped container brings its contents.

## Journal (`journal`)

- Purpose: journal entries (multi-page documents). Tab tooltip **Journal**.
- Header: **Create Entry**, **Create Folder**, **Search Journal Entries**, sort, collapse.
- Entry context menu extra: **Jump To Pin** - pans the canvas to this entry's map note; only
  when the entry has a note on the viewed scene. No data change.
- **Show Players** is not in the v14 directory menu. It is a header control on the open journal
  sheet (`JOURNAL.ActionShow` = **Show Players**) and in image popouts.

## Rollable Tables (`tables`)

- Purpose: random tables.
- Header: **Create Table**, **Create Folder**, **Search Rollable Tables**, sort, collapse.
- Entry context menu: **Draw Result** comes first (d20 icon), then the common items. Draw Result
  rolls and posts the result to chat; if the table draws without replacement it also marks the
  result drawn. World data.
- Folder menu **Create Rollable Table** (any tab) builds a table from a folder.

## Card Stacks (`cards`)

- Purpose: decks, hands and piles.
- Header: **Create Card Stack** (types **Deck**, **Hand**, **Pile**; **Preset Config** select),
  **Create Folder**, **Search Card Stacks**, sort, collapse.
- Entry context menu: the common items, but **Duplicate** shows only for a GM and only when the
  stack can be cloned (hands and piles must be reset first).

## Macros (`macros`)

- Purpose: the macro directory.
- Header: **Create Macro**, **Create Folder**, **Search Macros**, sort, collapse.
- Entry click opens the macro config sheet (run the macro from there or from the hotbar).
  Context menu: common items only.

## Playlists (`playlists`)

- Purpose: music and ambience. Layout from top: header, **User Volume Controls** (collapsible;
  sliders **Music**, **Environment**, **Interface**, per browser), playlist list, and a
  currently-playing block pinned top or bottom (**Pin to top** / **Pin to bottom**, client
  setting `core.playlist.playingLocation`).
- Header: **Create Playlist**, **Create Folder**, **Search Playlists**, sort, collapse.
- Clicking a playlist header expands or collapses its sound list (it does not open a sheet).
  Use **Edit** in the context menu for the sheet.
- Playlist row buttons (owner): **Add Sound** (not while playing), mode cycle button showing
  **Soundboard Only** / **Sequential Playback** / **Shuffle Tracks** / **Simultaneous
  Playback**, then **Play Playlist**, or while playing **Previous Sound**, **Next Sound**, **Stop
  Playlist**. Play/stop is world data and audible to all users.
- Playlist context menu (right-click the playlist header): **Edit**, **Configure Ownership**,
  **Preload Sounds**, **Bulk Import Sounds**, **Export Data**, **Import Data**, **Clear
  Folder**, **Delete**, **Duplicate**.
- Sound context menu (right-click a sound row): **Edit Sound**, **Preload Sound**, **Delete
  Sound**.

## Compendium Packs (`compendium`)

- Purpose: all packs from the world, the system and modules, in folders. For this world dnd5e
  ships two pack folders, **D&D Modern Content** and **D&D Legacy Content**.
- Header (GM): **Create Compendium**, **Create Folder**. dnd5e appends **Open Compendium
  Browser** to the same row (for all users); it opens the dnd5e browser window.
- Search row: a type filter button (aria-label **Filter Documents by Type**) instead of the
  search-mode toggle, the input (**Search Compendium Packs**), sort toggle, **Collapse All
  Folders**.
  - Filter menu: one row per pack type (Active Effect, Actor, Adventure, Card Stack, Item,
    Journal Entry, Macro, Playlist, Rollable Table, Scene) plus **Clear Filters**; the icon
    changes while filters are active.
  - Search needs at least 3 characters. It filters pack names and folder names and also appends
    up to 25 matching documents from inside packs; clicking a match's name opens its sheet, and
    its pack link opens the pack.
- Pack rows: `li.directory-item.compendium[data-pack="<package>.<name>"]` with banner, title,
  status icons (eye = **Non-default ownership**, lock = **Locked**) and the source package in the
  footer. Click opens the pack window (its own directory; create buttons only when unlocked and
  owned).
- **Create Compendium** dialog: **Compendium Name**, **Document Type**, **Folder** (if pack
  folders exist); confirm **Create Compendium**. Creates a world pack on disk.
- Pack context menu (GM only; players get no menu):
  - **Configure Ownership** - per-role levels for Assistant, Trusted and Player (**Inherit from
    below**, None, Limited, Observer, Owner). Saves the world's compendium configuration.
  - **Lock** / **Unlock** - one of the two shows. Lock applies at once. Unlock of a world pack
    (or a local module pack without a manifest) applies at once; for a system or module pack a
    warning dialog **Toggle Edit Lock: <pack>** offers **Duplicate**, **Unlock**, **Cancel**.
    Stored in world settings; reversible.
  - **Import All Content** - dialog to import every document into a folder; not offered for
    Adventure packs. Creates many world documents.
  - **Clear Folder** - only if the pack is in a folder.
  - **Delete** - world packs only; confirm **Delete Compendium: <pack>**; deletes the pack
    permanently.
  - **Duplicate** - dialog **Duplicate Compendium: <pack>** with **New Compendium Title**
    (default "<pack> (Copy)"), buttons **Duplicate** / **Cancel**; creates a world pack.
- Folder menu for pack folders: only **Edit Folder** and **Remove Folder**.
- Pack visibility is handled by ownership.

## Settings (`settings`)

The tab is `ui.settings` (class `foundry.applications.sidebar.tabs.Settings`). Its window
buttons carry `data-action="openApp"` and the `data-app` value shown below; what each window
does is in `configuration-menus.md`. In demo mode the GM-only buttons are hidden. The lower
sections may need a scroll in a short window.

### Info block (`section.info`)

- **Foundry Virtual Tabletop** heading, then the version line **Version 14 Stable**.
- **Build Version** 371. GM only: an alert pip appears if a core update exists; clicking it shows
  a toast telling you to return to setup.
- **Active Modules** with the count of enabled modules.
- Core also renders a game-system row, but dnd5e removes it and inserts its own section below
  the info block: heading **Game System**, a D&D badge image with the version (6.1.2), and links
  **Notes**, **Issues**, **Wiki**, **Discord** (external, new tab). Then a **Welcome Screen**
  button (above the next divider) opens **Welcome to D&D 5e** (`#dnd5e-welcome-screen`; everyone,
  fields disabled for non-GMs).

### Settings and Configuration

- **Game Settings** (`configure`) - opens the **Game Settings** window (`#settings-config`,
  `game.settings.sheet`). Everyone; what you can change depends on permissions. Some settings
  need a reload prompt on save.
- **Controls Configuration** (`controls`) - opens **Controls Configuration** (`#controls-config`,
  keybindings). Everyone; per-user.
- **Module Management** (users with the modify-settings permission) or **Active Modules**
  (others) (`modules`) - opens **Module Management** (`#module-management`). Saving asks to
  reload the app.
- **World Configuration** (`world`) - full Gamemaster role only (not Assistant). Opens
  **Edit World: AI Tool Test** (`#world-config`). Saving changes the world manifest.
- **User Management** (`players`) - GM (incl. Assistant). Leaves the game and loads the
  `/players` page (full-page form; **Save and Return** saves). Browser Back or `/game` returns
  without saving.
- **Tour Management** (`tours`) - opens **Tour Management** (`#tours-management`; start/reset
  tours). Everyone.

### Help and Documentation

- **Support & Issues** (`support`) - opens **Support & Issues** (`#support-details`); the button
  shows an issue count in brackets when there are problems. Everyone.
- **Documentation** - link to https://foundryvtt.com/kb/ (new tab).
- **Community Wiki** - link to https://foundryvtt.wiki/ (new tab).

### Game Access

- **Invitation Links** - GM only. Opens **Game Invitation Links** with **Local Network** and
  **Internet** addresses (internet one masked; eye button reveals; clicking a field copies it
  and shows **Game invitation link copied to clipboard**; a refresh icon re-checks the port).
  No data change. Privacy: do not reveal or screenshot the internet address.
- **Log Out** - goes to `/join` immediately, no confirm. Rejoin as `Claude`.
- **Return to Setup** - full Gamemaster role only. Shuts the world down for everyone and returns
  the server to the setup screen. Confirms only if other users are connected. Relaunching the
  world needs the admin login or `scripts/test-env/start.ps1`.

## Driving it from automation

Read-only console snippets (browser pane `javascript_tool`). None of them change state.

Sidebar state and visible tabs:

```js
({
  expanded: ui.sidebar.expanded,
  active: ui.sidebar.tabGroups.primary,
  tabs: [...document.querySelectorAll('#sidebar-tabs [data-tab]')]
    .filter(b => !b.closest('li').hidden)
    .map(b => `${b.dataset.tab}: ${b.getAttribute('aria-label')}`),
  popouts: Object.keys(ui.sidebar.popouts),
  release: `${game.release.display} build ${game.release.build}`,
  system: `${game.system.id} ${game.system.version}`,
});
```

Header of one directory (swap `ui.actors` for `ui.items`, `ui.journal`, ...):

```js
(d => ({
  create: d.element.querySelector('.header-actions .create-entry')?.textContent.trim(),
  folder: d.element.querySelector('.header-actions .create-folder')?.textContent.trim(),
  placeholder: d.element.querySelector('search input')?.placeholder,
  searchModeLabel: d.element
    .querySelector('[data-action=toggleSearch]')
    ?.getAttribute('aria-label'),
  sortLabel: d.element.querySelector('[data-action=toggleSort]')?.getAttribute('aria-label'),
  searchMode: d.collection.searchMode,
  sortMode: d.collection.sortingMode,
  entries: d.collection.size,
  folders: game.folders.filter(f => f.type === d.documentName).length,
}))(ui.actors);
```

Open context menu labels (run while a menu is open):

```js
[...document.querySelectorAll('#context-menu .context-item')].map(li => li.textContent.trim());
```

Open windows (after clicking a button that should open one):

```js
[...foundry.applications.instances.values()].map(a => `${a.constructor.name}: ${a.title}`);
```

Other checks:

- Settings window open: `game.settings.sheet.rendered`.
- Chat mode: `game.settings.get('core', 'messageMode')` (`public|gm|blind|self|ic`).
- Compendium lock state: `game.packs.get('dnd5e.spells24').locked`; filters:
  `[...ui.compendium.activeFilters]`.
- Active vs viewed scene: `game.scenes.active?.name`, `canvas.scene?.name`.
- Placeables sub-tab vs control: `ui.placeables.tabGroups.sheet`, `ui.controls.control?.name`.
- Folder expansion memory: `Object.keys(game.folders._expanded)`.

Stable selectors and accessibility-tree names:

- Tab buttons: `#sidebar-tabs button[data-tab="<id>"]`; a11y name = tooltip (table above). Use
  the `data-tab` selector when a name is ambiguous (**Settings** also names a section; **Items**,
  **Actors** also appear in compendium rows).
- Collapse/expand: `#sidebar-tabs button[data-action="toggleState"]`, name **Expand** /
  **Collapse**.
- Tab bodies: `section#chat`, `#combat`, `#scenes`, `#placeables`, `#actors`, `#items`,
  `#journal`, `#tables`, `#cards`, `#macros`, `#playlists`, `#compendium`, `#settings`. Popouts
  use `#<id>-popout`.
- Directory header: `.header-actions .create-entry`, `.header-actions .create-folder`,
  `search input[name=search]`, `[data-action=toggleSearch]`, `[data-action=toggleSort]`,
  `[data-action=collapseFolders]`. Compendium filter: `button.filter[data-action=filter]`.
- Entries: `li.directory-item[data-entry-id]`; folders: `li.directory-item.folder >
header.folder-header`; packs: `li.directory-item[data-pack]`; chat messages:
  `li.message[data-message-id]`.
- Settings buttons: `#settings button[data-app="configure|controls|modules|world|players|tours|support|invitations|logout|setup"]`.
- Context menus open on right-click (`contextmenu`) only; tab popouts open on right-click of the
  tab icon (`auxclick`). A browser-tool `right_click` should produce both.

Gotchas:

- The sidebar is collapsed after every page load; select a tab (or call
  `ui.<tab>.activate()`) before looking for elements inside it. Hidden tab bodies still exist in
  the DOM but are not visible, so screenshots miss them.
- Header and inline folder buttons are small icon buttons; find them by `aria-label` or
  `data-action`, not by coordinates.
- Delete and flush dialogs default to **No**; pressing Enter cancels.
- Duplicate, Draw Result, Activate and the playlist play buttons act immediately with no
  confirm.
- The chat input is a ProseMirror element; `form_input` may not work on it.
- `User Management`, `Log Out` and `Return to Setup` navigate away from `/game`.

## Safety in the test world

- Safe (no world data): tabs, search, search-mode and sort toggles (per-browser client
  settings), collapsing folders, opening dialogs and closing them unsaved, message-mode buttons,
  **View**, **Preload**, **Jump To Pin**, opening Settings-tab windows without saving.
- Changes world data, undo possible: **Clear Folder**, drag-moves, **Toggle Navigation**,
  **Activate** (re-activate the old scene), **Lock**/**Unlock**, ownership edits, **Set as
  Primary Party**, **Reveal To Everyone** / **Make Private**, sending a chat message.
- Creates data: every **Create ...** confirm, **Duplicate** (entry or compendium), **Create
  Rollable Table**, **Create Scroll**, **Import All Content**, **Draw Result** (chat message),
  **Generate Thumbnail Image** (writes an image file).
- Destructive: **Delete**, **Delete All**, **Remove Folder**, **Clear Chat Log**, compendium
  **Delete**, **Import Data** (overwrites and cannot be undone).
- **Export Data** and **Export Chat Log** are file downloads: ask the user first.
- **Invitation Links**: keep the internet address hidden. **Return to Setup** only at the end of
  a session.
