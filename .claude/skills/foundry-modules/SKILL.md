---
name: foundry-modules
description: What each third-party Foundry module does, its settings, gotchas and keep-or-drop verdict. Use when a task touches a module, such as adding or dropping one, module errors, a guide or kit scenario that names one.
---

# Foundry modules: one verified page per module

Each module we keep or may use has a page in `references/<module-id>.md` (the id is the folder name in
`Data/modules`, which is also the id Foundry and the AI Tool use). The pages are written in our own
words from the module's README, its manifest and source on disk, and by driving it on a test
server. Foundry's own UI is `foundry-core-ui`; the test servers are `foundry-test-env`.

## Index

The Strahd list is `scripts/modules/strahd-modules.json` (ids and the verdict word; a test keeps the
all-modules kit profile in step with its ids). No versions here: a page names the version it was
checked on, `C:\FoundryAI\module-archive\pinned.json` names what is pinned, and `get-modules` says what
a world runs.

| Module id                  | Verdict  |
| -------------------------- | -------- |
| `3ds-atlas`                | keep     |
| `JB2A_DnD5e`               | optional |
| `NotYourTurn`              | keep     |
| `autoanimations`           | optional |
| `automated-conditions-5e`  | keep     |
| `calendaria`               | keep     |
| `combat-tracker-dock`      | keep     |
| `dae`                      | optional |
| `dd-import`                | keep     |
| `dice-calculator`          | keep     |
| `dice-so-nice`             | keep     |
| `dnd-forge-artificer`      | keep     |
| `dnd-players-handbook`     | keep     |
| `dnd5e-item-resources`     | optional |
| `find-the-culprit`         | keep     |
| `foundryvtt-actor-studio`  | keep     |
| `fxmaster`                 | keep     |
| `gm-vision`                | keep     |
| `item-piles`               | optional |
| `lib-wrapper`              | keep     |
| `monks-combat-details`     | keep     |
| `monks-common-display`     | optional |
| `monks-little-details`     | keep     |
| `monks-tokenbar`           | keep     |
| `nice-more-dice`           | keep     |
| `polyglot`                 | optional |
| `racooze-map-library`      | optional |
| `racoozes-free-battlemaps` | optional |
| `sequencer`                | keep     |
| `share-media`              | keep     |
| `socketlib`                | keep     |
| `tidy5e-sheet`             | optional |
| `token-action-hud-core`    | keep     |
| `token-action-hud-dnd5e`   | keep     |
| `travel-pace`              | keep     |
| `vtta-tokenizer`           | keep     |

`itempilesdnd5e` is the companion Item Piles needs (no page of its own, see `item-piles`). Tidy 5e
Sheets is not on the Strahd list. FXMaster and Item Piles post a **public** welcome card to chat on
the first GM load: delete the cards before players join.

### Dropped modules (no page; git history has them)

- `ddb-importer`: dropped 2026-11-20. Its settings can hold the D&D Beyond login cookie: never push them, and use only our patched proxy (the upstream one logs the cookie). Imported documents keep `flags.ddb`.
- `tarokka-reading`: dropped (D-130); our own Tarokka table in `foundry-mcp-bridge` replaced it, and the tool has no import of it.
- `monks-player-settings`: dropped 2026-11-04. A player drop-down in Game Settings; leaves a user flag behind.
- `combat-spell-timer`: dropped. It sends an install ping that cannot be turned off.
- `healthEstimate`: dropped; enemy health stays hidden from players.
- `quick-insert`: dropped. If it is ever added, turn on "GMs only" first, or players can search hidden names.
- `tokenmagic` (Token Magic FX): dropped. Removing it leaves `flags.tokenmagic` on tokens and tiles; if it is ever added, turn off automatic template effects (`autoTemplateEnabled`).
- `fxbus` (FX Bus): dropped; it leaves no data. An effect run until stopped stays on every screen until Stop All.
- `theatre` (Theatre Inserts): dropped. Its chat lines lose the speaker.

Modules that were switched off in the old Frostmaiden world are all skipped for Strahd (vault
`Design/Module inventory (Frostmaiden world).md`). `Dev/Foundry AI Tool/Backlog.md` in the vault
lists the module batches.

## Page format (follow it exactly; every page uses these headings in this order)

```markdown
# <Module title> (`<module-id>`)

Verified on Foundry <core version> / dnd5e <version>, module <version>, <YYYY-MM-DD>.
(or: Not verified live: <why>. Mark every unverified claim in place with "(not verified)".)

**Verdict: keep | drop | optional.** <one or two sentences why.>

**For Danni's guides:** <one line a guide can link or quote, plain words, no jargon.>

## What it does

## Where its UI is

## Settings we use and why

## How it interacts with the AI Tool

## Gotchas on Foundry 14 / dnd5e 6

## Sources
```

Rules for a page:

- Short and concrete: about one screen per section. Say what you saw, not what the README promises.
  A claim you did not click through gets "(not verified)" next to it.
- **Settings:** the setting's label as the client shows it, its key (`<module-id>.<key>`), the value
  we use and the reason. List only settings we set or that bite; do not transcribe the whole menu.
- **AI Tool:** name the tools or handlers that read or change what the module touches (for
  example a journal flag, an actor flag, an item activity), say whether our writes survive the
  module's own hooks, and whether the module needs `foundry-mcp-bridge` settings. "No interaction"
  is a valid answer; say so.
- **Gotchas:** version limits (`compatibility.verified`), conflicts with other modules, what breaks
  on a world without the module (data left behind), anything the Pi (Linux, headless) changes.
- **Sources:** one line: the repo URL, then the files you read. No book or campaign text anywhere
  (CLAUDE.md: nothing from licensed content in the public repo).
- Keep the title, the stamp line and the Verdict line exactly as above; the index row copies the
  verdict word.
- Public text reads human: no em dashes, no filler.
- Open a settings window the way a user does (Settings tab, then the button). A window built from
  code can lack what a module adds through its own hook: that fooled the first Player Settings page.

## Adding a module

1. Read its manifest, README and source in `C:\FoundryTest\data\Data\modules\<id>` (server B and C
   have their own copies under their data folders). Test server copies can lag the Pi: check the
   version against `pinned.json` first.
2. Take a test server through `scripts/test-env/lock.ps1 take -Server B` (or C), enable the module
   in the `ai-tool-test` world, drive it by hand in the browser pane, release the lock.
   Enabling many at once: set `core.moduleConfiguration` from the console, then reload.
   A module folder copied in while Foundry runs shows up only after a server restart.
3. Write the page, add the index row, add a kit scenario under `scripts/test-kit/scenarios/` only
   where the module earns one (it changes something the AI Tool reads or writes, or it can break a
   kit run).
