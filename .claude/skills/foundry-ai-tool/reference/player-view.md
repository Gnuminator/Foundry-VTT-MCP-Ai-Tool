# Player view checks (M2)

Part of the `foundry-ai-tool` skill ("Calling tools" and "Dashboard" are in its `SKILL.md`).

Last full pass: 2026-09-28 (see the campaign plan in the private vault, "M2 as built"). The proof is the
canary suite (`packages/cogm-dashboard/src/player/canary.test.ts`); this pass checks the real
Foundry data behind it.

Setup:

- Start with the split on: generate a throwaway token into a scratchpad file and set
  `GM_DASHBOARD_TOKEN` from it **in the same PowerShell call** as `start.ps1` (or
  `start.ps1 -Only dashboard`); every restart needs it again, and GM Actions go off on restart.
  Keep the token out of commands you echo, URLs and chat. `/api/health` shows `splitEnabled`.
- First check the module loaded: Foundry's console must have no "Failed to resolve module
  specifier" error, and `get-world-info` must answer.
- Test data (GM console, revert afterwards): the scene's `navName`; a disguised token (rename
  `Wolf 1`, display mode Hover = 30); a hidden token (`Wolf 2`, its combatant NOT hidden); combat
  with all tokens; core statuses (`toggleStatusEffect`) plus one custom effect with its own status
  id.

Checks:

1. `/api/player/state` and the `/player` page: scene = `navName` ("Current scene" without one);
   tracker names = PC name, the disguise, "Unknown creature" for a name players cannot see, the
   hidden token absent; core conditions only; HP numbers for the PC only.
2. Feed: roll initiative (`game.combat.rollAll()`), an attack from the disguised token, one from
   the world actor's sheet (its chat alias is the true name), a GM-mode roll (`{rollMode: 'gm'}`),
   damage to the disguise and the PC. Expect the disguise's name on its lines (never the true
   name), no line for a creature players cannot name, no GM roll, "was hit." without numbers for
   NPCs, numbers for the PC.
3. Canary scan: `/api/player/state`, `/api/state` and a few seconds of `/api/player/stream` and
   `/api/stream` without a token, `/player`, `player.js` (its `es.onerror` is not a hit), in both
   modes; also `/api/player/state` WITH the GM token (still projected). Canaries: true names, the
   true scene name, the custom effect, the world id, GM user names, card names and ids, the token.
4. Handouts: a journal at ownership None with a text page (a `section.secret`, a `@UUID` link to a
   second page, an `@Embed` of that second page, an inline roll, an `onerror` image). Turn on "AI Tool: Handouts (writes)" (feature
   off: apply refused). `plan-page-reveal` reveal with `copy: false`: refused while no player can
   open the journal (the message names `copy: true`). Without `copy` the reveal copies the page
   into the player journal "Handouts" (created on first use, Observer; `handoutsJournal` in
   `gm\reveals.json`): apply (destructive), then as `Player` the "Handouts" journal is listed and
   the copy opens without the secret block and the embed, the link is plain label text; the
   source page and its journal are unchanged; the
   dashboard toast says "Applied: ... (copied into Handouts)". Edit the source and reveal again:
   one update plan, no second copy. Reveal a second page (copy), then undo the first copy: refused
   as a conflict (`handoutsJournal`), the second copy stays. Hide (by the source): the copy is
   deleted, "Handouts" stays.
   Also: set the journal to Observer and its pages to None, reveal with `copy: false`, apply: the
   Handouts section shows the page without the secret, the link (label too), the roll or the
   handler; as `Player` (second origin), the journal is listed and the page opens. Hide (also
   destructive): ownership back, the entry gone from `gm\reveals.json`, the page gone in both
   places. `undo-change` works on every one of these.

Gotchas: Foundry's page cannot `fetch` the dashboard (no CORS), so read player state from
PowerShell. Foundry itself gives players every non-hidden combatant's name; `/player` is stricter.
Cleanup: undo the Tarokka import, delete the test journal and combat, revert token names, display
modes, hidden flags, statuses, HP and `navName`, switch both features off, **Return to Setup**,
`stop.ps1`.
