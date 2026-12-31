// Keeps the Docker Compose port true (Backlog: pi-compose-enforcement-test, D-153):
//   node --test scripts/pi/compose-port-enforcement.test.mjs
// Two rules over scripts/pi/remote/*.sh, read as text:
//   1. A stage refuses on a cut-over Pi (refuse_when_cut_over) only while its port is still to do.
//   2. A stage names the foundry, bridge, dashboard or gm-browser unit in a systemctl, journalctl or enable_unit call
//      only inside a units branch (a STACK = units / != containers branch, the else of STACK = containers, or one line that
//      names STACK), so the containers path never reaches the old units.
// Every stage is ported, so there is no exception list any more: no stage may refuse on a cut-over Pi, and the refuse
// mode of scripts/pi/stack-stages.d stays unused.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const remote = path.join(repo, 'scripts', 'pi', 'remote');
const stagesDir = path.join(repo, 'scripts', 'pi', 'stack-stages.d');

// The stages that are the cutover itself or build the images: they start and stop the units on purpose, with their own
// guards (cutover-guard.test.mjs NO_GUARD). lib.sh holds the helpers.
const OUT_OF_SCOPE = new Set([
  'lib.sh',
  'lib-stack.sh',
  'lib-gm-passwords.sh',
  '23-docker.sh',
  '24-compose.sh',
]);

const stackUnit =
  '(?:foundry\\.service|foundry-ai-tool-(?:bridge|dashboard|gm-browser)(?:\\.service)?)';
const STACK_UNIT_LITERAL = new RegExp(`(?<![\\w-])${stackUnit}(?![\\w-])`);
const JOURNAL_FOUNDRY = /\bjournalctl\b[^\n]*\s-u\s+"?foundry"?(?=\s|$)/;
const UNIT_CALL = /\b(?:systemctl|journalctl|enable_unit)\b/;
// systemctl takes a bare `foundry` for foundry.service; journalctl --unit=foundry too.
// (Read as words, not one regex: option words and the verb overlap, which a regex backtracks on.)
const BARE_FOUNDRY = [
  line => {
    // every systemctl on the line, each up to the next ; & | or )
    return line
      .split(/\bsystemctl\b/)
      .slice(1)
      .some(rest => {
        const words = rest
          .split(/[;|&)]/)[0]
          .split(/\s+/)
          .filter(w => w && !w.startsWith('-'));
        return /^"?foundry(?:\.service)?"?$/.test(words[1] ?? '');
      });
  },
  /\bjournalctl\b[^\n]*(?:\s-u|\s--unit[=\s])\s*"?foundry(?:\.service)?"?(?![\w.-])/,
];
const ASSIGN_PREFIX = '(?:local\\s+|readonly\\s+|export\\s+|declare(?:\\s+-\\w+)*\\s+)?';

// Comment lines dropped; a line that ends in a backslash is joined to the next (the number stays the first line's).
export function code(text) {
  const out = [];
  const src = text.split('\n');
  for (let i = 0; i < src.length; i++) {
    if (/^\s*#/.test(src[i])) continue;
    let line = src[i];
    const n = i + 1;
    while (/\\\s*$/.test(line) && i + 1 < src.length)
      line = `${line.replace(/\\\s*$/, ' ')}${src[++i].trim()}`;
    out.push({ line, n });
  }
  return out;
}

// Variables holding a stack unit name: an assignment (foundry_unit=foundry.service, "${X:-foundry.service}"), an array
// (units=(foundry.service ...)) or a `for u in foundry-ai-tool-bridge ...` loop variable.
export function unitVariables(lines) {
  const names = new Set();
  const assign = new RegExp(
    `^\\s*${ASSIGN_PREFIX}(\\w+)=["']?(?:\\$\\{\\w+:-)?${stackUnit}(?![\\w-])`
  );
  const array = new RegExp(`^\\s*${ASSIGN_PREFIX}(\\w+)=\\([^)]*${stackUnit}`);
  for (const { line } of lines) {
    const m = assign.exec(line) ?? array.exec(line);
    if (m) names.add(m[1]);
  }
  return names;
}

const refersTo = (text, names) => [...names].some(v => new RegExp(`\\$\\{?${v}\\b`).test(text));

// `for u in foundry-ai-tool-bridge ...; do ... done`, or `for u in $guarded` / "$dash_unit": the loop variable holds a
// stack unit only inside the loop body. A list built up inside such a loop (`present="$present $u"`) is a unit variable too,
// so the result is the loops plus the unit variables, taken to a fixed point.
export function trackedUnits(lines) {
  const names = unitVariables(lines);
  const loop = /^\s*for\s+(\w+)\s+in\s+([^;]*)/;
  let loops = [];
  for (let round = 0; round < 4; round++) {
    loops = [];
    lines.forEach(({ line, n }, i) => {
      const m = loop.exec(line);
      if (!m || !(new RegExp(stackUnit).test(m[2]) || refersTo(m[2], names))) return;
      const indent = line.search(/\S/);
      const end = lines
        .slice(i + 1)
        .find(l => /^\s*done\b/.test(l.line) && l.line.search(/\S/) === indent);
      loops.push({ name: m[1], from: n, to: end ? end.n : Infinity });
    });
    const before = names.size;
    for (const { line, n } of lines)
      for (const l of loops) {
        if (n <= l.from || n > l.to) continue;
        // a list built from the loop variable: p="$p $u", p+=" $u", arr+=("$u"), p="$u $p"
        const d = new RegExp(`^\\s*${ASSIGN_PREFIX}(\\w+)\\+?=(.*)$`).exec(line);
        if (d && refersTo(d[2], [l.name])) names.add(d[1]);
      }
    if (names.size === before) break;
  }
  return { names, loops };
}

// The ifs of a file, by indentation (the repo's shell is formatted that way): which lines sit in a units branch.
export function unitsBranchLines(lines) {
  const inUnits = new Set();
  const stack = []; // { indent, kind: 'units' | 'containers' | 'other', branch: 'then' | 'else' }
  const classify = cond => {
    if (!/\$\{?STACK\}?/i.test(cond)) return 'other';
    // only a plain `[ "$STACK" = word ]` or `! [ ... ]` names a path: a second test, `-o`, `-a` or a `!` inside the
    // brackets can make the branch run on the other path too
    const test = cond.split(/;\s*then\b/)[0];
    if (/\|\||&&|\s-[oa]\s|\[\s+!|!\s+\$/.test(test.replace(/^\s*!\s*/, ''))) return 'other';
    const eq = word => new RegExp(`(?<![!=])==?\\s*["']?${word}\\b`).test(cond);
    const ne = word => new RegExp(`!==?\\s*["']?${word}\\b`).test(cond);
    let kind = 'other';
    if (ne('containers') || eq('units')) kind = 'units';
    else if (eq('containers') || ne('units')) kind = 'containers';
    // `if ! [ ... ]` turns the test round
    if (/^!\s/.test(cond.trim()))
      kind = kind === 'units' ? 'containers' : kind === 'containers' ? 'units' : kind;
    return kind;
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
// Text in plain quotes is a message, not a call (quotes that hold a $ or a backtick can hold a $(...) call and stay), except
// a quoted unit name on its own: "foundry.service" is an argument, so it is kept.
const UNIT_ONLY = new RegExp(`^(?:${stackUnit}|foundry)$`);
// The argument of echo, warn, die, say, ok and printf is text, whatever is in it; other quoted text without a command
// substitution is blanked the same way.
// Except that a command substitution inside it ($(systemctl ...)) is a call and stays.
const MESSAGE_ARG = /\b(?:echo|warn|die|say|ok|printf)\s+(?:"(?:[^"\\]|\\.)*"|'[^']*')/g;
const SUBSTITUTION = /\$\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\)|`[^`]*`/g;
const withoutMessages = line =>
  line
    .replace(MESSAGE_ARG, m => `echo "${(m.match(SUBSTITUTION) ?? []).join(' ; ')}"`)
    // both quote kinds in one pass, left to right, so a span never runs from one span's closing quote to the next one's opening
    .replace(/"((?:[^"\\]|\\.)*)"|'([^']*)'/g, (m, d, s) => {
      const inner = d ?? s;
      if (d !== undefined && /[$`]/.test(inner)) return m;
      if (UNIT_ONLY.test(inner)) return ` ${inner} `;
      return d !== undefined ? '""' : "''";
    });
// A one-line test that puts the call on the units side: `[ "$STACK" = containers ] || call`, `[ "$STACK" != containers ] && call`.
const UNITS_SIDE_ONE_LINER = new RegExp(
  '\\$\\{?STACK\\}?"?\\s*(?:(?<![!=])==?\\s*"?containers"?\\s*\\]\\s*\\|\\||!==?\\s*"?containers"?\\s*\\]\\s*&&|(?<![!=])==?\\s*"?units"?\\s*\\]\\s*&&|!==?\\s*"?units"?\\s*\\]\\s*\\|\\|)'
);
// The call is guarded only when it is the one command right after the guard: nothing before the test, nothing after the
// next `;`, `&&` or `||` (`[ "$STACK" != containers ] && a || b` runs b on the containers path).
function unitsSideOneLiner(line) {
  // `if [ "$STACK" = containers ]; then A; else B; fi` on one line: B is the units side (A for a units test)
  const oneLine =
    /^\s*if\s+\[\s+"?\$\{?STACK\}?"?\s+(=|==|!=)\s+"?(containers|units)"?\s+\]\s*;\s*then\s+(.*?)\s*;\s*else\s+(.*?)\s*;\s*fi\s*$/.exec(
      line
    );
  if (oneLine) {
    const [, op, word, thenPart, elsePart] = oneLine;
    const thenIsContainers = (op === '!=') === (word === 'units');
    const containersSide = thenIsContainers ? thenPart : elsePart;
    return !UNIT_CALL.test(containersSide);
  }
  const m = UNITS_SIDE_ONE_LINER.exec(line);
  if (!m) return false;
  const head = line.slice(0, m.index);
  // the bracket opens right on the STACK test: no other test, `-a`, `-o` or `!` in front of it
  if (!/(?:^|;|\bthen|\bdo|\belse|\{)\s*\[\[?\s+"?$/.test(head)) return false;
  const after = line.slice(m.index + m[0].length);
  const cut = after.search(/;|&&|\|\|/);
  const rest = cut < 0 ? '' : after.slice(cut);
  return !UNIT_CALL.test(head) && !UNIT_CALL.test(rest);
}

// The marker is on the call's own line, or alone on the comment line right above it.
function markerFor(all, n) {
  return (
    MARKER.test(all[n - 1] ?? '') || (/^\s*#/.test(all[n - 2] ?? '') && MARKER.test(all[n - 2]))
  );
}

export function rawUnitCalls(text) {
  const all = text.split('\n');
  const lines = code(text);
  const bare = line => BARE_FOUNDRY.some(m => (typeof m === 'function' ? m(line) : m.test(line)));
  const { names: vars, loops } = trackedUnits(lines);
  const varRef = vars.size ? new RegExp(`\\$\\{?(?:${[...vars].join('|')})\\b`) : null;
  const units = unitsBranchLines(lines);
  const found = [];
  for (const { line: raw, n } of lines) {
    const line = withoutMessages(raw);
    if (!UNIT_CALL.test(line)) continue;
    const names =
      STACK_UNIT_LITERAL.test(line) ||
      JOURNAL_FOUNDRY.test(line) ||
      bare(line) ||
      (varRef && varRef.test(raw)) ||
      loops.some(l => n >= l.from && n <= l.to && new RegExp(`\\$\\{?${l.name}\\b`).test(raw)) ||
      /\bsvc_unit\b/.test(line);
    if (!names) continue;
    if (units.has(n)) continue;
    if (markerFor(all, n)) continue;
    if (unitsSideOneLiner(line)) continue;
    found.push({ n, text: line.trim() });
  }
  return found;
}

const stages = readdirSync(remote)
  .filter(f => f.endsWith('.sh') && !OUT_OF_SCOPE.has(f))
  .sort();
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

// The units-path markers there were when the test landed. A new marker for anything else fails here, so growing the list
// takes an edit of this pin in plain view of the review.
// One phrase per marker: moving a marker to another call, or adding one, changes the text and fails.
const ALLOWED_MARKERS = {
  '16-board-status.sh': ['a read of the unit state for the board card'],
  '21-player-vault.sh': [
    'the containers branch above has returned',
    'the containers path recreates the dashboard container earlier',
  ],
  '32-crash-guard.sh': [
    'the enabled check is the guard: a cut-over stack has all four units disabled',
    'the drop-in check reads only units that are enabled',
    'the start read-back covers only units that are enabled',
  ],
  '6-backup.sh': ['the Docker daemon does not answer, so only a units Foundry'],
};

describe('the marker list can only shrink', () => {
  test('no new # units-path: marker', () => {
    for (const f of stages) {
      const markers = readFileSync(path.join(remote, f), 'utf8')
        .split('\n')
        .filter(l => MARKER.test(l));
      const allowed = [...(ALLOWED_MARKERS[f] ?? [])];
      for (const l of markers) {
        const i = allowed.findIndex(p => l.includes(p));
        assert.ok(
          i >= 0,
          `${f}: "${l.trim()}" is not a pinned # units-path: marker: a call that is not on a units branch goes through use_stack and svc_*; a marker is for a read or a daemon-down fallback and needs the planner's OK (ALLOWED_MARKERS)`
        );
        allowed.splice(i, 1);
      }
    }
  });
  test('a marker still exempts a call: a stale one is deleted', () => {
    for (const f of stages) {
      const text = readFileSync(path.join(remote, f), 'utf8');
      const lines = text.split('\n');
      lines.forEach((l, i) => {
        if (!MARKER.test(l)) return;
        const without = lines
          .map((x, j) => (j === i ? x.replace('units-path:', 'x:') : x))
          .join('\n');
        assert.ok(
          rawUnitCalls(without).length > rawUnitCalls(text).length,
          `${f}:${i + 1}: the marker exempts no unit call any more: delete it (and its pin in ALLOWED_MARKERS)`
        );
      });
    }
  });
});

describe('no stage refuses on a cut-over Pi', () => {
  test('no stage calls refuse_when_cut_over', () => {
    const callers = stages.filter(f => callsRefuse(readFileSync(path.join(remote, f), 'utf8')));
    assert.deepEqual(
      callers,
      [],
      'a stage refuses on Compose: port it (use_stack and svc_*), never refuse'
    );
  });
  test('stack-stages.d lists no stage as refuse', () => {
    assert.deepEqual([...refusing], [], 'a stage is listed as refuse: port it');
  });
});

describe('no unit call outside a units branch', () => {
  const offenders = new Map();
  for (const f of stages) {
    const calls = rawUnitCalls(readFileSync(path.join(remote, f), 'utf8'));
    if (calls.length) offenders.set(f, calls);
  }
  for (const f of stages) {
    const calls = offenders.get(f) ?? [];
    if (!calls.length) continue;
    test(f, () => {
      assert.deepEqual(
        calls.map(c => `${f}:${c.n}: ${c.text}`),
        [],
        `${f} calls systemctl, journalctl or enable_unit on the foundry, bridge, dashboard or gm-browser unit outside a units branch: use use_stack and the svc_* helpers (lib.sh), or put the call in an \`if [ "$STACK" = containers ]; then ... else ... fi\` units branch`
      );
    });
  }
  test('a unit list built in a loop with local or export is tracked', () => {
    for (const prefix of ['', 'local ', 'export ']) {
      const src = [
        'for u in foundry-ai-tool-bridge; do',
        `  ${prefix}present="$present $u"`,
        'done',
      ];
      assert.ok(trackedUnits(code(src.join('\n'))).names.has('present'), prefix);
    }
  });
  test('the scan sees what it should', () => {
    assert.ok(stages.length >= 30);
    // stage 3 still names foundry.service, in its units branch: the scan reads it and exempts it
    const stage3 = readFileSync(path.join(remote, '3-foundry.sh'), 'utf8');
    assert.match(stage3, /enable_unit foundry\.service/);
    assert.deepEqual(rawUnitCalls(stage3), []);
    assert.equal(offenders.size, 0, [...offenders.keys()].join(' '));
  });
});

// The Syncthing service (Backlog: pi-compose-syncthing-service). The real image run is
// scripts/pi/container-test/syncthing-image.sh (needs Docker); this reads compose.yml as text.
describe('the syncthing service in compose.yml', () => {
  // comment lines and trailing " # ..." comments dropped, as Compose reads the file
  const yamlCode = t =>
    t
      .split('\n')
      .filter(l => !/^\s*#/.test(l))
      .map(l => l.replace(/\s+#\s.*$/, ''))
      .join('\n');
  const compose = yamlCode(readFileSync(path.join(repo, 'deploy', 'pi', 'compose.yml'), 'utf8'));
  const lines = compose.split('\n');
  const start = lines.findIndex(l => l === '  syncthing:');
  const rest = lines.slice(start + 1);
  const end = rest.findIndex(l => /^ {0,2}\S/.test(l));
  const block = rest.slice(0, end === -1 ? undefined : end).join('\n');

  test('is a service of its own behind the syncthing profile only', () => {
    assert.ok(start > 0, 'service syncthing not found');
    assert.match(block, /^\s+profiles: \["syncthing"\]$/m);
    assert.doesNotMatch(compose, /COMPOSE_PROFILES/);
  });

  test('pins syncthing/syncthing 1.29.5 by tag and the multi-arch index digest', () => {
    assert.match(
      block,
      /^\s+image: syncthing\/syncthing:1\.29\.5@sha256:1914deddb3be7808579f3ce0eb4a1c493daa2f01e8953c2d73ba52ee2b1b418a$/m
    );
  });

  test("keeps the unit's flags, home and loopback GUI, and the stack defaults", () => {
    for (const re of [
      /<<: \*defaults/,
      /^\s+"serve",$/m,
      /^\s+"--no-browser",$/m,
      /^\s+"--no-restart",$/m,
      /^\s+"--no-default-folder",$/m,
      /^\s+"--skip-port-probing",$/m,
      /^\s+"--no-upgrade",$/m,
      /^\s+"--home=\$\{TOOL_DATA_DIR:-\/var\/lib\/foundry-ai-tool\}\/syncthing",$/m,
      /^\s+"--gui-address=127\.0\.0\.1:8384",$/m,
      /^\s+STNOUPGRADE: "1"$/m,
      /^\s+cpu_shares: 256$/m,
    ]) {
      assert.match(block, re);
    }
    // the default is host networking; a service-level override would break local discovery and the ports
    assert.doesNotMatch(block, /network_mode:/);
    assert.doesNotMatch(block, /\n\s+user:/);
  });

  test('mounts only the home and the vault folder (same path inside and out) plus /etc/localtime read-only', () => {
    assert.equal((block.match(/^\s+- type: bind$/gm) ?? []).length, 2);
    assert.equal((block.match(/^\s+create_host_path: false$/gm) ?? []).length, 2);
    assert.match(
      block,
      /source: \$\{TOOL_DATA_DIR:-\/var\/lib\/foundry-ai-tool\}\/syncthing\n\s+target: \$\{TOOL_DATA_DIR:-\/var\/lib\/foundry-ai-tool\}\/syncthing$/m
    );
    assert.match(
      block,
      /source: \$\{TOOL_DATA_DIR:-\/var\/lib\/foundry-ai-tool\}\/obsidian\n\s+target: \$\{TOOL_DATA_DIR:-\/var\/lib\/foundry-ai-tool\}\/obsidian$/m
    );
    assert.match(block, /^\s+- \/etc\/localtime:\/etc\/localtime:ro$/m);
    // never the whole data folder (dashboard tokens, vault data)
    assert.doesNotMatch(block, /target: \$\{TOOL_DATA_DIR:-\/var\/lib\/foundry-ai-tool\}$/m);
  });

  test('asks the health endpoint with the curl of the image, and has no depends_on, ports or env_file', () => {
    assert.match(
      block,
      /test: \["CMD", "curl", "-fsS", "-m", "5", "http:\/\/127\.0\.0\.1:8384\/rest\/noauth\/health"\]/
    );
    for (const re of [/depends_on:/, /env_file:/, /^\s+ports:/m]) assert.doesNotMatch(block, re);
  });

  test('stage 24 keeps it out of the health gate', () => {
    const s24 = readFileSync(path.join(remote, '24-compose.sh'), 'utf8');
    for (const m of s24.matchAll(/gate_services="([^"]*)"/g))
      assert.doesNotMatch(m[1], /syncthing/);
  });

  test('stage 23 pulls the pinned image and checks the digest, and starts nothing', () => {
    const s23 = readFileSync(path.join(remote, '23-docker.sh'), 'utf8').replace(/^\s*#.*$/gm, '');
    assert.match(s23, /docker pull "\$st_ref"/);
    assert.match(s23, /recorded digest is not \$st_digest/);
    assert.doesNotMatch(s23, /docker (run|start)\b|compose[^\n]* (up|start)\b/);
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
    // shapes that ran on the containers path or hid the name (Opus review M2, M3)
    for (const bad of [
      'a=foundry.service\nfor u in "$a"; do\n  systemctl stop "$u"\ndone',
      'g="foundry.service foundry-ai-tool-bridge.service"\nfor u in $g; do\n  p="$p $u"\ndone\nfor x in $p; do\n  systemctl show "$x"\ndone',
      '[ "$STACK" != containers ] && systemctl is-active --quiet foundry.service || systemctl start foundry.service',
      '[ "$STACK" = containers ] || svc_x; systemctl stop foundry.service',
      'if [ "$STACK" != containers ] || [ "$force" = 1 ]; then\n  systemctl stop foundry.service\nfi',
      'if [ "$STACK" = containers ] && [ "$x" = 1 ]; then\n  :\nelse\n  systemctl stop foundry.service\nfi',
      'if [ ! "$STACK" = containers ]; then\n  :\nelse\n  systemctl stop foundry.service\nfi',
      '[ "$x" = 1 ] && [ "$STACK" = containers ] || systemctl stop foundry.service',
      '[ "$x" = 1 -a "$STACK" = containers ] || systemctl stop foundry.service',
      '! [ "$STACK" = containers ] || systemctl stop foundry.service',
      'sed \'s/"//\' f; systemctl stop foundry.service; echo "x"',
      'p=""\nfor u in foundry.service; do\n  p+=" $u"\ndone\nfor x in $p; do\n  systemctl stop "$x"\ndone',
      'p=""\nfor u in foundry.service; do\n  p="$u $p"\ndone\nfor x in $p; do\n  systemctl stop "$x"\ndone',
      'if [ "$STACK" = containers ]; then systemctl stop foundry.service; else :; fi',
      'if [ "$STACK" = containers ]; then svc_stop foundry; else systemctl stop foundry.service; fi && systemctl start foundry.service',
      'echo "foundry: $(systemctl is-active foundry.service)"',
      'ok "$(journalctl -u foundry-ai-tool-bridge -n 1)"',
      '[ "$STACK" = containers ] && systemctl stop foundry.service',
      'if [ "$STACK" = containers ]; then systemctl restart foundry-ai-tool-bridge.service; fi',
      'systemctl restart foundry-ai-tool-bridge.service || die "see $(svc_logs_hint bridge)"',
      'systemctl stop "foundry.service"',
      'enable_unit \'foundry-ai-tool-gm-browser.service\' "$env"',
      'journalctl -u "foundry" -n 5',
      'journalctl --unit=foundry -n 5',
      'systemctl restart foundry',
      'systemctl daemon-reload && systemctl restart foundry',
      'systemctl is-active caddy && systemctl stop foundry',
      'for u in foundry-ai-tool-gm-browser foundry-ai-tool-bridge; do\n  systemctl stop "$u.service"\ndone',
      'units=(foundry.service foundry-ai-tool-bridge.service)\nsystemctl stop "${units[0]}"',
      'export U=foundry.service\nsystemctl stop $U',
      'systemctl restart \\\n  foundry-ai-tool-dashboard.service',
      'if [ "$STACK" != units ]; then\n  systemctl stop foundry.service\nfi',
      'if ! [ "$STACK" = containers ]; then\n  :\nelse\n  systemctl stop foundry.service\nfi',
    ])
      assert.equal(rawUnitCalls(`${bad}\n`).length, 1, bad);
    for (const good of [
      '[ "$STACK" = containers ] || systemctl stop foundry.service',
      '[ "$STACK" != containers ] && systemctl stop foundry.service',
      'if [ "$STACK" != units ]; then\n  :\nelse\n  systemctl stop foundry.service\nfi',
      'if ! [ "$STACK" = containers ]; then\n  systemctl stop foundry.service\nfi',
      'echo "systemctl stop foundry.service"',
    ])
      assert.deepEqual(rawUnitCalls(`${good}\n`), [], good);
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

// ---- Syncthing is a unit or a container (backlog pi-compose-syncthing-stages) ----------------------------------------------
// A stage reaches Syncthing only through st_cli / st_exec / st_active (lib-stack.sh), so it works whether Syncthing is the host
// unit or the Compose container: no stage runs `syncthing cli` itself or names the unit.
describe('Syncthing helpers are the only way a stage reaches Syncthing', () => {
  const ALLOWED = new Set(['lib.sh', 'lib-stack.sh', '24-compose.sh']);
  const stages = readdirSync(remote).filter(f => f.endsWith('.sh') && !ALLOWED.has(f));
  const text = f => readFileSync(path.join(remote, f), 'utf8');

  test('no stage runs syncthing cli or names the Syncthing unit outside lib.sh, lib-stack.sh and 24-compose.sh', () => {
    const bad = [];
    for (const f of stages)
      for (const { line, n } of code(text(f))) {
        if (/\bsyncthing\s+cli\b/.test(line)) bad.push(`${f}:${n} runs syncthing cli: use st_cli`);
        if (/foundry-ai-tool-syncthing/.test(line))
          bad.push(`${f}:${n} names the Syncthing unit: use $ST_UNIT or st_active`);
      }
    assert.deepEqual(bad, []);
  });

  test('the Syncthing stages call st_use and reach the CLI through st_cli', () => {
    for (const f of [
      '7-vault.sh',
      '20-vault-sync.sh',
      '21-player-vault.sh',
      '31-gm-vault-peers.sh',
      'sync-check.sh',
    ]) {
      const c = code(text(f))
        .map(l => l.line)
        .join('\n');
      assert.match(c, /^st_use$/m, `${f} does not call st_use`);
      assert.match(c, /st_cli "\$@"/, `${f} does not use st_cli`);
    }
  });

  test('stage 7 reads Syncthing’s mode and state before it writes anything', () => {
    const t = text('7-vault.sh');
    const at = re => t.search(re);
    assert.ok(at(/^st_use$/m) > 0, 'no st_use');
    for (const first of [/^install -d /m, /^mkdir -p /m, /write_file /]) {
      assert.ok(at(/^st_use$/m) < at(first), `st_use comes after ${first}`);
    }
  });

  test('stage 7 on a Syncthing container installs no package and writes no unit', () => {
    const t = text('7-vault.sh');
    assert.match(t, /if \[ "\$ST_MODE" = container \]; then[\s\S]*?else\s+apt_install syncthing\s/);
    assert.match(
      t,
      /if \[ "\$ST_MODE" != container \]; then\s+write_file "\/etc\/systemd\/system\/\$ST_UNIT"/
    );
  });
});

// The tunnel service (Backlog: pi-compose-cloudflared-service). The real image run is
// scripts/pi/container-test/tunnel-image.sh (needs Docker); this reads compose.yml as text.
describe('the tunnel service in compose.yml', () => {
  // comment lines and trailing " # ..." comments dropped, as Compose reads the file
  const yamlCode = t =>
    t
      .split('\n')
      .filter(l => !/^\s*#/.test(l))
      .map(l => l.replace(/\s+#\s.*$/, ''))
      .join('\n');
  const compose = yamlCode(readFileSync(path.join(repo, 'deploy', 'pi', 'compose.yml'), 'utf8'));
  const lines = compose.split('\n');
  const start = lines.findIndex(l => l === '  tunnel:');
  const rest = lines.slice(start + 1);
  const end = rest.findIndex(l => /^ {0,2}\S/.test(l));
  const block = rest.slice(0, end === -1 ? undefined : end).join('\n');

  test('is a service of its own behind the tunnel profile only', () => {
    assert.ok(start > 0, 'service tunnel not found');
    assert.match(block, /^\s+profiles: \["tunnel"\]$/m);
  });

  test('pins the image by tag and the multi-arch index digest', () => {
    assert.match(block, /^\s+image: cloudflare\/cloudflared:\d{4}\.\d+\.\d+@sha256:[0-9a-f]{64}$/m);
  });

  test('keeps the hardening, the read-only token mount and the exec-form healthcheck of the plan', () => {
    for (const re of [
      /<<: \*defaults/,
      /^\s+restart: always/m,
      /^\s+user: "0:0"/m,
      /^\s+read_only: true$/m,
      /^\s+- ALL$/m,
      /^\s+create_host_path: false/m,
      /^\s+target: \/run\/secrets\/tunnel-token$/m,
      /^\s+source: \$\{TOOL_ETC_DIR:-\/etc\/foundry-ai-tool\}\/cloudflared-token$/m,
      /"--token-file",\s+"\/run\/secrets\/tunnel-token"/,
      /"127\.0\.0\.1:20241"/,
      /test: \["CMD", "cloudflared", "tunnel", "--metrics", "127\.0\.0\.1:20241", "ready"\]/,
    ]) {
      assert.match(block, re);
    }
    // exactly one volume, mounted read-only
    assert.equal((block.match(/^\s+- type: bind$/gm) ?? []).length, 1);
    assert.match(block, /^\s+read_only: true\n\s+bind:/m);
  });

  test('never carries the token as a value, and has no depends_on, env_file, environment or ports', () => {
    for (const re of [
      /depends_on:/,
      /env_file:/,
      /environment:/,
      /^\s+ports:/m,
      /TUNNEL_TOKEN/i,
      /--token(?!-file)\b/,
    ]) {
      assert.doesNotMatch(block, re);
    }
  });

  test('stage 24 keeps it out of the health gate (a tunnel that fails never rolls the stack back)', () => {
    const s24 = readFileSync(path.join(remote, '24-compose.sh'), 'utf8');
    for (const m of s24.matchAll(/gate_services="([^"]*)"/g)) assert.doesNotMatch(m[1], /tunnel/);
  });

  test('no compose default turns the profile on', () => {
    assert.doesNotMatch(compose, /COMPOSE_PROFILES/);
  });
});

describe('the app containers keep the Pi time zone', () => {
  // The containers run in UTC unless they see the host's zone: a recording started 08:31 CET was named 0731.
  const compose = readFileSync(path.join(repo, 'deploy', 'pi', 'compose.yml'), 'utf8');
  const serviceBlock = name => {
    const lines = compose.split('\n');
    const start = lines.findIndex(l => l === `  ${name}:`);
    assert.ok(start > 0, `service ${name} not found`);
    const rest = lines.slice(start + 1);
    const end = rest.findIndex(l => /^ {0,2}\S/.test(l));
    return rest.slice(0, end === -1 ? undefined : end).join('\n');
  };

  for (const name of ['foundry', 'bridge', 'dashboard', 'gm-browser', 'discord-bot']) {
    test(`${name} mounts /etc/localtime read-only`, () => {
      assert.match(serviceBlock(name), /^\s+- \/etc\/localtime:\/etc\/localtime:ro(\s+#.*)?$/m);
    });
    // The mount alone does not move Node or Chromium: the image's /etc/localtime is a link named Etc/UTC and they read
    // that name, so TZ (checked against the pinned node image: TZ=Europe/Copenhagen gives CET, the mount alone UTC) is what works.
    test(`${name} sets TZ from PI_TZ, defaulting to the Pi's zone`, () => {
      assert.match(serviceBlock(name), /^\s+TZ: \$\{PI_TZ:-Europe\/Copenhagen\}(\s+#.*)?$/m);
    });
  }
});
