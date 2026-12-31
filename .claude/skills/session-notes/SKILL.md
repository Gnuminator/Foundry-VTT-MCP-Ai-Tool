---
name: session-notes
description: Write notes for a recorded play session (transcript, scenes, GM summary, recap, Danish and English) from a voice-pipeline folder, and the campaign page merge plan, plus the trouble list and prove list (also before a game, to check fixes are live). Use after a recording when the automatic run did not happen or paused, after a real game to list what went wrong and check fixes, or for a recap (also personal recap DMs and the #session-notes post), transcript clean-up or pasted Discord text.
---

# Session notes (manual run)

Until G2 this manual run is the current way (the user, 2026-11-20): the hourly task
(`register-auto.ps1`) is not registered. One entry point does the whole chain for one named
session: pull from the Pi (when `FVTT_PI_HOST` is set), consent check, names, transcribe (takes the
GPU lock itself), `run --layers`, publish. Nothing happens for a session unless every speaker has a
recorded yes (`python -m session_notes consent check <session>`; `consent set <id> yes` records one).

## Steps

1. Find the session folder name: the newest `*-discord` folder under `FVTT_SESSIONS_DIR` (default
   `FoundrySessions` in `FVTT_DATA_DIR`, else `%USERPROFILE%\Documents\FoundrySessions`), or on the
   Pi under `/var/lib/foundry-ai-tool/recordings`, unless the user names one.
2. Run, in the background (it takes a long time: transcription is on the GPU, each scene 2 to 4 minutes):
   `pwsh tools/session-notes/session.ps1 <session>`. It publishes to the **test** bridge (31514)
   unless `-Real` is given; use `-Real` only on the user's word. `-DryRun` shows the plan. The
   output goes to the console and `<sessions>\auto.log`; a final line gives the state from
   `notes\status.json`. Exit 0 means published; anything else: run the same command again (the
   finished steps are kept). The steps below are the pieces, for when one of them needs a look.
3. Pieces. If `timeline/timeline.jsonl` is missing, transcribe first (GPU, takes minutes; run it in the
   background):
   `pwsh scripts/voice-stack.ps1 names <session>` (names list from Foundry, if the test bridge
   or the campaign bridge is reachable), then `pwsh scripts/voice-stack.ps1 transcribe <session>`.
4. Show the scene split: `python -m session_notes scenes <session>` from `tools/session-notes`
   (with `PYTHONPATH=src` when the package is not installed). It makes no Claude calls.
5. Run the writer **in the background** (each scene takes 2 to 4 minutes):
   `python -m session_notes run <session>`. Tell the user it is running and how many scenes there are.
6. When it ends:
   - exit 0: report where the notes are (`<session>/notes/`), how many scenes kept raw text
     (`audit.jsonl`: `scene_fallback`), and show the first lines of `summary.en.md`.
   - exit 75: paused, either the subscription usage limit was reached or `claude` is logged out.
     Nothing is lost; for the limit say when to run the same command again (the message says when
     it resets); for a logout ask the user to log in to `claude`, then run it again.
   - exit 76: some scenes are still raw text. Run the same command again to finish them.
   - exit 78: the scene notes are done but the session summary failed. Run the same command again; after three failed runs it retries only when the notes change.
   - exit 1: show the error from the output and `notes/audit.jsonl`.
7. Names check artifact (optional, for a reviewer who wants to listen): `node scripts/names-check.mjs
<session>` builds one card per uncertain name (3 raw lines, the same speaker's cleaned line, a
   ~6 s `.mp4` clip per line from that speaker's own track) plus `sweep.json` (names outside the
   pipeline's list, possible duplicate cards). Read the sweep, add real names with `--candidates`,
   then publish `page.html` as a private artifact with the clips as assets. Details:
   `docs/dev/NAMES-CHECK.md`. The clips hold the friends' voices: private artifact only, never
   commit or post them.
8. Campaign pages (D-151). After the notes run, the session adds to the GM-only Campaign journals:
   - Save the Foundry side into the session folder first (the Claude session does it; both files are
     optional): `get-chat-log` for the session's night (public messages and rolls only, no whispers or GM rolls: the moment of the night reads it), written as `<session>/chat-log.json` (a list of
     `{time, who, text}`), and Foundry's own values for the characters and creatures the talk mentions as
     `<session>/foundry-facts.json` (`{"Ilvara": {"level": "4"}}`; keys `stats`, `items`, `level`,
     `ownership`). Without them the plan still works; claims about stats stay hints.
   - Run `python -m session_notes campaign <session>` (it needs a finished `run --layers`, which the
     full chain `session.ps1` does and the plain `run` of step 5 does not; in the background, one Claude call; exit 75 is a
     usage limit or a logged-out `claude`, run it again). It writes `notes/campaign-merge.json`,
     `notes/Campaign merge plan.en.md` and the names and facts for the check page. Pages for
     unconfirmed names are held until someone answers the check page; then run `session_notes check` and
     `campaign` again.
   - Pass the plan's `entries` to `plan-campaign-merge` (prep set). Additions apply at once only when the
     GM's switch is on and the user said go ahead (as in step 9); otherwise show the plan and apply it
     after the OK. Details: `tools/session-notes/README.md`.
9. A pasted Discord message or screenshot (paste-to-pages). The bot does not read Discord; the user
   pastes what matters into a Claude session. No session folder and no python: read the paste (an
   image too), build the entries yourself under the same rules, then call `plan-campaign-merge`. The
   label is `Discord, pasted <date>` (today, `YYYY-MM-DD`); it goes in every timeline line's `session`
   field, and a line says who posted it when the paste shows that.
   - **Names:** confirmed only. The confirmed list is the newest session folder's `names.txt`, its
     roster and the answers on its check page, plus the pages that already exist (`search-journals` in
     the Campaign folder). An entry for a name nobody confirmed gets `nameConfirmed: false` (held); tell
     the user which names wait for the check page. Never guess a spelling from the paste.
   - **What happened:** a pasted in-character post is a hint, not the record (the transcript and the
     Foundry chat log own it). Write it as a timeline line that says it came from Discord. It never
     rewrites or contradicts an existing line; a disagreement with a page is told to the user and the
     page keeps its version.
   - **Rulings and house rules:** a ruling in the paste goes in a `table` entry written as "Proposed
     (Danni confirms): ..." (Danish "Foreslået (Danni bekræfter): ..."); only Danni makes it an
     agreement.
   - **Stats, items, level, ownership:** never written (Foundry owns them); name the claim to the user.
   - **Plans and secrets** of the GM are not facts that happened.
   - Append only: no `replaceSummary`, nothing removed or renamed. Danish and English text (game terms
     stay English; quotes stay in the spoken language, with a translation in the English text). Show the
     user the plan (what goes where, what is held) and apply only after the OK, unless the additions
     switch is on and they said go ahead.
10. The player recap (`recap.player.<lang>.md`) is a draft. Never post it to players, Discord or
    Foundry from this skill; the GM approves the player recap first. The personal recaps and the
    `#session-notes` post are written and approved as below.

## Ripple note (after the session notes)

Whenever you finish session notes for a real game, also check Danni's prepared pages against what
happened, and put a short note in the GM vault. The user plays in the campaign: a subagent
(`model: "sonnet"`) does all the reading and writing and returns **only the number of points**. Never
show the note's text, a page name or a finding in chat, a commit or a PR.

The GM vault is `%USERPROFILE%\Documents\Obsidian\Foundry GM vault` (synced to Danni), **not** the
private vault the rest of this skill names. The world folder is `Campaigns/curse-of-strahd`. Give the
subagent the session folder and the next session date in its brief (ask the user if the date is not
known).

The subagent's brief:

- **What happened:** `<session>/notes/summary.en.md` of this session, with times from
  `<session>/notes/transcript.da.md`. The "GM summary" page of a Foundry journal serves too, but only
  when its date is this session's: after a test publish the newest journal is an earlier game.
- **What is prepared:** the journal pages for where the party is and goes next, and the GM vault's
  `Campaigns/curse-of-strahd/Prep/Open threads.md`. Foundry can lag behind Danni's master guide, so
  say a point may already be fixed there.
- **A point** is one of three things: a quoted page line that is now **false**; the same trick the
  table has just met, coming again; or something the party promised, was promised or said they will
  do that no page read answers. **Not a point:** a line that is still true and only leaves out the
  news (a place where something now lies, a person who now holds something), a page that is merely
  unplayed, a book text that a later script replaces, or a matter of taste. When in doubt, leave it
  out. At most seven, most urgent first: page and line (quoted), what happened, time. "Nothing
  found" is normal.
- **In the note**, after the points: the "Open threads" lines that can be ticked off, and how many
  pages were read. While it is a trial, end with: "Var der noget på listen, du ikke selv havde
  opdaget?" and "Vil du have et forslag til en løsning ved hvert punkt, eller er det nok at nævne
  problemet?"
- **Write** `Campaigns/curse-of-strahd/Prep/Sessions/<next session date> Passer det stadig.md`, in
  Danish, headed "Passer det stadig?", marked GM only (and "en prøve" while it is a trial), with
  `type: speaking-note` and `ai_context: false`. Change nothing else in the vault or in Foundry.
- **Reply** with the number of points and nothing else.

A message to Danni about it goes only on the user's OK of the exact text. It is a trial, with the two
questions, until Danni's answer is recorded in the private vault's note
`Dev/Foundry AI Tool/Ideas/Planned/I-225 Ripple check.md`.

## The short table note (after every notes run)

`notes/agenda.<lang>.md` has two parts, "Rules we looked up" and "For <GM> to decide"; the whole list
with ids is `python -m session_notes agenda` (`table-agenda.json` in the sessions folder). The notes
run sorts new lines into `rules`, `gm`, `trouble`, `chatter`; check the sort and do the lookups:

1. Check each new or unsorted line's kind. Tool, Foundry and tech trouble is `trouble` (it belongs on
   the trouble list, not here), small talk or an answered question is `chatter`. Both stay in the
   file as dropped.
2. Look up every `rules` line in the table's books (`search-rules`, the character sheet). Write a short
   answer in our own words, never book text, with the book's name. A table house rule wins over the
   book. When the books are not clear, use kind `unclear`: the line goes to the GM's part.
3. Save them as a JSON list in the session folder, `[{"id", "kind", "en", "da", "book"}]`, and run
   `python -m session_notes agenda --apply <file>`. On a `gm` line `en`/`da` (no book) rewrite it as a
   short question to the GM.
4. **Show the user every answer and get an OK each time**, then
   `python -m session_notes agenda --approve <id> ... --session <session>`. Nothing goes out before
   that. `notes/rules.<lang>.md` is the part everyone sees: it goes with the recap post. The "For
   <GM> to decide" part goes to the GM only, never to players, with the user's OK for the exact text.
5. A line for the GM that is not raised in two later sessions drops off by itself. Settle, drop or
   reopen by hand with `--settle`, `--drop`, `--reopen`.

The trouble list's rules confusion group does not answer these questions again; it points here.

## Personal recaps and the #session-notes post

These are the Discord DMs to each player and the one post in `#session-notes`. Write them this way
the first time: drafts made from the summary as bullets of mechanics were rejected as soulless (the
user, 2026-12-29). Before writing, read the approved example in the vault:
`Dev/Foundry AI Tool/Handoff/recap drafts 2026-12-29 v2.md`.

- **Source:** write from the session's transcript (`<session>/notes/transcript.<lang>.md`), never
  from the summary or the pipeline's recap. Those can help you find a scene; the wording, the order
  of events and who did what come from the transcript. Quote from the transcript of the spoken
  language (`transcript.da.md` for Danish talk), never a translation. Write the DMs and the post in
  Danish, as in the example, unless the user says otherwise.
- **Form:** prose with real quotes and moments, never bullets of mechanics. A DM tells that player's
  own moments; the post tells the session as a story. The example's post ends with a short list of
  table rulings and the next session date, and only that part is a list.
- **Sources list:** every quote and every moment gets a time and `u` number from the transcript, in a
  `Sources` list under the draft. It is for checking and is not part of the message: mark the message
  text itself (START and END lines). Say there when a quote was corrected or joined.
- **Secrets:** a player's secret goes only in that player's own DM, never in another DM or the post.
  Mark it `SECRET` in the Sources list.
- **Approval before sending:** the GM approves the player recap first (step 10). Then show the user
  the exact texts, every DM and the post, and send only what they OK'd. A changed text needs a new OK.
- Keep the drafts in the session folder or the private vault (`Handoff/`), never in the repo.

## Trouble list and prove list (after every real game)

Run this once the transcript exists (`<session>/notes/transcript.da.md`). It is its own job: trouble
is seen here, fixed, and proven at a later game. Both notes go in the user's private vault (folder
`Dev/Foundry AI Tool/Handoff/`). They quote friends and campaign content: never in the repo, a PR or
a public page.

### 1. Gather the night (within 7 days, while the change journal still exists)

Copy the logs into `<session>/logs/`, read-only on the Pi (load `pi-work` first), or use what is
already there (older nights: `g2-data/`, whose `chat.txt`,
`playlog.txt` and the like may be used beside the logs, not instead of them). Under `/var/lib/foundry-ai-tool/vault/`:
`<world>/sessions/<date>.jsonl`, `.play.jsonl` and `.usage.jsonl`, `<world>/gm/changes-<date>.jsonl`
(the undo journal, 7 days) and `_usage/<date>.calls.jsonl`. Module errors: `docker logs` of
`foundry-ai-tool-pi-foundry-1` and `foundry-ai-tool-pi-gm-browser-1` (they reach back only so far), or `get-module-errors` if asked
soon after. Chat: `<session>/chat-log.json` or `get-chat-log`. Note what is missing; a night with
fewer logs gives weaker rows. A recording of one shared microphone cannot say reliably who spoke.
Log times are epoch or UTC; transcript times count from the recording start
(`raw/session.json`, else the time in the folder name). Show every time as local.

### 2. Read the whole transcript

Read the **whole** Danish transcript, in parts, from the first line to the last: not a summary, not
the notes, not keyword hits. A keyword search misses the trouble that is only a long pause, a
"hvad?", a workaround, a repeated click or a joke. Read the logs beside it and match by clock time.
Then go through the logs on their own, file by file (errors and warnings in every log, then the play
log fight by fight), for trouble nobody said aloud: errors, undos, the same roll
twice, a fight that starts twice, a character changed by the wrong login, players who stopped moving.
Do not guess words: mark a doubtful line as doubtful, and ask the user to listen if a row hangs on
it. Transcript lines from overlapping speakers can be slightly out of time order, and container logs
may carry both UTC and local stamps.

Three kinds slip through unless you hunt for them on purpose:

- **A wish or an action said aloud** ("I want to ...", "can I make ..."): follow each one to what
  happened next, in the talk and in the change journal. Quietly dropped, done by hand, the wrong
  thing made or a use spent for nothing is a row.
- **A rule, effect or bonus** the table argued about, applied by hand, forgot or chose to skip
  (advantage, disadvantage, conditions, weapon effects): a row, even when play went straight on.
- **Something the logs should hold and do not:** the play log should hold a `combat-start`,
  `combat-turn` and `combat-end` record for every fight (count each kind), and each hit its damage
  and who did it. A missing record is a row.

Look for: something that fails or does nothing, "I can't", "how do I", "why", "where is", waiting,
someone doing it by hand or by another route, sound and lag, spoilers shown by mistake, and jokes or
swearing about the tool, Foundry or the rules. Small nuisances too: drop nothing as too small.
Also read the `Waiting.md` and Backlog items for what is already known, but only to mark rows: the
list comes from the night.

### 3. Write `Handoff/Trouble list <date>.md`

One numbered row per trouble: **time**; **what happened and who**, with a short quote; **about how long the
table waited**; **likely cause**, one of: our tool, Foundry, dnd5e, module, world data, sound,
rules, how-to, not known; **where it stands now** (fixed, open, its Backlog item or PR, or nothing
decided). A trouble seen before is marked as such, with its Backlog item.

- **Minutes** are only the time when the whole table waited, from the first sign until play went on.
  Overlapping troubles count once. Always write "about". A trouble nobody waited for is 0.
- **Groups, in this order, each sorted by minutes:** (1) spoilers shown by mistake (players seeing
  rooms, names or numbers they should not) and lost trust (someone says it does not work, or gives
  up on the tool or Foundry and does it another way), on top whatever the minutes; (2) the other
  troubles; (3) rules confusion and "how do I" moments, apart so the minutes lost to the tool stay
  honest; (4) trouble found only in the logs.
- Say what was not checked. Say when the cause is not known.

### 4. The section "What the dashboard was opened for"

A short section in the same note, from the night's usage log (`.usage.jsonl`, and the trouble rows).
One small table: time, what was opened, what was going on at the table, the matching trouble row, and
a verdict: **answered** (the act the look was for followed, or the talk shows they got it), **gave
up** (they then asked aloud or did it another way) or **can't tell**.

- The log's time is when a look was **reported**. Show the time it began (`durationMs` earlier).
- One row per look: the events of one visit (a minute or so) are one row; Party and Handouts at the
  same time are one look.
- Leave out `dash.damage.amount` rows until the counting fix is live: the box is counted when the
  page focuses it, not when someone types.
- The log only says "gm". During play write "GM login, probably Danni" unless the talk shows someone
  else; before and after play just "GM login".
- Clicks inside Foundry only explain a trouble already on the list; they never make rows of their
  own.
- A quiet night is neutral. Nothing is removed from the dashboard before three or four nights agree.

### 5. The user picks

Show the user the top ten rows (from the top of the order above). The user picks what to fix. Only
those become Backlog items (`node scripts/backlog.mjs`), each with one **to prove** line: what must
be seen in play for the fix to count. The full list is for the user only.

### 6. The prove list: `Handoff/Prove list.md`

One line per fix that came from a trouble list and has not been seen working in a real game: what
must be seen, who it touches, the Backlog item or PR, the date it went live. Two groups: **someone
has to try it** (at most five for one night) and **the logs can tell**.

- **Before a game:** check each fix is really live (Pi build, module versions, world data, read-only)
  and leave out what is not; say which and why. The `Waiting.md` item for the next game points to the
  note.
- **Tell Danni, also before the game:** write a short, friendly "this is fixed now" message in
  Danish with only what the check found live, show the user the exact text and send only what they
  OK'd. The players are not told.
- **During the game:** nobody ticks anything and no player is asked to act out a test.
- **After the game** (same run as the trouble list): look each fix up in the recording and logs and
  suggest **worked**, **failed** or **next time**, with the time it was seen. "Worked" needs a time
  when the situation really came up: a quiet log is not proof. The user corrects what is wrong.
  Worked: the line leaves the note. Failed: a new Backlog item that names the old one. Three games
  without coming up: ask whether to test it on the test server or let it go.

### 7. Suggest tool test cases

After the trouble list, suggest at most three new table cases for `scripts/tool-eval/cases.mjs`,
from questions said aloud, failed tool calls and the trouble list: each a question reworded with the
test's invented characters (never a name, quote or campaign text) and a line saying what would have
helped. The user picks; the real quote stays in the vault. At most 20 table cases, so say which old
one a new one would replace.

## Rules

- Never use `python3` on Windows (it is the Store stub and hangs); use `python`.
- Audio, transcripts and notes stay on the PC: never commit them, never paste player speech into
  the repo, an issue or a PR. Recap drafts with their quotes may also go in the private vault.
- Do not change the real campaign in Foundry from this skill; publishing to the real bridge
  (`session.ps1 -Real`) only on the user's word.
