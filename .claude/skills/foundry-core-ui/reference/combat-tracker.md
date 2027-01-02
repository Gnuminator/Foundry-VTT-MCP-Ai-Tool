# Combat Tracker

Scope: the **Combat Encounters** sidebar tab (the combat tracker) in Foundry 14.371 with dnd5e
6.1.2: encounters (create, switch, name, link, end), combatants (add, remove, hide, defeat),
initiative (single, all, NPCs, reset, manual edit), turn and round flow, the combatant and
encounter menus, the **Combat Tracker Settings** window, the Token HUD combat toggle, and the
dnd5e layer on top (initiative formula, roll dialog, group initiative, grouped rows).

Terms used below: _GM_ = Gamemaster or Assistant GM; _player_ = Player or Trusted Player.
_Viewed encounter_ = the Combat the tracker shows (`ui.combat.viewed`, also `game.combat`).
_Row_ = one combatant line. Labels are the English strings from core `public/lang/en.json`
and dnd5e `lang/en.json`; icons are Font Awesome class names from the templates.

## How to reach it

- **Combat Encounters** (sidebar tab button, crossed-swords icon `fa-swords`) - right-hand
  sidebar, icon column, second button (after Chat). Click shows the tracker. If the sidebar
  is collapsed, clicking any tab button also expands it. GM and players. UI only, nothing is
  saved. Selector `#sidebar-tabs button[data-tab="combat"]`, `role="tab"`,
  `aria-pressed="true"` when shown.
- **Pop-out** - right-click the same tab button. Opens a floating window titled **Combat
  Tracker** (element id `combat-popout`) that mirrors the sidebar tracker (same viewed
  encounter). Close with its window close button. UI only.
- **Collapse** / **Expand** (caret button at the bottom of the tab column) - hides or shows
  the sidebar content. When collapsed, the tracker rows are not on screen, so screenshots and
  clicks by coordinate fail; `read_page` may still list them.
- Console equivalents (UI only, no world write): `ui.combat.activate()` switches to the tab
  and expands the sidebar; `ui.combat.renderPopout()` opens the pop-out.
- Other entry points covered below: Token HUD **Enter Combat**; Settings tab > **Game
  Settings** > **Core** > **Combat Tracker**; Settings tab > **Game Settings** > dnd5e
  category > **Configure Combat**; the dnd5e actor sheet initiative roll.
- Needs a viewed scene for anything token-related (add via HUD, pan, ping, click-to-select).
  Encounters themselves can exist without a scene.

## Encounter bar (top of the tracker, GM only)

The bar is `nav.encounters` with aria-label "Combat Encounters Navigation". Players never see
it. It has three layouts, chosen by how many encounters apply to the current scene
(unlinked encounters plus those linked to the viewed scene):

- **No encounters**: one wide **Create Combat** button (plus icon and text). There is no gear
  button in this layout; open the settings through Game Settings instead (see below).
- **1 to 7 encounters**: a plus icon button (aria-label **Create Combat**), one numbered button
  per encounter (**1**, **2**, ...; the current one has class `active`; tooltip and accessible
  name are the encounter name when it has one, otherwise only the number), then a gear icon
  (aria-label **Combat Tracker Settings**).
- **8 or more encounters**: plus icon, caret **Activate Previous Combat**, a counter
  "current / total", caret **Activate Next Combat**, gear.

Controls:

- **Create Combat** - creates an empty Combat document and makes it the active encounter.
  A new encounter is not linked to any scene, so it shows on every scene. World write. Undo:
  **End Combat** (deletes it).
- Numbered encounter button / **Activate Previous Combat** / **Activate Next Combat** -
  makes that encounter active (world write on the `active` flag). Players' trackers follow
  the active encounter. Reversible by switching back.
- **Combat Tracker Settings** (gear) - opens the settings window, see
  [Combat Tracker Settings window](#combat-tracker-settings-window).
- There is no **Delete Encounter** button in v14. Deleting an encounter is done with **End
  Combat**.

## Encounter header (status row)

- **Roll All** (icon `fa-users`, GM only) - rolls initiative for every combatant you own that
  has no initiative yet. Disabled when the encounter has no combatants. No dialog in dnd5e.
  Posts one chat message per roll (rolls for hidden combatants go to GM-only chat). World
  write (combatant initiative + chat messages). Undo: **Reset Initiative** or **Clear
  Initiative**; the chat messages stay.
- **Roll NPCs** (icon `fa-users-cog`, GM only) - same, limited to combatants with no player
  owner (or no actor).
- Status text (`strong.encounter-title`) - **Round N** when started, **Not Started** before
  **Start Combat**, **No Combat** when there is no encounter. Shown to everyone.
- Encounter name (`h2.encounter-name`) - shown above the status row only when the encounter
  has a name.
- Encounter menu button (vertical ellipsis `fa-ellipsis-vertical`, right end of the status
  row) - a LEFT click opens the encounter menu (not a right click). Disabled for players and
  when there is no encounter. It has no aria-label and no tooltip, so an accessibility-tree
  search by name will not find it; use the selector `button.encounter-context-menu`.

## Encounter menu (ellipsis button, GM only)

Entries in this order; each appears only when its condition holds. Menu items render as
`#context-menu li.context-item` (list items, not buttons); find them by text.

- **Edit Name** - dialog **Edit Combat Encounter Name** with one field **Combat Name** and a
  **Confirm** button. An empty value removes the name. World write, reversible.
- **Reset Initiative** - clears every combatant's initiative (the d20 buttons come back) and
  keeps the current turn on the same combatant. Shown when the encounter has combatants. No
  confirm. World write; undo only by rolling again (new values).
- **Clear Movement Histories** - erases the recorded movement paths of all combatants'
  tokens. Shown when there are combatants. No confirm, not reversible.
- **Link to Viewed Scene** (shown when unlinked) / **Unlink from Scene** (shown when linked) -
  ties the encounter to the scene you are viewing (it then only lists on that scene) or makes
  it global again. Linking fails with the error "You cannot link the Combat Encounter to a
  Scene that doesn't contain all its Combatants." when a combatant sits on another scene.
  Reversible. This replaces the old link toggle icon.
- **End Combat** - same as the footer button: confirm dialog, then deletes the encounter.

## Combatant rows

Each row (`li.combatant[data-combatant-id]`) shows the token image, the name, a line of small
buttons, an optional resource value and the initiative column. Row classes: `active` = the
current turn; `hide` = hidden combatant (the GM sees it dimmed, players do not see it unless
they own it); `defeated` = defeated (dimmed).

Row buttons:

- **Hide** / **Show** (eye-slash `fa-eye-slash`, GM only; label depends on state, class
  `active` when hidden) - toggles the combatant's hidden flag (not the token's). Initiative
  rolls for hidden combatants go to GM-only chat. World write, reversible.
- **Mark Defeated** / **Unmark Defeated** (skull `fa-skull`, GM only) - sets the combatant's
  defeated flag and also toggles the **Dead** status as a large overlay on the actor (an
  Active Effect; for a linked actor this changes the world actor). With **Skip Defeated** on,
  turns skip the combatant. Reversible with the same button.
- **Ping Token** (`fa-bullseye-arrow`) - pings the token's spot on the canvas for all users.
  Shown only when the combatant is on the scene you view and your role may ping. No world
  write. Shows the warning "This Combatant is not visible to you." if you cannot see the
  token.
- **Pan to Combatant** (`fa-arrows-to-eye`) - players only (the GM does not get this button;
  the GM clicks the row instead). Pans the camera to the token. Same visibility warning.
- Effect icons - small icons for temporary effects (and effects set to always show); the
  tooltip lists them.

Initiative column:

- **Roll Initiative** (d20 image button) - shown when the combatant has no initiative and you
  own it. In dnd5e it opens the actor's **Initiative Roll** dialog with **Advantage**,
  **Normal** and **Disadvantage** buttons; from the tracker the dnd5e skip-dialog keys
  (Shift/Alt/Ctrl) do not apply because the click event is not passed on. No dialog when the
  dnd5e **Initiative Score** setting gives this actor a fixed score. The dnd5e path rolls for
  every combatant of that actor still lacking initiative and may add the actor's other tokens
  on the scene to the encounter.
- Initiative field (text input, aria-label **Initiative Value**) - GM: click, type, then
  Enter or click away. A plain number sets the value; `+N` / `-N` adjusts it; `=N` sets it;
  an empty value clears it. Players see it read-only. When any combatant has a fractional
  initiative (for example with **Dexterity Tiebreaker** on), all values render as plain text
  and cannot be edited inline; use **Update Combatant** instead.
- Resource value (`.token-resource`) - shown when **Tracked Resource** is set and you have at
  least Observer permission on the combatant.

Mouse behaviour on a row:

- Hover - highlights the token on the canvas (and shows its movement history if you control
  it).
- Single click (not on a button or the field) - selects (controls) the token, releasing
  others, and pans to it. Only when the token is on the viewed scene and you may control it.
- Double click - opens the actor sheet (needs Observer permission).
- Right click - opens the combatant menu (next section).

## Combatant menu (right-click a row, GM only)

All entries are GM-only; a player's right click shows no usable entries.

- **Update Combatant** - opens the combatant window (next section).
- **Clear Initiative** - shown only when the combatant has initiative; empties it and the d20
  button returns. World write.
- **Re-roll Initiative** - rolls again at once. In dnd5e this entry skips the **Initiative
  Roll** dialog (it calls the combat's roll directly). New chat message.
- **Clear Movement History** - shown only when the token has recorded movement; erases it and
  shows the notice "Cleared movement history for Token "<name>".". Not reversible.
- **Remove Combatant** - deletes the combatant, no confirm. Core then clears that token's
  movement history, and dnd5e removes the actor's expired and combat-bound effects. Undo: add
  the token again (initiative is lost).
- Hide and defeated are row buttons in v14, not menu entries.

## Update Combatant window

- Title **Update Combatant: <name>**. Fields: **Represented Actor** (read-only), **Represented
  Token** (read-only; the template fills it with the actor name), **Displayed Name**,
  **Thumbnail Image** (file picker), **Initiative Value**, and **Combatant Status** with the
  checkboxes **Hidden** and **Defeated**. Button **Update Combatant** saves and closes; the
  window close button discards. World write, reversible by editing again.
- Gotcha: the **Defeated** checkbox only sets the combatant flag; the skull row button also
  applies the **Dead** status to the actor.

## Turn controls (footer)

GM, encounter not started:

- **Start Combat** (wide swords button at the bottom of the **Combat Encounters** tab, the only
  footer button before the fight starts; once it runs the same place shows **End Combat**) - sets round 1 and gives the turn to the first row.
  Plays the start sound if a **Combat Theme** is chosen. dnd5e also recovers
  "encounter"-period uses and may whisper turn cards to owners. Undo: **Previous Turn** from the first turn returns to **Not Started** (dnd5e recoveries
  stay).

GM, encounter started (left to right):

- **Previous Round** (`fa-backward-step`) - back one round; the turn goes to the last row.
  From round 1 it returns to **Not Started**. In dnd5e the game clock goes back 6 seconds per
  round (not when returning to Not Started).
- **Previous Turn** (`fa-arrow-left`) - back one turn; from the first turn it steps to the
  previous round; from round 1, first turn, it returns to **Not Started**.
- **End Combat** (x icon plus text) - confirm dialog, then deletes the encounter.
- **Next Turn** (`fa-arrow-right`) - next row (skips defeated rows when **Skip Defeated** is
  on); after the last row it moves to the next round.
- **Next Round** (`fa-forward-step`) - next round, turn to the first row (first non-defeated
  row with **Skip Defeated**; if every row is defeated it warns "There are no Combatants
  remaining in this Combat Encounter that are not defeated."). In dnd5e the game clock moves
  forward 6 seconds per round (`CONFIG.time.roundTime = 6`, turn time 0).

Player, when the current turn belongs to a combatant they own:

- **Previous Turn**, **End Turn** (check icon plus text), **Next Turn**. **End Turn** and
  **Next Turn** both pass the turn on. At other times the player footer is empty.

Every turn or round change is a world write on the Combat (round, turn) and can advance the
world clock, fire dnd5e recoveries and chat cards, and move the turn marker.

## End Combat confirm dialog

- Modal dialog titled **End Combat** with the text "End this combat and empty the turn
  tracker?" and buttons **Yes** and **No**. **No** is the default button, so pressing Enter
  cancels. **Yes** deletes the Combat document; there is no undo. The tracker then shows the
  next applicable encounter or **No Combat**. dnd5e also clears expired and combat-bound
  effects on the combatants' actors, and core clears their tokens' movement history.

## Adding and removing combatants from the canvas

- **Enter Combat** / **Exit Combat** (Token HUD button, swords icon `fa-swords`, class
  `active` when in combat) - Token controls layer, right-click a token to open the HUD
  (`#token-hud`), then click the button. It acts on every controlled token plus the HUD's
  token; the HUD token's state decides whether all are added or all removed. Adds to the
  viewed encounter. With no encounter, a GM gets a new active, unlinked encounter; a player
  gets the warning "There is no active Combat Encounter in your currently viewed Scene." A
  hidden token becomes a hidden combatant. World write, reversible with the same button.
- Players can add or remove only tokens they own (Combatant create/delete needs Owner).
- dnd5e actor sheet initiative roll (outside the tracker) - adds that actor's tokens to the
  encounter and rolls. If no encounter exists, a GM gets a new one linked to the viewed scene
  (unlike the tracker and HUD, which create unlinked ones).
- dnd5e **Placement Options** (Configure Combat > Encounters) - can add, or add and roll, when
  an encounter-type actor's tokens are placed. Default **Do Nothing**.
- Deleting a token that is in combat adds a warning to the delete confirmation.

## Combat Tracker Settings window

Reach it by the gear in the encounter bar (GM, only when at least one encounter exists) or by
Settings tab > **Game Settings** > **Core** > **Combat Tracker** (a menu button; it is not
GM-restricted, so players can open it too but only see **Combat Theme**). Window title
**Combat Tracker Settings**, element id `combat-tracker-config`.

- Fieldset **Token Turn Markers** (users with settings permission only):
  - **Enable Markers** - checkbox, default on; draws a marker under the token whose turn it
    is. Unticking disables the next three fields.
  - **Animation** - select: **None**, **Spin**, **Spin Pulse**, **Pulse**; default Spin.
  - **Media Source** - image or video path with file picker; empty uses the default marker.
  - **Disposition Tint** - checkbox, default off; tints the marker by token disposition.
- **Tracked Resource** - select: **None** plus actor attributes (for dnd5e, entries such as
  `attributes.hp.value`); the value then shows in each row. Default None.
- **Skip Defeated** - checkbox, default off; turn advance skips defeated rows.
- **Combat Theme** - per-user sound set: **None** (default), **Epic**, **Fight Commentator**,
  with a play button to preview a sound. The play button's aria-label is the raw key
  `COMMON.Preview` (not localized in the template).
- **Save Tracker Settings** - saves and closes. The turn marker fields, **Tracked Resource**
  and **Skip Defeated** form one world setting (`core.combatTrackerConfig`, needs settings
  permission); **Combat Theme** is a client setting (`core.combatTheme`). No reload needed.
  Closing the window without saving discards. Reversible by saving the old values.
- Per-token turn marker overrides live in the Token configuration (out of scope here).

## dnd5e specifics

- dnd5e replaces the classes: tracker `CombatTracker5e`, documents `Combat5e`,
  `Combatant5e`, `CombatantGroup5e`.
- Initiative formula: `1d20` + the actor's initiative modifier (Dexterity by default,
  `CONFIG.DND5E.defaultAbilities.initiative = "dex"`) + proficiency when the actor has it +
  initiative and ability-check bonuses + condition penalties; +5 for Alert only under the
  legacy (2014) rules flag. Advantage and disadvantage come from the actor's roll settings.
  A combatant without an actor rolls plain `1d20`. Core `CONFIG.Combat.initiative.formula`
  stays null; per-actor changes are on the actor sheet (**Configure Initiative**).
- Settings: the initiative options, **Auto-Apply Downed** and **Placement Options** are in
  **Configure Combat**; see `dnd5e-settings.md` (Configure Combat).
- Group initiative (**Roll Once per Creature**): unlinked tokens of the same base actor, same
  disposition and same roll formula share one roll within a batch (Roll All, Roll NPCs, a
  multi-select roll). Before **Start Combat**, a later roll for such a token copies the value
  an identical token already has. Linked tokens (usually PCs) are never grouped.
- Grouped rows (**Group Combatants**): two or more such combatants with the same whole-number
  initiative are wrapped in one collapsible row `li.combatant.combatant-group` named
  **<Name> Group**, with a count line **N combatants** (or **i of N combatants** when one of
  them has the turn). Clicking the group header expands or collapses it; groups start
  collapsed, and the open state is local to this browser session (not saved).
- Core v14 has `CombatantGroup` documents but no core UI to create them; dnd5e honours them
  if a module creates them.
- Turn flow side effects: start, each turn start or end, and each round start run dnd5e use
  recovery for non-defeated combatants and may whisper "turn" chat cards to owners.
- Gotcha: dnd5e tries to hide the combatant menu on group header rows with the old
  `condition` key, which v14's context menu ignores when an entry has `visible`. Right-click
  on a group header may therefore show the menu; its actions find no combatant and do
  nothing.
- Gotcha: dnd5e rounds displayed initiative only when the value is a number, but core has
  already turned it into text, so fractional values (Dexterity Tiebreaker) likely show with
  decimals.

## Driving it from automation

Read-only console checks (run with the javascript tool; none of these write world data):

```js
// Sidebar and tracker state
({ tab: ui.sidebar.tabGroups.primary, expanded: ui.sidebar.expanded,
   trackerShown: ui.combat.active, popout: !!ui.combat.popout?.rendered,
   layer: ui.controls.control?.name })              // "tokens" for Token controls

// Which classes are in play (dnd5e overrides)
({ tracker: ui.combat.constructor.name, combat: CONFIG.Combat.documentClass.name,
   combatant: CONFIG.Combatant.documentClass.name })

// All encounters in the world
game.combats.contents.map(c => ({ id: c.id, name: c.name, active: c.active,
  scene: c.scene?.name ?? null, round: c.round, turn: c.turn, size: c.combatants.size }))

// Encounters listed on this scene, and the viewed one
game.combats.combats.map(c => c.id); ui.combat.viewed?.id

// Turn order of the viewed encounter
(() => { const c = ui.combat.viewed; if ( !c ) return null;
  return { round: c.round, turn: c.turn, started: c.started, current: c.combatant?.name,
    rows: c.turns.map(t => ({ id: t.id, name: t.name, init: t.initiative, hidden: t.hidden,
      defeated: t.isDefeated, npc: t.isNPC, token: t.tokenId })) }; })()

// Settings
game.settings.get("core", "combatTrackerConfig")   // resource, skipDefeated, turnMarker{...}
game.settings.get("core", "combatTheme")
["initiativeDexTiebreaker", "initiativeScore", "initiativeGroupRoll",
 "initiativeGroupCombatants", "encounterPlacementBehavior"].map(k => [k, game.settings.get("dnd5e", k)])

// Clock (to confirm round changes moved time)
game.time.worldTime

// Open windows and menus
foundry.applications.instances.get("combat-tracker-config")?.rendered
[...foundry.applications.instances.values()].filter(a => a.rendered
  && a.constructor.name === "CombatantConfig").map(a => a.title)
document.querySelector("#context-menu")?.innerText   // entries of an open menu
canvas.tokens.controlled.map(t => ({ name: t.name, inCombat: t.inCombat }))
```

Stable selectors (inside `#combat` for the sidebar, `#combat-popout` for the pop-out):

| Element           | Selector                                                                                                                       | Accessible name / text                                                                                                                                                        |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Tab button        | `#sidebar-tabs button[data-tab="combat"]`                                                                                      | "Combat Encounters" (role tab)                                                                                                                                                |
| Encounter bar     | `nav.encounters`                                                                                                               | "Combat Encounters Navigation"                                                                                                                                                |
| Create            | `[data-action="createCombat"]`                                                                                                 | "Create Combat"                                                                                                                                                               |
| Encounter buttons | `[data-action="cycleCombat"][data-combat-id]`                                                                                  | "1", "2", ... or the encounter name                                                                                                                                           |
| Settings gear     | `[data-action="trackerSettings"]`                                                                                              | "Combat Tracker Settings"                                                                                                                                                     |
| Roll All / NPCs   | `[data-action="rollAll"]`, `[data-action="rollNPC"]`                                                                           | "Roll All", "Roll NPCs"                                                                                                                                                       |
| Status            | `strong.encounter-title`                                                                                                       | "Round N" / "Not Started" / "No Combat"                                                                                                                                       |
| Encounter menu    | `button.encounter-context-menu`                                                                                                | none (unnamed button)                                                                                                                                                         |
| Rows              | `li.combatant[data-combatant-id]` (`.active`, `.hide`, `.defeated`)                                                            | combatant name                                                                                                                                                                |
| Row buttons       | `[data-action="toggleHidden"]`, `"toggleDefeated"`, `"pingCombatant"`, `"panToCombatant"`, `"rollInitiative"`                  | "Hide"/"Show", "Mark Defeated"/"Unmark Defeated", "Ping Token", "Pan to Combatant", "Roll Initiative"                                                                         |
| Initiative field  | `input.initiative-input`                                                                                                       | "Initiative Value"                                                                                                                                                            |
| dnd5e group row   | `li.combatant-group[data-group-key]` (`.collapsed`)                                                                            | "<Name> Group"                                                                                                                                                                |
| Footer            | `nav.combat-controls [data-action="startCombat"]` (also `previousRound`, `previousTurn`, `endCombat`, `nextTurn`, `nextRound`) | "Start Combat", "Previous Round", "Previous Turn", "End Combat", "Next Turn", "Next Round", player "End Turn"                                                                 |
| Menus             | `#context-menu li.context-item`                                                                                                | entry text                                                                                                                                                                    |
| Settings window   | `#combat-tracker-config`                                                                                                       | fields `core.combatTrackerConfig.resource`, `.skipDefeated`, `.turnMarker.enabled`, `.turnMarker.animation`, `.turnMarker.src`, `.turnMarker.disposition`, `core.combatTheme` |
| Token HUD toggle  | `#token-hud [data-action="combat"]`                                                                                            | "Enter Combat" / "Exit Combat"                                                                                                                                                |

Driving gotchas:

- Rows re-render and re-sort after every roll or edit; take a fresh `find` / `read_page`
  before each click instead of reusing refs or coordinates.
- The encounter menu opens on left click; the combatant menu on right click. Menu entries are
  list items; click them by their text ref.
- `ui.sidebar.activeTab` (older API) does not exist in v14; use `ui.sidebar.tabGroups.primary`
  or `ui.combat.active`.
- The GM has no **Pan to Combatant** button; click the row name to select and pan.
- Row single click needs the token on the viewed scene; otherwise nothing happens.
- Many buttons are icon-only with tooltips; hover shows the tooltip, the accessible name is
  the aria-label listed above.
- The End Combat dialog is modal and **No** is the default button.
- After a scene change the tracker re-infers the viewed encounter (active one, else the most
  recently changed one for that scene).

## Safety in the test world

- **Mark Defeated** and **End Combat** can change actors: the **Dead** effect and dnd5e effect
  cleanup hit the world actor when it is linked. Prefer unlinked NPC tokens you placed for the
  test.
- There is no general undo for encounters or combatants, and `Ctrl+Z` is not a safe way back.
  Reverse each action with its opposite (**Exit Combat**, **Unmark Defeated**, **Show**, a new
  roll). Record `game.time.worldTime` and the settings values first; step the clock back with
  **Previous Round**.
- **Clear Movement History** / **Clear Movement Histories** cannot be reversed.
- A **Combat Theme** left on plays sounds on this client.
