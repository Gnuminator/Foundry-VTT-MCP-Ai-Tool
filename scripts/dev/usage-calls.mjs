#!/usr/bin/env node
// `npm run usage:calls` (D-126, I-113): counts MCP tool calls from the tool call log.
//
//   node scripts/dev/usage-calls.mjs [--days N] [--json] [--line] [--dir <folder>] [--pi]
//
// Source: <dataDir>/_usage/<date>.calls.jsonl, one line per call written by the MCP server
// (packages/mcp-server/src/tool-call-log.ts): time, tool, set, ms, size, ok. No arguments.
// Prints calls per tool set, calls per tool (errors, median and p95 ms, largest result) and the
// slowest calls, then the tools in the tool sets that were never called in the window.
// Only calls through a connector are counted: the dashboard's own polling is left out, and a
// self-refreshing page (the same tool every 30 s, packages/mcp-server/src/page-calls.ts, read from
// the built server) is counted apart. "Per PC" lists the connector install ids.
// --line prints the one weekly line (tools used, never used, error rate) that `usage:week` also
// shows. --pi reads the Pi's _usage folder over ssh (read-only: one fixed loop over the day files
// of the window, dashboard lines dropped on the Pi, nothing is changed). Since D-146 the bridge
// writes the log (the connectors no longer do), so it sits on the machine that runs the bridge:
// the Pi when the connectors point at the Pi, else the PC. An empty PC log may therefore mean the
// calls went to the Pi: try --pi.
// Overrides: FOUNDRY_AI_DATA_DIR (as the server), --dir (the _usage folder itself; refused with
// --pi, which always reads the Pi folder).

import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export function dataDir(env = process.env) {
  const explicit = env.FOUNDRY_AI_DATA_DIR?.trim();
  if (explicit) return path.resolve(explicit);
  if (process.platform === 'win32') {
    const appData = env.APPDATA?.trim() || path.join(os.homedir(), 'AppData', 'Roaming');
    return path.join(appData, 'foundry-ai-tool', 'vault');
  }
  const xdg = env.XDG_DATA_HOME?.trim();
  const base = xdg && path.isAbsolute(xdg) ? xdg : path.join(os.homedir(), '.local', 'share');
  return path.join(base, 'foundry-ai-tool', 'vault');
}

/**
 * The tools of every tool set, { set: [tool, ...] }, from the built server
 * (packages/mcp-server/dist/tool-sets.js); null when the server is not built.
 */
export async function loadCatalog(root = path.resolve(import.meta.dirname, '..', '..')) {
  try {
    const file = path.join(root, 'packages', 'mcp-server', 'dist', 'tool-sets.js');
    const { TOOL_SETS } = await import(pathToFileURL(file).href);
    return Object.fromEntries(Object.entries(TOOL_SETS).map(([set, spec]) => [set, spec.tools]));
  } catch {
    return null;
  }
}

const pad2 = n => String(n).padStart(2, '0');
const dayKey = d => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;

const PI_USAGE_DIR = '/var/lib/foundry-ai-tool/vault/_usage';

/** Parse call lines (one JSON object per line); a torn or foreign line is skipped. */
export function parseCallLines(text) {
  const calls = [];
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    try {
      const c = JSON.parse(line);
      if (c && typeof c.tool === 'string') calls.push(c);
    } catch {
      // a torn last line is skipped
    }
  }
  return calls;
}

/** First day key of a window of `days` calendar days ending today ('' = all days). */
function firstDayOf(days, now) {
  // Calendar days, so a daylight-saving change never shifts the window by a day.
  return days > 0
    ? dayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - (days - 1)))
    : '';
}

/** Parse the call lines of the day files in the last `days` days (0 = all). */
export function readCalls(dir, days = 7, now = new Date()) {
  if (!existsSync(dir)) return [];
  const first = firstDayOf(days, now);
  const calls = [];
  for (const file of readdirSync(dir).sort()) {
    const m = /^(\d{4}-\d{2}-\d{2})\.calls\.jsonl$/.exec(file);
    if (!m || m[1] < first) continue;
    calls.push(...parseCallLines(readFileSync(path.join(dir, file), 'utf8')));
  }
  return calls;
}

/** Split the output of the Pi `cat` loop (`#FILE <name>` header, then the file) by day window. */
export function parsePiOutput(text, days = 7, now = new Date()) {
  const first = firstDayOf(days, now);
  const calls = [];
  let keep = false;
  for (const line of text.split('\n')) {
    const m = /^#FILE (\d{4}-\d{2}-\d{2})\.calls\.jsonl$/.exec(line);
    if (m) keep = m[1] >= first;
    else if (keep) calls.push(...parseCallLines(line));
  }
  return calls;
}

/**
 * The same from the Pi, read-only: a fixed loop over ssh, no input from outside. Files before the
 * window and the dashboard's lines are dropped on the Pi (all day files are hundreds of MB). [] when
 * the folder is missing; throws when ssh fails.
 */
export function readCallsPi(days = 7, now = new Date(), host = 'foundry-pi', exec = execFileSync) {
  // Digits and dashes only: the first file name of the window ('' keeps every file).
  const first = firstDayOf(days, now);
  // The leading echo ends a file that has no trailing newline before the next header.
  const remote = `cd ${PI_USAGE_DIR} 2>/dev/null && for f in *.calls.jsonl; do [ -e "$f" ] && ! [ "$f" \\< "${first}" ] && echo && echo "#FILE $f" && grep -a -v '"via":"dashboard"' "$f"; done; true`;
  const text = exec('ssh', ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=10', host, remote], {
    encoding: 'utf8',
    timeout: 30000,
    maxBuffer: 64 * 1024 * 1024,
  });
  return parsePiOutput(text, days, now);
}

/** Said with every empty PC log (the bridge writes the log, so it may be on the Pi). */
export const BRIDGE_LOG_HINT =
  'Note: the bridge writes the call log (D-146), so with the connectors pointed at the Pi the calls are in the Pi folder: run "npm run usage:calls -- --pi".';

/**
 * `findPageCalls` from the built server (packages/mcp-server/dist/page-calls.js): which calls a
 * self-refreshing page made. Null when the server is not built; then nothing is counted apart.
 */
export async function loadPageFinder(root = path.resolve(import.meta.dirname, '..', '..')) {
  try {
    const file = path.join(root, 'packages', 'mcp-server', 'dist', 'page-calls.js');
    return (await import(pathToFileURL(file).href)).findPageCalls;
  } catch {
    return null;
  }
}

/** [[name, count], ...] of `key(call)` over the calls, most first. */
function countBy(calls, key) {
  const counts = new Map();
  for (const c of calls) counts.set(key(c), (counts.get(key(c)) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

function quantile(sorted, q) {
  if (!sorted.length) return 0;
  return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
}

/** Tools in the catalog that no call in the window names: [{ tool, set }, ...]. */
export function neverCalled(calls, catalog) {
  if (!catalog) return null;
  const called = new Set(calls.map(c => c.tool));
  return Object.entries(catalog).flatMap(([set, tools]) =>
    tools.filter(tool => !called.has(tool)).map(tool => ({ tool, set }))
  );
}

/**
 * What people did: the dashboard's own lines are left out, and a self-refreshing page's calls are
 * only counted (`pageRefreshes`). A tool a page calls still counts as used.
 */
export function summarize(all, catalog = null, findPages = null) {
  const connector = all.filter(c => c.via !== 'dashboard');
  const pages = findPages ? findPages(connector) : new Set();
  const calls = connector.filter(c => !pages.has(c));
  const perTool = new Map();
  const perSet = new Map();
  for (const c of calls) {
    const t = perTool.get(c.tool) ?? {
      tool: c.tool,
      set: c.set ?? 'unknown',
      calls: 0,
      errors: 0,
      ms: [],
      maxSize: 0,
    };
    t.calls++;
    if (c.ok === false) t.errors++;
    t.ms.push(Number(c.ms) || 0);
    t.maxSize = Math.max(t.maxSize, Number(c.size) || 0);
    perTool.set(c.tool, t);
    const s = perSet.get(c.set ?? 'unknown') ?? { set: c.set ?? 'unknown', calls: 0, errors: 0 };
    s.calls++;
    if (c.ok === false) s.errors++;
    perSet.set(c.set ?? 'unknown', s);
  }
  const tools = [...perTool.values()]
    .map(t => {
      const sorted = [...t.ms].sort((a, b) => a - b);
      return {
        tool: t.tool,
        set: t.set,
        calls: t.calls,
        errors: t.errors,
        medianMs: quantile(sorted, 0.5),
        p95Ms: quantile(sorted, 0.95),
        maxSize: t.maxSize,
      };
    })
    .sort((a, b) => b.calls - a.calls || a.tool.localeCompare(b.tool));
  const sets = [...perSet.values()].sort((a, b) => b.calls - a.calls);
  const slowest = [...calls]
    .sort((a, b) => (Number(b.ms) || 0) - (Number(a.ms) || 0))
    .slice(0, 5)
    .map(c => ({ t: c.t, tool: c.tool, ms: c.ms, ok: c.ok }));
  const errorClasses = {};
  for (const c of calls) {
    if (c.ok !== false) continue;
    // A line from before the class existed has none: counted as unclassified.
    const k = typeof c.err === 'string' && c.err ? c.err : 'unclassified';
    errorClasses[k] = (errorClasses[k] ?? 0) + 1;
  }
  // Only answers that came back fine: a failed call's size is just its error text.
  const largest = calls
    .filter(c => c.ok !== false)
    .sort((a, b) => (Number(b.size) || 0) - (Number(a.size) || 0))
    .slice(0, 3)
    .map(c => ({ t: c.t, tool: c.tool, size: Number(c.size) || 0 }));
  return {
    total: calls.length,
    errors: calls.filter(c => c.ok === false).length,
    errorClasses,
    largest,
    sets,
    tools,
    slowest,
    pageRefreshes: {
      total: pages.size,
      tools: countBy([...pages], c => c.tool).map(([tool, n]) => ({ tool, calls: n })),
    },
    pcs: countBy(
      calls.filter(c => typeof c.install === 'string'),
      c => c.install
    ).map(([install, n]) => ({ install, calls: n })),
    never: neverCalled(connector, catalog),
  };
}

/** "565 page refreshes counted apart (get-party 131, ...)", or null without any. */
function pageNote(summary) {
  const pages = summary.pageRefreshes;
  if (!pages?.total) return null;
  const top = pages.tools.slice(0, 3).map(t => `${t.tool} ${t.calls}`);
  return `${pages.total} page refreshes counted apart (${top.join(', ')})`;
}

/**
 * The weekly line: tools used (of the catalog), never used, error rate, worst tools. summary.never
 * is null when the server is not built; then "of N" and "never used" are left out.
 */
export function weekLine(summary, days = 7) {
  const label = days
    ? `Tool calls, last ${days} ${days === 1 ? 'day' : 'days'}`
    : 'Tool calls, all days';
  const pages = pageNote(summary);
  if (!summary.total) return `${label}: none logged${pages ? `; ${pages}` : ''}.`;
  const used = summary.tools.length;
  const rate = ((100 * summary.errors) / summary.total).toFixed(1);
  const parts = [
    `${label}: ${summary.total} ${summary.total === 1 ? 'call' : 'calls'}, ${used} ${used === 1 ? 'tool' : 'tools'} used`,
  ];
  if (summary.never) {
    parts[0] += ` of ${used + summary.never.length}`;
    parts.push(`${summary.never.length} never used`);
  }
  parts.push(`${summary.errors} errors (${rate}%)`);
  const bad = summary.tools
    .filter(t => t.errors > 0)
    .sort((a, b) => b.errors - a.errors || b.errors / b.calls - a.errors / a.calls)
    .slice(0, 3)
    .map(t => `${t.tool} ${t.errors}/${t.calls}`);
  if (bad.length) parts.push(`most errors: ${bad.join(', ')}`);
  const classes = Object.entries(summary.errorClasses ?? {}).sort(
    (a, b) => b[1] - a[1] || a[0].localeCompare(b[0])
  );
  if (classes.length)
    parts.push(`errors by class: ${classes.map(([k, n]) => `${k} ${n}`).join(', ')}`);
  if (summary.largest?.length) {
    parts.push(
      `largest results: ${summary.largest.map(c => `${c.tool} ${c.size} chars`).join(', ')}`
    );
  }
  if (pages) parts.push(pages);
  return `${parts.join('; ')}.`;
}

export function render(summary, days) {
  const pages = pageNote(summary);
  if (!summary.total) {
    return `No tool calls logged in the last ${days || 'all'} days.\n${pages ? `${pages}.\n` : ''}`;
  }
  const out = [
    `Tool calls, last ${days || 'all'} days: ${summary.total} (${summary.errors} errors)`,
    'Through a connector only; the dashboard polling is left out.',
    ...(pages ? [`${pages}.`] : []),
    ...(summary.pcs.length
      ? [`Per PC (install id): ${summary.pcs.map(p => `${p.install} ${p.calls}`).join(', ')}`]
      : []),
    '',
    'Per set:',
  ];
  for (const s of summary.sets)
    out.push(`  ${s.set.padEnd(8)} ${String(s.calls).padStart(5)} calls  ${s.errors} errors`);
  out.push(
    '',
    'Per tool:',
    `  ${'tool'.padEnd(34)} ${'set'.padEnd(8)} calls  err  median   p95  max chars`
  );
  for (const t of summary.tools) {
    out.push(
      `  ${t.tool.padEnd(34)} ${t.set.padEnd(8)} ${String(t.calls).padStart(5)} ${String(t.errors).padStart(4)} ${String(t.medianMs).padStart(6)} ${String(t.p95Ms).padStart(5)} ${String(t.maxSize).padStart(10)}`
    );
  }
  out.push('', 'Errors by class:');
  const classes = Object.entries(summary.errorClasses ?? {});
  if (!classes.length) out.push('  none');
  for (const [k, n] of classes.sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])))
    out.push(`  ${k.padEnd(14)} ${n}`);
  out.push('', 'Largest results:');
  for (const c of summary.largest ?? []) out.push(`  ${c.size} chars  ${c.tool}  ${c.t}`);
  out.push('', 'Slowest calls:');
  for (const c of summary.slowest)
    out.push(`  ${c.ms} ms  ${c.tool}  ${c.t}${c.ok === false ? '  (error)' : ''}`);
  if (summary.never === null) {
    out.push('', 'Never called: unknown (build the server first: npm run build).');
  } else {
    out.push('', `Never called in the window (${summary.never.length}):`);
    for (const n of summary.never) out.push(`  ${n.set.padEnd(8)} ${n.tool}`);
  }
  return out.join('\n') + '\n';
}

async function main(argv) {
  const arg = name => {
    const i = argv.indexOf(name);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const days = arg('--days') !== undefined ? Number(arg('--days')) : 7;
  if (!Number.isInteger(days) || days < 0) {
    process.stderr.write('usage:calls: --days needs a whole number (0 = all days).\n');
    process.exit(2);
  }
  if (argv.includes('--pi') && argv.includes('--dir')) {
    process.stderr.write(
      'usage:calls: --pi reads the Pi folder; it cannot be combined with --dir.\n'
    );
    process.exit(2);
  }
  const dir = arg('--dir') ?? path.join(dataDir(), '_usage');
  let calls;
  if (argv.includes('--pi')) {
    try {
      calls = readCallsPi(days);
    } catch (e) {
      const why = String(e.message).split('\n')[0];
      process.stderr.write(`usage:calls: could not read the Pi over ssh (${why}).\n`);
      process.exit(1);
    }
  } else calls = readCalls(dir, days);
  const findPages = await loadPageFinder();
  const summary = summarize(calls, await loadCatalog(), findPages);
  const customDir = argv.includes('--dir') || process.env.USAGE_WEEK_CALLS_DIR;
  if (!argv.includes('--pi') && !customDir && !summary.total) {
    process.stderr.write(`${BRIDGE_LOG_HINT}\n`);
  }
  if (!findPages) {
    process.stderr.write(
      'Note: page refreshes are not counted apart until the server is built (npm run build).\n'
    );
  }
  if (argv.includes('--line')) process.stdout.write(`${weekLine(summary, days)}\n`);
  else
    process.stdout.write(
      argv.includes('--json') ? JSON.stringify(summary, null, 2) + '\n' : render(summary, days)
    );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  await main(process.argv.slice(2));
