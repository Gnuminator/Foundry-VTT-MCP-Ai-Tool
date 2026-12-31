---
title: Before each session
description: A short checklist for the GM before a play session starts.
---

# Before each session

Do these in order, about 15 minutes before the players join. Each item is one action. The
dashboard runs on the table's home server (the Orange Pi), so there is nothing to start and no
terminal to open. You need two addresses from the tool admin: the game's and the dashboard's.

:::tip
**Do this as a quest.** [Quest: before a session](before-session-quest.md) is this checklist as
four stages with times.
:::

## Start everything

- [ ] Start **Claude Desktop**. It connects to the bridge on the Pi.
- [ ] Open Foundry in your browser, launch the world, and join as your GM user.
- [ ] Open the dashboard address on your second screen. Cloudflare may ask for an emailed code
      first, the same as when you join the game.
- [ ] Look at the header of the dashboard: the **✈ Pre-flight** button should say "ready" or "N to fix", and no
      "Connection lost" mark should show. If there is one, or Pre-flight's first line says Foundry is
      not connected, see [Troubleshooting](troubleshooting.md).

## Run the pre-flight check

- [ ] In the dashboard header, click **✈ Pre-flight** (in the Before view the panel is
      already on the page). Fix everything marked ✗ and look at each **!**. Most of the rest of
      this page is also in the Pre-flight panel's "Check by hand" list (not the GM windows check).

> **Not sure? Ask Claude.** Ask the GM coach: "What does the Pre-flight check look at, and what should I do about a ! or a ✗?" ([how to add the GM coach](gm-coach.md))

## Turn on what tonight needs

- [ ] In the Pre-flight panel, click **Turn on for tonight**. One click turns on "Allow Write
      Operations", "AI Tool: Handouts (writes)", "AI Tool: Live play (writes)", "AI Tool: Party
      (writes)", "AI Tool: Tarokka (writes)" and **GM Actions**. The chips under the button show
      each switch; a message says what it turned on. **End session** turns off again what Turn on for
      tonight turned on, and **GM Actions**. It also starts the play session if none is running, so
      the dashboard header shows **End session** from then on.

- [ ] Check the [GM windows](gm-windows.md) are on: in Foundry, open the **Settings** tab, **Game
      Settings**, category **Foundry AI Tool**, and tick **AI Tool: GM windows** if it is not
      ticked, then **Save Changes**. The Combat, Fight here, Party, Session, Scene and Loot buttons then show in the AI Tool group
      of the scene controls. A world that was saved earlier may have it off.

- [ ] Once, before session 1 (only with the module Dice So Nice): pick your own dice, **AI
      Tool: The Veil (campaign look)** or **AI Tool: Neutral**: **Game Settings**, **3D Dice
      Settings**, tab
      **Appearance**, **Theme**, **Save**. Every player picks their own the same way; there is no
      table-wide default. See [Themed dice](features.md#themed-dice).

> **Not sure? Ask Claude.** Ask the GM coach: "What does Turn on for tonight switch on, and is it safe to leave on during play?"

## Check what players will see

- [ ] Scenes tab (map icon), click the scene you start on, **Basics** tab: give it a **Navigation
      Name** if its real name is a spoiler. Click **Save Changes**.
- [ ] Creature names: by default Foundry hides a creature's name from players, so the player page
      shows "Unknown creature". For each creature whose name the players already know: open the
      actor (Actors tab), click **Prototype Token** in the sheet's header, **Identity** tab, set
      **Display Name** to **Hovered by Anyone**, and save. Tokens already on the map keep their old
      setting: right-click each one, click the gear (tooltip **Open Configuration**), and set it
      there too.
- [ ] Hide tokens players should not know about yet: right-click the token, click the eye button
      (tooltip **Hide**).
- [ ] Open the player page in a second tab (the dashboard address with `/player` at the end), and check the combat
      order, feed and handouts show nothing you want to keep secret.
- [ ] Handouts: check that every page in your handouts journal is set to **None** unless you
      revealed it (open the journal, right-click a page, **Configure Ownership**). The steps are in
      [Revealing a handout](dashboard.md#revealing-a-handout).
- [ ] In the Tarokka drawer (🃏 **Tarokka**, under **Advanced ▾**), make sure **Show cards** is not ticked.

> **Not sure? Ask Claude.** Ask the GM coach: "How do I make sure my players only see what they should before the game starts?"

## Prepare

- [ ] In Claude Desktop, run the prompt `prep-next-session` (add a `focus` if you have one).
- [ ] In Obsidian, read last session's note (folder `Campaigns/<world id>/AI Tool/Sessions/`).
- [ ] Put Claude Desktop, the dashboard and Obsidian on the screen players cannot see, and never
      share those windows in Discord or a video call.

## When play begins

- [ ] Check that the dashboard header says "Session since" and the time, and leave **End session**
      alone until play ends. If it does not say so, click **Start session** in the header (or
      **Start the session log and GM Actions** in the Pre-flight panel).

Next: [after each session](after-session.md).
