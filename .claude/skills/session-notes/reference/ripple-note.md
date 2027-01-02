# Ripple note (after the session notes)

Part of the `session-notes` skill; its rules apply here too.

Whenever you finish session notes for a real game, also check Danni's prepared pages against what
happened, and put a short note in the GM vault. The user plays in the campaign: a subagent
(`model: "sonnet"`) does all the reading and writing and returns **only the number of points**. Never
show the note's text, a page name or a finding in chat, a commit or a PR.

The GM vault is `%USERPROFILE%\Documents\Obsidian\Foundry GM vault` (synced to Danni), **not** the
private vault the rest of the skill names. The world folder is `Campaigns/curse-of-strahd`. Give the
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
