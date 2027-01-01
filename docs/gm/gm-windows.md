---
title: The GM windows
description: Small windows inside Foundry (Fight here, Combat, Party, Session, Scene, Loot) that keep what you look at most during play next to the map, where they live and what each one is for.
---

# The GM windows

During play you keep glancing at the same few things: whose turn it is, how hurt the party is,
whether the session is marked as running, what the light and weather are. The dashboard shows
all of that, but it lives in another browser tab. The **GM windows** put the same things in small
windows inside Foundry, right next to the map, so you can run a whole scene from one screen.

They are **only for you**. Players never see them, and nothing is sent to players when you open one.

![GM windows open next to the map](../images/guides/gm-windows-overview.png)

## Turn them on or off

The windows are on by default in a new world. A world where the module settings were ever saved
may still have the switch off, and you can turn it off yourself if you do not want the buttons.

1. Click the gear icon in the sidebar (the **Settings** tab), then **Game Settings**.
2. Pick the category **Foundry AI Tool**.
3. Tick **AI Tool: GM windows** (or untick it to hide the buttons) and press **Save Changes**.

![The GM windows switch in Game Settings](../images/guides/gm-windows-setting.png)

The buttons appear at once, without reloading. Unticking the switch closes every open window.

## Put a window on a second screen

Tick **AI Tool: GM window pop-out** in the same module settings (it is off to begin with) and each
window gets a menu button (three dots) in its title bar with **Detach Window**. That moves the
window into its own browser window, for example on a second monitor or a tablet, and it keeps
updating there. Your browser may ask to allow pop-ups the first time.

## Where the buttons are

On the left edge of the map, the scene controls have a group called **AI Tool** (the wand icon at the
bottom). Click it and a second column opens with one button for each window, in this order: Changes,
Handouts, Tarokka and Tarokka table (these four are always there), then **Notice** (see [Notice](notice.md)), **Combat**, **Fight here**, **Party**, **Session**, **Scene** and **Loot**. A **Live** button comes last when "AI Tool: Live window" is on (see [The live views](live-views.md)). Hold the mouse over a button to see its name.

![The AI Tool group in the scene controls](../images/guides/gm-windows-buttons.png)

Click a button to open the window (clicking it again brings an open window to the front); the cross
in the window closes it. Each window opens in its own spot so they do not cover each other. You can
drag and resize them like any Foundry window.

## Fight here

Every creature on the scene, each with a tick box. The window ticks the heroes and what they can see
within 60 ft (walls and closed doors block), or exactly the tokens you selected if you selected two
or more. Orange rings show the ticked tokens on your screen only; hold the mouse over a name to
find its token. **Set up the fight** puts the ticked ones in one encounter and rolls initiative for
the monsters. You then click **Start Combat** as usual. The same button is also on every token, next
to the crossed swords. See [During a fight](fight-card.md#fight-here).

## Combat

![The Combat window](../images/guides/gm-window-combat.png)

The combat order of the running combat: the round, the initiative, and for each creature the hit
points (a green bar, with temporary hit points in brackets), conditions, and marks for **Defeated**
and **Hidden** (a hidden creature is hidden from the players, you still see it here).
The creature whose turn it is has an orange frame.

The **Previous turn** and **Next turn** buttons do exactly what the arrows in Foundry's combat
tracker do. They show only once the combat has started. With no combat running, the window says so.

When you ask Claude (or the dashboard's combat strip) to advance the turn or set initiative right
after an AI damage change, wait a second or two first. Foundry can add Unconscious a moment after
the hit points drop, and a turn change in that gap makes the late condition count as a separate
change, so undoing the damage leaves Unconscious on the character. The Next turn button in this
window is not affected.

When to use it: when the table is waiting on you, so the order and who is bloodied are one glance away.

> **Not sure? Ask Claude.** Ask the GM coach: "What do the GM windows show, and how do I run a fight from the Combat window?" ([how to add the GM coach](gm-coach.md))

## Party

![The Party window](../images/guides/gm-window-party.png)

One card per player character: hit points, armor class (AC), passive Perception (PP), level, current
conditions and the spell slots left. It only lists characters that a player owns, so a monster or an
unowned test character never shows up. It updates by itself when hit points or conditions change.

**Asking for rolls.** A bar above the cards picks the roll (an ability check, a saving throw or a
skill), an optional DC, advantage and Public. **Ask** on a card sends that one character the request;
the button under the bar (**Group save** for a saving throw, **Ask everyone** otherwise) sends it to
every character in the list. Players click the roll card in the chat as usual. The results list under
the bar fills in as the rolls come, per character, with "passes" or "fails" when you gave a DC. Only
the roll you asked for counts: a different save, a skill or an attack by the same character does not
fill the row. A bare typed dice roll by that character, such as `/r 1d20`, does fill it, so tell the
players to click the card. The requests are logged like any other roll request, so the recap and stats
see them.

The buttons are grey, with the reason, while "AI Tool: Allow Write Operations" is off.

When to use it: when you plan a fight or an ambush and want to know what the party can take, and when
somebody asks "what is my passive Perception again".

> **Not sure? Ask Claude.** Ask the GM coach: "How do I ask my players for a roll from the Party window?"

## Session

![The Session window](../images/guides/gm-window-session.png)

Whether a play session is **open** or not, since when, and when anything last happened. The button
starts or ends the session marker, the same one as in the dashboard. The marker only writes a line
into the session log (that is what Claude's recap is built from); it changes nothing in the game, and
you can start or end it again whenever you like.

The window needs the AI Tool to be connected (the dashboard's **✈ Pre-flight** says "Foundry connected"). If it is
not, the window says "The AI Tool is not connected right now" instead of staying empty. **Refresh** asks again at once; it also
checks for itself every fifteen seconds.

When to use it: start the session when play begins and end it when you stop, so the log and the
recap cover the right stretch.

> **Not sure? Ask Claude.** Ask the GM coach: "Why should I start and end the session marker, and what happens if I forget?"

## Scene

![The Scene window](../images/guides/gm-window-scene.png)

The scene the table is looking at: its name, how dark it is (daylight, dusk, dark or pitch dark, with
the darkness percentage), whether the scene has global light, the weather, and which sounds are
playing from your playlists. It only shows; to change the mood, ask Claude ("make it dusk and start the
rain") or use the dashboard.

When to use it: to check what the players are seeing and hearing without opening the scene
configuration.

## Loot

![The Loot window](../images/guides/gm-window-loot.png)

What the party is carrying in treasure. A card for each player character with their coins (and what
the coins come to in gold pieces) and their treasure items, with a total for the whole party at the
top. It updates by itself when someone gains or spends coins, or an item is added or removed.

Only items that are marked as treasure count: on the item's sheet, set **Loot Type** to Art Object,
Gemstone, Treasure or Trade Good. Ordinary adventuring gear (a crowbar, a bedroll) is left out, so
the window is not a list of everything in the backpack. The window only shows; to hand out loot at
the table, make a pile with Item Piles ([Giving out loot with Item Piles](loot-with-item-piles.md)),
or ask Claude ("give Thorin 50 gold and a ruby") and confirm the change it plans.

When to use it: after a fight or a treasure room, to see what the party has now and who holds it.

## If something looks wrong

- **No AI Tool group at all:** the switch is off (see Turn them on or off above), or you are not logged in as the GM. Players never
  get the group.
- **A message at the bottom says the GM windows are off:** the switch is off. Turn it on again in
  the settings.
- **Combat or Party is empty:** no combat is running, or no character is owned by a player yet. The
  window tells you which.
- **Session shows an error:** the AI Tool is not connected. See [Troubleshooting](troubleshooting.md).
- **Nothing changes in a window:** close it and open it again. Combat, Party and Scene read Foundry's
  own data and redraw within a moment of a change; Session asks the AI Tool and checks every fifteen
  seconds, or at once when you press Refresh.

More on the other parts of the tool: [the dashboard](dashboard.md) and
[features and when to turn them on](features.md#gm-windows).
