---
title: The D&D helper for players
description: Connect Claude to your Foundry player connector by its web address (or as an extension), then build, level up and check your own character and look up rules, step by step.
---

# The D&D helper for players

This guide gets you from nothing to a working D&D helper: a Claude chat that can read **your**
character in Foundry and look things up in the books our table uses. It is written for someone who
has never used Claude with Foundry, so go slowly and do the parts in order.

There are two ways to connect it. **Start with the web address way**: it takes about five minutes,
needs no file and works on the free Claude plan, on Windows, Mac or in a browser. The extension way
comes second, for when the web address way does not work for you.

The helper is **optional**. Everything it does you can also do by hand in Foundry, and the game
works the same without it.

## What it is, in one minute

Claude is an AI assistant from Anthropic. Out of the box it knows nothing about our game. A
**connector** changes that: it lets Claude ask our Foundry for a few things, and only about **you**.
It is called the **player connector**. You can add it in two ways:

- **By its web address.** You paste an address from your **My character** page into Claude, and
  sign in with your email. Nothing to download.
- **As an extension** (a file called `foundry-player.mcpb`) for Claude Desktop on Windows. The file
  has your personal key inside (a Client ID and a Client Secret). It also carries the helper's
  instructions, and it gives Claude one extra tool for reading them.

What it **does**: reads your own characters, reads the books our table allows players to read,
reads the handouts, recap and quests the GM has revealed to you and your characters' play stats,
and talks you through the choices.

What it **never does**: change anything. It cannot edit your sheet, roll dice, move a token or
send a message in the game. You make every change yourself by clicking in Foundry, and Claude
tells you what to click. That is on purpose.

## The simple way: add the connector by its web address

**You need:**

- A Claude account of your **own**, free or paid. Do not borrow anyone else's: your chats are
  yours, and the table does not pay for your use. You can use Claude on the web at
  <https://claude.ai> or the Claude app. It does not have to be Windows.
- The email address the person who runs the tool has for you. You sign in with it.
- Your **My character** page (the private link you were sent), with a connector address under
  **Your Claude connector**.

You do not need a Client ID, a Client Secret or any file.

1. Open your **My character** page, open **Your Claude connector** and press **Copy** next to the
   address.
2. In Claude, open **Settings**, **Plugins**, and choose "Add custom connector". Paste the
   address. Leave any advanced fields empty. Press **Add**, then **Connect**.
3. A Cloudflare page asks for your email. Use the same email the person who runs the tool has
   for you. Cloudflare mails you a code; type it in. Claude then says it is connected.
4. Open a new chat and go to [your first question](#your-first-question). Claude may ask
   permission the first time it uses a tool: click **Allow**.

To check it works, open a new chat and click the **+** near the message box, then **Plugins** (or
**Connectors**). You should see the Foundry connector listed with eight tools (**get-my-character**, **get-my-level-up-options**, **search-books**,
**find-book-entries**, **get-book-entry**, **get-my-handouts**, **get-my-play-stats** and
**get-player-skill-guide**). If you do, you are
in.

Cloudflare checks your email again every few minutes, so if the person who runs the tool takes you
off the list, the connector stops working. A free Claude plan allows one custom connector: this is
the one to use it on.

If the address is missing from your page, use [the extension way](#the-second-way-the-extension)
instead.

### If the web address way does not work

**Cloudflare never mails me the code.**
Look in your spam folder and wait a minute. The code goes only to an email address the person who
runs the tool has put on the list.

**Cloudflare says I am not allowed in, or no code arrives at all.**
You probably used a different email from the one on the list. Go back to the connector, press
**Connect** again and type the email the person who runs the tool has for you. If you are not sure
which that is, ask them.

**Claude says it could not connect, or the connector shows as disconnected.**
Open **Settings**, **Plugins**, find the Foundry connector and press **Connect** again. The sign-in
runs out after a while, so this is normal now and then. Then start a **new** chat: an old chat does
not pick up a reconnected tool.

**Claude says the table is not reachable, or the tool call fails.**
The table's server may be switched off, for example outside play time. Wait and try again, and if
it stays down, tell the person who runs the tool.

**Claude does not mention Foundry at all, or says it has no tool for that.**
Check the connector is switched on in the **+** menu, then **Plugins**, and start a **new** chat.

**It says "not found" about my character.**
Check how the name is spelled on your sheet and ask again with the exact name. If you have no
character yet, that is correct: make one first. If the name is right, the character may not be
assigned to you in Foundry. Ask your GM to check that you own it.

The other problems in [Troubleshooting](#troubleshooting) below apply to both ways.

## The second way: the extension

Use this if your **My character** page has no connector address, or the web address way does not
work for you. It needs more, and it is Windows only.

**You need:**

- A Windows computer (the same one you play Foundry on is fine).
- Claude Desktop, with your own Claude account (step 1 below).
- Your **Client ID** and **Client Secret**, two long strings of letters and numbers. They are
  already inside the file you download from your page. You only need to see them if you have to
  paste them yourself: the person who runs the tool sends them to you privately, and your **My
  character** page shows them under **Your Claude connector** (there are copy buttons next to
  each). Treat the secret like a password: do not post it in Discord, do not put it in a
  screenshot.
- One file, which you download in step 2.

### Step 1: install Claude Desktop and sign in

1. Go to <https://claude.com/download> and download Claude for Windows.
2. Run the installer and open the app.
3. Sign in with your own account. If you do not have one, create one with your email address. A
   free account may be enough to try the helper. If a step below mentions a menu you do not have
   (Extensions or Skills, say), your plan may not include it: tell the person who runs the tool
   which one.
4. Open a chat and send "hello" to check that it answers. If it does, the app works.

Anthropic changes the menus now and then. If a button is not where this guide says, look for the
same word nearby, or use the search box in Settings.

### Step 2: download your helper

1. Open your **My character** page (the private link you were sent), open **Your Claude
   connector** and press **Download my helper**. Your browser saves `foundry-player.mcpb` in
   your **Downloads** folder. This file is made for you and holds your own login, so do not
   share it, and delete it after step 3 if you like.

If your browser asks whether to keep a file it does not know, choose **Keep**.

### Step 3: add the extension

1. Double-click `foundry-player.mcpb` in your Downloads folder. Claude Desktop opens with an
   install window. (You can also drag the file into **Settings**, **Desktop**, **Extensions**.)
2. Click **Install**. Claude may warn that extensions run on your computer. This one only talks
   to our game server and cannot change anything. There is nothing to paste: your values are
   already inside. It shows as **Foundry (your name)**.
3. Make sure the extension is switched **on** (a toggle next to its name in Settings, Desktop,
   Extensions).
4. Quit Claude Desktop completely (right-click its icon by the clock and choose Quit, closing the
   window is not enough) and open it again.

**If the downloaded file does not work**, use the generic file and paste your two values yourself:
download
[foundry-player.mcpb](https://github.com/Gnuminator/Foundry-VTT-MCP-Ai-Tool/releases/latest/download/foundry-player.mcpb),
install it the same way, and when a form asks, paste your **Client ID** into the first box and
your **Client Secret** into the second (the **My character** page has both with copy buttons).

To check it works, open a new chat and click the **+** near the message box, then **Plugins**.
You should see **Foundry** (or **foundry-player**) listed with nine tools (the seven table tools,
**get-player-skill-guide** and **get-helper-guide**). If you do, the plug is in. The helper's instructions come with the extension,
so you should not need to add a skill or switch on Code execution. If Claude does not follow the
helper's steps, see Troubleshooting.

## Your first question

Start a new chat and ask:

> What characters do I have in Foundry? Give me a short summary of each.

Claude will ask permission to use a tool the first time. Click **Allow** (or **Always allow** for
this tool, as you prefer). You should get a short summary of your own character or characters.

If you get that, you are done with setup. Everything below is what to ask for.

## What to ask: the four flows

Claude is not a form. Ask in your own words, in your own language. The examples are only
starting points. For ready-made requests grouped by the moment you need them (planning a
character, levelling up, checking your sheet, rules questions), see the
[D&D helper cookbook](cookbook.md).

### 1. Make a new character

Good for when you have a concept, or no idea at all.

> I want to make a new character. I like the idea of a sneaky problem solver who is good with
> people. What are my options?

What happens: Claude asks you two or three short questions (how you want to play, how ability
scores are chosen at our table, new to D&D or not), looks up classes, species and backgrounds in
the books, offers two or three combinations, and then writes you a **build card**: a short list
that follows the tabs of Foundry's character builder, **Actor Studio**, in order. Our table starts
at **level 3**, so the card has a level 1 part and then the two level-ups, with the subclass at
level 3.

You click through Actor Studio with the card (the guide [Make your
character](make-a-character.md) shows every tab with pictures). Then say "I'm done" and Claude
reads your sheet and checks it against the card (that is flow 4 below).

More asks:

- "Give me three different character ideas for a table that likes roleplay."
- "I picked Rogue. Which backgrounds fit, and what do they give me?"
- "Make me a build card for a level 3 Cleric."

### 2. Level up

> I just got enough XP for the next level. What do I get, and what do I have to choose?

Claude reads your sheet and what the next level grants, looks each feature up in the books, and
answers in two parts: what you get automatically, and what you choose, with two or three options
for **your** build and a recommendation. For hit points it tells you the average and the roll
result for your hit die, and the average is the safe pick. Then it tells you what to click in
Foundry's level-up window.

Two traps it knows about, so listen when it mentions them: at level 3 you must click **Complete**
in the second window that lists your subclass features, or the subclass is silently not added; and
a spellcaster's level-up does not ask which spells you learn, you add them on the Spells tab.

More asks:

- "Which feat should I take at level 4? I mostly fight from the back line."
- "Can I swap a spell when I level up?"
- "I'm thinking of taking a level of Fighter instead of my next Wizard level. What does that
  cost me?" (it will also say to confirm multiclassing with your GM)

When you have decided things for later levels, say "Write that down as a plan for my character"
and Claude writes a plan note you can paste somewhere safe, so the next chat can pick it up.

### 3. Ask a rules question

> How does grappling work? What is the difference between Dodge and Disengage?

Claude searches the books, reads the entry and answers in this shape: the answer first, a few
bullets on how it works, then **Source** (book, entry name and rules version). It paraphrases and
does not paste pages. If the books do not cover it, it says so, and labels anything extra "not
from the books".

If the rules do not settle a question, it gives you two ways to rule it and a recommendation. The
GM has the final word at the table.

### 4. Check my sheet

> Check my character sheet. Does anything look wrong?

Claude reads your sheet and goes through it: level, class and subclass, ability scores, hit
points, saving throws, skills, spells, equipment, name. It reports each line as OK or as "Wrong:
... click here to fix it". Use it right after building a character and after every level-up. A
skipped choice in a Foundry window is easy to miss and easy to catch this way.

### "Which is best?"

The books list options, they do not rank them. If you ask "what is the strongest Fighter
subclass", Claude gives its own reasoning for your build and says plainly that it is **opinion**.
It may also point you to the Dungeon Mister 2024 guides,
<https://dungeonmister.com/dnd-5e-2024/>, as one opinionated community source. That is one
writer's view, not the rules, and not the table's. Claude only links it (and may open it if web
search is on in your chat); it does not copy the site.

## Optional: the backstory and roleplay buddy

A second small skill, the backstory buddy, installs next to the helper. Download
[foundry-backstory-buddy.zip](https://github.com/Gnuminator/Foundry-VTT-MCP-Ai-Tool/releases/latest/download/foundry-backstory-buddy.zip)
from the release page; then go to Settings, Plugins, Skills, add a skill, and upload the zip
without unpacking it. It uses the same player connector. Ask
it "help me write a backstory for my character" or "how would my character talk?". It reads your
sheet and the handouts the GM has revealed to you, asks two or three questions, and ends with one
note you can copy into your character's notes or send to the GM. Anything it invents is marked
"idea", and it never uses names from the adventure that the GM has not shown you.

## What the helper cannot see

This is by design, and it also protects the story.

- **Only your characters.** Not other players' characters, not monsters, not the GM's notes.
- **Only what the GM has revealed to you.** Handouts, the recap and quests are the same as on your
  player page; a handout meant for another player stays hidden.
- **Only the books the table allows players.** Not the adventure, not the GM's books. If you ask
  about the story, a location, an NPC or what the GM has planned, it will say it cannot see that.
  Ask the GM.
- **Short passages.** A search returns a few short excerpts, and one entry is capped in length. For
  a long rule, Claude tells you where to read the whole thing in Foundry.
- **No changes.** It cannot edit anything. It cannot roll for you either.
- **Not live.** It reads your sheet when it asks. If you change something in Foundry, say so and
  ask it to look again.

Sometimes a search finds less than you expected. That is normal: some text is held back on
purpose, without a note saying so. Do not try to get around it, just ask the GM.

Also remember that your chats with Claude go to Anthropic under your own account, like any chat.
Nothing you say to the helper is sent to the other players.

## Troubleshooting

Several entries below are about the extension (the values, the `.mcpb` file). If you use the web address way, start with
[its own troubleshooting](#if-the-web-address-way-does-not-work).

**Claude does not mention Foundry at all, or says it has no tool for that.**
Open Settings, Desktop, Extensions and check the Foundry extension is switched on. Then quit
Claude Desktop completely and reopen it. Start a **new** chat: an old chat does not pick up new
tools.

**It says "not found" about my character.**
Check how the name is spelled on your sheet and ask again with the exact name. If you have no
character yet, that is correct: make one first. If the name is right, your values may be wrong
(see the next item) or the character may not be assigned to you in Foundry. Ask your GM to check
that you own it.

**An error, "unauthorized", "forbidden" or "could not connect".**
Almost always the two values. Open Settings, Desktop, Extensions, the Foundry extension, and
check that the Client ID and Client Secret were pasted whole, with no space at the start or end
and nothing missing. Paste them again from your **My character** page with the copy
buttons. If they are right, the game server may be down. Ask the person who runs the tool.

**It answers from memory and does not name a book.**
Ask: "Look that up in the books first and name the entry." If the lookup fails, it should say so
and label the rest as general knowledge. If it never says so, tell the person who runs the tool.

**It says it cannot find something I know is in the book.**
The table may not allow that book for players, or the entry's name may differ. Try a different
word ("grapple" and "grappled"), or ask for a search by what the thing does.

**It does not follow the helper's steps (a build card, a sheet check).**
On the web address way, say what you want in plain words, for example "Plan my character step by
step". On the extension way, ask: "Read the Foundry helper guide first, then answer." Claude then opens the guide through the
**get-helper-guide** tool. If it still does not, the extension may be an old version: download your
helper again from your **My character** page and install it over the old one.

**Can I add the helper as a plugin too? (Pro and Max)**
You do not need to: the extension already carries the helper's instructions. If you want the
skill form anyway, open Settings, Plugins, add the marketplace `Gnuminator/foundry-ai-tool-plugins`
(the **Add** menu) and install **Foundry player helper** under **Discover**. It reads its guide from
the table, so it stays current.

**I installed the old skill zip earlier.**
It still works, but you no longer need it. You can remove it in Settings, Plugins, Skills (it shows
as **By you**). If you installed the plugin, remove the zip copy so the helper is not there twice.

**It claims it changed my character.**
It cannot, and it should never say so. Check your sheet in Foundry, then tell the person who runs
the tool. The helper only reads.

**Claude Desktop will not open the `.mcpb` file.**
Update Claude Desktop (a recent version is needed), then drag the file into Settings, Desktop,
Extensions.

**I want to start over.**
Remove the extension in Settings, Desktop, Extensions, and install it again from the file
(press **Download my helper** again from step 2 if the file is gone).

## Getting new values

This is for the extension way. The web address way has no values: if you lose access, ask the person
who runs the tool to check your email is still on the list.

You need new values when you lose them, when you think someone saw your secret, or when the
person who runs the tool tells you they were reset.

1. Open your **My character** page (the private link you were sent) and look at **Your Claude
   connector**. If the card shows a new pair, use the copy buttons.
2. If it does not, message the person who runs the tool and ask for new values. Say which
   character is yours. They send them privately.
3. In Claude Desktop open Settings, Desktop, Extensions, the Foundry extension and replace the
   Client ID and the Client Secret. Quit and reopen Claude Desktop.
4. Ask whether your old values still work. If you lost the secret, that does not matter. If
   someone else saw it, ask for the old values to be switched off too.

Never send your secret in a public channel. If you did, ask for new values.

## Quick reference

| I want to...                 | Ask...                                                      |
| ---------------------------- | ----------------------------------------------------------- |
| See what the helper can read | "What characters do I have in Foundry?"                     |
| Plan a new character         | "I want to make a new character."                           |
| Level up                     | "What do I get at my next level and what do I choose?"      |
| Check my sheet               | "Check my character sheet."                                 |
| Look up a rule               | "How does X work?"                                          |
| Get an opinion               | "Which X is best for my build?" (it will say it is opinion) |
| Start over                   | New chat, same question                                     |

If something here is wrong or out of date, tell the person who runs the tool, so the guide gets
fixed for everyone.
