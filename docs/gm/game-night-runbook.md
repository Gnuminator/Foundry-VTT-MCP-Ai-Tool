---
title: Game night runbook
description: One page for the night itself, what to do when Foundry, a player, Claude, the dashboard or the home server fails, and when to call for help.
---

# Game night runbook

Keep this page open on game night. Each problem has what to do in the first two minutes and when
to call for help. The longer explanations are in [Troubleshooting](troubleshooting.md). For
everyday things while playing (show a picture, a black screen, a torch, a fight), open
[Right now](right-now.md).

**The rule for every problem: the game is Foundry.** If Claude, the dashboard, the notes or the
recording stop working, keep playing in Foundry and fix it at the break or after the session.
Nothing the table needs depends on them: you can do every change by hand in Foundry, and the
dashboard's change history still has its Undo when it comes back.

**Who to call:** the person who set up the tool (the tool admin below) is on standby on game
night, at the table or in Discord voice. Call them in voice or with a Discord direct message. You don't need to
solve technical problems yourself.

## Before you start (15 minutes before)

About two hours before, the tool admin can get a one-line **game-day brief** on their own PC or phone
(pre-flight result and what to open first) and tells you if something is red. It only reads, and it is a
heads-up: the pre-flight check below is still the real one.

- [ ] Open the game's address and join as your GM user. Check the player list at the bottom left.
- [ ] Do the [Before each session](before-session.md) checklist (pre-flight, Turn on for tonight).
- [ ] When play begins, check that the dashboard header says "Session since". **Turn on for
      tonight** has then already started the session: leave **End session** alone until play ends.
      If it does not say so, click **Start session**. It turns on GM Actions and every **Turn on for
      tonight** switch in one click.
- [ ] Join Discord voice. Start the recording with `/record start` only if every player has said
      yes to recording. (`/record` needs the **Manage Server** role in Discord.) If someone has not
      said yes, tell the tool admin before the notes run: they take that voice track out.

Playing at someone else's place? Run the check and use the pack list in
[A night at someone else's place](away-night.md) the day before.

## Foundry does not load for you

1. Reload the page (F5). Then try another browser, or a private window.
2. Ask in Discord whether the players get in. If they do, the problem is your computer or browser:
   try another device. If nobody gets in, see [The server is down](#the-server-is-down).

## One player cannot connect

1. Send them [Join the game](../player/join.md); its table at the bottom covers most cases (no
   email code, wrong user name, small screen).
2. Asked for a password: they picked the wrong user. Player users have no password; tell them to
   pick their own name.
3. Their email never gets a code: their address is not on the access list. Call for help; that
   list lives in Cloudflare, not in Foundry.
4. While they wait, the others play on. The player can follow in voice and roll real dice; you
   enter their results by hand.

## Foundry is slow for everyone

1. Ask everyone to reload (F5). Close heavy scenes and stop animations or music you don't need.
2. If it stays slow for more than ten minutes, call for help at the next pause.

## Claude does not answer, or its tools fail

Keep playing: do the change by hand in Foundry.

- **"Usage limit" message:** both the free plan and Pro have a limit per five hours and one per
  week. It resets by itself; until then, play without Claude. See [Claude Free or Pro](claude-plans.md).
- **Claude says a tool set is off:** switch it on in Claude Desktop's **+** menu, then **Plugins**
  (see [Asking Claude](asking-claude.md#tool-sets-which-switches-to-turn-on)).
- **A connector added by web address says it is not connected:** open **Settings**, **Plugins**, pick
  it and press **Connect** to sign in with your email again. If it still fails, see
  [Connect Claude by web address](connect-claude-web.md#if-something-does-not-work).
- **A change shows an error but may have gone through:** after a long wait Claude can show an error
  (a 524) although the change landed. Open **Recent Changes** in the dashboard before you ask again.
- **Every tool call fails:** Claude has lost its link to the game. At the break, quit Claude Desktop
  fully and start it again. If that doesn't help, call for help after the session.

> **Not sure? Ask Claude.** Ask the GM coach: "Claude stopped answering during play. What can I still do, and what do I do about it at the break?" ([how to add the GM coach](gm-coach.md)) The coach answers even when the game does not: its full pages come from the server, but if that fails it still has this runbook and the troubleshooting page built in, and says so.

## The dashboard does not load or loses its connection

Keep playing in Foundry. At the break, reload the dashboard page. If it still says
"Connection lost, reconnecting…" or "Connection closed: reload the page", call for help after the session. Changes made meanwhile can still be undone
later from **Recent Changes**.

## GM buttons are greyed out in the middle of the night

The greyed controls show the reason and a **Turn on** button next to them: one click turns
everything on again. In the dashboard header, **GM Actions off: Turn on** opens the list of switches
with the same **Turn on** button. Leave the header's session button alone: with a session running it
reads **End session** and would end it. It happens when the dashboard was restarted, because a
restart turns GM Actions off. Nothing is lost. If the buttons stay grey, keep playing in Foundry and
tell the tool admin at the break.

## An "update available" banner shows up

You may see it on the dashboard (a banner at the top, or **Update available** in the **Versions**
panel) or at the end of a Claude answer. Ignore it tonight. Updates are not for game night: the
tool admin does it the day before, or you do it after the session. The pre-flight row **Claude Desktop connectors are up to date** tells you if your own client is
old. The steps are in [Update the client](connect-claude-desktop.md#update-the-client).

## Foundry shows a setup or admin screen

Something that looks like Foundry's setup page (a list of worlds, or a request for an admin
password) means the world is not running. Do not click anything and do not type a password. Call
the tool admin right away, then follow [The server is down](#the-server-is-down) while you wait.

## The game is paused

A "game paused" banner on the screen means someone pressed Space. Nothing is broken. Players cannot move their
tokens until you press Space again. See [the Foundry screen tour](../foundry/screen-tour.md#pause).

## The recording bot left or stopped

Type `/record status` in Discord. If it is not recording, type `/record start` again. A gap in the
recording only means the notes miss that part. Not worth stopping the game for.

## The server is down

**You see:** nobody can open the game's address, or Foundry stops for everyone at once and does
not come back after a reload.

There is no spare address for an online night. The tool admin tries to bring the server back, and
that is all you can count on.

1. Tell the players in Discord: "The server is down, we take a break."
2. Call the tool admin right away. They try to bring the server back.
3. When it is back, everyone reloads the same address and logs in as usual. The first visit may ask
   for an email code again.
4. Anything that happened in the last minutes before the crash may be missing. Check hit points,
   spell slots and items with the players and set them by hand. Your chat log and the players'
   memories are the record.
5. If the server is not back within about 30 minutes, play on in Discord with real dice, or end the
   night early.

When you play at a table in person, the tool admin has a backup plan with a new address on their
own PC. It does not reach players who join online, so do not wait for one on an online night. The
tool admin's steps are in [Plan B](../dev/PLAN-B.md).

> **Not sure? Ask Claude.** Ask the GM coach: "The server is down in the middle of the game. What do I tell the players, and what do I check once we are back?" With the server down the coach cannot load its full pages. It answers from this runbook and the troubleshooting page, which come with it, and tells you when it is going from general knowledge instead. It cannot see or change your game.

## When to call for help

- Right away: the server is down; nobody can log in; Foundry shows an error about the world or the
  database.
- At the next break: a player still cannot connect after the steps above; Foundry stays slow.
- After the session: Claude or the dashboard did not work; anything you fixed by hand that you
  want checked.

## After the session

- [ ] Do the [After each session](after-session.md) checklist. If you recorded, type `/record stop`
      in the Discord text channel first.
- [ ] Write in Discord what broke and when, even if you fixed it. It helps the tool admin find the
      cause.
