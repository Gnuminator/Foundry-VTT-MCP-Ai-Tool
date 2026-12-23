---
title: After each session
description: A short checklist for the GM after a play session ends.
---

# After each session

Do these right after the players leave, while Foundry and the dashboard are still open. Each item
is one action.

## Close the session

- [ ] Look through **Recent Changes** in the dashboard. If a change should not stay, click its
      **Undo** (GM Actions must be on for that, so do this before the next step).
- [ ] In the dashboard header, click **End session**. It should now say "No session". It also turns
      off what **Turn on for tonight** turned on, and **GM Actions**. If the admin has set up the
      Discord post, the bot posts the player page link in its channel within a couple of minutes.
- [ ] If the dashboard header still says **GM Actions on**, click **End session** (it turns GM Actions off).
- [ ] In the Tarokka drawer (🃏 **Tarokka**, under **Advanced ▾**), untick **Show cards** if it is ticked.
- [ ] If you recorded the evening, type `/record stop` in the Discord text channel. Type
      `/record status` to check that it has stopped. (`/record` needs the **Manage Server** role in
      Discord; if Discord says you may not use it, ask the person who runs the tool.)

> **Not sure? Ask Claude.** Ask the GM coach: "What does End session do, and how do I undo a change from tonight that I do not want to keep?" ([how to add the GM coach](gm-coach.md))

## Switch features off

- [ ] In Foundry: Settings tab (gear icon), **Game Settings**, category **Foundry AI Tool**. Switch
      off the "AI Tool: … (writes)" features you do not need until next time. Click **Save
      Changes**. Undo still works with a feature off.

## Recap and notes

- [ ] In Claude Desktop, run the prompt `session-recap` (`audience` gm) for your own summary.
- [ ] If you share a recap with the players, run `session-recap` with `audience` players, and read
      it before you send it on.
- [ ] If the evening was recorded on Discord, the notes and a draft player recap come from the
      recording, not from the `session-recap` prompt. Read them under **Session notes** in the
      After view ([Session notes (After)](dashboard-panels.md#session-notes-after)) before you
      approve them. The whole path, including how the recap reaches the players, is in
      [After a session: notes](after-session-notes.md).
- [ ] In Obsidian, open this session's note (`Campaigns/<world id>/AI Tool/Sessions/`) and check it
      has the evening's events and stats.
- [ ] Write your own notes in your own files (for example in `Campaigns/<world id>/Prep/`), not in
      the notes the tool generated. A generated note you edit stops updating.

> **Not sure? Ask Claude.** Ask the GM coach: "How do I get a recap of tonight's session for myself and one I can share with the players?"

## The players' own vaults (optional)

Each player can have their own Obsidian vault that holds only what they may see: the handouts you
revealed to them, their own character, and the public session log. The dashboard keeps one folder
per player up to date (about once a minute) and rewrites a folder only when something in it
changed. Edits made inside a player's folder are lost on the next update.

- To turn it on, set `FOUNDRY_AI_PLAYER_VAULTS_DIR` to a folder before you start the dashboard.
  Each player gets `<folder>/<player name>/`. Without it, nothing is written.
- To give the players a recap, reveal it as a handout with "Recap" in its title. It lands in the
  vault's `Recaps/` folder, and the player page shows it as "Last recap". The session notes
  journal itself never goes into a player vault.
- Sharing the folders with the players comes with the Orange Pi setup (a send-only share per
  player). Until then the folders stay on the computer that runs the dashboard.

> **Not sure? Ask Claude.** Ask the GM coach: "What is a player vault, and what can my players see in it?"

## Before you shut down

- [ ] Leave Foundry (Settings tab, **Log Out**) or close the Foundry tab.
- [ ] Close the dashboard tab. The dashboard and the bridge keep running on the Pi; nothing to stop.
- [ ] Quit Claude Desktop if you are done.

(On the builder's own PC the dashboard runs in a terminal window: press Ctrl+C there.)

## Back up after the session

The Pi copies everything by itself in the night, so until then tonight's play is on one disk only.
This takes a few minutes and needs a login to the Pi (SSH), so the GM does not do it: tell the person
who runs the tool that the session is over. They do this from the PC that holds the backups.

**Did something break during play** (a world that will not open, things that are gone)? Say so to
the person who runs the tool, and skip this step: they restore first. A backup now would save the
broken world as the newest copy.

- [ ] Check that everyone has left Foundry, you too. The backup waits while anyone is online.
- [ ] Start the Pi's backup. Foundry stops for a minute or two and starts again, and the command
      ends when the backup is done:

      ssh foundry-pi systemctl start foundry-backup.service

      If it has not ended after a few minutes, someone may still be online. The command then waits
      for up to 3 hours without printing anything, and Ctrl+C on your PC does not cancel the backup.
      To cancel it:

      ssh foundry-pi systemctl stop foundry-backup.service

- [ ] Copy it to the PC (PowerShell):

      Start-ScheduledTask -TaskName 'Foundry Pi restic copy'

- [ ] After a few minutes, check that the copy arrived. The line should end with
      `newest snapshot` and a time from tonight:

      Get-Content E:\PiBackup\restic-last-success.txt

## If a player asks for their data to be removed

One command removes a player's records from the bridge vault: every roll, change and chat message
under their Foundry user name, and the dashboard usage records. It is not an AI tool on purpose:
Claude cannot delete anyone's data.

You do not run this yourself: pass the request on to whoever set up the tool. It needs a terminal
on the machine that runs the bridge (the Orange Pi, when the game is hosted there). For them:

1. Stop the bridge (the bridge keeps writing these logs while it runs). On a PC, quit Claude
   Desktop; the command refuses until the bridge has stopped. On the Pi the bridge is a container:
   stop it with `docker stop foundry-ai-tool-pi-bridge-1` and start it again after step 4 with
   `docker start foundry-ai-tool-pi-bridge-1`. The command cannot see a container, so it does not
   refuse for you there: stop the bridge first.
2. Open a terminal in the tool's folder. Find the world id with `npm run vault -- worlds`.
3. See what would go, without changing anything:
   `npm run vault -- forget-user <world id> <user name> --dry-run`
4. Remove it: the same command without `--dry-run`. To remove only the chat they wrote and keep
   their rolls in the stats, add `--chat-only`.
5. The Obsidian notes catch up by themselves: when the bridge writes the GM vault (always on the
   Pi), it renders them again the next time anything happens in the world. To rebuild them at
   once, or when the bridge does not write a vault, run `npm run obsidian -- export`. Notes that
   are no longer produced move to Obsidian's `.trash` folder; empty it. A note you edited by hand
   is kept as it is: check it.

The user name is the Foundry user name, not the character name (`Player`, not `Test Hero`); the
Foundry user id works too. What Claude already read when you asked it something has gone to
Anthropic and cannot be pulled back.

Next time: [before each session](before-session.md).
