# dnd5e System Settings and Menus

Scope: every dnd5e 6.1.2 entry in **Game Settings** under **Dungeons & Dragons Fifth Edition**
(6 sub-menu buttons + 23 settings = 29 for a GM), the six sub-menu windows, the
**Welcome to D&D 5e** window, the **Compendium Browser**, and the dnd5e additions to the
Settings sidebar tab. Setting keys are given as `dnd5e.<key>` so the console checks below
can find them.

Conventions used on this page:

- "GM" = Gamemaster, or any user whose role has **Modify Configuration Settings**
  (Assistant GM has it by default). "Player" = Player or Trusted Player.
- "world" scope = stored in the world database, applies to everyone. "client" scope =
  stored in this browser only (the browser pane keeps its own copy). "user" scope =
  stored per user in the world.
- "Reload" = after **Save Changes** a **Reload Application?** dialog appears (buttons
  **Yes** / **No**; **No** is the default). For world settings, **Yes** reloads every
  connected client.

## How to reach it

- **Settings** sidebar tab - the gear icon at the bottom of the right-hand icon column;
  the icon button has aria-label "Settings". Path: right sidebar > Settings. All users.
  Gotcha: if the sidebar is collapsed, clicking a tab icon also expands it; the collapse
  toggle is the caret button below the icons ("Expand"/"Collapse").
- **Game Settings** - button under the heading "Settings and Configuration" in the
  Settings tab. Opens the window titled **Game Settings** (id `settings-config`). All users;
  what each user sees depends on role (below).
- **Dungeons & Dragons Fifth Edition** - category in the left column of the Game Settings
  window, always second (after **Core**, before modules), followed by a count such as
  `[29]`. Path: Settings > Game Settings > Dungeons & Dragons Fifth Edition. The count is
  29 for a GM and 7 for a Player (the Calendar menu plus the six client settings).
- Search box at the top of the left column (aria-label "Filter", placeholder is a
  magnifier glyph, gets focus when the window opens). Typing hides non-matching rows in
  every category and updates each category count.
- **Save Changes** (footer, right pane) saves every changed field in every category, then
  closes the window. **Reset Defaults** (bottom of the left column) refills every field of
  every category with defaults but saves nothing until **Save Changes**. Closing with the
  window X discards unsaved edits.
- Row order in the dnd5e category: the six sub-menu buttons first (registration order),
  then the 23 settings (registration order), exactly as listed in the next two sections.

## Settings sidebar additions (dnd5e)

- **Game System** block - dnd5e replaces the core system line with its own block: a D&D
  badge image (tooltip "Dungeons & Dragons Fifth Edition"), the version `6.1.2`, and links
  **Notes**, **Issues**, **Wiki**, **Discord** (open external pages in a new tab). Path:
  Settings tab, below the Foundry build info. All users. Read-only.
- **Welcome Screen** - button directly under the Game System block; opens the
  **Welcome to D&D 5e** window (see its section). All users (players get a read-only
  form). Gotcha: closing that window as GM saves its form.

## Sub-menu buttons in the dnd5e category (6)

Each row shows a label on the left and a button on the right. The button text is the
bold label. All open a separate window with its own **Save Changes** button except
Configure Sources (instant save, see below).

- **Configure Sources** (row "Compendium Browser Sources", key
  `dnd5e.packSourceConfiguration`) - chooses which compendium packs feed the Compendium
  Browser. GM only (restricted). Reversible by re-ticking. Gotcha: every tick saves at
  once; there is no Save or Cancel.
- **Configure Bastions** (row "Bastions", key `dnd5e.bastionConfiguration`) - turns the
  2024 DMG bastion system on and sets turn options. GM only. Reversible.
- **Configure Calendar** (row "Calendar", key `dnd5e.calendarConfiguration`) - calendar
  HUD, calendar type, daily recovery, and per-user display preferences. Visible to
  **all users** (not restricted); players see only the preferences part. Reversible;
  changing the calendar type needs a reload.
- **Configure Combat** (row "Combat", key `dnd5e.combatConfiguration`) - initiative,
  critical damage, NPC automation, downed conditions, encounter placement. GM only.
  Reversible.
- **Configure Variant Rules** (row "Variant Rules", key
  `dnd5e.variantRulesConfiguration`) - rests, proficiency, leveling, encumbrance,
  currency weight, optional ability/attribute scores. GM only. Reversible; Honor and
  Sanity need a reload.
- **Configure Visibility** (row "Visibility", key `dnd5e.visibilityConfiguration`) -
  what players see of DCs, attack results, bloodied state and NPC item descriptions. GM
  only. Reversible.

## Top-level settings in the dnd5e category (23)

Listed in on-screen order. "Default" is the value on a fresh world.

### Rules

- **Rules Version** (`dnd5e.rulesVersion`, world, select) - switches system behavior
  between the 2024 and 2014 rule sets (spell lists, rules references, exhaustion,
  languages, some condition effects, terminology such as Species/Race). Options:
  **Modern Rules (2024)** (default), **Legacy Rules (2014)**. GM only. Reversible, but
  needs a world reload. Test world is on Modern. Gotcha: do not change it in the test
  world unless the test needs it; it changes rules for every actor.

### Automation and canvas (world, GM only)

- **Movement Automation** (`dnd5e.movementAutomation`, select) - how much token movement
  the system automates. Options: **Full** (default; difficult terrain plus token
  blocking), **Partial** (difficult terrain only), **None**. Reversible, no reload.
- **Disable Falling Automation** (`dnd5e.disableFalling`, checkbox, default off) - stops
  the system tracking the falling state of tokens. Reversible.
- **Sync Token Size** (`dnd5e.tokenSizeSync`, checkbox, default on) - token width,
  height and scale follow the actor's size category. Reversible; needs a reload.
- **Sync Senses to Token Vision** (`dnd5e.senseVisionSync`, checkbox, default on) - token
  vision range, vision mode and detection modes follow the actor's senses. Saving it
  redraws the canvas. Reversible.
- **Grid-Aligned Square Templates** (`dnd5e.gridAlignedSquareTemplates`, checkbox,
  default on) - square areas created by spells or items snap to the grid and cannot be
  rotated. Reversible.

### Character automation (world, GM only)

- **Disable level-up automation** (`dnd5e.disableAdvancements`, checkbox, default off) -
  no prompts for character-creation or level-up choices. Reversible.
- **Disable concentration tracking** (`dnd5e.disableConcentration`, checkbox, default
  off) - turns off automatic concentration tracking. Reversible.
- **Disable exhaustion automation** (`dnd5e.disableExhaustion`, checkbox, default off) -
  exhaustion levels stop applying their automatic penalties. Reversible; needs a reload.

### Chat display (client, every user, this browser only)

- **Summary Chat Cards** (`dnd5e.chatCardSummary`, checkbox, default on) - some results
  (for example saves) are appended as short summaries to the originating card instead of
  posting full cards. Reversible.
- **Collapse Item Cards in Chat** (`dnd5e.autoCollapseItemCards`, checkbox, default off) -
  item card descriptions start collapsed; re-renders the chat log. Reversible.
- **Collapse Trays in Chat** (`dnd5e.autoCollapseChatTrays`, select) - when damage, hit
  and effect trays collapse. Options in order: **Never Collapse** (value `manual`),
  **Collapse After Use** (value `never`), **Collapse Older Trays** (value `older`,
  default), **Collapse All** (value `always`). Gotcha: values and labels do not match
  (`never` means "Collapse After Use"). Reversible.
- **Chat Log Theme** (`dnd5e.chatLogTheme`, select) - theme for the chat log only.
  Options: **Default** (follows the app theme; default), **Dark**, **Light**. Reversible.

### Player permissions (world, GM only)

- **Allow Player Damage Application** (`dnd5e.allowPlayerDamageTray`, checkbox, default
  off) - players may apply damage from chat to tokens they own. Reversible.
- **Allow Player Effect Application** (`dnd5e.allowPlayerEffectsTray`, checkbox, default
  off) - players may use the effect tray when their actor is a target. Reversible.
- **Allow Individual Rests** (`dnd5e.allowRests`, checkbox, default on) - players may
  rest from their own sheets; when off they rest only when the GM requests it for the
  party. Reversible.
- **Allow Transformation** (`dnd5e.allowPolymorphing`, checkbox, default off) - players
  may transform (polymorph) their own actors; they also need the core Create Actors and
  Create Tokens permissions. Reversible.
- **Allow Summoning** (`dnd5e.allowSummoning`, checkbox, default off) - players may use
  summoning abilities; they also need the core Create Tokens permission. Reversible.

### Units (world, GM only)

- **Use Metric Length Units** (`dnd5e.metricLengthUnits`, default off) - meters instead of
  feet as the default for movement and senses. Reversible.
- **Use Metric Volume Units** (`dnd5e.metricVolumeUnits`, default off) - liters instead of
  cubic feet for container capacity. Reversible.
- **Use Metric Weight Units** (`dnd5e.metricWeightUnits`, default off) - kg instead of lb,
  including encumbrance math. Reversible.

### UI hints and NPC sheet (client, every user, this browser only)

- **Enable Control Hints** (`dnd5e.controlHints`, checkbox, default on) - shows mouse and
  keyboard hints in dnd5e windows. Reversible.
- **Default Skills** (`dnd5e.defaultSkills`, multi-choice of skills, default none) -
  skills always listed on NPC sheets regardless of proficiency. A `<multi-select>` control.
  Gotcha: client scope, so it applies only to the browser where it was set. Reversible.

## Sub-menu windows

All dnd5e sub-menu windows (except Configure Sources) are small forms with fieldsets and a
footer button **Save Changes**; saving closes the window and, if needed, shows the reload
dialog. Checkboxes in these windows are `<dnd5e-checkbox>` custom elements (role
checkbox), not native inputs. Field names have no `dnd5e.` prefix (e.g. `restVariant`).

### Configure Variant Rules (GM only)

Window title **Configure Variant Rules**. Settings are world scope and hidden from the main
list (`config: false`).

- **General** fieldset:
  - **Allow Feats** (`allowFeats`, default on) - feat instead of ability score
    improvement at class levels. Shown only when Rules Version is Legacy.
  - **Rest Variant** (`restVariant`) - **Player's Handbook (LR: 8 hours, SR: 1 hour)**
    (default), **Gritty Realism (LR: 7 days, SR: 8 hours)**, **Epic Heroism (LR: 1 hour,
    SR: 1 min)**.
  - **Proficiency Variant** (`proficiencyModifier`) - **PHB: Bonus (+2, +3, +4, +5, +6)**
    (default) or **DMG: Dice (1d4, 1d6, 1d8, 1d10, 1d12)**.
  - **Leveling Mode** (`levelingMode`) - **Level Advancement without XP**, **Experience
    Points**, **Experience Points with Epic Boons** (default).
- **Encumbrance** fieldset:
  - **Encumbrance Tracking** (`encumbrance`) - **None** (default), **Normal (max carrying
    capacity)**, **Variant (encumbered & heavily encumbered)**; applies status effects
    to overloaded characters.
  - **Track Currency Weight** (`currencyWeight`, default on) - carried coins count toward
    encumbrance.
- **Abilities** fieldset: **Honor Ability Score** (`honorScore`) and **Sanity Ability
  Score** (`sanityScore`), both default off, both need a world reload.
- **Attribute Scores** fieldset: **Loyalty Score** (`loyaltyScore`), **Piety Score**
  (`pietyScore`) and **Renown Scores** (`renownScore`), all default off, no reload. **Renown
  Scores** turns on the faction actor type, renown items and a Renown tab.

### Configure Combat (GM only)

Window title **Configure Combat**. All world scope.

- **Initiative** fieldset: **Dexterity Tiebreaker** (default off; adds the Dexterity score /
  100 to break ties, which makes initiative fractional), **Initiative Score** (**Always Roll
  for Initiative** default, **Use Score for GM NPCs**, **Use Score for Everyone**; score =
  10 + bonus, no dice), **Roll Once per
  Creature** (default on; identical creatures share one roll), **Group Combatants**
  (default on; tracker groups combatants with the same initiative).
- **Critical Damage** fieldset: **Multiply Modifiers** (default off), **Maximize Dice**
  (default off).
- **NPCs** fieldset: **Recharge Abilities** (**Do not recharge automatically** default,
  **Recharge without creating chat card**, **Recharge and display chat card**; rolls at
  the start of the NPC's turn) and **Hit Points** (**Do not roll** default, **Roll
  without creating chat card**, **Roll and create chat card**; rolls NPC max HP when a
  token is created).
- **Conditions** fieldset: **Auto-Apply Downed** - **Never** (default), **For NPCs (dead
  only)**, **For NPCs (dead and unconscious)**, **Always**; marks creatures at 0 HP in
  combat as Dead or Unconscious.
- **Encounters** fieldset: **Placement Options** - **Do Nothing** (default), **Add to
  Combat**, **Add to Combat and Roll Initiative**; what happens when an encounter's
  members are placed on a scene.

### Configure Visibility (GM only)

Window title **Configure Visibility**, one fieldset **Configuration**. World scope.

- **Challenge Visibility** (`challengeVisibility`) - which roll DCs players see and
  whether success/failure is highlighted: **Show all**, **Show only from other players**
  (default), **Hide all**.
- **Attack Result Visibility** (`attackRollVisibility`) - **Show results & target ACs**,
  **Show only results**, **Hide all** (default).
- **Bloodied Status** (`bloodied`) - **Display for Friendly, Neutral, & Hostile Tokens**,
  **Only Display for Friendly Tokens** (default), **Never Display**.
- **Conceal NPC Descriptions** (`concealItemDescriptions`, default off) - hides NPC item
  descriptions from players in chat unless the item has a chat description.

### Configure Bastions (GM only)

Window title **Configure Bastions**, one fieldset **Configuration**. World scope, stored
as one object `dnd5e.bastionConfiguration`.

- **Enable Bastion Functionality** (`bastionConfiguration.enabled`, default off) - player
  characters of level 5+ get a Bastion tab on their sheets.
- **Show Bastion Turn Button** (`bastionConfiguration.button`, default off) - adds a GM
  button next to the scene controls (id `bastion-turn`), labelled **Advance Bastion Turn**
  (or **Maintain Bastion** when the calendar is enabled). Only shows when bastions are
  enabled too. Gotcha: clicking it asks for confirmation and then changes every bastion.
- **Bastion Turn Duration (days)** (`bastionConfiguration.duration`, default 7).
- **Automatic Turn Reminder** (`bastionConfiguration.reminder`, default on) - chat
  reminder when enough in-game time has passed for a turn.

### Configure Calendar (all users; GM part is GM only)

Window title **Configure Calendar**.

- **Configuration** fieldset (GM only; absent for players):
  - **Enabled** (`calendarConfig.enabled`, default off) - shows the calendar HUD to all
    users.
  - **Calendar** (`calendar`) - **Gregorian Calendar** (default), **Calendar of
    Greyhawk**, **Calendar of Harptos (Forgotten Realms)**, **Calendar of Khorvaire
    (Eberron)**. Needs a world reload.
  - **Daily Recovery Mode** (`calendarConfig.dailyRecovery`) - **Default (tied to
    calendar enabled setting)**, **Calendar Recovery (via time passing)**, **Manual
    Recovery (via rest dialog)**; controls day/dawn/dusk item recovery.
- **Calendar Preferences** fieldset (user scope, each user their own): **Display Calendar
  HUD** (default on), **Date Format** and **Time Format** (choices grouped as Date
  Formatters: **Month & Day**, **Month, Day, & Year**, **Approximate Date**; Time
  Formatters: **Hours & Minutes**, **Hours, Minutes, & Seconds**, **Approximate Time**;
  defaults Month & Day / Hours & Minutes). Disabled for players, with a warning note,
  until the GM enables the calendar.
- Calendar HUD (id `calendar-hud`) - appears at the top centre of the game UI when
  Enabled and Display Calendar HUD are both on. GM buttons advance or reverse world time
  (default step 1 hour; other steps 7 days, 1 day, 8 hours, 10 min, 1 min) and **Set
  Date**. Gotcha: time changes are world data for everyone.

### Configure Sources (GM only)

Window title **Configure Sources** (id `compendium-browser-source-config`), resizable,
800x650.

- Left column: **Filter Packages** search box, then **World**, **System**, and one row per
  module that has Actor or Item packs; each row has a checkbox (may be indeterminate) and
  a pack count. Clicking a row name selects that package.
- Right side: **Items** and **Actors** cards listing that package's packs, each with a
  checkbox, plus an **all** checkbox when there is more than one pack. System packs show
  a tag **5.1** (2014 SRD) or **5.2** (2024 SRD).
- Gotcha: each tick immediately rewrites the world setting and refreshes open Compendium
  Browsers. No Save/Cancel. Undo by ticking back.
- On a world's first Welcome-screen save, dnd5e unticks the SRD packs of the other rules
  version (under Modern, the 5.1 packs). Expect that state in the test world.

## Welcome to D&D 5e window

- **Welcome to D&D 5e** - window (id `dnd5e-welcome-screen`, handshake icon, width 720).
  Opens by itself only for a GM on the world's first launch (setting `dnd5e.firstRun`)
  or after an adventure quick-start; otherwise via Settings > **Welcome Screen**. All
  users can open it; for players every field is disabled and nothing is saved.
- Tabs **Welcome** and **Official Content**.
- **Welcome** tab: banner image, intro with links (release changes, documentation wiki,
  Official Content hint, Discord/issues), then a **Settings** card with **Rules Version**,
  **Calendar** (shown when calendars exist; the blank choice means calendar off), **Enable Bastion Functionality** and
  **Use Metric System** (sets all three metric settings; shows indeterminate if they
  differ). An **Adventure Options** card appears only after an adventure import.
- **Official Content** tab: sections **Core Rulebooks**, **Expanded Rulebooks**,
  **Adventures**, **More Content**; each product shows **Not Installed** or an
  **Enabled** checkbox if the module is installed.
- There is no Save button. Gotcha: closing the window as GM submits the form. Changed
  Rules Version, Calendar or module ticks then trigger the reload dialog; ticking a
  module rewrites the world's module list. On the first run it also sets the Compendium
  Browser sources and clears `firstRun`. Close without touching anything to avoid writes.
  The window also fetches a product list from raw.githubusercontent.com.

## Compendium Browser (summary)

- **Open Compendium Browser** - button in the header of the **Compendium Packs** sidebar
  tab (book-atlas icon, aria-label "Compendium Packs"). All users. Also the keybinding
  **Open Compendium Browser** (default Shift+B; listed under Controls Configuration).
  Read-only browsing.
- **Compendium Browser** - window (class `compendium-browser`, 850x700, resizable,
  minimizable). Several can be open.
- Left vertical tabs (icon-only, names in tooltips/aria-labels): **Classes**,
  **Subclasses**, **Species** (reads Races under Legacy rules), **Feats**,
  **Backgrounds**, **Items** (initial tab), **Spells**, **Monsters**, **Vehicles**.
- **Advanced** - slide toggle in the header. On: tabs become **Actors** and **Items** with
  a type list for filtering. Off: the category tabs above. UI state only.
- Sidebar: search field (placeholder **Search results**) with a clear (x) button, a type
  list (advanced mode), and filters per tab (ranges, sets, yes/no filters).
- Results list: clicking an entry opens that document's sheet. Loads in batches of 50
  while scrolling.
- Gear icon in the window header (GM only, aria-label **Configure Sources**) - opens the
  Configure Sources window.
- Selection mode (opened by the system for choices such as picking a class): locked
  filters, no mode toggle, footer shows "Selected: ..." and a **Select** button.

## Hidden dnd5e settings (not in Game Settings; console only)

Useful for state checks; never edit them by hand.

- `systemMigrationVersion` (world) - last migrated system version.
- `firstRun` (world) - true until the first Welcome save; controls the auto Welcome
  window.
- `packSourceConfiguration` (world) - map of pack id to true/false for the browser.
- `bastionTurns` (world), `primaryParty` (world; the primary party actor),
  `strictValidation` (world), `calendarPreferences` (user),
  `transformationSettings` and `defaultDocumentSubtypes` (client).

## Driving it from automation

Read-only console checks (run in the browser pane's page context). None of these write.

```js
// Sidebar state (v14 has no ui.sidebar.activeTab; use tabGroups)
ui.sidebar.tabGroups.primary; // "settings" or "compendium" when those tabs are open
ui.sidebar.expanded; // false = collapsed
ui.settings.active; // true when the Settings tab is showing

// Game Settings window
game.settings.sheet.rendered; // window open?
game.settings.sheet.tabGroups.categories; // "system" = dnd5e category selected
document.querySelector('#settings-config button[data-tab="system"] [data-count]')?.textContent; // "[29]" for GM

// What the dnd5e category should list for the current user
const canCfg = game.user.can('SETTINGS_MODIFY');
const menus = [...game.settings.menus.values()]
  .filter(m => m.namespace === 'dnd5e' && (!m.restricted || canCfg))
  .map(m => m.key);
const rows = [...game.settings.settings.values()]
  .filter(s => s.namespace === 'dnd5e' && s.config && (s.scope !== 'world' || canCfg))
  .map(s => s.key);
({ menus, rows, total: menus.length + rows.length }); // GM: 6 + 23 = 29; Player: 1 + 6 = 7

// Snapshot of every dnd5e setting value (copy this before and after a test)
Object.fromEntries(
  [...game.settings.settings.values()]
    .filter(s => s.namespace === 'dnd5e')
    .map(s => {
      const v = game.settings.get('dnd5e', s.key);
      return [s.key, v?.toObject?.() ?? v];
    })
);

// Which dnd5e windows are open
[...foundry.applications.instances.values()]
  .filter(a => a.rendered)
  .map(a => ({ id: a.id, cls: a.constructor.name, title: a.title }));
// Class of a sub-menu window, e.g. Combat (not all are exported under dnd5e.applications)
game.settings.menus.get('dnd5e.combatConfiguration').type.name; // "CombatSettingsConfig"

// Rules version, calendar and bastion state
dnd5e.settings.rulesVersion; // "modern" | "legacy"
game.settings.get('dnd5e', 'calendarConfig').enabled;
dnd5e.settings.bastionConfiguration.toObject();
(!!document.getElementById('calendar-hud'), !!document.getElementById('bastion-turn'));
```

Programmatic opening (does not change data):
`game.settings.sheet.render({force: true})` then
`game.settings.sheet.changeTab("system", "categories")`;
`new dnd5e.applications.CompendiumBrowser().render({force: true})`. Do not open the
Welcome window from code unless you will close it without edits (closing saves).

Stable selectors and accessible names:

| Element                       | Selector                                                                                               | Accessible name / text                             |
| ----------------------------- | ------------------------------------------------------------------------------------------------------ | -------------------------------------------------- |
| Settings tab icon             | `#sidebar-tabs button[data-tab="settings"]`                                                            | "Settings"                                         |
| Compendium tab icon           | `#sidebar-tabs button[data-tab="compendium"]`                                                          | "Compendium Packs"                                 |
| Game Settings button          | `#settings button[data-app="configure"]`                                                               | "Game Settings"                                    |
| Welcome Screen button         | `#settings .sidebar-info + button`                                                                     | "Welcome Screen"                                   |
| Game Settings window          | `#settings-config`                                                                                     | title "Game Settings"                              |
| dnd5e category                | `#settings-config button[data-tab="system"]`                                                           | "Dungeons & Dragons Fifth Edition"                 |
| Filter box                    | `#settings-config input[type="search"]`                                                                | "Filter"                                           |
| Sub-menu button               | `#settings-config button[data-action="openSubmenu"][data-key="dnd5e.<menuKey>"]`                       | e.g. "Configure Combat"                            |
| Top-level field               | `#settings-config [name="dnd5e.<key>"]`                                                                | row label, e.g. "Rules Version"                    |
| Save / Reset                  | `#settings-config button[type="submit"]`, `button[data-action="resetDefaults"]`                        | "Save Changes", "Reset Defaults"                   |
| Reload dialog                 | `#reload-world-confirm`, buttons `[data-action="yes"]` / `[data-action="no"]`                          | "Reload Application?", "Yes", "No"                 |
| Sub-menu fields               | `[name="restVariant"]`, `[name="bastionConfiguration.enabled"]`, `[name="calendarConfig.enabled"]` ... | field labels as listed above                       |
| Welcome window                | `#dnd5e-welcome-screen`, tabs `[data-tab="main"]`, `[data-tab="modules"]`                              | "Welcome to D&D 5e", "Welcome", "Official Content" |
| Open browser button           | `#compendium button.open-compendium-browser`                                                           | "Open Compendium Browser"                          |
| Browser window                | `.compendium-browser`; tabs `nav[data-group="primary"] a[data-tab]`                                    | tab names via aria-label                           |
| Browser mode / search / gear  | `[data-action="toggleMode"]`, `input[name="name"]`, `[data-action="configureSources"]`                 | "Advanced", "Search results", "Configure Sources"  |
| Sources window                | `#compendium-browser-source-config`, `input[name="filter"]`                                            | "Configure Sources", "Filter Packages"             |
| Calendar HUD / bastion button | `#calendar-hud`, `#bastion-turn`                                                                       | "Advance Bastion Turn" / "Maintain Bastion"        |

Driving gotchas:

- Accessibility-tree search: search "Game Settings" (button) and "Dungeons & Dragons
  Fifth Edition" (category button, its name includes the count). Row labels in the right
  pane are `<label>` elements next to the inputs.
- dnd5e sub-menu checkboxes are `dnd5e-checkbox` custom elements; click them rather than
  setting a value, and read state with `el.checked`.
- Only one Game Settings window exists (singleton). Sub-menu windows open on top of it and
  have auto-generated ids; find them by title.
- The Game Settings search does not look inside sub-menus (e.g. "encumbrance" finds
  nothing in the main list).
- After any **Save Changes** that touched a reload setting, a modal **Reload Application?**
  dialog blocks the page until **Yes** or **No**.

## Safety in the test world

- Before changing anything, run the snapshot snippet above and keep the output; undo
  means setting each value back through the same window and saving.
- **Reset Defaults** + **Save Changes** resets every category, including Core and the
  "Foundry AI Tool" module switches such as "Allow Write Operations". If pressed by
  mistake, close the window with X instead of saving.
- Beyond the gotchas above, these have wide effects: **Rules Version** (reloads all clients
  and changes rules for all actors), ticking products on **Official Content** (rewrites the
  module list, forces reload), **Advance Bastion Turn** / **Maintain Bastion** (advances
  every bastion's orders), a calendar type change (changes every displayed date),
  Honor/Sanity scores (add ability scores to actors) and unticking **System** in Configure
  Sources (empties most of the Compendium Browser).
- Saving the Game Settings window with no edits can still create stored records for
  settings that were at their defaults; values do not change.
- Answer **No** in the reload dialog only if you will restore the setting right away;
  otherwise the saved value takes effect on the next reload anyway.
