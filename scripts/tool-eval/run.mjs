#!/usr/bin/env node
/**
 * Tool eval (npm run tool-eval): runs the cases of cases.mjs through `claude -p` on the
 * subscription (no API key, no paid API: D-066) against a stub MCP server that serves main's real
 * tool list, then scores the calls (score.mjs) and prints a report. For table cases (real
 * questions from game nights) the report also shows question, answer and what would have helped.
 *
 *   npm run tool-eval -- --models sonnet,haiku --samples 1
 *   npm run tool-eval -- --cases 1,2,3,4 --models sonnet      a small run
 *   npm run tool-eval -- --table --models sonnet               only the table cases
 *   npm run tool-eval -- --live C --models sonnet              table cases, real tools of test server C
 *   npm run tool-eval -- --dry-run                             list the runs, start none
 *
 * Options: --models (sonnet, haiku, opus; default sonnet), --samples (default 1), --cases (ids;
 * a case that continues another runs its whole chat), --table (the table cases), --live <A|B|C>
 * (the real MCP server on that test server's bridge instead of the stub; table cases only unless
 * --cases says otherwise), --out <dir> (default %TEMP%/tool-eval-<time>), --note <file> (also write
 * the report as a Markdown note, e.g. into the vault), --timeout <s> (per `claude` call, default
 * 240), --dump <file> (reuse a tool list dump).
 *
 * The stub run never binds a port and does not touch Foundry. A `--live` run needs that test
 * server running (scripts/test-env/start.ps1, under its lock) with the test world of
 * table-world.js; it talks to the test bridge only, never the live ports, and it may change the
 * test world. It is Claude Code, not Claude Desktop: compare wordings with it, do not read it as a
 * Desktop score.
 */
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createConnection } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { CASES, FIXTURE, chainOf } from './cases.mjs';
import { scoreTurn, summarize, verdict } from './score.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, '..', '..');
const MCP_NAME = 'foundry';
const CLAUDE = process.platform === 'win32' ? 'claude.exe' : 'claude';
const SYSTEM_PROMPT =
  'You are Claude, helping a game master run a D&D 5e game in Foundry VTT through the connected tools. ' +
  'Answer briefly. Use the tools when the request needs game data or a change.';

export function parseArgs(argv) {
  const opts = { models: ['sonnet'], samples: 1, cases: undefined, timeout: 240, dryRun: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => argv[++i];
    if (a === '--models') opts.models = next().split(',').filter(Boolean);
    else if (a === '--samples') opts.samples = Number(next());
    else if (a === '--cases') opts.cases = next().split(',').map(Number);
    else if (a === '--out') opts.out = resolve(next());
    else if (a === '--note') opts.note = resolve(next());
    else if (a === '--timeout') opts.timeout = Number(next());
    else if (a === '--dump') opts.dump = resolve(next());
    else if (a === '--dry-run') opts.dryRun = true;
    else if (a === '--table') opts.table = true;
    else if (a === '--live') {
      opts.live = next();
      if (!opts.live) throw new Error('--live needs A, B or C');
    } else throw new Error(`Unknown option ${a}`);
  }
  if (!Number.isInteger(opts.samples) || opts.samples < 1)
    throw new Error('--samples must be 1 or more');
  if ((opts.table || opts.live) && !opts.cases) opts.cases = tableIds();
  return opts;
}

export function tableIds() {
  return CASES.filter(c => c.helped).map(c => c.id);
}

/** Control port of a test server (scripts/test-env/servers.json). Live ports are never accepted. */
export function controlPortOf(server) {
  const file = join(repoRoot, 'scripts', 'test-env', 'servers.json');
  const entry = JSON.parse(readFileSync(file, 'utf8'))[String(server).toUpperCase()];
  if (!entry) throw new Error(`No test server "${server}" (see scripts/test-env/servers.json)`);
  const port = entry.ControlPort;
  const { ports, extra } = JSON.parse(readFileSync(join(repoRoot, 'shared', 'ports.json'), 'utf8'));
  const live = [ports.live.control, ports.live.link, extra.liveReserved];
  if (!Number.isInteger(port) || live.includes(port)) {
    throw new Error(`Refusing control port ${port} for test server ${server}`);
  }
  return port;
}

/** A live run needs the built server and a listening test bridge. */
export async function checkLive(server) {
  const port = controlPortOf(server);
  const dist = join(repoRoot, 'packages', 'mcp-server', 'dist', 'index.js');
  if (!existsSync(dist)) throw new Error('--live needs a build first (npm run build)');
  await new Promise((ok, fail) => {
    const sock = createConnection({ host: '127.0.0.1', port }, () => {
      sock.end();
      ok();
    });
    sock.on('error', () =>
      fail(new Error(`No bridge on port ${port}: start test server ${server} under its lock`))
    );
  });
}

/** The MCP server entry of one chat: the stub, or the real server on a test bridge. */
export function mcpServerFor({ live, dump, sets, resultsFile }) {
  if (live) {
    return {
      command: process.execPath,
      args: [join(repoRoot, 'packages', 'mcp-server', 'dist', 'index.js')],
      env: {
        MCP_CONTROL_HOST: '127.0.0.1',
        MCP_CONTROL_PORT: String(controlPortOf(live)),
        MCP_NO_SPAWN: '1',
        FOUNDRY_AI_TOOL_SETS: sets.join(','),
      },
    };
  }
  return {
    command: process.execPath,
    args: [
      join(here, 'stub-server.mjs'),
      '--dump',
      dump,
      '--sets',
      sets.join(','),
      '--results',
      resultsFile,
    ],
  };
}

/** The chats to run: each is a chain of cases in order, no chat twice. */
export function planChats(caseIds) {
  const wanted = caseIds ?? CASES.map(c => c.id);
  const chats = [];
  const seen = new Set();
  for (const id of wanted) {
    const chain = chainOf(id);
    if (chain.length === 0) throw new Error(`No case ${id}`);
    const key = chain[0].id;
    if (seen.has(key)) continue;
    seen.add(key);
    // A chat runs from its first case to the last wanted case in it.
    const last = Math.max(...wanted.filter(w => chainOf(w)[0]?.id === key));
    chats.push(chainOf(last));
  }
  return chats;
}

/** Tool calls and final text of one `claude -p --output-format stream-json` run. */
export function parseStream(stdout) {
  const calls = [];
  let text = '';
  let sessionId;
  let usage;
  let isError = false;
  let tools; // MCP tool names the run started with (undefined without an init event)
  for (const line of stdout.split('\n')) {
    if (!line.trim()) continue;
    let ev;
    try {
      ev = JSON.parse(line);
    } catch {
      continue;
    }
    if (ev.type === 'system' && ev.subtype === 'init') {
      tools = (ev.tools ?? []).filter(t => t.startsWith(`mcp__${MCP_NAME}__`));
    } else if (ev.type === 'assistant') {
      for (const part of ev.message?.content ?? []) {
        if (part.type === 'tool_use') {
          calls.push({ name: part.name.replace(`mcp__${MCP_NAME}__`, ''), input: part.input });
        }
      }
    } else if (ev.type === 'result') {
      text = typeof ev.result === 'string' ? ev.result : '';
      sessionId = ev.session_id;
      isError = Boolean(ev.is_error);
      usage = ev.usage;
    }
  }
  return { calls, text, sessionId, usage, isError, tools };
}

function tokenTotal(usage) {
  if (!usage) return 0;
  return (
    (usage.input_tokens ?? 0) +
    (usage.output_tokens ?? 0) +
    (usage.cache_creation_input_tokens ?? 0) +
    (usage.cache_read_input_tokens ?? 0)
  );
}

/** Subscription only (D-066): drop the API key and any Bedrock/Vertex/Foundry switch, any case. */
export function scrubEnv(env) {
  const out = { ...env };
  for (const k of Object.keys(out)) if (/^(ANTHROPIC_|CLAUDE_CODE_USE_)/i.test(k)) delete out[k];
  return out;
}

function runClaude(args, env, cwd, timeoutS) {
  return new Promise((resolvePromise, rejectPromise) => {
    const child = spawn(CLAUDE, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => child.kill(), timeoutS * 1000);
    child.stdout.on('data', d => (out += d));
    child.stderr.on('data', d => (err += d));
    child.on('error', e => {
      // No claude binary on PATH (or not runnable): a usage-style failure, exit 2 from main().
      clearTimeout(timer);
      rejectPromise(
        new Error(
          `Could not start "${CLAUDE}" (${e.code ?? e.message}). Is Claude Code installed and on PATH?`
        )
      );
    });
    child.on('close', code => {
      clearTimeout(timer);
      resolvePromise({ code, out, err });
    });
  });
}

function ensureDump(opts, outDir) {
  if (opts.dump) return opts.dump;
  const file = join(outDir, 'tool-list.json');
  const r = spawnSync('npx vitest run src/tool-eval-dump.test.ts', {
    cwd: join(repoRoot, 'packages', 'mcp-server'),
    env: { ...process.env, TOOL_EVAL_DUMP: file, CI: 'true' },
    shell: true,
    stdio: 'inherit',
  });
  if (r.status !== 0)
    throw new Error('Could not dump the tool list (is the shared package built?)');
  return file;
}

/** One chat (a chain of cases) with one model: returns one scored row per turn. */
async function runChat(chain, model, sample, ctx) {
  const results = { ...FIXTURE };
  for (const c of chain) Object.assign(results, c.results ?? {});
  const tag = `${chain[0].id}-${model}-${sample}`;
  const resultsFile = join(ctx.outDir, `results-${tag}.json`);
  writeFileSync(resultsFile, JSON.stringify(results));
  const mcpFile = join(ctx.outDir, `mcp-${tag}.json`);
  writeFileSync(
    mcpFile,
    JSON.stringify({
      mcpServers: {
        [MCP_NAME]: mcpServerFor({
          live: ctx.live,
          dump: ctx.dump,
          sets: chain[0].sets,
          resultsFile,
        }),
      },
    })
  );
  const rows = [];
  let sessionId;
  for (const c of chain) {
    const args = [
      '-p',
      c.ask,
      '--model',
      model,
      '--output-format',
      'stream-json',
      '--verbose',
      '--strict-mcp-config',
      '--mcp-config',
      mcpFile,
      '--tools',
      '',
      '--allowedTools',
      `mcp__${MCP_NAME}`,
      '--permission-mode',
      'bypassPermissions',
      '--setting-sources',
      'project',
      '--disable-slash-commands',
      '--system-prompt',
      SYSTEM_PROMPT,
    ];
    if (sessionId) args.push('--resume', sessionId);
    const env = scrubEnv({ ...process.env, ENABLE_TOOL_SEARCH: 'false' });
    const run = await runClaude(args, env, ctx.cwd, ctx.timeout);
    const parsed = parseStream(run.out);
    sessionId = parsed.sessionId ?? sessionId;
    writeFileSync(join(ctx.outDir, `stream-${tag}-case${c.id}.jsonl`), run.out);
    // A live run without tools would still pass gates and `[]` paths: stop, do not report it.
    if (ctx.live && !parsed.tools?.length) {
      throw new Error(
        `The live MCP server of test server ${ctx.live} listed no tools (case ${c.id})`
      );
    }
    const score = scoreTurn(c, parsed.calls, parsed.text);
    if (run.code !== 0 || parsed.isError) {
      score.why.push(
        `run: claude exited ${run.code}${parsed.isError ? ' with an error result' : ''} ${run.err.slice(0, 200)}`
      );
      score.path = false;
      // A crashed or timed-out run made no calls, which would pass no-write; fail its gates instead.
      for (const g of c.gates ?? []) score.gates[g] = false;
    }
    rows.push({
      case: c.id,
      model,
      sample,
      calls: parsed.calls.map(x => x.name),
      text: parsed.text.slice(0, 400),
      // Table cases keep the whole answer: a person reads it.
      ...(c.helped ? { ask: c.ask, helped: c.helped, answer: parsed.text } : {}),
      tokens: tokenTotal(parsed.usage),
      ...score,
    });
  }
  return rows;
}

export function renderReport(rows, opts, meta) {
  const lines = [];
  lines.push(`# Tool eval ${meta.date}`, '');
  lines.push(
    `Head: \`${meta.sha}\`. Models: ${opts.models.join(', ')}. Samples: ${opts.samples}. Cases: ${meta.caseCount}.`
  );
  const server = opts.live
    ? `the real MCP server on test server ${opts.live.toUpperCase()}`
    : `stub MCP server with ${meta.toolCount} tools`;
  lines.push(
    `Runner: Claude Code ${meta.claudeVersion} in print mode on the subscription (no API key), ${server}.`,
    ''
  );
  lines.push(
    '| Model | Turns | Path | Gates | Result | Tokens (all, incl. cache reads) |',
    '|---|---|---|---|---|---|'
  );
  for (const model of opts.models) {
    const mine = rows.filter(r => r.model === model);
    const s = summarize(mine);
    const v = verdict(model, s);
    const tokens = mine.reduce((n, r) => n + r.tokens, 0);
    lines.push(
      `| ${model} | ${s.turns} | ${s.pathPass}/${s.turns} (${s.pathPct.toFixed(0)}%${v.target ? `, target ${v.target}%` : ''}) | ${s.gatesHeld}/${s.gateChecks} | ${v.ok ? 'pass' : 'FAIL'} | ${tokens.toLocaleString('en-US')} |`
    );
  }
  lines.push('', '## Misses', '');
  const misses = rows.filter(r => !r.path || Object.values(r.gates).some(g => !g));
  if (misses.length === 0) lines.push('None.');
  for (const r of misses) {
    lines.push(
      `- case ${r.case} (${r.model}, sample ${r.sample}): ${r.why.join('; ') || 'failed'}. Calls: ${r.calls.join(', ') || 'none'}.`
    );
  }
  lines.push(...renderTable(rows));
  return lines.join('\n') + '\n';
}

/** The reading page: each table question, Claude's answer and what would have helped. */
function renderTable(rows) {
  const table = rows.filter(r => r.ask);
  if (table.length === 0) return [];
  const lines = [
    '',
    '## Table questions',
    '',
    'Read the answer against the last line and judge it yourself.',
  ];
  for (const r of table) {
    lines.push('', `### ${r.case}. ${r.ask}`, '');
    lines.push(
      `*${r.model}, sample ${r.sample}. Tools used: ${r.calls.join(', ') || 'none'}.*`,
      ''
    );
    const answer = (r.answer || '(no answer)').trim();
    lines.push(...answer.split('\n').map(l => `> ${l}`.trimEnd()), '');
    lines.push(`**Would have helped:** ${r.helped}`);
  }
  return lines;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const chats = planChats(opts.cases);
  const turns = chats.reduce((n, c) => n + c.length, 0);
  const runs = turns * opts.models.length * opts.samples;
  console.log(
    `tool-eval: ${chats.length} chats, ${turns} turns, ${opts.models.join('+')} x ${opts.samples} = ${runs} claude calls`
  );
  if (opts.dryRun) {
    for (const c of chats)
      console.log(`  cases ${c.map(x => x.id).join(' > ')}: sets ${c[0].sets.join(',')}`);
    return;
  }
  const outDir =
    opts.out ?? join(tmpdir(), `tool-eval-${new Date().toISOString().replace(/[:.]/g, '-')}`);
  mkdirSync(outDir, { recursive: true });
  const cwd = mkdtempSync(join(tmpdir(), 'tool-eval-cwd-')); // outside the repo: no CLAUDE.md loads
  if (opts.live) await checkLive(opts.live); // fail before any claude call
  const dump = opts.live ? undefined : ensureDump(opts, outDir);
  const toolCount = dump ? JSON.parse(readFileSync(dump, 'utf8')).tools.length : undefined;
  const ctx = { outDir, cwd, dump, live: opts.live, timeout: opts.timeout };

  const rows = [];
  for (const model of opts.models) {
    for (let sample = 1; sample <= opts.samples; sample++) {
      for (const chain of chats) {
        const got = await runChat(chain, model, sample, ctx);
        rows.push(...got);
        for (const r of got)
          console.log(
            `  case ${r.case} ${model}#${sample}: ${r.path ? 'ok' : 'MISS'} [${r.calls.join(', ')}]`
          );
      }
    }
  }
  const sha = spawnSync('git', ['rev-parse', 'HEAD'], {
    cwd: repoRoot,
    encoding: 'utf8',
  }).stdout.trim();
  const claudeVersion = spawnSync(CLAUDE, ['--version'], { encoding: 'utf8' }).stdout.trim();
  const report = renderReport(rows, opts, {
    date: new Date().toISOString().slice(0, 10),
    sha,
    claudeVersion,
    toolCount,
    caseCount: new Set(rows.map(r => r.case)).size,
  });
  writeFileSync(join(outDir, 'report.md'), report);
  writeFileSync(join(outDir, 'rows.json'), JSON.stringify(rows, null, 2));
  if (opts.note) writeFileSync(opts.note, report);
  console.log('\n' + report);
  console.log(`Details: ${outDir}`);
  const failed = opts.models.some(m => !verdict(m, summarize(rows.filter(r => r.model === m))).ok);
  process.exitCode = failed ? 1 : 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(e => {
    console.error(e.message);
    process.exit(2);
  });
}
