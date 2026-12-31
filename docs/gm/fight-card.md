---
title: During a fight
description: One page to keep open during a fight. Start it with the right tokens, see whose turn it is, undo a wrong click, ready an action, and when Guidance and Gnomish Cunning count.
---

# During a fight

Keep this open while you fight. Words in **bold** are on the screen.

## Fight here

The quickest way (the [GM windows](gm-windows.md) must be on, as they are in a new world).

1. Click an empty spot on the map, so nothing is selected.
2. Right-click a token and click **Fight here**, the button beside the crossed swords. It is also in
   the **AI Tool** group on the left.
3. The window ticks the heroes and the creatures they can see within 60 ft (walls and closed doors
   block). Hidden, invisible and dead ones are left out. Orange rings show the ticked tokens, on your
   screen only. Tick and untick as you like, or select two or more tokens first to take exactly
   those.
4. Click **Set up the fight**. The monsters roll initiative and each player clicks the d20 on their
   own row.
5. Click **Start Combat**.

To try it first, ask Claude to set up a **practice fight** (the switch **AI Tool: Room setup
(writes)** must be on). It makes a scene with four practice heroes, a dummy and a lurker hidden
behind a closed door. To open it, go to the **Scenes** tab, right-click **Practice fight** and
choose **View**. Practice stays out of the play log.

## Start the fight

1. Click an empty spot on the map, so nothing is selected.
2. Shift+click only the tokens that fight. Do not drag a box: it can catch a creature in the next
   room.
3. Right-click one of them and click the crossed swords (**Enter Combat**).
4. Open the **Combat Encounters** tab. Read the names. Wrong one? Right-click its row, **Remove
   Combatant**.
5. At the top of the tab, click **Roll NPCs** (hover an icon to see its name). Each player clicks
   the d20 on their own row.
6. Click **Start Combat**.

A creature joins late: select only that token, right-click it, crossed swords.

## Whose turn it is

The highlighted row is up, and an orange ring marks the token. Creatures of one kind share a row:
click it to see each one. The arrows at the bottom are **Next Turn** and **Previous Turn**. Done
fighting: **End Combat**, **Yes**.

## Can a player see it?

Right-click the creature: a face for each player under the menu says who sees it now. See
[Who can see this creature?](who-sees-this.md).

## Undo a wrong click

- **Turn went too far:** **Previous Turn**.
- **You moved a token by mistake:** Ctrl+Z (your own last move).
- **Wrong hit points, condition or effect:** click the wand at the bottom of the left toolbar
  (**AI Tool**), then the clock icon (**Changes**). Find the line, click **Undo**, check what it will
  put back and click **Undo** again. A dice roll cannot be undone.

## Close windows with the X

Escape closes every open window at once. Use the **X** at the top right of the window.

## Ready an action

There is no button. The player says aloud, on their turn, what they wait for and what they will do
("if it comes through the door, I attack"). Remember it. When it happens, they use their Reaction:
they click the attack or spell as usual. It is lost at the start of their next turn.

A spell: its slot is spent when it is readied, but the sheet does not know about Ready. When it
happens, they click the spell once. If it never happens, they mark one slot of that level as used
on their sheet. While they hold it they need Concentration. Only spells with a casting time of an
action can be readied.

## Bless and other buffs

A player who targets friends and casts gives them the effect at once; you do nothing. With nobody
targeted their card shows the party's faces, and you can click the same faces. A gold face has the
buff: click it to take it off. When the caster's Concentration ends, it goes from everyone. In the
wand (Changes) a cast with targets is one change and each clicked face is its own; the spell slot and
Concentration are separate changes. Turn it off in the module settings: **Spell buffs: give them from
the cast card**.

## Guidance and Gnomish Cunning

| What            | Counts on                                                 | Not on                             |
| --------------- | --------------------------------------------------------- | ---------------------------------- |
| Guidance        | Ability checks with the one skill the caster chose (+1d4) | Saving throws, attacks, initiative |
| Gnomish Cunning | Intelligence, Wisdom and Charisma saving throws           | Ability checks, other saves        |

Gnomish Cunning gives Advantage, and the character sheet adds it by itself.
