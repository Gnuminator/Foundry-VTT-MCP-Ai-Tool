# Smoke checklist (M0 + M1)

Part of the `foundry-ai-tool` skill.

Last full pass: 2026-09-28, all green (see `docs/history/PROGRESS.md`). For each item record evidence.

1. Bridge connects (notification "AI Tool connected"); `get-world-info` returns
   `ai-tool-test`.
2. Query lockdown: join as `Player` in a second tab on `http://127.0.0.1:30001` (separate cookies;
   open it with `tabs_create` + `navigate`, not `preview_start`). In its console,
   `await game.users.activeGM.query('foundry-mcp-bridge.getWorldInfo', {})` fails "not
   registered"; `foundry-mcp-bridge.gm.openDocument` fails "helper queries are GM-only".
3. Guarded write: `plan-tarokka-import {"source":"builtin-roll"}`, `get-planned-change`, apply
   (refused without confirm; flags in `args` do not count), `list-recent-changes`, `undo-change`
   (destructive class). After undoing the first import, `get-tarokka-reading` says no reading.
4. Same through the dashboard UI: Tarokka drawer, New reading (applies on the click, toast with
   Undo), Reveal with its destructive confirm modal, Recent Changes, undo.
5. Switch off: apply refused for a links plan, a reveal plan and a Foundry-only re-reveal; undo
   still works. Switch back on.
6. Conflict: plan, change the same target (vault: apply a second plan on the same path; Foundry:
   edit the page in its sheet), apply the first: refused, vault hashes and page unchanged.
7. Reveal: `plan-tarokka-reveal` + apply (destructive). As Player, the "Tarokka reading" journal
   shows only the typed text; no card names or ids anywhere in the Player client's data.
8. `/player` has no card data: scan HTML, `player.js`, `/api/state` and a few seconds of
   `/api/stream` for the vault's card names and ids, in local mode and with the split on.
9. Session log: `gm-change` events in `sessions\<date>.jsonl` without card names.
10. Pickers: `list-ref-choices` for token, actor, module (with and without `includeSystem`),
    plan, change, skill; in the UI, pick a pack and an entry for `create-actor-from-compendium`.
