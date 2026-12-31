---
title: Right now
description: The page to open while you are playing. Show a picture, fix a black screen, light a torch, hide a name, start a fight, and the other things that come up at the table.
---

# Right now

Open this while you play. Each problem has a few steps; do them in order. Words in **bold** are on
the screen. If Foundry itself is down, or Claude or the dashboard fails, use the
[game night runbook](game-night-runbook.md).

## Show a picture to everyone

1. Open the picture in its own window: click a portrait on a character or monster sheet (with the
   sheet's edit switch off). For a picture or text in a journal, open the journal instead.
2. In the picture window, open the menu with three dots (top right) and click **Show Players**. In a
   journal, right-click the page in the list on the left, choose **Show Players**, leave **Configure
   Ownership** on **No Change** and click **Show Players**.
3. Someone who joins later does not see it: do it again.

A player who has no rights to a monster sees its picture without a name. A journal shows its own
name and page names, so check them first. If you use the **Share Media** module instead: it writes
the actor's real name under the picture (unless **Show Entity Caption** is off), and the pop-up
reaches only the players who are connected right now. If you shared it with all users, anyone who
missed it, also someone who joins later, opens the **Media History** tab in the sidebar and clicks
the picture (reload the page if it isn't there).

## A player sees only black

1. Is their map the active one? Open the **Scenes** tab, right-click the scene and choose
   **Activate**.
2. Do they have a token on the map, and do they own that character? Right-click the character in the
   **Actors** tab, **Configure Ownership**, set the player to **Owner**, **Save Changes**.
3. Right-click their token, click the gear (**Open Configuration**), tab **Vision**, tick **Vision
   Enabled**, **Update Token**.
4. A dark map with no light stays black. Give the token a torch (below), or light the whole map:
   right-click the scene, **Edit**, tab **Visibility**, tick **Global Illumination**, **Save
   Changes**.

## Light a torch

1. Right-click the token, gear (**Open Configuration**), tab **Light**.
2. Under **Light Radius (ft)** set **Dim** to 40 and **Bright** to 20. **Update Token**.

It lights this token on this map only. On a new map, do it again. Faster for several tokens: with the
play set on, ask Claude "Give these three tokens a torch" and say yes to its plan.

## Can they see it?

Right-click the creature and look at the faces under the menu: green **Sees it now**, grey **Has not
seen it**. More: [Who can see this creature?](who-sees-this.md).

## Hide a name

- **A creature's name:** right-click its token, gear (**Open Configuration**), tab **Identity**. Give
  **Token Name** something neutral ("Stranger") and set **Display Name** to **Never Displayed**.
  **Update Token**. Do it before the fight starts: chat and the turn order use the token's name.
  Lines and rolls that Claude makes for a creature can still use its real name, so roll in Foundry if
  that matters.
- **A whole token:** right-click it and click the eye (**Hide**). Players do not see it until you
  click again.
- **A scene's name:** **Scenes** tab, right-click the scene, **Edit**, tab **Basics**, type a
  **Navigation Name**, **Save Changes**. Players see that instead of the real name.

## Start a fight

More for the whole fight (undo, ready an action, Guidance): [During a fight](fight-card.md).

1. Shift+click each token that fights. A drag box can catch a creature in the next room.
2. Right-click one of them and click the crossed swords (**Enter Combat**). All selected tokens join.
3. Open the **Combat Encounters** tab. Click **Roll NPCs**; each player clicks the d20 on their own
   row. (**Roll All** rolls for everyone.)
4. Click **Start Combat**. **Next Turn** moves on. When it is over, **End Combat**, **Yes**.

Do not click **Create Combat** (the plus button): that fight is empty, and **Start Combat** then runs
round 1 with nobody in it.

## Claude refuses to translate a text

Ask for a short retelling in Danish (or your language) in Claude's own words, one box of text at a
time. Do not tell Claude the text is free to copy.

## The TV is black

1. Is the TV on? Check that its power strip is switched on, then the TV's input (HDMI).
2. Is the TV viewer running on its computer? See [The TV at the table](tv-table-viewer.md).
3. In Foundry, right-click the scene and **Activate** it: the TV follows the active scene.
4. The TV shows the map but it is dark: with the admin set on, ask Claude "Give Table Observer on
   the party characters" and say yes.

## Recording

- **Online:** in the Discord text channel type `/record start` (it needs the **Manage Server** role).
  `/record status` shows if it runs, `/record stop` ends it. Only start when everyone has said yes.
- **At a table:** use a recorder without a time limit (Audacity is free). Windows Sound Recorder
  stops saving at 3 hours without telling you. At each break, check that the file is there and has
  grown. Only record when everyone has said yes.
