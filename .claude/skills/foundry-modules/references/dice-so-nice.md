# Dice So Nice! (`dice-so-nice`)

Verified on Foundry 14.368 / dnd5e 6.0.6, module 6.4.4, 2026-10-28 (test server B). Labels, menus and keys below were read again from the 7.1.0 files on 2027-01-02, not clicked through on 7.1.0. Parts not clicked through are marked "(not verified)".

**Verdict: keep.** Version 7.1.0 requires Foundry 14 and is verified on 14.371. Rolls are still decided by Foundry; the module only animates them, and our bridge adds two dice colour sets to it (from source). The two costs are a short delay before roll cards appear and its heavy asset set, both manageable with settings.

**For Danni's guides:** Your dice roll across the screen in 3D, and the result shows in chat a moment later when they land.

## What it does

It listens for new chat messages that contain rolls and plays a 3D dice animation on every connected client (it also uses its own socket channel `module.dice-so-nice`). While the dice fly, it hides the roll's chat card (and initiative values in the tracker) until the dice stop. It adds per-player dice appearance (colours, materials, fonts), dice "roles" (appearance by roll type or damage type), sound, persistent tabletop dice and optional interactive throws (a player throws the dice to reveal a roll). It exposes `game.dice3d`, an API (`api.js`: `addColorset`, `addSystem`, `addDicePreset`, `addDamageTypeDecoration` and others) and hooks such as `diceSoNiceReady`, `diceSoNiceRollStart` and `diceSoNiceRollComplete`.

## Where its UI is

- A "3D Dice Settings" entry in the character sheet's three-dot header menu, and a "3D Dice Settings" button in Game Settings for each player's own look (tabs: Appearance, Preferences, Display, Special Effects, Profiles and Data) (the tab list is from the source, not verified).
- Game Settings, Configure Settings, Dice So Nice!, the menus: **3D Dice Settings** (your own look), **GM Settings** (GM only; since 7.x the world settings live in it, in the tabs Show 3D dice for, Animation and chat message, Dice on the table, Appearance and interface), **Configure Dice Roles** (GM) and a custom dice term menu.
- A sidebar tab unless "Dice So Nice sidebar tab" is off (key `hideSidebarTab`; on by default).

## Settings we use and why

Keys are `dice-so-nice.<key>`. World = the GM's, applies to all; the look settings live in a per-user `settings` entry. The GM Settings checkboxes under "Show 3D dice for" are inverted (ticked means the key is off).

| Label (7.1.0, in GM Settings)                                   | Key                              | Scope | Default                     | Our value                                                                                                                                                                                                                     |
| --------------------------------------------------------------- | -------------------------------- | ----- | --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Show the chat message (When the roll is finished / Immediately) | `immediatelyDisplayChatMessages` | world | When the roll is finished   | consider Immediately for a long fight; interactive throws then stop                                                                                                                                                           |
| Rolls during combat                                             | `disabledDuringCombat`           | world | ticked                      | consider unticking if combat feels slow (not verified)                                                                                                                                                                        |
| Initiative rolls                                                | `disabledForInitiative`          | world | ticked                      | consider unticking: a roll-all-initiative call otherwise animates every NPC                                                                                                                                                   |
| NPC rolls                                                       | `hideNpcRolls`                   | world | ticked                      | consider unticking: our NPC roll tools then skip the animation                                                                                                                                                                |
| Max Number of Dice                                              | `maxDiceNumber`                  | world | 20                          | leave                                                                                                                                                                                                                         |
| Global animation speed                                          | `globalAnimationSpeed`           | world | "0" (Players' choice)       | leave                                                                                                                                                                                                                         |
| Simultaneous rolls are merged                                   | `enabledSimultaneousRolls`       | world | on                          | leave                                                                                                                                                                                                                         |
| Interactive dice throws                                         | `interactiveThrows`              | world | "1" (live value on B)       | leave; or Disabled so nobody has to throw                                                                                                                                                                                     |
| 3D Dice Settings, Appearance, Theme                             | per-user `settings` entry        | user  | Standard dice, "- Custom -" | each person picks **AI Tool: The Veil (campaign look)** or **AI Tool: Neutral** before session 1 (docs/gm/before-session.md); there is no table-wide default. Configure Dice Roles (`roles`) lists only the damage-type roles |

The AI Tool colour sets appear in the 3D Dice Settings Theme list, between Water and Alien Rock (clicked through 2026-11-04 on 6.4.4).

## How it interacts with the AI Tool

One real link, otherwise none:

- **Dice themes.** `packages/foundry-module/src/dice-themes.ts`, registered from `main.ts`, waits for `diceSoNiceReady` and calls `addColorset` for "AI Tool: The Veil (campaign look)" and "AI Tool: Neutral" (category "AI Tool"). Without the module the hook never fires and nothing happens. Documented in `docs/gm/features.md` (Themed dice) and `docs/gm/before-session.md`.
- **Roll tools.** `request-attack-roll`, `request-ability-check`, `use-item`, `roll-npc-check`, `roll-saving-throws`, `roll-initiative-for-npcs` evaluate the roll and create the chat message in the GM client (`actor-builder.ts`, `combat.ts`). They await dnd5e's roll promise, not the animation, so the numbers come back as before. The module only delays when the card is shown to people; the chat message document exists at once, so `get-chat-log` and the play recorder read it normally (not verified live). Live check: a skill check through `actor.rollSkill`, the same dnd5e call path our roll tools use, returned in 25 ms and made one chat message while two d20s (disadvantage) animated on the canvas, so the roll promise does not wait for the animation.
- **Player rolls.** `request-player-rolls` posts roll buttons in chat (`player-rolls.ts`); the player's click rolls on their client and animates there.
- `advance-combat-turn` rolls no dice; no interaction.
- Kit scenario: none yet, none earned. The module is cosmetic and the roll promise does not wait for it, so no kit result changes with it on or off.
- No `foundry-mcp-bridge` setting is needed. The dashboard e2e (`packages/cogm-dashboard/web/e2e/diagnostics.spec.ts`) uses `module:dice-so-nice` only as a sample module name in a fake error stack.

## Gotchas on Foundry 14 / dnd5e 6

- **Missing asset error.** `docs/history/LIVE-VERIFICATION-2026-06-16.md` records a console 404 for `celticlynx/d2-2b.webp`; `docs/dev/RUNTIME-TEST-PLAN.md` lists "dice-so-nice's missing asset" as out of scope (not ours). Expect it in the Diagnostics panel; it does not stop rolls. Whether 6.4.4 still logs it is (not verified): the 2026-10-28 run did not see it in the console errors that were still buffered, which does not settle it either way.
- **Chat delay.** Roll cards stay hidden until the dice land. With many dice (a fireball, an NPC group) that is a few seconds. A kit or recording step that waits for a card should allow for it.
- **Interactive throws** make a roll wait for a player to throw only when the user opts in or the system asks; dnd5e does not ask (not verified). Leave world setting off if a rolling tool ever stalls.
- Heavy: large textures, sounds and WebGL; weak laptops may stutter. The Pi only serves files, so no Pi cost.
- Removing the module may leave a `dice-so-nice` flag on users and its settings behind; harmless (from source, not verified).

## Sources

- <https://gitlab.com/riccisi/foundryvtt-dice-so-nice>; `module.json`, `lang/en.json`, `api.js`, `main.js` in the module folder; our `dice-themes.ts`.
