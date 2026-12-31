# Foundry AI Tool: Architecture

> The system from first principles: the idea, the contracts, and the data flows, not a
> line-by-line code recap. This is the spec the implementation is measured against.
>
> **Scope of this document.** The system described here is the _trimmed_ one we actually
> ship and run: **Windows-targeted, Dungeons & Dragons 5e only.** There is no macOS support
> and no multi-system support beyond a single registered D&D 5e adapter. Where the design
> deliberately keeps a door open (the system-adapter registry), this document says so and
> explains why the door stays useful even with one adapter behind it.

---

## 1. The concept

Foundry VTT is a virtual tabletop: it holds the _entire live state of a game session_:
actors and their sheets, tokens on a map, the combat tracker, scenes, journals and quests,
compendiums of monsters and items, the chat log. All of that lives inside Foundry's
browser-side JavaScript world, reachable only by code running _inside_ that browser tab.

An AI assistant (Claude, or any other [Model Context Protocol](https://modelcontextprotocol.io)
client) has no way to reach into a browser tab. The **idea** of this project is to close that
gap by turning Foundry into a set of **MCP tools**:

- _Read_ tools that answer questions about game state, such as "what's in this scene?", "what are
  the PCs' hit points?", "whose turn is it?", "what undead of CR 5 exist in my compendiums?"
- _Write_ tools that change the game on the GM's behalf: create an NPC from a stat block,
  drop tokens onto the canvas, advance the combat turn, apply damage, roll initiative, post
  to chat, generate a battle map.

Once Foundry's capabilities are expressed as MCP tools, two things become possible:

1. **A conversational GM assistant.** A GM talks to Claude ("set up the goblin ambush from
   the module on the current scene") and Claude calls the tools to make it happen, narrating
   and reasoning as it goes.
2. **A live dashboard.** A standalone web app watches the session in real time and
   surfaces an AI that comments on combat, answers tactical questions, and can drive
   the same tool surface, without Claude Desktop in the loop at all.

The trick is that the AI never touches Foundry directly. Every capability is mediated by a
small in-Foundry module that runs inside the browser context and exposes a narrow, audited,
**GM-gated** bridge to the outside world. The AI sees tools; the module sees Foundry's API;
a pair of well-defined wire contracts connect them.

### The four moving parts

```text
   ┌──────────────────┐   stdio (MCP)    ┌──────────────────────────────────────────────┐
   │  Claude Desktop / │◄────────────────►│  mcp-server: stdio wrapper (index.ts)         │
   │  any MCP client   │                  │  - speaks MCP to the client                   │
   └──────────────────┘                   │  - relays to the control channel              │
                                          └───────────────┬──────────────────────────────┘
                                                          │ TCP, JSON-lines
   ┌──────────────────┐   HTTP + SSE                      │ 127.0.0.1:31414  (control channel)
   │  Dashboard (web)  │◄───────────┐                     ▼
   │  dashboard UI     │            │      ┌──────────────────────────────────────────────┐
   └──────────────────┘            └─────►│  mcp-server: BACKEND (backend.ts)             │
                              (SSE server  │  - control-channel server (ping/list/call)    │
                               + tool proxy│  - tool dispatch → tool classes               │
                               in Node)    │  - system-adapter registry (D&D 5e)           │
                                           │  - Foundry connector (WebSocket server)       │
                                           └───────────────┬──────────────────────────────┘
                                                           │ WebSocket :31415
                                                           ▼
                                           ┌──────────────────────────────────────────────┐
                                           │  Foundry VTT (browser): foundry-mcp-bridge    │
                                           │  - socket bridge (dials out to the backend)   │
                                           │  - query handlers → Foundry's live API        │
                                           │  - GM-gating, permissions, transactions       │
                                           │  - session-event tracker (chat/combat feed)   │
                                           └──────────────────────────────────────────────┘
```

The rest of this document walks each part and then traces two requests end-to-end.

### Port map (localhost)

| Port    | Protocol        | Spoken between                                      |
| ------- | --------------- | --------------------------------------------------- |
| `31414` | TCP, JSON-lines | stdio wrapper **and** dashboard → backend (control) |
| `31415` | WebSocket       | Foundry module → backend (the "Foundry connector")  |

Both listen on `127.0.0.1` by default. The Foundry link (31415) opens to other
interfaces only with `FOUNDRY_LINK_HOST`; the dashboard (3000) only with `DASHBOARD_HOST`
plus a `GM_DASHBOARD_TOKEN` of at least 32 characters (it refuses to start otherwise).

> **Wire identifiers are frozen contracts.** The Foundry module id `foundry-mcp-bridge`, the
> Foundry settings namespace `foundry-mcp-bridge`, the game-socket channel
> `module.foundry-mcp-bridge`, and the query-method prefix `foundry-mcp-bridge.*` are
> load-bearing: existing installs and all three processes key off them. They are intentionally
> _not_ renamed even though the product is now "Foundry AI Tool." A true rename is a separate,
> migration-gated change.

---

## 2. The in-Foundry module (`foundry-mcp-bridge`)

**Package:** `packages/foundry-module`. **Runs:** inside Foundry's browser tab, loaded as a
Foundry ESModule (`dist/main.js`).

This is the only component with direct access to Foundry's live API (`game`, `canvas`,
`CONFIG`, the document classes `Actor`/`Scene`/`Token`/`JournalEntry`, hooks, etc.). Its job
is to be a **disciplined gateway**: expose exactly the operations the tools need, enforce
who's allowed to call them, and make writes safe and reversible.

### Lifecycle (`main.ts` and `bridge-link-lifecycle.ts`)

The module hooks Foundry's lifecycle in `main.ts`. The link itself (starting and stopping the
socket bridge, its state, the heartbeat, the "server not found" notice and the GM link toasts with
their `linkState` relay) lives in `bridge-link-lifecycle.ts`; `main.ts` hands over to it, and a
test keeps it that way.

- **`init`**: register settings, register the bridge handlers into the module-private
  handler table (`bridge-handlers.ts`, **not** `CONFIG.queries`; see below), register
  campaign hooks, and start the **session-event tracker** (hooks that buffer chat and combat
  activity; see §7's feed). Diagnostics error-capture is installed even earlier, at module
  evaluation time, so it catches the earliest console/uncaught errors from _other_ modules.
- **`ready`**: **the GM gate.** If the current user is not a GM (and the
  `allowNonGmAccess` world setting, default off, is not on), the bridge start
  (`onReady()`) returns immediately and silently: no connection, no notifications. The same
  `ready` hook has already started the usage recorder and the Tarokka table watch on every
  client, and it goes on to register the roll socket listener, so those run for players too. Only
  for a GM does the bridge read settings, auto-connect the socket bridge if enabled, build the enhanced creature index
  if needed, and begin heartbeat monitoring + reconnect.

The connection is **outbound**: the module dials the backend, not the other way around. This
matters for the remote-hosting story: a hosted Foundry can reach a bridge, even though the
bridge can't reach into a hosted Foundry.

### Transport (`socket-bridge.ts`)

The module dials one **WebSocket** (`ws://host:31415/foundry-mcp`) to the backend. There is no
other transport (a WebRTC alternative was removed in PB-09; a stale `connectionType` world setting
from older versions is ignored). The message protocol on top is described in §3's Foundry-link
protocol. The bridge reconnects with exponential backoff, because the backend cycles often.

### Query handlers (`queries.ts` + `data-access.ts`)

Every capability the module exposes is a **query handler** registered under a
`foundry-mcp-bridge.*` key, e.g. `foundry-mcp-bridge.getCharacterInfo`,
`foundry-mcp-bridge.listCreaturesByCriteria`, `foundry-mcp-bridge.planLiveChange`, in a
**module-private table** (`bridge-handlers.ts`). When a query arrives over the transport, the
socket bridge looks the method up in that table and invokes it; the table _is_ the dispatch
table.

The handlers are deliberately **not** in Foundry's `CONFIG.queries`: Foundry relays
`User#query` calls from any user holding the "Query Users" permission (Player by default) to
the GM's client and runs whatever is registered there, so a player could have called any
bridge handler from the console. The only `CONFIG.queries` entries the module registers are
narrow GM-to-GM helpers (`gm-helper-queries.ts`, e.g. "open this document on my screen"), on
Foundry 14.352+ only, each rejecting a missing, unknown, forged or non-GM sender.

`queries.ts` is a thin shell (the data access, the GM gate and `registerHandlers`); the handlers
live in `queries/<domain>.ts` (actors, actor-authoring, compendium, scenes, combat, journals,
chat-rolls, records, guarded, diagnostics). Each domain file starts with a registration table
that gives every wire method its **kind**: `write`, `recordless-write` or `read`. The heavy
lifting (reading actor sheets, building creature indexes, creating documents, attaching roll
buttons to chat cards, etc.) lives in `data-access.ts`. Every handler routes through a
`validateGMAccess()` check that **silently fails** for non-GM users, which is defense in depth on
top of the `ready`-hook gate.

Every registered handler has a caller: `bridge-callers.contract.test.ts` reads the backend,
dashboard and shared sources and fails on a handler nothing sends, or a full wire name with no
handler.

---

## 3. The two wire contracts

There are **two** distinct socket layers, and keeping them separate is central to the design.

### 3a. The control channel: `127.0.0.1:31414` (TCP, JSON-lines)

This is the contract between the **MCP server's outer clients** (the stdio wrapper, and the
dashboard) and the **backend**. It is a plain TCP socket carrying **newline-delimited
JSON**. One JSON object per line, request and response correlated by an `id` the caller
generates.

The channel has no login, so a client must start with a JSON object on its first line.
`control-reader.ts` closes the socket without a reply when the first non-empty line is not a JSON
object (an HTTP `Host:` header line is not one), or when a later line that is not JSON looks like an
HTTP request line (`POST / HTTP/1.1`), or when a line grows past 8 MiB without a newline. A web
page can POST to `127.0.0.1:31414` without a preflight, and without this the JSON body line would
run as a `call_tool`.

**Request:**

```json
{"id":"<caller-generated>","method":"<ping|hello|list_tools|call_tool|record_usage>","params":{...}}
```

**Response:**

```json
{"id":"<same id>","result":{...}}
        or
{"id":"<same id>","error":{"message":"..."}}
```

The five core verbs (`CONTROL_METHODS` in `shared/src/protocol.ts`). The backend also answers
methods outside that list; they are listed below the table.

| Method         | `params`                                                                                     | `result`                                                                     |
| -------------- | -------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| `ping`         | _(none)_                                                                                     | `{ "ok": true }`                                                             |
| `hello`        | wrapper: `{ "version", "build", "sets" }`; dashboard: `{ "client": "dashboard", "version" }` | `{ "ok": true }`                                                             |
| `list_tools`   | _(none)_                                                                                     | `{ "tools": [ <MCP tool definitions> ] }`                                    |
| `call_tool`    | `{ "name": "...", "args": {...}}`                                                            | MCP tool result: `{ "content": [{"type":"text","text":"..."}], "isError"? }` |
| `record_usage` | `{ "events": [...] }` (dashboard only)                                                       | `{ "accepted": n, "dropped": n }`                                            |

`hello` is the first line a client sends on a new connection. A backend from before it answers
"Unknown method", and both clients send it with no pending request, so that reply is dropped. The
wrapper's `build` is a hash of its tool-set lists (`build-id.ts`); `get-preflight` warns when a
connected wrapper is older than the bridge, sends no version, or has the bridge's version from a
different build. A wrapper that sends no `build` is compared by version only. There is no control
call in the list above that returns the wrapper list: `get-preflight` reads it in-process, and the
read-only `wrapper_status` call (no params; result `{ current, build, wrappers: [{ version, build,
sets }], behind }`, names and versions only) hands the same object to the dashboard. A connector
older than the backend also gets one outdated line appended to a successful `call_tool` answer, at
most once per connection every 6 hours. The backend also answers
calls that are not listed here: `link_status` (whether the module's socket is connected; the Pi
health check and the Assistant GM probe it), `character_sheet`, `player_roll`, `player_portrait`, the
switch views `session_switches` and `feature_switches`, `session_notes`, `record_handout_seen`,
`omens` (omens by post: `{ action: list|decide|outbox|claim|finish|set-player, ... }`, dashboard only,
never forwarded by the stdio wrapper),
`downtime` (I-180; `{ action: list|save|delete, userId, name?, id?, text? }`, result `{ entries }`;
the players' downtime inbox in the vault, one player's own entries per call),
`live_sweep`, the player connector's `list_player_tools` and `player_tool`, the remote GM connector's
`remote_gm_list` and `remote_gm_call` (`{ set, name?, args? }`; the dashboard's `/mcp/<set>` routes send
the set from the path, the backend runs only tools that set lists), `record_call` (the
dashboard tells the bridge about a `get-my-handouts` or `get-my-play-stats` call it answered
itself, so the call log has it: `{ tool, userId, ms, size, ok }`, result `{ ok }`), and the two "who
uses what" calls (D-146): `record_client` (`{ piece, who, install?, name?, version }`, result `{ ok }`;
keeps which version of the connectors, the Claude app, the player helper or the Obsidian plugin a
person runs in `_usage/clients.json`) and `who_uses_what` (`{ days }`, clamped to 1 to 90; the
counts report behind the dashboard's GM-only `GET /api/who-uses-what`); see `backend.ts`. The bridge
also writes the tool call log (`_usage/<date>.calls.jsonl`), so it sits with the bridge, on the Pi
when the connectors point there. A GM connector's line carries the `install` id from its `hello` (which
PC asked). The dashboard's successful reads are written as one line per tool per hour with a `count`
(held in memory until the hour ends or the backend is stopped); everything else is one line per call.
Readers count a self-refreshing page (the same tool every 30 s, `page-calls.ts`) apart from what
people asked.

A `call_tool` result always wraps the tool's output as MCP content: the first text block holds the
tool's output, either a plain string or a JSON-serialized object; the backend may append one
outdated-version line as a later block (section 3a). Errors are returned **in-band** as
a successful frame with `isError: true` and the message in the text block, not as a transport
`error`. (A transport-level `error` is reserved for malformed requests / unknown methods.)
Callers unwrap `content[0].text` and `JSON.parse` it opportunistically.

This is deliberately the _same_ protocol the stdio wrapper and the dashboard both speak, which
is what lets the dashboard reuse the entire tool surface without a second backend.

### 3b. The Foundry link: WebSocket `:31415`

This is the contract between the **backend** (acting as a server) and the **Foundry module**
(acting as a client that dials out). Messages are JSON objects discriminated by a `type` field.

Backend → module:

```json
{"type":"mcp-query","id":"query-N","data":{"method":"foundry-mcp-bridge.<handler>","data":{...}}}
{"type":"ping","id":"..."}
```

Module → backend:

```json
{"type":"mcp-response","id":"query-N","data":{"success":true,"data":<result>}}
{"type":"mcp-response","id":"query-N","data":{"success":false,"error":"..."}}
{"type":"pong","id":"...","data":{...}}
```

The backend keeps a `pendingQueries` map keyed by `query-N` with a 10-second timeout, exactly
as the control channel keeps its own pending map keyed by `id`. The two layers mirror each
other but never share identifiers or sockets.

Two more frames are additive and sit outside the core frame union, like `module-hello` (sent
once when the link opens, so the backend knows which Foundry user holds it: lane 1, PB-02):

```json
{"type":"module-request","id":"module-req-N","data":{"tool":"list-recent-changes","args":{"limit":20},"requestedBy":{"userId":"...","userName":"..."}}}
{"type":"module-reply","id":"module-req-N","data":{"success":true,"data":<result>}}
{"type":"module-reply","id":"module-req-N","data":{"success":false,"error":"..."}}
```

`module-request` runs the other way round (module → backend): the browser that holds the link asks
the backend to run one tool for a GM's "Changes", "Handouts" or "Tarokka" window inside Foundry
(I-108). Only the tools in `MODULE_REQUEST_TOOLS` (`list-recent-changes`, `undo-change`,
`list-revealed-pages`, `plan-page-reveal`, `apply-planned-change`, `get-tarokka-reading`,
`plan-tarokka-reveal`, `list-changes`, `plan-undo-changes`, `get-play-session`,
`mark-play-session`) are
accepted, and only from the currently active module socket; anything else gets a
`module-reply` with `success: false` (a socket that is not the active link gets the shared
`MODULE_NOT_ACTIVE_LINK_ERROR`, and the module treats that like "not connected": it asks the next
GM client instead of giving up). The `args` object may not exceed 20 kB as UTF-8 JSON bytes. The backend
runs the tool through the same in-process dispatch table as the control channel's `call_tool`
(the connector gets it as a callback, so it never imports the tool router) and answers on the same
socket with the same `id`. The module times a request out after 30 seconds (120 seconds for an
undo or an apply) and rejects it when the link closes. A GM whose own browser does not hold the link reaches
it through Foundry's GM-only `user.query` to the browser that does, which forwards the request
(`gm-helper-queries.ts`, the `aiToolRequest` helper query); with "Any GM" a browser whose link is
not the active one takes the same route. An undo from the window carries the GM's name into the
undo's audit entry (`requestedBy`).

The plan and apply tools are narrowed further by the backend (`module-requests.ts`), so a
module request cannot reach a general write: a planner runs only for the actions listed in
`MODULE_PLANNERS` (today `plan-page-reveal` with `reveal-next` or `unqueue`, and
`plan-tarokka-reveal`, which has no action argument to narrow, and `plan-undo-changes`, which
takes only `id`, `scope` and `rewindTable`; a later planner is one more line
there, plus its name in `MODULE_REQUEST_TOOLS`), and
`apply-planned-change` runs only for a plan that one of those planners made through a module
request and whose feature still matches (looked up through the guarded-write service), passing on
only `planId`, `confirm` and `confirmDestructive`. An apply carries the GM's name into its audit
entry (`requestedBy`) like an undo does. Plans made by Claude or the dashboard cannot be applied
from a window. The dashboard's own `apply-planned-change` and `undo-change` calls carry
`requestedBy: "GM (dashboard)"` on the control channel (`CallToolParams`), so an undo made there is
listed as the GM's, not the AI's; Claude's calls carry no name.

The backend also sends one frame to a module socket when it connects, `bridge-hello`
(`{"type":"bridge-hello","data":{"capabilities":["module-request"]}}`), so a new module facing an
older bridge, which never sends it, fails fast with "Update the AI Tool bridge to use this window."
instead of waiting out the timeout; an older module ignores the frame. After every recorded apply
or undo (the guarded-write `addRecordedListener` hook, in `module-requests.ts`) the backend calls
the module query `foundry-mcp-bridge.aiChangesUpdated`; the bridge client answers by sending a
`{type:"ai-changes-updated"}` message on the module's game socket, and open windows fetch the list
again.

**Why two layers?** The control channel is process-local, trusted, and synchronous-feeling
(request/response). The Foundry link crosses the trust/process boundary into a browser, may be
remote, and must tolerate a flaky tab. By
keeping them distinct, each can evolve and harden independently, and the backend can serve
multiple control-channel clients (wrapper + dashboard) while owning a single Foundry link.

---

## 4. The MCP server (`packages/mcp-server`)

This package is **two processes**, not one.

### 4a. The stdio wrapper (`index.ts`)

This is the executable Claude Desktop (or any MCP client) launches. It speaks **MCP over
stdio** and does almost nothing itself:

- On startup it ensures a **backend** is running. It tries to connect to the control channel
  on `127.0.0.1:31414`; if nothing answers, it **spawns** `backend.js` as a child process and
  retries with backoff (up to 40 attempts) until the control channel comes up.
- It registers two relaying MCP handlers: `ListTools` relays to control-channel `list_tools`;
  `CallTool` relays to control-channel `call_tool`. The wrapper is a thin MCP↔TCP shim. The one
  thing it answers itself is the static prompt list (`prompts/list`, `prompts/get`, §4e).
- **Tool sets (PB-12).** `FOUNDRY_AI_TOOL_SETS` names the sets this wrapper lists (`tool-sets.ts`, derived from the modules:
  core, play, prep, build, admin; unset means all). Claude Desktop runs one wrapper per set, each
  its own config entry with its own on/off switch, so a chat carries only the definitions it
  needs. The filter lives in the wrapper only: the backend's `list_tools` still returns every tool,
  which the dashboard uses. The wrapper also filters the prompt list by set and sends MCP
  `instructions`: the core wrapper sends the full text (plan story and every set), the others a short
  one with their own set, the switch-first rule and the language line. Several wrappers start at
  once and may each spawn a backend; a spawned backend that loses the lock exits (code 3) and its
  wrapper connects to the one that won.
- **Version hello.** On connect the wrapper sends `hello` `{version, build, sets}`; the dashboard
  sends `hello` `{client: 'dashboard', version}`. The backend (`wrapper-registry.ts`) lists the
  wrappers connected, and `get-preflight` warns when one is older than the bridge, too old to say
  hello, or has the bridge's version from a different build (§3a). A tool no set lists passes
  through in the entry that serves core, and an empty `list_tools` reply is an MCP error.
- It owns the backend's lifecycle: when stdin closes (the client exits) or it receives
  SIGTERM/SIGINT, it kills the child backend and exits.

Splitting the wrapper from the backend means the _backend can be shared_. Claude Desktop spawns
the wrapper, the wrapper spawns the backend, and the **dashboard connects to that same backend's
control channel**: one Foundry link, many consumers.

### 4b. The backend (`backend.ts`)

The long-lived workhorse. Responsibilities:

1. **Singleton lock.** On start it acquires `foundry-mcp-backend.lock` (a PID file in the OS
   temp dir). If a live, validated backend already holds it, this instance parks forever
   (never resolves) so the client never sees a "server closed" error; a backend the wrapper
   spawned exits instead (§4a, tool sets). The PID check is
   hardened against Windows PID reuse (it validates the holder is actually a node process and
   the lock isn't stale) so an unrelated OS process inheriting the PID doesn't masquerade as a
   running backend.
2. **Control-channel server.** A `net.createServer` on `31414` parsing JSON-lines, handling
   `ping` / `list_tools` / `call_tool` (§3a).
3. **Tool dispatch.** `call_tool` looks the tool name up in a null-prototype name → handler
   map (`tool-router.ts`) and calls the matching handler on one of the **tool classes**. Each domain is a class constructed once at
   startup: `CharacterTools`, `CompendiumTools`, `SceneTools`, `CombatTools`,
   `TokenManipulationTools`, `CombatResolutionTools`, `EncounterTools`,
   `DiagnosticsTools`, the D&D-5e-specific creators, and so on. A tool handler typically
   validates its args, then calls `foundryClient.query('foundry-mcp-bridge.<handler>', data)`
   to reach into Foundry, then shapes the result. The full tool list is the union of every
   class's `getToolDefinitions()`; that union is what `list_tools` returns. Each class is
   wired in by a small tool module (`tools/modules/<family>.ts`: how to build it, its
   definitions, its routes), and `tools/index.ts` lists every module once, in `list_tools`
   order. The backend, the router, the tool list and the test stub are all built from that
   list, so a new tool family is one module file plus one line in the index. Every tool also
   belongs to exactly one tool set, named by the `set` field of its entry in the module's `tools`
   map next to its title and read/write kind (`tool-sets.ts` and `tool-hints.ts` derive their
   lists from the modules; the tool catalog test checks both); a new
   feature gets one tool with an `action` parameter rather than several small tools.
4. **The Foundry connector** (`foundry-client.ts` → `foundry-connector.ts`).
   The backend _is the server_ for the Foundry link: it runs the WebSocket server on `31415`,
   registers the module when it connects, and exposes `query(method, data)` /
   `sendMessage(msg)` over that socket.
5. **Bridge vault, guarded writes and the event pump** (§4d).

Tool handlers never see the transport. They call `FoundryClient.query()`, which throws a clear
"module not connected" error if Foundry isn't linked, and that specific error is what lets the
dashboard distinguish "backend up, Foundry down" from "channel down" (§7).

### 4c. Configuration (`config.ts`)

A Zod-validated config object sourced from environment variables with sane defaults: Foundry
host/port (`31415`, namespace `/foundry-mcp`), a `toolResponseMaxChars` cap to keep
tool outputs from blowing past model context, and the server name/version.

### 4d. Bridge vault, guarded writes, event pump

**Vault (`vault/`).** Everything in Foundry world data reaches every connected client
(hiding is client-side only), so GM-only data lives **outside Foundry**, on the backend host:
`<dataDir>/<worldId>/{gm,sessions,backups}/`. `dataDir` is `FOUNDRY_AI_DATA_DIR`, else
`%APPDATA%\foundry-ai-tool\vault` (Windows) or `$XDG_DATA_HOME` / `~/.local/share/...`
(Linux). The world id comes from `getWorldInfo`, cached per module connection. Every name is
validated (no traversal); JSON files carry a `{schema, updatedAt, data}` envelope and are
written atomically (temp file, fsync, rename with Windows lock retries) through a per-file
queue. `npm run vault -- export|import` backs a world's vault up, since Foundry's own backup
does not include it. `npm run vault -- forget-user <world> <user> [--chat-only] [--dry-run]`
removes one Foundry user's play-log and usage records (the player guide's removal promise); it
refuses to write while a bridge backend holds its lock.

**The write gate (module `write-gate.ts`, P-036).** Every bridge handler is registered with a kind
(`write`, `recordless-write` for chat, rolls and other writes that make no change-journal record,
or `read`; the kind is a required argument of `bridgeHandlers.on/set`, so none is unclassified).
`registerHandlers` wraps every write kind once, so it refuses with "Write
operations are disabled in the module settings" while "AI Tool: Allow Write Operations" is off, whoever
calls (Claude or the dashboard). Guarded writes keep their own gate below. The actor-creation and
journal write functions call `requireWriteOperations()` too, and the actor quantity limit lives in
`data-access/actor-creation.ts`.

**Guarded writes (`guarded-write/service.ts` + module `data-access/guarded-write.ts`).**
New features change game state through one flow: a read-only `plan-*` tool builds a plan →
`get-planned-change` shows its diff → `apply-planned-change` applies it after explicit
confirmation → `list-recent-changes` / `undo-change`. The **backend** owns plans (in memory,
15 minutes), confirmation (`confirm`, plus `confirmDestructive` when the plan deletes
anything) and the **audit ring** (`gm/audit.json`, 500 entries, big deleted-document
snapshots in `backups/`). The **module** only snapshots targets (`snapshotGuardedOps`) and
executes (`applyGuardedOps`), re-checking on its own: a GM client, "AI Tool: Allow Write Operations",
the feature's own switch (`feature.<id>.enabled`, off unless the feature registers `defaultEnabled`; live play, ownership,
player portrait, table viewer, rules check and change undo start on; not needed for undo), and that
every target still matches the plan-time snapshot; otherwise nothing is written. Actors and
Items it touches get the 2014/2024 rules tag; a failing op rolls back the ones before it;
success is logged as a GM-only `gm-change` session event. Undo sends the inverse ops
(`inverseGuardedOp` in `shared`) expecting the state the apply left behind, so a document
edited since reports a conflict instead of being clobbered. Plans whose data is secret use
vault ops (`vault-set` / `vault-delete` on `gm/*.json`) instead of Foundry ops; a plan may hold
both ("mixed", e.g. a Tarokka reveal: a player page in Foundry plus the vault records). Vault
conflicts are checked before anything is written, and if the vault write fails after the Foundry
part, the Foundry part is rolled back. A feature can raise a plan to destructive (`risk`).

**Tarokka (`tarokka/`, module `tarokka.ts`).** The first feature on this flow: readings (built-in
crypto roll or cards the GM chose) live in `gm/tarokka.json`, links in
`gm/tarokka-config.json`, published player pages in `gm/reveals.json`. The module's card table writes two world settings (the public table and the optional card pictures); a flip goes through `plan-tarokka-reveal` and `apply-planned-change`, like any reveal.

**Event pump (`event-pump.ts`).** The module's session-event buffer is in memory and lost on
reload, so the backend polls `getRecentEvents` (cursor minus 1 ms, id de-duplication, cursor
persisted per world) and appends every event to `sessions/<local-date>.jsonl` in the vault.
On by default; `FOUNDRY_AI_EVENT_LOG=off` disables it.

**Usage log (`usage-log.ts`, `usage-pump.ts`).** Which controls of the dashboard, the `/player` page
and the module people use (I-084, `docs/design/USAGE-LOG.md`). The dashboard sends batches over the
control method `record_usage` (handled in `backend.ts`, never a tool, never forwarded by the stdio
wrapper); the usage pump polls the module's `getUsageRecords`. `UsageLog` de-duplicates by `key` and
appends to `sessions/<local-date>.usage.jsonl`. The Obsidian note `AI Tool/Usage/Dashboard usage.md`
(GM vault only) is built from it. `FOUNDRY_AI_USAGE_LOG=off` disables it. The control catalogue
(`shared/src/usage-catalog.generated.ts`) comes from `npm run usage:catalog` (generated by `npm ci` and the shared scripts, not committed); CI checks that the sources produce a valid one.

### 4e. MCP prompts (`prompts/`)

Claude Desktop shows an MCP server's prompts as ready-made "/" prompts, so a GM new to the tool
has buttons instead of having to know what to ask. The stdio wrapper declares the `prompts`
capability (`PROMPTS_CAPABILITY`) and `registerPromptHandlers()` (`prompts/register.ts`) answers
`prompts/list` and `prompts/get` itself: the prompts are static, so there is no control-channel
round trip and listing or getting one never depends on Foundry being connected. A bad request
(unknown prompt or argument, missing required argument) is a JSON-RPC invalid-params error with a
message the GM can read.

The wrapper also answers `resources/list` and `resources/read` itself for one static MCP Apps page,
the change card (`change-card.ts`, `ui://foundry-ai-tool/change-card`). `withChangeCardMeta` adds
`_meta.ui.resourceUri` to the `plan-*` tools in `tools/list` (not prep or player, whose size budgets
have no room); a host with MCP Apps shows a read-only diff card next to the text plan, other hosts
ignore it. Apply still goes through `apply-planned-change`.

Everything else in the folder is pure (no SDK, no network) and unit-tested: `types.ts`,
`arguments.ts` (validation: unknown arguments refused, blank counts as missing, length limits,
`oneOf`, defaults; typed text is cleaned and backticks become apostrophes), `text.ts` (message
assembly and the shared rules), one file per prompt, and `index.ts` (`PROMPTS`, `listPrompts()`,
`getPrompt()`).

The seven prompt names are locked, because the GM docs refer to them (descriptions may change,
names may not): `prep-next-session` (optional `focus`), `rules-question` (required `question`),
`session-recap` (optional `audience` gm or players, default gm; optional `session`, a number or
`latest`), `npc-improv` (required `npc`), `encounter-check` (optional `scene`),
`reveal-handout` (required `page`) and `paper-sync-photos` (optional `characters`, play set).

Each `get` returns exactly one user message written as the GM speaking to Claude: a goal, what the
GM typed (JSON-quoted, and the rules say it is only a topic), numbered steps naming tools by their
exact catalog names, and rules. The rules carry the safety model:

- Prompts only read, except `reveal-handout` and `paper-sync-photos`. Any change goes through plan, show, apply: a `plan-*`
  tool, `get-planned-change`, then `apply-planned-change` only after the GM says yes to that plan.
  Where no plan tool fits a follow-up change, Claude describes the exact change and waits for a
  yes before any tool that writes.
  `reveal-handout` plans with `plan-page-reveal`, shows the plan, asks a plain yes or no, and
  applies (with `confirmDestructive`) only after a yes.
  `paper-sync-photos` reads the sheet photos itself (no image code), plans with `plan-paper-sync`
  once per character, shows each plan with a CHECK mark on changes that rest on an unsure reading,
  lists every unsure or unreadable field before asking which plans to apply, and applies only
  the plans the GM said yes to.
- The players version of `session-recap` may name only `PLAYER_RECAP_TOOLS` (the play session, play stats, session
  log, revealed page titles, `check-secret-terms`). It follows the `/player` page projection
  (§7): every line is written fresh from the event type and the `visibility` block, an event's
  `description`, `details` and `actorName` are never copied (only a player character's public roll
  line and damage or healing `amount`), events without a `visibility` block are dropped, stats
  are used only as per player character counts (no loot, scene or creature names), and only
  revealed pages that exist and are observable count as handouts.
- A rules answer names the book, pack or journal and the rules version, 2024 first.
- No em dashes, in prompts or in what Claude writes.

`prompts/prompts.test.ts` builds the real tool catalog (`collectToolDefinitions()` over
`test-support/stub-tool-deps.ts`, shared with `tool-catalog.test.ts`) and fails when a prompt
names a tool that does not exist, backticks a word that is not a parameter of a tool the same
message names, misses a required argument, lets the players recap name a GM tool, or contains an
em dash. `prompts/register.test.ts` runs list and get through an SDK client and server on
in-memory transports. `scripts/standalone-smoke-test.mjs` repeats the tool-name check against a
live backend's `list_tools`. To add a prompt: a new file, an entry in `PROMPTS`, and samples in
`prompts.test.ts`; the locked-names test then needs the deliberate update.

---

## 5. The D&D 5e system adapter (behind the registry)

Foundry is system-agnostic; "an actor" means something different in D&D 5e than in any other
system. The tools that _reason about creatures_ (search the compendium, list creatures by
criteria, extract character stats) need system-specific knowledge: where the Challenge Rating
lives, what counts as a creature type, how to describe a filter in English.

Rather than hard-code D&D 5e throughout the tool layer, the design isolates that knowledge
behind a **registry + adapter interface** (`packages/mcp-server/src/systems`):

- **`SystemAdapter`** (`types.ts`): the interface every system implements:
  `getMetadata()`, `canHandle(systemId)`, `getFilterSchema()` (a Zod schema),
  `matchesFilters(creature, filters)`, `getDataPaths()` (e.g.
  `challengeRating → "system.details.cr"`), `getPowerLevel(creature)`,
  `extractCharacterStats(actorData)`, and the formatters. The interface is written in terms of
  _concepts_ (power level, creature index, filters) rather than D&D nouns, so it isn't a D&D
  interface wearing a generic name.
- **`SystemRegistry`** (`system-registry.ts`): a `Map<SystemId, SystemAdapter>` with
  `register()`, `getAdapter(systemId)` (exact match, then `canHandle()` fallback for aliases),
  and `getSupportedSystems()`. A single global instance via `getSystemRegistry(logger)`.
- **`DnD5eAdapter`** (`systems/dnd5e/adapter.ts`): the **one** registered adapter. It owns the
  5e filter schema (CR, creature type, size, spellcasting, legendary actions…), the 5e data
  paths, and the 5e formatting. `SystemId` is now `'dnd5e' | 'other'`.

At backend startup (`backend.ts`):

```ts
const systemRegistry = getSystemRegistry(logger);
systemRegistry.register(new DnD5eAdapter());
```

and the registry is injected into `CharacterTools` and `CompendiumTools`. Those tools look up
`registry.getAdapter(world.systemId)` and delegate the system-specific decisions to it.

**Why keep the registry with only one adapter?** Because it is the seam that keeps the design
_honest_. The tool layer talks to an interface, not to D&D constants; the 5e knowledge is
quarantined in one folder; and the cost of the abstraction is one `register()` call. The
project is D&D-only _by product decision_, not because 5e assumptions have leaked everywhere.
Adding a system later means writing an adapter and registering it, not editing the tools. The
parallel `IndexBuilder` interface exists for the same reason on the Foundry side, where the
creature index is actually built in the browser against live compendiums.

---

## 6. GM-gating & security

The threat model is simple but real: the bridge can _change the live game world_, and a
Foundry world has non-GM players connected to it. The module must guarantee that only the GM
can drive it, and that even the GM can't fat-finger a destructive bulk operation.

**Defense in depth, in layers:**

1. **The `ready`-hook gate (module).** On `ready`, a non-GM user makes the bridge start (`onReady()`)
   return immediately: no socket bridge, no query handlers doing work, no bridge UI. This is
   silent by design: a player gets no error, no hint the bridge exists. Only `onReady()` returns
   early. The usage recorder, the Tarokka table watch and the roll listener start in the same
   `ready` hook and still run on player clients.
2. **Per-handler GM validation (module).** Every query handler calls `validateGMAccess()`,
   which returns a silent failure unless `game.user.isGM` (or the opt-in `allowNonGmAccess`,
   default off). So even if a handler were reachable some other way, it does nothing for a
   non-GM.
   **Not reachable through Foundry's query relay.** Bridge handlers live in a module-private
   table, never in `CONFIG.queries` (§2), so a player's `User#query` cannot reach them.
3. **Socket-message GM checks (module).** The game-socket listener that syncs player roll
   state only performs world-writing actions (`ChatMessage.update`, settings writes) when
   `game.user.isGM`, so a player client receiving the broadcast can't be tricked into writing.
4. **The write gate (`write-gate.ts`).** The master `allowWriteOperations` setting disables every
   classified write handler at once (§2), and the data-access write functions below the bridge
   call `requireWriteOperations()` too (the actor-creation and journal ones). Creating actors from a compendium is bounded by the
   hidden `maxActorsPerRequest` setting (default 10, checked in `data-access/actor-creation.ts`).
5. **Guarded writes (new features).** Off per feature by default, confirmed with a diff,
   audited off-Foundry, conflict-checked and undoable (§4d).
6. **Reversible writes (the change journal).** Created actors, tokens, journals and other
   journaled documents are recorded while the undo switch is on, so the GM can take a whole batch
   back with `plan-undo-changes` (7 days). There is no separate rollback ledger.

**Secrets.** No Anthropic API key is used anywhere: the dashboard makes no paid API calls.

---

## 7. The dashboard (`packages/cogm-dashboard`)

A standalone product that turns the same bridge into a **live session companion**. It is
original work (not derived from upstream) and has **no Claude Desktop dependency at runtime**:
it talks to the backend's control channel directly and makes no Anthropic API calls.

**Two halves:**

- **A Node/Express server (`server.ts`).** It owns the control-channel client and the GM and
  player tokens. It serves the static browser UI and exposes a REST + **Server-Sent Events** API.
- **A pure browser client.** HTML/CSS/JS that renders the Live Feed, the combat tracker,
  and the GM-action surface. It only ever talks to its own server.
  The page is React + TypeScript + Vite (D-109, `web/`) and is served at `/`
  (D-126); the retired addresses redirect
  to `/` (package README, "The React dashboard").

**The live feed (`feed/`).** `McpControlClient` is a hardened, **read-only, never-spawning**
control-channel client (it dials `31414`, never starts a backend). It is built for a backend
that cycles and can go _half-open_ (TCP still ESTABLISHED while the process is dead): TCP
keepalive, a connect timeout, an application-level `ping` heartbeat that forces a reconnect on
silence, a per-request timeout that **tears down the socket** (so one stall doesn't loop
forever), and a _liveness-aware_ `isConnected` that reports false once the channel goes quiet.
`PollingGameFeed` polls three tools on independent cadences: `get-recent-events` (incremental,
using the returned `latestTimestamp` as a cursor), `get-combat-state`, and `get-module-errors`,
with re-entrancy guards, cursor re-seeding on reconnect, and **hysteresis** so a transient
failure doesn't flap the "Foundry reachable" badge. It distinguishes channel-down (report
`unknown`) from "backend up, Foundry module not connected" (report `unreachable`) using the
typed errors from §4b.

**No AI in the dashboard.** The dashboard makes no Anthropic API calls and holds no API key.
AI work happens when someone asks Claude through the MCP tools (subscription-first, D-066).

**The GM-action surface (the write half).** The dashboard can invoke **any** bridge tool via
`POST /api/tool`, but with server-side gating that mirrors the module's risk model:

- Tools are classified (`tool-policy.ts`) as `read` (the `get-`/`list-`/`search-`/`measure-`/
  `plan-`/`suggest-` prefixes plus a small allowlist such as `open-in-foundry`), `write`, or
  `destructive` (an explicit set: `clear-module-errors`, `undo-change`). Deletes inside a
  guarded plan (a template, a map note) are not tools of their own: the plan is destructive.
- `apply-planned-change` and `undo-change` get their `confirm` / `confirmDestructive`
  arguments only from the dashboard's own confirmation. The confirm modal shows the plan's
  diff and asks for the destructive confirmation when the plan deletes something; a **Recent
  Changes** pane lists applied changes with Undo. `gm-change` events never reach a player
  stream.
- **Reads are always free.** Writes require a master **GM Actions** switch (off by default) to
  be on **and** an explicit `confirm`. Destructive tools require a _second_ `confirmDestructive`.
  Gating is enforced on the **server**, not in CSS, so a hostile browser can't bypass it.

This is also where the **player vs GM split** lives (`auth.ts`, `requireGm`, `redact.ts`,
role-aware `sse.ts`, `player/projection.ts`, `/player`). The player page never joins the GM hub:
it has its own stream and `/api/player/*` routes, which carry only the allowlist projection of the
state (`player/projection.ts`), so the player view shows the combat order and public feed without
hidden HP, notes, or write access. Every GM-hub broadcast still goes through `gmOnly`
(`redact.ts`), which sends nothing to a non-GM client, and the write surface is gated server-side,
behind auth.

---

## 8. Two end-to-end flows

### Flow A: Claude asks "what undead of CR 5 are in my compendiums?"

```text
Claude → (MCP/stdio) → wrapper → (control 31414: call_tool list-creatures-by-criteria)
       → backend dispatch → CompendiumTools.handleListCreaturesByCriteria(args)
         │  looks up world systemId, gets DnD5eAdapter from the registry
         │  builds 5e filters {creatureType:"undead", challengeRating:5}
       → foundryClient.query("foundry-mcp-bridge.listCreaturesByCriteria", filters)
       → (Foundry link 31415: {type:"mcp-query", id, data:{method, data}})
       → module socket bridge → bridge handler table["foundry-mcp-bridge.listCreaturesByCriteria"]
         │  validateGMAccess() ✓
         │  reads the enhanced creature index, applies the adapter's matchesFilters()
       → {type:"mcp-response", id, data:{success:true, data:[...creatures]}}
       → backend resolves the pending query → adapter.formatCreatureForList(each)
       → control-channel result {content:[{type:"text", text:"<json>"}]}
       → wrapper → Claude sees the tool result and answers in prose
```

Key points: the **registry** decides what "CR 5 undead" means; the **enhanced creature index**
(prebuilt in the browser) makes the filter fast; the result crosses _both_ wire contracts, each
correlating its own id.

### Flow B: Dashboard GM clicks "advance combat turn"

```text
Browser → POST /api/tool {name:"advance-combat-turn", confirm:true}
        → app.ts classifyTool() (defined in tool-policy.ts) → "write" → checks gmActionsEnabled ✓ and confirm ✓
        → McpControlClient.callTool("advance-combat-turn", args)
        → (control 31414: call_tool) → backend → CombatTools.handleAdvanceCombatTurn
        → foundryClient.query("foundry-mcp-bridge.advanceCombatTurn") → module → Foundry combat API
        → response climbs back → server replies {ok:true, ...}
        ── meanwhile ──
        PollingGameFeed's get-combat-state poll picks up the new turn
        → handlers.onCombat() → SseHub.broadcast("combat", …) → browser tracker re-renders
```

Key points: the dashboard uses the **exact same backend** as Claude Desktop (no second
backend), the write is **gated server-side** (switch + confirm), and the _confirmation the GM
sees_ in the UI comes from the live SSE feed, not from the tool's return value.

---

## 9. Design principles (why it's shaped this way)

- **The AI sees tools, never Foundry.** Every capability is an MCP tool with a schema; the
  module is the only code with Foundry API access. This is the security boundary and the
  stable contract.
- **Two wire layers, kept separate.** A trusted, process-local control channel (JSON-lines TCP)
  and an untrusted, possibly-remote, possibly-encrypted Foundry link. Each hardens
  independently; the backend bridges them.
- **One backend, many clients.** Splitting the stdio wrapper from the backend lets Claude
  Desktop and the standalone dashboard share a single Foundry link and the single tool surface.
- **Knowledge quarantined behind interfaces.** D&D 5e specifics live in one adapter behind a
  registry; the tool layer speaks to the interface. One adapter today, but the seam is real.
- **GM-gated, defense in depth.** Silent non-GM gate, per-handler checks, risk-classified
  writes, reversible transactions, and server-side gating on the dashboard. Secrets never reach
  the browser.
- **Built to survive a flaky backend.** Half-open detection, heartbeats, request timeouts that
  reconnect, cursor re-seeding, and reachability hysteresis, because the backend cycles and the
  Foundry tab is just a browser tab.
- **Naming.** "co-GM" in prose (docs, UI text, comments); `cogm` in ids, paths, packages and
  environment variables (`packages/cogm-dashboard`, `COGM_*`); `CoGM` only inside a camelCase
  identifier and in the `X-CoGM-Token` request header. "Legacy" in the dashboard server means one thing, the retired `/legacy/` page
  address that redirects to `/`; the no-split mode is called single-user mode.

---

## Appendix: package map

| Package                    | Role                                                                              | Runs in           |
| -------------------------- | --------------------------------------------------------------------------------- | ----------------- |
| `packages/mcp-server`      | stdio MCP wrapper + backend (control channel, tools, registry, Foundry connector) | Node.js (Windows) |
| `packages/foundry-module`  | `foundry-mcp-bridge`: the in-Foundry gateway                                      | Foundry's browser |
| `packages/cogm-dashboard`  | standalone dashboard (Node SSE server + browser client)                           | Node.js + browser |
| `packages/discord-bot`     | Discord bot (voice recording, session-over post)                                  | Node.js           |
| `packages/obsidian-plugin` | Obsidian plugin (open notes in Foundry)                                           | Obsidian          |
| `shared`                   | shared types/vocabulary                                                           | both              |

The end-to-end test kit (a known world, scenarios, a report, and a fake for CI) is described in
[TEST-KIT.md](TEST-KIT.md).
