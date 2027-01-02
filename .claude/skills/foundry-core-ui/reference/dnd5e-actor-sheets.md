# dnd5e Character, NPC & Item Sheets

Scope: dnd5e **6** sheets on Foundry VTT **14**. Sheets are dnd5e's own ApplicationV2 windows; the core client only supplies outer window chrome. Every quoted label is the literal string from dnd5e's `lang/en.json` for the localize key used in the cited template. 2024 ("modern") rules are the default; legacy 2014 labels are noted inline where they differ.

## How to reach it

- **Character/NPC sheet**: double-click the token or the actor's name in the **Actors** sidebar tab. GM: full edit always. Player: full edit only on an Owner-permission actor, else read-only.
- **Item sheet**: double-click an item row on any actor tab (Inventory/Features/Spells), or an item in the **Items** sidebar/a compendium. Permission follows the item/parent actor.
- **Activity sheet**: inside an item's **Activities** tab, click an activity row's pencil icon (or its context menu → Edit); a small dependent window, not a full document sheet.
- **Group/Encounter/Vehicle/Faction sheets**: same double-click pattern. Actor types: `character, encounter, faction, group, npc, vehicle`.

## Character sheet: header

- **Name**: Reach: top-left, Edit mode only (plain text in Play). Does: renames the actor. GM/Owner. Reversible: yes. Automation: `input[name="name"]` / `.document-name`.
- **Class line** (`labels.class`, e.g. "Fighter 5 / Wizard 2"): read-only summary built from embedded class items; edited via Features tab, not here. Both read. Automation: `.class` text.
- **Level badge** (aria "Level {level}"): total character level, read-only. Automation: `.level-badge`.
- **Inspiration** (`DND5E.Inspiration`): Reach: button by the level badge. Does: toggles `system.attributes.inspiration`. GM/Owner. Reversible: click again. Automation: `button[data-action="toggleInspiration"]`, state in `aria-pressed`. Gotcha: a plain on/off bit, not a counter.
- **Epic Boons badge**: shown only when `system.details.xp.boonsEarned` > 0 (2024 rules, level 20+). Read-only here. Automation: `.boon-badge`.
- **Rest buttons** (`CONFIG.restTypes`: Short Rest / Long Rest): Reach: header, only if `showRests`. Does: opens the Rest dialog: Hit Dice to spend (short rest), recovery hints, and a GM-only "Rest Request" section to push the rest onto other party members instead. GM/Owner. Reversible: no, resolves immediately. Automation: `button[data-action="rest"][data-type="short|long"]`.
- **XP bar**: Reach: header, only if `showExperience` (XP-advancement worlds). Does: editable current-XP number over a progress meter to next level. GM/Owner edits; players read. Automation: `input[name="system.details.xp.value"]`, `.xp-bar[aria-valuenow]`.

## Character sheet: sidebar stats

- **Portrait**: click opens the image picker (Edit) or a lightbox (Play); a toggle above swaps Portrait vs Token image for display. GM/Owner. Automation: `img[data-action]`, `input[name="flags.dnd5e.showTokenPortrait"]`.
- **Exhaustion pips** (6 levels, 3 pips on each side of AC): click a pip to set that level; click the filled pip to reduce by one. GM/Owner. Reversible: yes. Automation: `button[data-action="togglePip"]` in `.pips[data-prop="system.attributes.exhaustion"]`.
- **Armor Class badge** (`DND5E.ArmorClass`): Play shows computed AC (hover for an attribution breakdown tooltip); Edit shows a gear → **Configure Armor** (calculation method, formulas, cover/shield, override). GM/Owner. Automation: `[data-attribution="attributes.ac"]`, `button[data-config="armorClass"]`.
- **Initiative lozenge** (`DND5E.Initiative`): Play: click rolls initiative; Edit: gear → **Configure Initiative** (bonus, ability override, tiebreaker). GM/Owner. Reversible: config yes, roll no. Automation: `div[data-action="roll"][data-type="initiative"]`.
- **Speed lozenge** (`DND5E.Speed`): Play shows primary speed+unit; Edit gear → **Configure Movement Speed** (per-type speeds, units, multiplier). Automation: `[data-attribution="attributes.movement"]`.
- **Proficiency lozenge**: read-only proficiency bonus, no direct control. Automation: `.lozenge:last-child .value`.
- **Hit Points meter** (`DND5E.HitPoints`): current-HP text input, separate **TMP** box for temporary HP, Edit gear → **Configure Hit Points** (bonus formula, max override). GM/Owner. Automation: `input[name="system.attributes.hp.value"|"...hp.temp"]`. Gotcha: bar tints when `tempmax` is set.
- **Hit Dice meter** (`DND5E.HitDice`): read-only pool bar (current/max across classes); Edit gear → **Adjust Hit Dice**; actually spent from the Short Rest dialog, not here. Automation: `.meter.hit-dice`.
- **Death Saves tray** (`DND5E.DeathSaveRoll`/`Show`/`Hide`): collapsed skull tab slides open a tray: 3 success pips, a center roll button, 3 failure pips (click a pip to set it directly); Edit swaps the roll button for a gear → **Configure Death Saves**. GM/Owner. Reversible: pips yes, roll no. Automation: `button[data-action="toggleDeathTray"|"roll"][data-type="deathSave"]`, `.pips[data-prop="system.attributes.death.success|failure"]`.
- **Favorites list** (`DND5E.Favorites`): pinned item/activity/effect shortcuts with live value (uses, modifier, save DC, toggle); click the name activates it like its own tab would; "×" unpins only (no delete). GM/Owner. Automation: `li[data-favorite-id]`, actions `useFavorite`/`deleteFavorite`.

## Character sheet: ability scores & tab bar

- **Ability score boxes** (STR/DEX/CON/INT/WIS/CHA): click the abbreviation to roll a check; Play shows the modifier, Edit swaps it for a gear → **Configure Ability** (override, bonuses, max) and makes the score a raw input. GM/Owner. Automation: `a[data-action="roll"][data-type="ability"]` in `.ability-score[data-ability]`.
- **Edit / Play toggle**: a slide-toggle the system prepends to the sheet's own title bar, tooltip **"Edit"**/**"Play"** (`DND5E.SheetModeEdit`/`SheetModePlay`), shown when the sheet is editable. Switches the whole sheet between read/roll-focused Play and raw-field Edit; many fields (name, HP, ability scores, currency) have no `<input>` at all in Play mode. GM/Owner. Reversible: yes. Automation: `.window-header slide-toggle.mode-slider[data-action="changeMode"]`; also a configurable keybinding (`toggleSheetMode`).
- **Tab bar**: **Details** (gear), **Inventory** (backpack), **Features** (list), **Spells** (book), **Effects** (bolt), **Biography** (feather), **Bastion** (chess-rook, conditional), **Renown** (laurel wreath, only with the world setting `dnd5e.renownScore` on, default off, and not on compendium actors), **Special Traits** (star). Tab ids `details, inventory, features, spells, effects, biography, bastion, renown, specialTraits` are stable across sessions.

## Character sheet: Details tab

- **Skills list** (`DND5E.Skills`): a **proficiency-cycle** dot per row (click cycles Not Proficient → Proficient → Half Proficient → Expertise → back; `validValues=[0,1,.5,2]`), a name link that rolls the check, total modifier, and (Edit) a gear → **Configure Skill** (Play shows passive score instead). GM/Owner toggles/rolls. Automation: `<proficiency-cycle type="skill">`, `a.skill-name[data-action="roll"]`.
- **Tools list** (`TYPES.Item.toolPl` = "Tools"): same proficiency-cycle + roll pattern as Skills, limited to owned tool items, each row's (Edit) gear → **Configure Tool Proficiency**; a separate header gear adds/removes tool proficiencies via the trait selector.
- **Saving Throws** (`DND5E.ClassSaves` = "Saving Throws"): a 2-state proficiency-cycle (`validValues=[0,1]`, no Expertise), a roll link, and (Edit) a gear reusing **Configure Ability**; shows a concentration icon instead of the toggle while concentrating. Automation: `<proficiency-cycle type="ability">`, `a.saving-throw[data-action="roll"]`.
- **Creature Type pill**: shows type (e.g. Humanoid); Edit gear → **Configure Creature Type**. Automation: `[data-config="creatureType"]`.
- **Species pill** (`DND5E.Species.Add`, legacy "Add Race") / **Background pill** (`DND5E.BackgroundAdd`): shows the embedded item; click opens its sheet; trash (Edit) deletes the embedded item only. GM/Owner. Reversible: only by re-adding. Automation: `[data-action="showDocument"|"deleteDocument"][data-item-id]`.
- **Trait pill rows**: **Senses**, **Resistances**, **Immunities** (damage + condition), **Vulnerabilities**, **Damage Modification**, **Armor** (proficiencies), **Weapons** (proficiencies), **Languages**. These are read-only pills in Play; Edit adds a gear → matching **Configure {Trait}** multi-select. Automation: shared `dnd5e.actor-trait-pills` partial, one `[data-key]` container each (`senses, dr, di, ci, dv, dm, armor, weapon, languages`).

## Character sheet: Inventory tab

- **Currency row** (`DND5E.CurrencyManager.Title` = "Manage Currency"): five number inputs (pp/gp/ep/sp/cp); coin-icon button opens **Manage Currency** to convert to highest denomination (explicitly not undoable) or transfer with another actor. GM/Owner. Automation: `input[name="system.currency.pp|gp|ep|sp|cp"]`, `[data-action="currency"]`.
- **Encumbrance bar** (`DND5E.Encumbrance`): read-only meter with Encumbered/Heavily-Encumbered breakpoints, plus Strength/Size/Multiplier readout. Automation: `.encumbrance .meter[role="meter"]`.
- **Containers row**: quick-open buttons, shown only if the actor owns `container`/`backpack` items.
- **Filter/Sort/Group bar**: an `item-list-controls` element per section header; client-side only, not saved to the document.
- **Item row**: click the **name** to activate the item (see Item Use, below) or expand it; per-column values (uses, weight, price, quantity, roll shortcut) are their own click targets. GM/Owner acts. Reversible: using it generally isn't. Automation: `li.item[data-item-id][data-uuid]`, `.item-name[data-action]`.
- **Expanded description row**: click the row (not the name) to show description + any activity "riders" inline; purely a UI expand, no document change. Automation: `.item-description.collapsible-content`.

## Character sheet: Features tab

- **Class summary pills**: icon, name, subclass (if any), level dropdown (Edit); empty "Add Class" pill when none; deleting a class also removes its linked subclass. GM/Owner. Automation: `.class.pill-lg[data-item-id]`, `[data-action="findItem"][data-item-type="class"]`.
- **Feature item rows**: same generic item-row pattern as Inventory (name activates/expands, favorite star, uses column, activity riders), filtered to `feat` items.

## Character sheet: Spells tab

- **Spellcasting ability card**: one per casting method (e.g. Wizard, plus a separate Pact Magic card for a multiclass Warlock); shows **Ability** mod, **Attack** bonus, **Spell DC**, and a **Prepared** count/max where relevant; a radio button sets which class is primary for multiclass math. GM/Owner. Automation: `.spellcasting.card[data-ability]`, `button[data-action="setSpellcastingAbility"]`.
- **Spell-level sections + slot pips**: one section per level the actor can cast (Cantrips, 1st–9th, per `DND5E.SPELLCASTING.SLOTS`) plus non-leveled methods (At-Will, Innate Spellcasting, Ritual Only, Pact Magic). Play: click a pip to toggle a slot expended/available without rolling; Edit: gear → **Configure Spell Slots**. GM/Owner. Reversible: yes. Automation: `.items-section[data-level][data-method] button[data-action="togglePip"]`, `data-prop="system.spells.<slot>.value"`.
- **Spell item row**: same generic row pattern; a school-icon badge shows on the item's own sheet; clicking the row's name casts via its Cast activity; unprepared (but known) spells are dimmed rather than hidden.
- **Preparation states** (`DND5E.SPELLCASTING.STATES`): **Not Prepared**, **Prepared**, **Always Prepared**. These are set on the spell item's own Details tab.

## Character sheet: Effects / Biography / Bastion / Special Traits tabs

- **Effects tab** (shared `templates/shared/active-effects.hbs`): sectioned list (Temporary/Passive/Inactive); toggle enables/disables without deleting, pencil edits, trash deletes. GM mostly; Owners can toggle effects on items they own if permitted. Reversible: toggle yes, delete no. Automation: `li.effect[data-effect-id]`, `[data-action="toggleEffect"|"editEffect"|"deleteEffect"]`.
- **Biography, Characteristics** (Alignment, Eyes, Height, Faith, Hair, Weight, Gender, Skin, Age; exact order from `dnd5e.mjs` `_prepareBiographyContext`): plain text inputs under `system.details.<key>`. GM/Owner. Automation: `input[name="system.details.alignment|eyes|height|faith|hair|weight|gender|skin|age"]`.
- **Biography, Ideals/Bonds/Flaws/Personality/Appearance**: small free-text boxes, `system.details.ideal|bond|flaw|trait|appearance`.
- **Biography editor** (`DND5E.Biography`): ProseMirror rich text for `system.details.biography.value`. Automation: `prose-mirror[name="system.details.biography.value"]`.
- **Bastion tab** (`templates/actors/tabs/character-bastion.hbs`): only if the world's "Enable Bastion Functionality" setting is on and the character is level 5+. Bastion name (text), Defenders roster (portraits, removable in Edit), Basic/Special Facility grids (built tiles show order progress and occupant slots; click an idle facility to issue an order: Craft/Trade/Research/etc.), Description editor. GM/Owner. Reversible: orders resolve over game-time, not instantly. Automation: `li.facility[data-item-id]`, `[data-action="useFacility"]`.
- **Special Traits tab** (`templates/actors/tabs/creature-special-traits.hbs`): a **Make Original Class** dropdown (legacy multiclass field) plus any module-added `flags.<module>.…` fields grouped by section; not stable across installs. GM/Owner.

## NPC sheet: header

- **Inline Death Saves**: shown only if `showDeathSaves`; numeric Success/Failure inputs (typed, not pips) plus a roll button over the portrait. GM. Automation: `input[name="system.attributes.death.success|failure"]`.
- **Initiative**: same modifier roll as the PC sidebar, plus an optional raw **Initiative Score** display (`showInitiativeScore`, monster-stat-block style).
- **Loyalty badge** (`DND5E.Loyalty`, 2024 "followers" mechanic): plain number field, shown only if `showLoyalty`. GM.
- **AC badge / HP meter**: same pattern as the PC sheet; NPCs additionally show an always-visible **Temp/Temp Max** split row (`system.attributes.hp.tempmax`) rather than hiding it in a dialog.
- **Name / Size / Type / Alignment**: Size/Type via dropdown+gear (**Configure Creature Type**); Alignment is free text. GM.
- **Challenge Rating badge** (`DND5E.ChallengeRating`, aria `DND5E.CRLabel`): Edit is free text accepting fractions ("1/2"); does not auto-recompute XP or stats. GM. Automation: `input[name="system.details.cr"]`.
- **Ability row with inline saves**: like the PC row, but each box also has a save-tab strip (2-state proficiency-cycle + modifier) to roll that save directly; NPCs have no separate Details tab for this. Automation: `.save-tab[data-action="roll"][data-type="ability"]`.
- **Legendary Actions** (`DND5E.LegendaryAction.Label`) / **Legendary Resistance**: shown if the NPC has any, or in Edit mode; Play shows spent/available pips (click to spend), Edit shows a **Maximum** number input. GM. Reversible: pips toggle back. Automation: `.legact|.legres .pips button[data-action="togglePip"]`.
- **Lair Actions** (`DND5E.LAIR`): 2024: a **Has Lair** checkbox + **Inside Lair** toggle when triggered; legacy: a numeric **Lair Action Initiative Count** instead. GM.
- **Embedded class pills**: reuses `actor-classes.hbs`, shown only if the NPC has class items (`hasClasses`, e.g. NPC spellcasters built from classes).

## NPC sheet: sidebar & tabs

- **Sidebar trait pills**: Hit Dice (display only; no roll-die button per an in-template TODO), Speed, Skills, Senses, Resistances, Immunities, Vulnerabilities, Damage Modification, Languages, plus 2024 stat-block metadata **Habitat**, **Gear**, **Treasure** (mostly GM reference, each with a config gear). Reuses the same `dnd5e.actor-trait-pills` partial as the PC Details tab.
- **Tabs**: 6, no Details/Bastion: **Features**, **Inventory**, **Spells**, **Effects**, **Biography**, **Special Traits**. Skills/saves/traits live in the header+sidebar instead of a Details tab.
- **NPC Biography tab** (`npc-biography.hbs`): a **Public** block any observer can read (GM edits, players read) and a GM-only **Details** block, each with its own edit-pencil rather than an always-editable field. Automation: `[data-action="editDescription"][data-target="system.details.biography.public|value"]`.

## Group, Encounter & Vehicle actors (brief)

- **Group** (`type: "group"`): party wrapper. Tabs **Members/Inventory/Effects/Renown/Biography** (**Renown** only with `dnd5e.renownScore` on). Header: Place Members (drops all members' tokens onto the scene), Short/Long Rest for the party, a **Travel Pace** card (Land/Water/Air speed from the slowest member; Slow/Normal/Fast), an XP/Advancement card with **Award** (`DND5E.Group.Distribute`) to split pooled XP/currency. GM.
- **Encounter** (`type: "encounter"`): disposable monster-group builder. Tabs **Members/Loot/Description**. Header: d20 **Roll Quantities** (resolves "2d4 goblins"-style formulas), Place Members, **Award XP & Currency**. GM.
- **Faction** (`type: "faction"`, offered only with `dnd5e.renownScore` on): Tabs **Members** (conditional) and **Description**.
- **Vehicle** (`type: "vehicle"`): Tabs **Cargo/Crew & Passengers (conditional)/Effects/Description**. Disallows `background/class/facility/race/spell/subclass` items (`unsupportedItemTypes`). GM.

## Item sheet: header & tabs

- **Image / Name**: same edit-image/rename pattern as the actor header. Automation: `img[data-action="editImage"]`, `.document-name` input.
- **Type-specific subtitle chips**: e.g. a weapon shows type/rarity/attunement, a spell shows level+school; unidentified physical items conceal some chips from non-GM owners (`concealDetails`).
- **Quantity / Weight / Price**: physical items only; plain inputs (Edit) or formatted text (Play); Price hidden from non-GMs on an unidentified item. GM/Owner. Automation: `input[name="system.quantity"|"system.price.value"|"system.weight.value"]`.
- **Spell-school icon / Class-level badge**: read-only header decoration for `spell`/`class` items.
- **Tabs (conditional on content existing)**: **Description** (always), **Details** (hidden pre-identification for non-GMs), **Activities**, **Effects**, **Advancement**. Ids are `description, details, activities, effects, advancement`; a `container` item adds a **Contents** tab first. Item types: `weapon, equipment, consumable, tool, loot, renown, race (Species), background, class, subclass, spell, feat, container, backpack, facility` (`renown` is only offered with `dnd5e.renownScore` on).

## Item sheet: Description tab

- **Main description editor**: ProseMirror for `system.description.value`, what most players see; collapsible with its own edit-pencil. GM/Owner.
- **Unidentified description** (`DND5E.DescriptionUnidentified`): GM-only alternate text shown to non-GM owners while unidentified.
- **Chat description** (`DND5E.DescriptionChat`): optional shorter text used in the use-chat-card instead of the full description. GM/Owner.
- **Active properties pills**: read-only tag row (e.g. Finesse, Light); hidden while unidentified.

## Item sheet: Details tab (type-specific)

- **Weapon**: type/base item, damage formula(s)+type, versatile die, properties, 2024 mastery, proficiency, magical bonus. **Equipment**: armor type, AC formula/base, Strength requirement, stealth-disadvantage flag, proficiency. **Consumable**: subtype (potion/scroll/ammo/…), magic-item flag. **Tool**: type/base item, ability used.
- **Spell**: level, school, components (V/S/M + material cost/consumed), ritual/concentration flags, class list. **Class/Subclass**: hit die, spellcasting progression (`DND5E.SPELLCASTING.METHODS`: At-Will, Innate Spellcasting, Ritual Only, Spellcasting Full/Half/Third/Artificer Caster, Pact Magic), identifier (used by Advancement level-limits), linked subclass.
- **Species** (item type `race`): size, movement/senses granted, type grant. **Background**: starting-equipment/feat grants, paired with Advancement. **Container**: capacity (weight/count), currency carried. **Facility**: Basic/Special category, size (Cramped/Roomy/Vast), build cost/time, defender/hireling capacity. **Loot**: only the common physical-item fields from the header.

## Item sheet: Activities tab

- **Activities list** (`DND5E.ACTIVITY.Title.other` = "Activities"): one row per Activity (icon, name, activation-cost subtitle, a **Charges** column for its own Limited Uses); pencil opens the Activity sheet, trash deletes, ⋮ opens a context menu (duplicate/favorite/etc.). GM/Owner edits; using it is not reversible (see Item Use, below). Automation: `li.item.activity[data-activity-id][data-uuid]`, `[data-action="editDocument"|"deleteDocument"]`.
- **Rider activities**: activities nested under a parent (e.g. an Attack auto-triggering an on-hit Damage rider), shown indented under the parent row.
- **Create Activity**: a "+" control opens a type picker before creating a new Activity.

## Item sheet: Effects & Advancement tabs

- **Effects tab**: same shared `active-effects.hbs` pattern as the actor Effects tab (toggle/edit/delete); once the item is owned, its effects apply per their own transfer settings while equipped/attuned.
- **Advancement tab** (`templates/items/advancement.hbs`; on `class, subclass, background, race, feat`): one **Level group** header per grant level ("Level N" / "Any Level"), each with a ✓/⚠ status icon and (Edit, on an actor's copy) a gear → **Modify Choices**. Rows are the 9 advancement types: **Ability Score Improvement, Hit Points, Item Choice, Item Grant, Modify Item, Scale Value, Size, Subclass, Trait** (`DND5E.advancementTypes`); pencil opens the type's own config, trash deletes it from the template. GM (template); players only see resulting choice prompts, not this tab. Automation: `.items-section[data-level]`, `li.advancement-item[data-id][data-uuid]`, `button[data-action="modifyAdvancementChoices"]`.

## Activity sheet

- **Identity tab**: Name/Icon override; Description + Chat Flavor; Visibility gates: **Level Limit** (optionally scoped to one **Class Identifier**), **Require Attunement**, **Require Identification**. GM (template).
- **Activation → Time**: activation type (Action/Bonus Action/Reaction/custom, from `CONFIG.DND5E.activityActivationTypes`) + cost + condition text; Duration (Instantaneous / a scalar or permanent time unit / Special).
- **Activation → Targeting** (`DND5E.TARGET.FIELDS.target.label` = "Targeting"): Range, area-template shape/size, target count/"every"-vs-"any" wording.
- **Activation → Consumption** (`DND5E.CONSUMPTION.FIELDS.consumption.label` = "Consumption"): optional **Consume Spell Slot** checkbox (spells); a repeatable consumption-target list, each with **Type**, **Amount**, and (Attribute/Item Uses/Material) a **Target** picker, plus optional per-level **Scaling** (Mode+Formula) and a **Consumption Scaling** max-levels cap. Types are **Activity Uses, Attribute, Hit Dice, Item Uses, Material, Spell Slots** (`DND5E.CONSUMPTION.Type`). Below it: the activity's own **Limited Uses** (Spent/Max) + **Recovery** list (Period + type + Formula, "+" to add another). GM (template). Automation: `[data-action="addConsumption"|"deleteConsumption"|"addRecovery"|"deleteRecovery"]`.
- **Effect, Attack** (`DND5E.ATTACK`): Ability (or formula override), flat Bonus, a **Flat** checkbox, Critical Threshold override, plus the shared damage-part list.
- **Effect, Damage** (`DND5E.DAMAGE`): repeatable damage parts (formula + type + optional versatile alternative); a "base" part from the weapon/spell is often locked (editable, not removable).
- **Effect, Save** (`DND5E.SAVE`): target Ability, save Bonus, DC **Calculation** (fixed formula, or automatic/locked-to-computed), plus its own damage-on-fail part list.
- **Effect, Check** (`DND5E.CHECK`): an optional Associated skill/tool, Ability, Bonus, and the same DC Calculation/formula pattern as Save.
- **Effect, Heal** (`DND5E.HEAL`): a healing formula + type, via the same shared damage-part editor in "heal" mode.
- **Effect, Utility** (`DND5E.UTILITY` = "Use"): a free-form **Roll** (optional name + arbitrary formula) for anything that doesn't fit the other types; also hosts the shared Applied Effects list and Area-of-Effect Behaviors.
- **Effect, Cast** (`DND5E.CAST`): links another **Spell** item (drag onto the drop area, or remove it) that this activity casts.
- **Effect, Enchant** (`DND5E.ENCHANT`): two sub-tabs: **Enchantments** (ActiveEffects applied to the enchanted target) and **Restrictions** (item type/property limits on valid targets).
- **Effect, Summon** (`DND5E.SUMMON`): two sub-tabs: **Profiles** (which creature(s) can be summoned) and **Changes** (stat overrides on the summon, e.g. scaled HP/AC).
- **Effect, Forward** (`DND5E.FORWARD`): no Effect fields of its own; its Activation tab instead picks another activity on the same item to trigger immediately after this one.
- Named for completeness, not detailed here (facility/vehicle-oriented, outside this task's ten types): **Order** (facility-only, not user-creatable), **Teleport**, **Transform**.

## Item use & the Activity chooser

- **Single-activity item**: clicking the item's name (any row, or a Favorite) activates its one activity immediately, possibly after the Usage dialog below. GM/Owner. Reversible: no. It can roll dice, spend uses/slots/HP, and post a chat card.
- **Multi-activity item, chooser** (`templates/activity/activity-choices.hbs`): an icon+name menu pops up first to pick which activity to run. Automation: `button[data-action="choose"][data-activity-id]`.
- **Usage dialog** (`templates/activity/activity-usage-*.hbs`): appears only when something needs configuring, up to 4 sections: **Consumption** (pick which optional targets to spend, warns if insufficient), **Concentration** (offers to end an existing effect if the new one would conflict), **Scaling** (pick an upcast slot, or a generic scaling amount via the "Scaling Value" picker), **Creation** (auto-place a measured template). Canceling is fully reversible; confirming runs the activity. GM/Owner.

## Uses, charges & slots: summary

- **Item-level Limited Uses** (`DND5E.LimitedUses`): Spent/Max on the item itself plus its own Recovery rules (Period: Dawn/Dusk/Long Rest/Short Rest/Recharge/etc.); shown as the item row's **Charges** column.
- **Activity-level Limited Uses**: same Spent/Max/Recovery pattern scoped to one activity on a multi-activity item; edited on Activation → Consumption.
- **Spell Slots**: the actor's own per-level pool (`system.spells.spellN.value/max`), spent via a Consumption target of type Spell Slots or the Spells-tab slot pips; configured per-actor via **Configure Spell Slots**.
- **Other consumption targets**: **Activity Uses** (another activity's pool), **Attribute** (arbitrary data path, e.g. exhaustion or pact slots), **Hit Dice**, **Item Uses** (another item's charges), **Material** (reduces a linked item's quantity).

## Driving it from automation

- Prefer **tab ids** over label text: character `details|inventory|features|spells|effects|biography|bastion|renown|specialTraits`; NPC `features|inventory|spells|effects|biography|specialTraits`; item `description|details|activities|effects|advancement|contents`; activity `identity|activation|effect` (+ `time|consumption|activation-targeting`).
- Prefer **`data-action`** values over CSS classes: `roll`, `toggleInspiration`, `showConfiguration`, `rest`, `togglePip`, `activity-use`, `editDocument`, `deleteDocument`, `currency`, `changeMode`. These back the sheet's own click delegation and won't drift with a reskin.
- Read-only, side-effect-free console checks (no bridge tools needed): `actor.system.attributes.hp`, `actor.system.attributes.ac.value`, `actor.system.attributes.hd`, `actor.system.spells`, `actor.itemTypes.spell`/`.weapon`, `item.system.activities` (a `Collection`), `activity.consumption.targets`.
- Because most numeric widgets exist only in **Edit** mode, a script that must type a value (name, HP, ability score, currency, XP) needs to switch modes first, and probably back afterward.
- `<proficiency-cycle>` and pip buttons are custom elements/buttons, not native checkboxes, so a generic form-filler will miss them; drive them by `data-action`/click instead.
- Every roll (ability/skill/save/initiative/death-save/activity use) posts to chat as a side effect and is not readable as a return value from the click itself.

## Safety in the test world

- Use a throwaway actor for anything flagged not reversible above (Convert All Currency, deleting an embedded class/species/background item, spending an item's last use).
- Rolls mutate real state (HP, uses, slots) and post chat messages, so plan for a world reset or disposable actors/items after any pass that exercises rolls rather than just opening tabs.
