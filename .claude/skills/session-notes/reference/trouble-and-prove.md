# Trouble list and prove list (after every real game)

Part of the `session-notes` skill; its rules apply here too.

Run this once the transcript exists (`<session>/notes/transcript.da.md`). It is its own job: trouble
is seen here, fixed, and proven at a later game. Both notes go in the user's private vault (folder
`Dev/Foundry AI Tool/Handoff/`). They quote friends and campaign content: never in the repo, a PR or
a public page.

## 1. Gather the night (within 7 days, while the change journal still exists)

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

## 2. Read the whole transcript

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

## 3. Write `Handoff/Trouble list <date>.md`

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

## 4. The section "What the dashboard was opened for"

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

## 5. The user picks

Show the user the top ten rows (from the top of the order above). The user picks what to fix. Only
those become Backlog items (`node scripts/backlog.mjs`), each with one **to prove** line: what must
be seen in play for the fix to count. The full list is for the user only.

## 6. The prove list: `Handoff/Prove list.md`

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

## 7. Suggest tool test cases

After the trouble list, suggest at most three new table cases for `scripts/tool-eval/cases.mjs`,
from questions said aloud, failed tool calls and the trouble list: each a question reworded with the
test's invented characters (never a name, quote or campaign text) and a line saying what would have
helped. The user picks; the real quote stays in the vault. At most 20 table cases, so say which old
one a new one would replace.
