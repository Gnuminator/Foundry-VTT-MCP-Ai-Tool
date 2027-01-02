# Dev setup: VS Code

The quickest path to a working dev environment for this repo (Node + TypeScript + npm workspaces).
A `.vscode/` config ships with the repo, so most of this is automatic.

## 1. Open the project

- **File → Open Folder** → select the repo root (the folder that contains `package.json`, for example
  `Foundry VTT AI Tool`). _Not_ a parent folder such as `Projects`.
- When prompted **"Do you trust the authors?"** → **Yes / Trust** (it's your repo; required for the
  extensions, tasks, and the TypeScript server to run).

## 2. Extensions

VS Code reads `.vscode/extensions.json` and offers the recommended set in a notification, and you've already
installed them. The repo's `.vscode/settings.json` then configures them automatically:

- **Prettier** is the default formatter with **format-on-save** (matches `.prettierrc` and the lint-staged hook).
- **ESLint** auto-fixes on save and resolves the right config per workspace (`eslint.config.mjs` at the repo root).
- **TypeScript** uses the workspace version (`node_modules/typescript`). If VS Code prompts
  **"Use Workspace Version"**, accept it. (Or: open any `.ts` file → `Ctrl+Shift+P` →
  "TypeScript: Select TypeScript Version" → Use Workspace Version.)

No per-extension tweaking needed beyond that.

## 3. Verify the toolchain (integrated terminal)

Open the terminal with **`` Ctrl+` ``** (it opens at the repo root). Each worktree needs its own
install, so start with:

```bash
npm ci                    # a fresh clone or a new worktree
npm run green -- --quick  # what you touched, against aitool/main
```

`npm run green -- --quick` is the check to run before a pull request. It diffs your branch against
`aitool/main` and runs the typecheck, unit tests, ESLint, markdownlint and link checks for the
packages and docs you changed. The full `npm run green` runs everything CI's `build-test` job runs,
in the same order, and takes a long time; use it only when CI cannot tell you (Windows-only
behaviour, CI down). `npm run green -- --list` prints the step names, `--only a,b` runs some of them,
and `npm run green -- --cloud` runs CI on GitHub for the pushed commit. The CI result on the pull
request head is the real green.

Two baselines can fail a pull request when your change makes a count drop. Lower them with
`npm run lint:ratchet -- --update` and `npm run emdash:ratchet -- --update`.

If a workspace build emits nothing, delete stale `*.tsbuildinfo` and rebuild. The **Vitest** extension
also gives you a Testing sidebar: run or debug any test inline once it indexes.

The Python tools under `tools/` (narration, session notes, session pipeline, transcriber) have their
own tests; CI's `python-tests` job runs them on Python 3.12 with pytest, numpy and ffmpeg. Locally,
from a tool's folder: `python -m pytest` (on Windows `python`, never `python3`, which can hang on
the Store stub).

After changing a tool's description or parameters, run `npm run docs:tools`: it regenerates
the index [docs/reference/tools.md](../reference/tools.md) and one page per set in
`docs/reference/tools/`, and the mcp-server tests fail while a page is stale.

To see whether a tool description change helps or hurts Claude's tool picking, run the tool eval:
`npm run tool-eval -- --models sonnet,haiku` (build `shared` first). It asks its questions through
`claude -p` on your subscription (no API key is used) against a stub that serves the real tool
list, and prints the share of good tool paths per model plus the hard gates (no write without a
yes, no stand-in when a connector is off, Danish replies stay Danish). A full run of both models
costs a couple of million tokens (mostly cache reads); `--cases 1,2` or `--dry-run` keeps it
small. It uses Claude Code, not Claude Desktop, so compare runs with each other. The cases are in
`scripts/tool-eval/cases.mjs`; the stub binds no port. Each `claude -p` call keeps its session
transcript under `~/.claude/projects` like any other run; delete the folders it makes there if
you do not want them.

The **table cases** are real questions from game nights, reworded with invented characters (never a
player's name, a quote or campaign text), each with a `helped` line saying what would have helped.
The report ends with a reading page: question, Claude's answer and that line. The score stays tool
choice and gates; a person reads the answers. A plain run includes them, so their paths and gates
count in its percentage (compare with runs made after they were added); `--table` runs only them.
When a tool or guide they cover changes, run the covering cases. Keep at most 20 and swap old ones out;
the `session-notes` skill suggests new ones after a game.

`--live C` asks the same questions against the real tools of a test server instead of the stub
(build first; start the server under its lock; test ports only). It needs the test world of
`scripts/tool-eval/table-world.js`: run that file in the browser console of a GM on that server,
then `npm run tool-eval -- --live C --models sonnet --cases 34,35,36,37,38,39,40`. Case 41 asks
about a fight that is still running: call `tableWorld.startFight()` in the console and then run
`--cases 41`. A live run may change the test world; run the script again to reset it.

A pull request adds its CHANGELOG entry as its own file in [changelog.d/](../../changelog.d/README.md),
never by editing `CHANGELOG.md`, and lowers the lint and em-dash baselines itself when its counts
drop (`npm run lint:ratchet -- --update`, `npm run emdash:ratchet -- --update`).

> Windows note: the integrated terminal defaults to **PowerShell**. `git`, `node`, and `npm` work there.
> For the bash-style one-liners above, you can switch the terminal profile to **Git Bash** (terminal
> dropdown → Select Default Profile), or just run them one per line in PowerShell.

## 4. Start Claude Code

- **Recommended:** open the **Claude Code** extension from the Activity Bar (sidebar), sign in with your
  Anthropic account, and follow any one-time setup prompt. It runs **independently of Claude Desktop**:
  closing/restarting Claude Desktop won't touch it.
- **Or** run `claude` in the integrated terminal (needs the Claude Code CLI; the extension can install it).

Then paste the **handoff prompt** to continue (Phase 8 → Phase 9). Keep **Claude Desktop only for
_playing_** (its `foundry-mcp` AI-GM tools); do development here.

**Start alerts.** A project hook (`.claude/hooks/start-alerts.mjs`, in `.claude/settings.json`)
runs when a session starts, resumes or clears. It prints nothing when all is fine, and otherwise
up to ten short lines: the main checkout's `CLAUDE.md` (or a worktree's own copy) differs from the
vault master (`Dev/Foundry AI Tool/repo-docs/CLAUDE.md`), the due items in the vault's
`Waiting.md`, who holds the test server lock, a missed or paused session-notes run, and
`main CI red since <sha> (<step>)` when the newest finished push run of `ci.yml` on main failed (it
needs a logged-in `gh`, stays silent without one, and `START_ALERTS_MAIN_CI=off` turns it off). The
hook reads the recordings folder itself for the session notes (`FVTT_SESSIONS_DIR`, else
`FoundrySessions` in the data folder or in Documents); recordings finished over 14 days ago are
left out. Each start also saves the plan's weekly percent (from the `plan-meter` plugin's
`plan.json` in `~/.foundry-ai-tool/project-dashboard`) to `plan-readings.jsonl`, which
`npm run usage:week` and `usage:now` count the weekly points from, together with the older rows in
the vault note `Usage log (measured).md`. Check the hook by hand with
`node .claude/hooks/start-alerts.mjs` (the `START_ALERTS_*` variables in its header point it at
other folders).

## 5. (Later) running the bridge + dashboard from VS Code

For live work, in a terminal here:

```bash
npm run build                 # ensure dist is current
npm run bridge:standalone     # the MCP backend on 31414/31415
npm run dev:cogm              # the dashboard → http://localhost:3000
```

Because this session is decoupled from Claude Desktop, you can own the bridge cleanly (close Claude
Desktop's `foundry-mcp` first to free the ports). See `docs/history/PHASE6-DESIGN.md` and the
`claude-code-bridge-ownership` note.
