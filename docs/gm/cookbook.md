---
title: Cookbook
description: Ready-to-use requests and clicks for the GM, grouped by the moment you need them (before, during and after a session), with what happens and one tip each.
---

# Cookbook

Short recipes for things you will want to do. Each one says what to type (in a Claude Desktop chat)
or click (on the dashboard), what happens, and one tip. Copy the words in quotes and change the
names to yours.

For prep, switch on **Core** and **Prep** in the Claude Desktop chat (add **Build** for NPCs and
items). For a game night, switch on **Core**, **Play** and **Prep** (see
[Asking Claude](asking-claude.md#tool-sets-which-switches-to-turn-on)). A recipe that needs another
set says so.

## Four habits that make every request better

1. **Name the exact thing.** "Wolf 2", "the page 'Old letter' in the journal 'Handouts'", "Thorin
   Ironfoot". Several tokens can share a name; Foundry's names are what Claude searches for.
2. **Say what you want back.** "A list of three", "one paragraph I can read aloud", "a table with
   HP and AC".
3. **Ask for a plan before changes.** "Show me the plan first and wait for my OK." Guarded changes
   always wait; this makes the direct ones wait too.
4. **For rules, say which books.** "Use only the books in my Foundry compendiums, and tell me where
   you found it."

## Before the session

### Get ready for next session

- **Click:** **📋 Prep** (under **Advanced ▾**, Panels, or docked in the Before view) for the facts without AI: last session (scenes,
  fights, who went down, what happened), open quests and campaign parts, your notes, the handouts you
  queued, the bosses on your scenes and the pre-flight result.
- **Or say:** use the ready-made prompt `prep-next-session` (in the message box's **+** menu). Add a
  focus if you have one, for example "the Vallaki festival".
- **What happens:** Claude reads the same facts in one go (`get-prep-digest`), opens with a short
  "Previously on" from the GM summary of your newest recorded session, and helps you plan the next
  session. [The prep drawer](dashboard.md#the-prep-drawer--prep) says where that summary is read from.
- **Tip:** keep your prep notes in a journal named "Next session" that only you can see. The Prep
  drawer and Claude both read it. Ask for a short list of loose threads at the end: "End with the
  five open threads, one line each."
- **Tip for Obsidian:** Claude also reads your own prep notes in the Obsidian vault (not the Prep
  drawer): your newest session plan, and the notes tied to the scene the party is on, a creature on
  it or an open quest. Give a note the property "type" set to "session-plan" (or "npc-prep",
  "location-prep", "quest-prep" and so on). To tie it to something in Foundry, set "fvtt_uuid" to
  its UUID: the passport icon on the sheet's title bar copies it. A pasted link works too, and so
  does a list of UUIDs for a note about several things. A note made from one goblin token covers
  every goblin token. UUIDs from a compendium do not match: copy the one from the actor in your
  world. "Newest" session plan means the latest "date" property (else the latest saved file), so
  a plan dated two sessions ahead wins over next week's. Set "ai_context" to false to keep a note
  away from Claude. Claude sees about 12 lines per note (properties first), so put the key points
  at the top. The easy way: **New prep note for this** on the NPC, scene or quest note sets all
  of this for you (see [Your Obsidian vault](obsidian.md), "Make a prep note").

### Check that everything is ready

- **Click:** **✈ Pre-flight** in the dashboard header, or **say:** "Run the pre-flight check and
  tell me what to fix, most important first."
- **What happens:** the tool checks the Foundry link, the versions, the switches, secrets in world
  settings, names players can see and module conflicts (`get-preflight`). The dashboard also checks
  GM Actions, the player page and the Tarokka cards.
- **Tip:** the Pre-flight panel has the hand checks too; tick them as you go.

### Check an encounter

- **Say:** use the prompt `encounter-check`, or "Is the fight on the scene 'Old Bonegrinder' fair
  for the party? Suggest one change if it is too hard."
- **What happens:** Claude compares the creatures with the party (`suggest-balanced-encounter`).
- **Tip:** say what kind of fight you want: "short and scary", "a real threat", "a warm-up".

### Find monsters for a scene

- **Say:** "Find three undead of CR 1 to 3 in my compendiums for four level 3 characters. A table
  with name, CR and why it fits."
- **What happens:** Claude searches your compendiums (`search-compendium` is always on, `list-creatures-by-criteria`
  is in the **build** set).
- **Tip:** to put one in the world, switch **build** on and ask: "Add a Ghoul from the compendium
  to the world. Show me first."

### A quick NPC card

- **Say:** use the prompt `npc-improv` with the NPC's name.
- **What happens:** a short card: voice, mannerism, want, secret.
- **Tip:** it contains secrets. Keep it off shared screens.

### Describe a scene from the adventure

- **Say:** "Find the journal page about Old Bonegrinder and read it. Describe what the party sees
  as they arrive at dusk: three sentences I can read aloud, in the same tone, and nothing they
  cannot see yet."
- **What happens:** Claude finds the page (`search-journals`), reads it (`list-journals`) and writes
  the description in the chat. Nothing changes in Foundry.
- **Tip:** Claude reads the journals in your world, so the adventure has to be imported there (its
  journals in the Journal sidebar, for example from the official module or DDB-Importer). Your own
  pages work the same way, so your own quests and places get the same help. Name the mood you want:
  "eerie and quiet", "rushed", "sad".

### Draft a letter or an invitation from a villain

- **Say:** "Draft a letter from Strahd to the party, in his voice, from these points: invites them
  to dinner, mentions Thorin by name, polite but threatening. Around 120 words. Plain text."
- **What happens:** Claude writes the draft in the chat. Nothing changes in Foundry.
- **Tip:** paste the final text into a page in a GM-only journal, then reveal it as a handout (next
  recipe). Before that, ask: "Check this text for secret terms" (`check-secret-terms`).

### Stage handouts for the session

- **Say:** "Queue the page 'Letter from Strahd' in the journal 'Handouts' for the scene 'Barovia
  Village'." Add "only for Anna" to reveal it to one player.
- **What happens:** the page goes into the handout queue (`plan-page-reveal` with the action queue).
  Nothing changes in Foundry and players see nothing yet.
- **Tip:** open **📜 Handouts** (under **Advanced ▾**) on the dashboard to see the queue in order. **Remove** takes one
  off.

### Deal the Tarokka reading

- **Say:** "Deal a new Tarokka reading with the built-in roll. Show me the plan first."
- **What happens:** a plan (`plan-tarokka-import`); applied after your yes, then in **🃏 Tarokka** (under **Advanced ▾**).
- **Tip:** keep **Show cards** unticked on the dashboard while players can see your screen.

### Use a Tarokka reading you chose yourself

- **Say:** "Store this Tarokka reading: the tome is `swords-7` (Seven of Swords), the holy symbol `glyphs-master` (Master of Glyphs), the sunsword `coins-1` (One of Coins), the ally `raven` and Strahd's location `donjon`."
  Or open **🃏 Tarokka**, tick **Show cards** (the picks are on screen), press **Choose the cards**, pick the five cards and press **Store this reading**.
- **Card ids:** the tool takes ids, not names: a suit and a value (`swords-7`, `glyphs-master`, `coins-1`) for the common deck,
  or one word for the high deck (`raven`, `donjon`, `broken-one`). A name gets an error that shows the format.
- **What happens:** nothing is dealt. Each card must come from the right deck
  (common for the first three, high for the last two) and none can repeat. The previous reading is archived, and Undo brings it back.
- **Then reveal one card at a time:** in **🃏 Tarokka**, press **Reveal to players** on one position and write what the players may read.
  Nothing reaches the players until you do that, and the other four stay hidden.

> **Not sure? Ask Claude.** Ask the GM coach: "What should I prepare before a session, and in what order?" ([how to add the GM coach](gm-coach.md))

## During the session

### Answer a rules question

- **Say:** use the prompt `rules-question`, or "How does grappling work in the 2024 rules? Use only
  my Foundry books and tell me where you found it."
- **What happens:** Claude searches your compendiums and journals and names the page it used.
- **Tip:** read the page it names if the answer matters for a big moment.

### Who is in trouble?

- **Say:** "Which PCs are below half HP, and who still has spell slots?"
- **What happens:** Claude reads the characters and the combat (`get-combat-state`,
  `list-characters`).
- **Tip:** the dashboard's combat tracker shows HP bars without asking.

### Start and end a fight

- **In Foundry:** Shift+click the tokens that fight (a drag box can catch a creature in the next
  room), right-click one and click the crossed swords (**Enter Combat**) in its token menu. That adds
  every selected token to a new combat. Open the **Combat Encounters** tab and click **Roll All**
  (or **Roll NPCs**) for the initiative, then **Start Combat**. When the fight is over, click **End
  Combat** at the bottom of the tab and confirm.
- **In the dashboard:** with **GM Actions** on (**Turn on for tonight** does it), click **Start
  combat** in the Combat Tracker. It lists the tokens on the scene, ticks the player characters and
  the hostile ones, and starts the fight at round 1 with an Undo. **End combat** shows once a fight runs. See [Combat Tracker](dashboard.md#combat-tracker).
- **Tip:** the Damage / Heal and Condition buttons on a combatant, and Start and End combat, all
  need GM Actions on. If a button is greyed out it says why and has a **Turn on** next to it; the header should say "GM Actions on".

### Run a boss fight

- **Click:** **👑 Boss prompts** in the combat tracker's top line to turn it on (it shows when a
  creature with legendary actions or a lair is in the fight, and starts off).
- **What happens:** pips for legendary actions and resistances, a reminder when the lair acts, and
  an **R** mark per creature for its reaction this round.
- **Tip:** tick "in lair" on the creature's sheet in Foundry, so the lair reminder and the extra
  legendary use count.

### Show the players a picture

- **In Foundry:** click the portrait on a character or monster sheet (with the sheet's edit switch
  off), open the menu with three dots in the picture window and click **Show Players**. For a
  journal, right-click the page in the list on the left and choose **Show Players** ([the
  steps](right-now.md#show-a-picture-to-everyone)).
- **What happens:** it opens for the players who are connected now. A player with no rights to a
  monster sees the picture without a name.
- **With the Share Media module:** on the sheet, open the menu with three dots, click **Share this
  Media** and then **Validate** (**Popout**, the first icon, is already picked). It writes the actor's
  real name under the picture. To stop that, go to **Game Settings**, category **Share Media**,
  **Entity Sharing Settings**, untick **Show Entity Caption** under Actors, click **Validate** and
  answer **Yes** to the reload.
- **Tip:** after **Show Players**, someone who joins later does not see it: show it again. A Share
  Media picture shared with all users is different: anyone who missed the pop-up, also a later
  joiner, finds it in the **Media History** tab in the sidebar (reload the page if it isn't there).

### Reveal the next handout

- **Click:** **Reveal next** in **📜 Handouts**, or **say:** "Reveal the next queued handout for
  this scene."
- **What happens:** the confirm window shows the plan; after your OK the page reaches the player
  page and Foundry. The drawer ticks each player who has opened it. Tick **Show it now** first if
  you also want the page to pop up on their screens; Undo cannot close that popup.
- **Tip:** a mistake is one click to fix: **Undo** in **Recent Changes** hides it again and puts it
  back in the queue.

### Let Claude handle rolls and damage

These need the **play** set switched on.

- **Say:** "Roll a Dexterity save DC 14 for Wolf 1, Wolf 2 and Wolf 3." (`roll-saving-throws`)
- **Say:** "Roll initiative for the NPCs." (`roll-initiative-for-npcs`)
- **Say:** "Apply 12 fire damage to Wolf 2, go ahead." (`plan-actor-change`)
- **What happens:** Claude plans the damage, shows what each target takes after resistances ("Wolf
  2: 12 fire damage, 6 taken, HP 11 to 5") and applies it. "Go ahead" is your yes; without it
  Claude asks first. Healing, temp HP, conditions ("Make Test Hero prone") and spell slots work
  the same way.
- **Tip:** a mistake is one click to fix: **Undo** in **Recent Changes**. Rolls happen right away
  and cannot be undone.

### Move, light or remove tokens

- **Say:** "Move Wolf 2 two squares left, go ahead." or "Give Test Hero a torch." or "Hide Wolf 3."
  (`plan-token-change`)
- **What happens:** Claude plans it and shows where each token goes ("Wolf 2: (9,7) to (7,7), 10
  ft") or what changes. "Go ahead" is your yes.
- **Tip:** deleting a token asks twice. Its place in the encounter goes with it, and **Undo** in
  **Recent Changes** brings both back, initiative included.

### Make tokens fit a town or overland map

- **Say:** "Fit the tokens to this map's scale." or "Shrink the party to the map."
  (`plan-token-change`)
- **What happens:** town and overland maps often have squares of 20 to 200 ft, so a normal token
  looks as big as a house. Claude sizes every token (or only the ones you name) so a creature covers
  its real footprint at that scale, but never smaller than a quarter square so you can still see it.
  A normal 5 ft battle map is left as it is.
- **Tip:** **Undo** in **Recent Changes** puts the old sizes back.

### A character died

- **Say** (play set on): "Mark Kasimir as dead, go ahead." (`plan-actor-change`) Or click the
  skull (**Mark Defeated**) on his row in Foundry's Combat Tracker.
- **What happens:** the character gets the **Dead** status. The tool tracks 0 HP and death saves
  but never decides that someone is dead; that is your call.
- **Tip:** keep the actor; never delete it. The rest (Observer access for the player, the death
  log, a new character) is on [When a character dies](death-and-new-characters.md).

### Record the session in Discord

- **Type** in the Discord text channel: `/record start` when play begins, `/record stop` when it
  ends. It needs the **Manage Server** role in Discord.
- **What happens:** the recording bot records each speaker on their own track.
- **Tip:** tell the players at the start that the session is recorded. If a player says no, tell
  the person who runs the tool: they take that voice track out before the notes are made.

> **Not sure? Ask Claude.** Ask the GM coach: "What can Claude do for me during a fight, and what should I still do myself?"

## After the session

### A recap

- **Say:** use the prompt `session-recap`. Pick **players** for a spoiler-free recap to share, or
  **gm** for your own notes.
- **What happens:** Claude writes the recap from the play log.
- **Tip:** read a players recap yourself before you send it on.

### Stats per character

- **Say:** "Who dealt the most damage last session, and who went down?"
- **What happens:** Claude reads the play stats (`get-play-stats`).
- **Tip:** the same numbers are in your Obsidian session note.

### Who has seen which handout

- **Click:** **📜 Handouts** on the dashboard, or **say:** "Which revealed handouts has nobody
  opened yet?" (`list-revealed-pages`)
- **What happens:** each handout with a tick per player who opened it on the player page.
- **Tip:** a handout nobody opened is a good hook to mention next session.

### Session notes and the player recap

- **Do:** type `/record stop`, then tell the person who runs the tool that the session is done.
  The recording is turned into text on the tool admin's PC and Claude writes the notes. For now
  they start this by hand after each session; from the weekly online nights it will run by itself
  every hour.
  <!-- G2: when the hourly run is registered, flip this line and the same lines in
       after-session-notes.md step 2. -->
- **What happens:** in the session's folder, under `notes`, in Danish and English: the cleaned
  transcript, notes per scene (what happened, NPCs, loot, open threads, a "GM only" part), a
  summary for you and a draft recap for the players. With the switch "AI Tool: Session notes
  (writes)" on, they then go into Foundry by themselves: a GM-only journal in the folder
  "Session notes" with the pages Recap, GM summary and Scenes (Danish first, English below). It
  happens as soon as Foundry is open with writes on, so notes made overnight land when you next
  press "Turn on for tonight". The Live Feed and Recent Changes show it, with an Undo.
- **Tip:** read the Recap page before anyone else does. It waits in the reveal queue; press
  **Reveal next** when it is fine, and the players see it as "Last recap" on the player page.
  Revealing it, or
  **Approve without revealing** on the dashboard, marks the session approved. The recorded audio
  stays on the PC (D-097); it is only deleted if a player asks for theirs to be.

> **Not sure? Ask Claude.** Ask the GM coach: "What do I do after a session to get the recap and notes into Foundry?"

### Does my prep still fit?

- **Say:** "Compare last session with my pages for next time and list only what no longer fits,
  seven points at most."
- **What happens:** Claude reads the last GM summary and the pages ahead, and lists up to seven
  places where the table has moved past what you wrote, with the page, the line and the time. It
  changes none of your pages. "Nothing found" is a normal answer.
- **Tip:** whoever finishes the session notes with Claude also gets a note called "Passer det
  stadig?" made in your GM vault under `Prep/Sessions`. It is a trial: say if it is no use.

## When a recipe goes wrong

- **"Switch on the play set"** (or another set): Claude needs a tool that is off. Switch it on in
  the **+** menu, then **Plugins**, and ask again.
- **Claude picks the wrong token:** name it exactly ("Wolf 2") or pick it in the Tool Runner.
- **A plan is refused:** its feature switch is off, the plan is older than 15 minutes, or the thing
  changed in Foundry since. Ask for a new plan.
- **Anything else:** [Troubleshooting](troubleshooting.md).
