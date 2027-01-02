# Names check, campaign pages, pasted Discord text

Part of the `session-notes` skill; its `SKILL.md` holds steps 1 to 6 and the rules.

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
