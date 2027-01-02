# Obsidian mirror checks (O4)

Part of the `foundry-ai-tool` skill ("Calling tools" and "Dashboard" are in its `SKILL.md`).

Last full pass: 2026-09-29, all green (`docs/design/OBSIDIAN-PLAN.md` "As built", O4). Gotchas from that
pass:

- Deletes need a reconcile: reload the Foundry page (a new client) and wait about 20 s, or wait for
  the 10-minute reconcile.
- From PowerShell, call the dashboard at `127.0.0.1`, not `localhost`: `localhost` tries IPv6 first
  and adds about 2 s per request, so 11 opens never fit in the rate limit's 10 s.
- The test bridge logs to `%TEMP%\foundry-mcp-server\mcp-server.log` unless `LOG_FILE_PATH` names
  another file (the wrapper writes `wrapper.log` in the same folder); `get-obsidian-mirror`
  (`status.lastError`, `skipped`, `errors`) and `Foundry\_status.md` are quicker for the mirror.
- Hand-made test data needs its own cleanup list (ids in a scratchpad file); a PC created by script
  has `hp_max: 0` unless HP is set.

The mirror writes Foundry notes into the throwaway vault `C:\FoundryTest\obsidian` (never the GM's
vault) under `Campaigns\ai-tool-test\AI Tool\Foundry\`. It needs `FOUNDRY_AI_OBSIDIAN_DIR` (set by
`start.ps1`), the switch "AI Tool: Obsidian mirror (writes)" (module settings, default off) and the
mirror settings `enabled: true`. `start.ps1` sets `FOUNDRY_AI_OPEN_BASE=http://localhost:3100`.

1. `get-obsidian-mirror`: `enabled: false`, `vaultDirSet: true`, `openBase` as above.
2. Switch the feature on (GM console: `game.settings.set('foundry-mcp-bridge',
'feature.obsidian-mirror.enabled', true)`), then `plan-obsidian-mirror {"enabled": true,
"textFolderIds": ["<test journal folder id>"]}` and `apply-planned-change` (GM Actions on,
   `confirm: true`). With the switch off the apply is refused.
3. Within ~10 s: notes in `PCs\`, `NPCs\`, `Scenes\`, `Journals\`, `Items\`, the six bases in
   `AI Tool\Bases\`, `AI Tool\Foundry\_status.md`. Test Hero is `type: pc` (`player: Player`), Wolf
   `type: npc` with `player_name: "Unknown creature"` when its prototype token hides the name; a
   scene without `navName` has the "Players see the true name" warning.
4. Opted-in journal: page notes in `Journals\<journal>\`; `@UUID` links became relative links to
   the notes, a compendium link points at `/open?uuid=`, `section.secret` is a collapsed
   `[!secret]-` callout, `[[/r 1d20]]` is the words Foundry shows ("1d20"), `javascript:` links are plain text, no `<%`.
   A journal that is not opted in has an index note only: its page text appears nowhere in the vault.
5. Rename an actor in Foundry: same file, new H1, `name` and `aliases`. Delete a journal: its
   notes move to the vault `.trash\`. Edit a mirror note by hand: it is skipped and listed in
   `Foundry\_status.md`. Raise a page and its journal to Observer for Player: `player_visible: true`
   within one poll.
6. `/open` (split on): `GET /open?uuid=...` is 200 for anyone and never calls the bridge;
   `POST /api/open` without a token 401, with the player token 403, `?token=` alone 401, without
   `X-CoGM-Request: open` 403, with the GM token 200 (the sheet opens on a GM client), the 11th
   within 10 s 429. An `OPTIONS` preflight from `app://obsidian.md` gets no
   `Access-Control-Allow-Origin` (the P1 plugin adds that later).
7. Cleanup: `plan-obsidian-mirror {"enabled": false}` + apply (or undo), switch the feature off,
   delete the test journals and items, revert renames, and empty the throwaway vault's
   `Campaigns\ai-tool-test\AI Tool\Foundry\` if the next test should start fresh.
