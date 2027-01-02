---
name: foundry-ai-tool
description: Test this repo's product on the local test server - bridge tools, guarded writes, co-GM dashboard, player view, Obsidian mirror, session log, smoke checklists and the test kit; needs foundry-test-env. Use before calling a feature done or reproducing a tool bug.
---

# Foundry AI Tool: tools, dashboard, smoke test

The environment (Foundry 14 on 30001, test bridge 31514-31515, dashboard 3100, vault
`C:\FoundryTest\vault`) comes from the `foundry-test-env` skill; start it first. Foundry's own
screens are in `foundry-core-ui`. Never the live bridge (31414-31416), never `mcp__foundry-mcp__*`.

## Calling tools

Through the test dashboard's REST API. In local mode (neither `GM_DASHBOARD_TOKEN` nor `GM_EMAILS` set) every caller is GM.
From the PowerShell tool (curl.exe quoting breaks JSON there):

```
Invoke-RestMethod -Method Post -Uri http://127.0.0.1:3100/api/tool -ContentType 'application/json' `
  -Body (@{ name = 'get-world-info'; args = @{} } | ConvertTo-Json -Depth 10)
```

The answer is `{ok, name, mutates, result}`; a tool error is HTTP 422 `{ok:false, error}`
(PowerShell throws: read `$_.ErrorDetails.Message`, or use `Invoke-WebRequest -SkipHttpErrorCheck`).

- Reads (`get-/list-/search-/measure-/plan-/suggest-` and a few more) need nothing else.
- Writes need GM Actions on: `POST /api/control {"action":"set-gm-actions","value":true}`. The
  switch lives in the dashboard's memory: **a dashboard restart turns it off again.**
- Writes need `"confirm": true` in the body, destructive ones also `"confirmDestructive": true`
  (412 `confirm-required` / `confirm-destructive-required` otherwise). For `apply-planned-change`
  and `undo-change` the flags come from the body only, never from `args`.
- With the player/GM split on (`GM_DASHBOARD_TOKEN` set when starting the dashboard; `GM_EMAILS`
  turns it on too, but then the GM proves identity by Cloudflare Access email, not testable here),
  send the GM token as header `X-CoGM-Token`; without it `/api/tool` answers 403 `gm-required`. Don't put the
  token in a URL; to use the dashboard UI in the browser pane, run it in local mode.

## Guarded writes

Features plan with read-only `plan-*` tools; one generic `apply-planned-change` applies a plan;
`list-recent-changes` and `undo-change` follow. Plans live 15 minutes in the backend's memory
(a bridge restart drops them).

- In Foundry: "Allow Write Operations" (default on) and the feature's own switch, e.g. "AI Tool:
  Tarokka (writes)" (default off): Settings tab, Game Settings, category "Foundry AI Tool".
- Switch off: apply is refused for vault-only, mixed and Foundry-only plans ("The "tarokka"
  feature is switched off"). Undo does not need the feature switch.
- Conflict: anything that changed between plan and apply (a vault path or a document field)
  refuses the whole apply ("Conflict, nothing was written: ..."); check that nothing changed.
- Destructive plans (deletes, Tarokka reveals, page reveals and hides) need the second
  confirmation.

## Dashboard (http://localhost:3100)

- Header: GM Actions switch; **Advanced** menu with **Tools** (Tool Runner), **Tarokka** drawer
  (GM only), Handouts, Prep, Party, Module diagnostics and Player links. The Tool Runner's chunk
  loads lazily: "Loading..." for a few seconds the first time. Turning GM Actions on removes the
  yellow banner at the top of the runner and moves the search box up: take a new screenshot
  before clicking.
- Tool Runner: search, then a form built from the tool's schema. Parameters that name something
  have **Pick from list**: a filterable list of what exists now (tokens of the current scene with
  disposition, hidden flag and position; actors; journals; compendium entries by search; plans;
  changes; ...). Multi-select for list parameters; typing by hand still works. A red
  "same name ×N" means the tool matches by name and several share it. Candidates come from the
  read tool `list-ref-choices` (`{kind, filter?, parent?, query?}`), usable through the API too.
- An ordinary write (plan risk `write`, e.g. Tarokka New reading, Start combat) applies on the
  click, with a toast and Undo; everything else opens a confirm modal (with the plan's diff);
  destructive ones need the "I understand" checkbox (End combat, reveals). The modal fades in:
  screenshot after ~1 s.
- Recent Changes pane: applied changes with **Undo**. Live Feed: session events and `gm-change`
  entries. Module Diagnostics: the GM client's captured console errors (kept in the browser's
  localStorage across reloads, so older entries from other sessions or users can show up).
- `/player`: the player page. It reads `/api/player/state` and `/api/player/stream`, which always
  project (M2), in local mode too and whatever token is presented. With the split on, the player
  role on `/api/state` and `/api/stream` gets the same projection; in local mode those two are GM
  data.

## Vault and session log

`C:\FoundryTest\vault\<worldId>\`: `gm\audit.json` (every apply and undo, with before values),
`gm\tarokka.json`, `gm\tarokka-config.json`, `gm\reveals.json`, `sessions\<date>.jsonl` (the
backend's copy of the session events, written only when there are events) and
`sessions\pump-state.json`. GM-only; never shown to players.

## Test kit (automatic checks)

`scripts/test-kit/scenarios/` covers much of the manual lists below: `player-no-spoilers`,
`player-rendered`, `dashboard-login-split` (no spoilers, login split), `dashboard-write-flows`,
`guarded-damage-undo` (write flows) and `obsidian-mirror-live` (mirror). `npm run kit:run` runs a
whole kit on server B; `kit.mjs run --only <ids>` runs some on a built kit world. Commands and
sizes: `docs/dev/test-kit/what-it-runs.md`.

## Manual checklists (read the one for what you changed)

| Checklist            | File                           | Covers                                                                       |
| -------------------- | ------------------------------ | ---------------------------------------------------------------------------- |
| Smoke (M0 + M1)      | `reference/smoke-checklist.md` | bridge link, query lockdown, guarded writes, dashboard, reveals, pickers     |
| Player view (M2)     | `reference/player-view.md`     | what players can see (`/player`, handouts, canary scan); also after UI edits |
| Obsidian (O2)        | `reference/obsidian.md`        | session notes the bridge renders into the vault                              |
| Play log (O3)        | `reference/play-log.md`        | recorder, roll credit, session events                                        |
| Obsidian mirror (O4) | `reference/mirror.md`          | Foundry notes mirrored into the vault                                        |
