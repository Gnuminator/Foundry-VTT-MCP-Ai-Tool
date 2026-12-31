---
title: Player guide
description: What players see, what the tool records during play, which parts reach an AI, and how to have your data removed.
---

# Player guide

Hi! Your GM uses Foundry AI Tool next to Foundry. For you, Foundry works exactly as usual. This
page explains the extra bits: what you can see, what gets recorded, and what an AI reads. Short
how-tos are in [Using the player page](player-page.md). The player page and My character are
optional extras next to Foundry, never a replacement.

New to the table? Start with [Join the game](join.md) (the address, logging in, Discord), then
[Make your character](make-a-character.md). During play, keep the one-page
[quick card for fights](quick-card.md) at hand. Want to try the buttons first? Ask for the
[practice room](practice-room.md). Want an AI helper for your own character and the
rules? See [The D&D helper for players](dnd-helper.md), and its ready-made requests in the
[D&D helper cookbook](cookbook.md). Got a cannon, a companion or another creature? See
[Your summons](summons.md).

## What you see

**The player page.** A read-only web page. It is live on the table's home server, behind the same
kind of email-code login as the game (Cloudflare Access), so only addresses on the GM's list get
in. The GM sends you its address. During a session it shows the fight first; between sessions it
leads with the last recap, the handouts and the quests. The header names the scene, with its time of
day and weather when the scene has them. It has these parts:

- **Combat order:** who acts when, the current turn, and the round. Player characters have an HP
  bar. Monsters and NPCs show no HP numbers and no health word (the person who runs the tool can switch a rough
  one on: healthy, bloodied, critical or down), only standard conditions (like prone or frightened),
  and appear under the name you know them by, or as "Unknown creature".
- **Live Feed:** public rolls and what your characters could see happen, for example "Mira
  took 7 damage." or "Wolf 1 was hit." Private, blind and GM rolls never show here, and neither
  does anything about a creature whose name you cannot see.
- **Handouts:** journal pages the GM revealed to you, such as a letter or a map note. A handout
  revealed since the session started (or, between sessions, since the last one ended) shows a "New" mark.
- **Last recap and Quests:** the newest revealed page with "recap" in its title, and revealed
  pages with "quest" in their title, each in its own box.
- **You:** if you opened your private link (see My character below), the top of the page says
  "Your turn" or "You are up next", shows each of your characters with HP and conditions, and
  reminds you of the Constitution save when your concentrating character takes damage.
- **Roll buttons (optional extra):** you roll in Foundry as usual, from your character sheet or
  the chat. If you opened your private link, a roll the GM asks you for also shows as a button on
  this page (and on My character) as a shortcut. Skip it whenever you like: rolling in Foundry
  does the same. You only see requests meant for you.

The page is built only from what players are allowed to see. Hidden creatures, true names you have
not learned, enemy HP, GM notes and secrets never reach it.

**My character.** Your own character sheet on your phone or laptop, read-only, and up to date
during play. The person who runs the tool sends you a private link; open it once and the page remembers it on that
device (bookmark it or add it to your home screen). Keep the link to yourself: anyone with it can
read your sheet. It shows only the characters your Foundry user owns. Pick a view at the top:
**At the table** (HP, AC, slots, conditions and resources at a glance), **Paper 2024** or
**Paper 2014** (the printed sheet's order, to copy or print), or **Paper night** (a sheet to print
and write on when the table plays on paper). Like the player page, it is live
behind the email-code login.

> **Not sure? Ask Claude.** Ask the D&D helper: "What do the numbers on my character sheet mean, and what do I click when it is my turn?" ([how to set up the D&D helper](dnd-helper.md))

**Handouts in Foundry.** When the GM reveals a handout, you get a whisper from "Handout" in
Foundry's chat with its name; click the name to open the page. You can also open it in Foundry's
Journal tab.

**Your notes in Obsidian (optional).** If you keep notes in Obsidian, the server can keep a
read-only folder of your handouts, recaps, character, stats and the session log up to date on your
computer. Nothing you do there goes back. If you skip it, you install nothing. See
[Your notes in Obsidian](obsidian.md).

## What the tool records during play

While you play, the tool keeps a **play log** on the GM's side. Entries carry the Foundry user name
of whoever caused them, when Foundry says who. It records:

- dice rolls, with the dice and bonuses;
- HP changes (and which roll caused them, when it can tell), temporary HP and death saves;
- spells, features and items used, spell slots, resources, hit dice, and items gained or lost;
- conditions and effects;
- short and long rests;
- combat: start, turns and end;
- roll requests (who was asked for what);
- token moves, scene changes, XP, level and currency;
- who joined and left the game;
- chat messages with their text, including in-character, out-of-character and whispers.

The GM uses it for session notes and stats (for example damage dealt and healing received per
character). The play log stays on the machine that runs the tool; the session notes and stats made
from it are in the GM's Obsidian notes. None of it is stored in the Foundry world.

Besides the play log, the tool keeps a few other things about you. Each line says who can read it
and how it goes away:

- **Which buttons you press.** The player page, My character and Foundry itself note which
  control was used and how long a view was open. In Foundry that covers clicks on the hotbar,
  your character sheet (tabs, skills, saves, items), chat cards, the sidebar, dialogs, the combat
  tracker and keyboard shortcuts. It is counted by a fixed control name such as "inventory tab"
  or "Athletics", never by the name of an item, a character or a journal, and never what you
  type. Clicks on the map are not counted. On the player page and My character it is filed under
  the name you picked; in Foundry it is your Foundry user. The GM sees it as totals in the GM's
  Obsidian notes (most used, not used, per person and per session). Nobody else can read it. The
  GM can switch the counting in Foundry off (**AI Tool: Count clicks in Foundry**). To have it
  removed, ask the GM (see "Having your data removed").
- **That you opened a handout.** The first time you open a handout on the player page, the tool
  notes that you did, which handout and when, so the GM can see who has read it. The GM can read
  that; other players cannot. To have it removed, ask the GM, who passes it on to whoever runs the tool.
  It is removed by hand, not by the command that clears the play log.
- **Your downtime.** What you write in the Downtime box on My character. You and the GM can read it.
  You can delete your own entries yourself.
- **How fast your browser is.** While you are in Foundry, your browser notes its map frame rate,
  its delay to the server and how long the tab was hidden, one line a minute, on the GM's side. One
  person named in a setting can also see a small note beside your name when your map has been slow
  for a minute or your connection for a few minutes; nobody else sees it and you get no message. To have the lines
  removed, ask the GM.
- **Your diary.** What you save in My diary on My character. Only you can read it, not the GM and
  not the other players. You can edit or delete your own entries. If the page says diaries are kept
  in memory only, they are lost when the dashboard restarts.
- **Your portrait.** If you upload a picture on My character, the file is kept in your own folder on
  the table's server and used as your character's portrait, and as your token too, unless you
  pick "Portrait only". The upload button is there only when the GM has the feature switched on.
  The GM can see it in Foundry, and so can everyone who sees your character. You can replace it
  with a new upload, and the GM can undo it from Recent Changes.
- **Your chats with your own helper.** What you say to the D&D helper goes to Anthropic under your
  own Claude account, like any chat. The tool does not keep a copy and the GM cannot read them. You
  delete them in Claude yourself.

## Which parts reach an AI

- **Claude, when the GM asks.** The GM talks to Claude (an AI by Anthropic) in the Claude Desktop
  app. Claude then reads what it needs from the game through the tool: character sheets, chat,
  the session log or the play stats. That goes to Anthropic under the GM's Claude account. Nothing
  is sent when nobody asks.
- **The dashboard does not call an AI.** It only shows the game. It sends nothing to Anthropic on its own.
- **Session recordings, only with your yes, and only when started.** See
  [Recording and your consent](#recording-and-your-consent) below. A session is recorded only when
  someone types `/record start` in Discord. The bot then joins the voice channel and posts a
  notice, and it stops at `/record stop`. It records one audio track per person, and only while
  your microphone sends sound: when you are muted, nothing of yours is recorded.
  - The audio passes through Discord and the table's home server (the Orange Pi), which deletes
    its copy 7 days after the PC has copied it. It is kept on the PC of the player who runs the
    tool. Turning it into text (speech to text) runs on that PC, not in the cloud.
  - The text then goes to Claude, under the Claude account of whoever runs the notes step, to
    write a cleaned transcript, notes per scene and a short recap, in Danish and English.
  - The notes then go into a Foundry journal only the GM can open, and into the GM's notes (an
    Obsidian vault), which also reach the GM's own PC. The recap for players is a draft until the
    GM has read it and revealed it: then it shows up with the other handouts. Things the GM says
    that are meant for the GM only are kept out of it.

## Recording and your consent

Before the first recorded session, the player who runs the tool posts a message in Discord that
says exactly what is recorded, and each player replies yes or no in writing. No reply counts as no.

**If you say yes:** your own voice track is recorded, and only while your microphone sends sound. It
passes through Discord and the Pi (deleted there 7 days after the PC copies it) and is kept on that
player's PC. Transcripts and notes go into the GM's notes, which also reach the GM's PC.

**Training:** the recordings are also kept to train and test the table's own
speech tools, until you ask for yours to be deleted.

**If you say no:** your track is deleted after each session, before anything is turned into text, and
the notes are written without you. You can change your mind later: your tracks are deleted and the
transcripts and notes written again without you.

## How long it is kept

For the campaign. When the campaign ends, the GM decides what to keep. Recorded audio is kept
until you ask for yours to be deleted (see [Recording and your consent](#recording-and-your-consent)).
The transcript and the notes stay with the rest of the campaign notes.

## Having your data removed

Ask the GM at any time, for example for the chat you wrote or everything recorded under your user
name. The GM passes it on to whoever runs the tool, and one command removes it from the play log;
the session notes are then rebuilt without it. The button records are removed the same
way; the handout record is removed by hand. Your downtime and diary you can delete yourself on My
character, and you can replace your portrait with a new upload. For a recorded session, the GM can delete your audio track and have the transcript and notes
written again without it. What Claude already read when the GM asked it something has gone to Anthropic and cannot be
pulled back by the GM.
