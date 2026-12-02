// Keeps the Docker Compose port true (Backlog: pi-compose-enforcement-test, D-153):
//   node --test scripts/pi/compose-port-enforcement.test.mjs
// Two rules over scripts/pi/remote/*.sh, read as text:
//   1. A stage refuses on a cut-over Pi (refuse_when_cut_over) only while its port is still to do.
//   2. A stage names the foundry, bridge, dashboard or gm-browser unit in a systemctl, journalctl or enable_unit call
//      only inside a units branch (a STACK = units / != containers branch, the else of STACK = containers, or one line that
//      names STACK), so the containers path never reaches the old units.
// What is still unported is a short list of exceptions, one file per stage in scripts/pi/compose-port-exceptions.d/
// (`FILE | BACKLOG-ID | reason`, one line per script). A port lane deletes its own file; the list can only shrink. The
// refuse list itself is scripts/pi/stack-stages.d (mode `refuse`), which every refusing stage must also have an exception
// line for, so a refusal can never be added back quietly.
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const remote = path.join(repo, 'scripts', 'pi', 'remote');
const stagesDir = path.join(repo, 'scripts', 'pi', 'stack-stages.d');
const exceptionsDir = path.join(repo, 'scripts', 'pi', 'compose-port-exceptions.d');

// The stages that are the cutover itself or build the images: they start and stop the units on purpose, with their own
// guards (cutover-guard.test.mjs NO_GUARD). lib.sh holds the helpers.
const OUT_OF_SCOPE = new Set(['lib.sh', 'lib-gm-passwords.sh', '23-docker.sh', '24-compose.sh']);

const stackUnit =
  '(?:foundry\\.service|foundry-ai-tool-(?:bridge|dashboard|gm-browser)(?:\\.service)?)';
const STACK_UNIT_LITERAL = new RegExp(`(?<![\\w-])${stackUnit}(?![\\w-])`);
const JOURNAL_FOUNDRY = /\bjournalctl\b[^\n]*\s-u\s+"?foundry"?(?=\s|$)/;
const UNIT_CALL = /\b(?:systemctl|journalctl|enable_unit)\b/;

export function code(text) {
  return text
    .split('\n')
    .map((line, i) => ({ line, n: i + 1 }))
    .filter(l => !/^\s*#/.test(l.line));
}

// Variables assigned a stack unit name (foundry_unit=foundry.service, GM_UNIT=..., "${X:-foundry.service}").
export function unitVariables(lines) {
  const names = new Set();
  const assign = new RegExp(
    `^\\s*(?:local\\s+|readonly\\s+)?(\\w+)=["']?(?:\\$\\{\\w+:-)?${stackUnit}(?![\\w-])`
  );
  for (const { line } of lines) {
    const m = assign.exec(line);
    if (m) names.add(m[1]);
  }
  return names;
}

// The ifs of a file, by indentation (the repo's shell is formatted that way): which lines sit in a units branch.
export function unitsBranchLines(lines) {
  const inUnits = new Set();
  const stack = []; // { indent, kind: 'units' | 'containers' | 'other', branch: 'then' | 'else' }
  const classify = cond => {
    if (!/\$\{?STACK\}?/i.test(cond)) return 'other';
    if (/(?:!=|!==)\s*["']?containers/.test(cond) || /(?:=|==)\s*["']?units/.test(cond))
      return 'units';
    if (/(?:=|==)\s*["']?containers/.test(cond)) return 'containers';
    return 'other';
  };
  for (const { line, n } of lines) {
    const indent = line.search(/\S/);
    if (indent < 0) continue;
    const text = line.trim();
    const open = /^(?:if|elif)\s+(.*)$/.exec(text);
    if (/^fi\b/.test(text)) {
      while (stack.length && stack[stack.length - 1].indent >= indent) stack.pop();
    } else if (/^else\b/.test(text)) {
      const top = stack[stack.length - 1];
      if (top && top.indent === indent) top.branch = 'else';
    } else if (open && /^if\b/.test(text)) {
      // a one-line `if ...; then ...; fi` opens nothing that outlives the line
      if (!/;\s*fi\s*$/.test(text)) stack.push({ indent, kind: classify(open[1]), branch: 'then' });
    } else if (open) {
      const top = stack[stack.length - 1];
      if (top && top.indent === indent) {
        // an elif after a containers test is the units path; after a units test it is not known
        if (top.kind === 'containers') top.branch = 'else';
        else if (top.kind === 'units') top.kind = 'other';
        else {
          top.kind = classify(open[1]);
          top.branch = 'then';
        }
      }
    }
    if (
      stack.some(
        s =>
          (s.kind === 'units' && s.branch === 'then') ||
          (s.kind === 'containers' && s.branch === 'else')
      )
    )
      inUnits.add(n);
  }
  return inUnits;
}

// A call that is meant to stay on the units path for good (a daemon-down fallback, a host read) says so on its own line or
// the line above: `# units-path: <why>`. That is for reads and fallbacks, never for an unported stage.
const MARKER = /#\s*units-path:\s*\S.{10,}/;
// Text in plain quotes is a message, not a call; quotes that hold a $ or a backtick can hold a $(...) call and stay.
const withoutMessages = line => line.replace(/"[^"$`]*"/g, '""').replace(/'[^']*'/g, "''");

export function rawUnitCalls(text) {
  const all = text.split('\n');
  const lines = code(text);
  const vars = [...unitVariables(lines)];
  const varRef = vars.length ? new RegExp(`\\$\\{?(?:${vars.join('|')})\\}?`) : null;
  const units = unitsBranchLines(lines);
  const found = [];
  for (const { line: raw, n } of lines) {
    const line = withoutMessages(raw);
    if (!UNIT_CALL.test(line)) continue;
    const names =
      STACK_UNIT_LITERAL.test(line) ||
      JOURNAL_FOUNDRY.test(line) ||
      (varRef && varRef.test(line)) ||
      /\bsvc_unit\b/.test(line);
    if (!names) continue;
    if (units.has(n)) continue;
    if (MARKER.test(raw) || MARKER.test(all[n - 2] ?? '')) continue;
    if (/\$\{?STACK\}?|\buse_stack\b|\bsvc_(?!unit)/.test(line)) continue;
    found.push({ n, text: line.trim() });
  }
  return found;
}

function readExceptions() {
  const out = new Map(); // script -> { id, reason, source }
  if (!existsSync(exceptionsDir)) return out;
  for (const f of readdirSync(exceptionsDir)
    .filter(x => x.endsWith('.txt'))
    .sort()) {
    for (const raw of readFileSync(path.join(exceptionsDir, f), 'utf8').split(/\r?\n/)) {
      const l = raw.trim();
      if (!l || l.startsWith('#')) continue;
      const [file, id, ...rest] = l.split('|').map(s => s.trim());
      out.set(file, { id, reason: rest.join('|').trim(), source: f });
    }
  }
  return out;
}

const stages = readdirSync(remote)
  .filter(f => f.endsWith('.sh') && !OUT_OF_SCOPE.has(f))
  .sort();
const exceptions = readExceptions();
const refusing = new Set(
  readdirSync(stagesDir)
    .filter(f => f.endsWith('.txt'))
    .flatMap(f =>
      readFileSync(path.join(stagesDir, f), 'utf8')
        .split(/\r?\n/)
        .filter(l => l.trim() && !l.startsWith('#'))
        .map(l => l.trim().split(/\s+/))
    )
    .filter(([, mode]) => mode === 'refuse')
    .map(([file]) => file)
);
const callsRefuse = text => code(text).some(l => /^\s*refuse_when_cut_over\s+"/.test(l.line));

describe('the exception list', () => {
  test('every line has a script that exists, a Backlog id and a reason', () => {
    for (const [file, e] of exceptions) {
      assert.ok(
        stages.includes(file),
        `${e.source}: ${file} is not a stage script (or is out of scope)`
      );
      assert.match(
        e.id,
        /^[a-z0-9][a-z0-9-]+$/,
        `${e.source}: ${file} needs the Backlog id that removes the line`
      );
      assert.ok(e.reason.length > 20, `${e.source}: ${file} needs a reason, not a word`);
    }
  });
  test('a file lists only its own stage', () => {
    for (const [file, e] of exceptions)
      assert.equal(
        e.source,
        file.replace(/\.sh$/, '.txt'),
        `${file} belongs in compose-port-exceptions.d/${file.replace(/\.sh$/, '.txt')}`
      );
  });
});

describe('a stage that refuses on Compose is still on the list', () => {
  for (const f of stages) {
    const text = readFileSync(path.join(remote, f), 'utf8');
    if (!callsRefuse(text) && !refusing.has(f)) continue;
    test(f, () => {
      assert.ok(
        callsRefuse(text),
        `${f} is listed as refuse in stack-stages.d but no longer calls refuse_when_cut_over: it is ported, delete its refuse line and its exception`
      );
      assert.ok(
        exceptions.has(f),
        `${f} refuses on a cut-over Pi: port it (use_stack and svc_*), or add a line to compose-port-exceptions.d/${f.replace(/\.sh$/, '.txt')} with the Backlog id that ports it`
      );
    });
  }
});

describe('no unit call outside a units branch', () => {
  const offenders = new Map();
  for (const f of stages) {
    const calls = rawUnitCalls(readFileSync(path.join(remote, f), 'utf8'));
    if (calls.length) offenders.set(f, calls);
  }
  for (const f of stages) {
    const calls = offenders.get(f) ?? [];
    const text = readFileSync(path.join(remote, f), 'utf8');
    if (!calls.length && !exceptions.has(f)) continue;
    test(f, () => {
      if (exceptions.has(f)) {
        assert.ok(
          calls.length > 0 || callsRefuse(text),
          `${f} has an exception but no raw stack unit call and no refusal any more: it is ported, delete compose-port-exceptions.d/${f.replace(/\.sh$/, '.txt')}`
        );
        return;
      }
      assert.deepEqual(
        calls.map(c => `${f}:${c.n}: ${c.text}`),
        [],
        `${f} calls systemctl, journalctl or enable_unit on the foundry, bridge, dashboard or gm-browser unit outside a units branch: use use_stack and the svc_* helpers (lib.sh), or put the call in an \`if [ "$STACK" = containers ]; then ... else ... fi\` units branch`
      );
    });
  }
  test('the scan sees what it should', () => {
    assert.ok(stages.length >= 30);
    assert.ok(offenders.has('3-foundry.sh'), 'stage 3 names foundry.service');
  });
});

describe('the scanner itself', () => {
  test('a new unit call in a stage file is caught, a units branch and a svc_ call are not', () => {
    const bad = 'use_stack "x"\nsystemctl restart foundry-ai-tool-bridge.service\n';
    assert.equal(rawUnitCalls(bad).length, 1);
    const viaVar = 'u=foundry-ai-tool-dashboard.service\nsystemctl try-restart "$u"\n';
    assert.equal(rawUnitCalls(viaVar).length, 1);
    const journal = 'journalctl -u foundry -n 50\n';
    assert.equal(rawUnitCalls(journal).length, 1);
    const enable = 'enable_unit foundry.service\n';
    assert.equal(rawUnitCalls(enable).length, 1);
    const ok = [
      'if [ "$STACK" = containers ]; then',
      '  svc_restart bridge',
      'else',
      '  systemctl restart foundry-ai-tool-bridge.service',
      'fi',
      'if [ "$STACK" != containers ]; then',
      '  systemctl stop foundry.service',
      'fi',
      '[ "$STACK" = containers ] || systemctl stop foundry.service',
      '# systemctl stop foundry.service',
      'systemctl restart foundry-ai-tool-cloudflared.service',
      '',
    ].join('\n');
    assert.deepEqual(rawUnitCalls(ok), []);
    const wrongBranch = [
      'if [ "$STACK" = containers ]; then',
      '  systemctl restart foundry-ai-tool-bridge.service',
      'fi',
      '',
    ].join('\n');
    assert.equal(rawUnitCalls(wrongBranch).length, 1);
    const afterFi = [
      'if [ "$STACK" = containers ]; then',
      '  :',
      'else',
      '  :',
      'fi',
      'systemctl start foundry.service',
      '',
    ].join('\n');
    assert.equal(rawUnitCalls(afterFi).length, 1);
  });
});
