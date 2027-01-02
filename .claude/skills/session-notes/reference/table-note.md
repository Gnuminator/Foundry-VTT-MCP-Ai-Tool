# The short table note (after every notes run)

Part of the `session-notes` skill; its rules apply here too.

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
