#!/usr/bin/env node
// PreToolUse guard for commands that reach another machine (Claude Code hook).
//
// The user's rule for the Orange Pi and any Linux host (2026-10-04; CLAUDE.md and the pi-work skill):
// read-only commands freely, changes only from reviewed stage scripts after an OK, and a fixed list
// of dangerous actions needs the user's explicit OK every time. This hook makes that list
// mechanical: it reads every Bash or PowerShell command that uses ssh, scp, sftp or rsync, plus the
// local script files fed into it (`< file`, `cat a b |`, `*.sh` arguments), and
//   - denies what can wreck the machine outright (deleting / or a system folder, formatting or
//     overwriting a disk, recursive permission changes on system folders, removing root), and
//   - asks the user for everything else on the dangerous list (users and groups, partitions,
//     removing packages, reboots, firewall, SSH and network settings, critical files in /etc,
//     recursive deletes outside our own folders, `find -delete`, `xargs rm`).
// It cannot be talked out of a decision: it is code, not judgement. A false alarm only costs a
// confirmation click.
//
// Every check runs in linear time: a hook that passes its timeout fails open, so a long crafted
// command must not slow it down. Where one regex would re-read the rest of the line from every
// possible start (`rm -rm -rm ...`), the search reads each stretch once and moves on.
//
// Reads the hook payload (JSON) on stdin; prints a decision or nothing (allow).

import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// The tool as a word of its own, also quoted ("ssh", bash -c 'ssh ...'), in a backtick or with a
// folder (/usr/bin/ssh, C:\Windows\System32\OpenSSH\ssh.exe).
const REMOTE_SOURCE = String.raw`(?:^|[\s;&|(\`'"/\\])(ssh|scp|sftp|rsync|plink)(?:\.exe)?(?=[\s'"\`;&|)]|$)`;
const REMOTE = new RegExp(REMOTE_SOURCE);
const REMOTE_ALL = new RegExp(REMOTE_SOURCE, 'g');
/** A whole word that is one of the tools (see remoteHosts and unquotedRemoteCommands). */
const TOOL_WORD = /(?:^|[\\/;&|(`'"])(ssh|scp|sftp|rsync|plink)(?:\.exe)?['"`]?$/;

// Folders the stage scripts own; recursive deletes below them are allowed.
const OWN_PREFIXES = [
  '/tmp/',
  '/opt/foundry',
  '/opt/node24',
  '/opt/foundry-ai-tool',
  '/var/lib/foundry',
  '/etc/foundry-ai-tool',
];
const SYSTEM_DIRS =
  'bin|boot|dev|etc|home|lib|lib32|lib64|media|mnt|opt|proc|root|run|sbin|srv|sys|usr|var';

// A command word in command position: start of a line, after ; & | ( `$(`, a quote that opens a
// remote command, `{` or a backtick, or sudo; an optional folder may come before it (/sbin/reboot).
// The folder part stops at the characters that open a new position, and the space part at a
// newline, so no stretch of the command is read from more than one start.
const FOLDER = String.raw`(?:[^\s/;&|({\`'"]*/)*`;
const AT = String.raw`(?:^|[;&|({\n\`]|\$\(|['"]|\bsudo(?=\s))[^\S\n]*${FOLDER}`;
const WORD_END = String.raw`(?=\s|$|[;&|)'"\`])`;

/**
 * Words that run the command after them (`sudo -n reboot`, `nohup reboot`, `then reboot`), with
 * the options of each that take an argument (`sudo -u root reboot`). Not `command` or `builtin`:
 * `command -v ufw` only looks a command up.
 */
const WRAPPER_ARGS = new Map(
  Object.entries({
    sudo: '-u -g -h -p -C -D -R -T -U -r -t',
    doas: '-u -C',
    su: '-s -g -G',
    nohup: '',
    exec: '-a',
    env: '-u -C -S',
    nice: '-n',
    ionice: '-c -n -p',
    timeout: '-s -k',
    setsid: '',
    stdbuf: '-i -o -e',
    time: '',
    then: '',
    do: '',
    else: '',
    elif: '',
    if: '',
    while: '',
    until: '',
    '!': '',
  }).map(([w, args]) => [w, new Set(args.split(' ').filter(Boolean))])
);
const WRAPPER = new RegExp(
  String.raw`(?:^|[\s;&|(\`'"{])(${[...WRAPPER_ARGS.keys()].join('|')})(?=[^\S\n])`,
  'g'
);
const TOKEN = /[^\S\n]+(\S+)/y;

/**
 * Whether a word after a wrapper, its options (and their arguments), variable settings and numbers
 * (`timeout 5 reboot`) matches the sticky `target`. Each word is read once: the search for the
 * next wrapper goes on after the words a wrapper already read.
 */
function afterWrapper(text, target) {
  WRAPPER.lastIndex = 0;
  for (let m; (m = WRAPPER.exec(text)); ) {
    let args = WRAPPER_ARGS.get(m[1]);
    let p = WRAPPER.lastIndex;
    for (;;) {
      TOKEN.lastIndex = p;
      const t = TOKEN.exec(text);
      if (!t) break;
      target.lastIndex = TOKEN.lastIndex - t[1].length;
      if (target.test(text)) return true;
      const w = t[1];
      if (WRAPPER_ARGS.has(w)) args = WRAPPER_ARGS.get(w);
      else if (w.startsWith('-')) {
        // TOKEN.lastIndex is after the option: read its argument.
        if (args.has(w) && !TOKEN.exec(text)) break;
      } else if (!/^\w+=/.test(w) && !/^\d/.test(w)) break;
      p = TOKEN.lastIndex;
    }
    WRAPPER.lastIndex = Math.max(WRAPPER.lastIndex, p);
  }
  return false;
}

/** A command word in command position, or after a wrapper (see AT and afterWrapper). */
const word = w => {
  const re = new RegExp(`${AT}(?:${w})${WORD_END}`, 'm');
  const after = new RegExp(`${FOLDER}(?:${w})${WORD_END}`, 'y');
  return text => re.test(text) || afterWrapper(text, after);
};

/** Start positions of every match of a global regex. */
function positions(text, re) {
  return Array.from(text.matchAll(re), m => m.index);
}

/** The first number in a sorted list that is at least `x`, or Infinity. */
function firstAtOrAfter(sorted, x) {
  let lo = 0;
  let hi = sorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid] < x) lo = mid + 1;
    else hi = mid;
  }
  return lo < sorted.length ? sorted[lo] : Infinity;
}

/**
 * `start` (global), then a run of options (`options`, sticky, may be empty), then `tail(text,
 * from, to)` with `from` the end of the start and `to` the end of the options. A start found inside
 * options an earlier hit already read sees the same options and the same tail, so the search goes
 * on after them.
 */
function scan(text, start, options, tail) {
  start.lastIndex = 0;
  while (start.exec(text)) {
    const from = start.lastIndex;
    options.lastIndex = from;
    options.exec(text);
    const to = options.lastIndex;
    if (tail(text, from, to)) return true;
    start.lastIndex = to;
  }
  return false;
}

/** A sticky regex as a tail for scan(): it must match right after the options. */
const tailAt = re => (text, _from, to) => {
  re.lastIndex = to;
  return re.test(text);
};

/**
 * Whether a match of one of `starts` is followed later in the same command (no newline ; & or |
 * in between) by a match of `target`. A start with `run: true` may first swallow the rest of its
 * word, separators included (`sed -i\S*`). One pass per regex and a binary search per start.
 */
function followedInCommand(text, starts, target) {
  const hits = positions(text, target);
  if (!hits.length) return false;
  const seps = positions(text, /[\n;&|]/g);
  const rest = /\S*/y;
  for (const { re, run } of starts) {
    for (const m of text.matchAll(re)) {
      const from = m.index + m[0].length;
      let end = from;
      if (run) {
        rest.lastIndex = from;
        rest.exec(text);
        end = rest.lastIndex;
      }
      if (firstAtOrAfter(hits, from) < firstAtOrAfter(seps, end)) return true;
    }
  }
  return false;
}

const RM_WHOLE = new RegExp(
  String.raw`["']?(?:/|/\*|~(?:/\*?)?|\$HOME(?:/\*?)?|\$\{HOME\}(?:/\*?)?|/(?:${SYSTEM_DIRS})/?\*?)["']?(?=\s|$|[;&|)])`,
  'y'
);
/** rm of / , a system folder or the home folder as its first path (`--` ends the options). */
const rmWhole = text =>
  scan(text, /\brm\s+/g, /(?:(?:-[a-zA-Z]+|--[a-zA-Z-]*)\s+)*/y, tailAt(RM_WHOLE));

/** dd with of=/dev/... later on the same line. */
function ddToDevice(text) {
  for (const line of text.split('\n')) {
    const m = /\bdd\b/.exec(line);
    if (m && /\bof=\/dev\/(?!null\b)/.test(line.slice(m.index + 2))) return true;
  }
  return false;
}

/** chmod/chown/chgrp -R with / or a system folder later in the same command. */
function recursiveModeOnSystem(text) {
  const targets = positions(
    text,
    new RegExp(String.raw`\s["']?/(?:(?:${SYSTEM_DIRS})/?)?["']?(?=\s|$|[;&|)])`, 'g')
  );
  if (!targets.length) return false;
  const start = /\b(?:chmod|chown|chgrp)\s+(?:-(?=[a-zA-Z]*R)[a-zA-Z]+|--recursive)\b/g;
  const segment = /[^\n;&|]*/y;
  return scan(text, start, segment, (t, from, to) => {
    // The space before the path may be the newline that ends the command.
    const at = firstAtOrAfter(targets, from);
    return at < to || (at === to && t[to] === '\n');
  });
}

/**
 * A small shell splitter, one pass. It finds what runs where, so that local work beside an ssh
 * (a scratch `rm -rf`, a `grep` of a stage script, notes in a here-document) is not judged as work
 * on the Pi. It returns `ok: false` whenever it is not sure (an open quote or here-document,
 * unbalanced brackets), and then the whole command is judged as before.
 *
 * A unit is one pipeline or group at top level: { start, end, cmds, docs, writes }. A command is
 * { words: [{ a, b, quotes: [{ a, b, q }] }], sub } with offsets into the text; `sub` means it runs
 * inside `$(...)`, `<(...)` or parentheses given as an argument, so its output is used.
 */
function parseShell(text) {
  const units = [];
  const n = text.length;
  let cmds = [];
  let words = [];
  let word = null;
  let docs = [];
  let writes = [];
  let pending = [];
  let unitStart = 0;
  let depth = 0;
  let ok = true;
  let redirect = false;
  // The last operator was a pipe with no command after it yet: the next line goes on with it.
  let piped = false;
  const parens = [];

  const endWord = at => {
    if (!word) return;
    word.b = at;
    const raw = text.slice(word.a, at);
    if (raw === '{' && !words.length) depth++;
    else if (raw === '}' && !words.length) depth--;
    else if (redirect) writes.push(raw);
    else words.push(word);
    redirect = false;
    word = null;
  };
  const endCmd = at => {
    endWord(at);
    if (words.length) cmds.push({ words, sub: parens.includes(true) });
    words = [];
  };
  const endUnit = (at, next) => {
    endCmd(at);
    if (cmds.length || writes.length || docs.length) {
      units.push({ start: unitStart, end: at, cmds, docs, writes });
    }
    cmds = [];
    docs = [];
    writes = [];
    unitStart = next;
  };
  /**
   * The index after the quoted string opening at `i`, or -1. Inside a double-quoted string bash
   * starts a new quoting level in `$(...)` and backticks, so those are followed to their end
   * (`"$(ssh host "a; b")"` is one string). Deeper than a few levels counts as unsure.
   */
  const closeQuote = (i, q, escapes, level = 0) => {
    for (let j = i + 1; j < n; j++) {
      if (text[j] === q) return j + 1;
      if (escapes && text[j] === '\\') j++;
      else if (q === '"' && (text[j] === '`' || (text[j] === '$' && text[j + 1] === '('))) {
        const end =
          text[j] === '`' ? closeQuote(j, '`', true, level + 1) : closeParen(j + 1, level + 1);
        if (end < 0) return -1;
        j = end - 1;
      }
    }
    return -1;
  };
  /** The index after the `)` that closes the `(` at `i`, or -1. */
  const closeParen = (i, level) => {
    if (level > 4) return -1;
    let open = 1;
    for (let j = i + 1; j < n; j++) {
      const c = text[j];
      if (c === '\\') j++;
      else if (c === '"' || c === "'" || c === '`') {
        const end = closeQuote(j, c, c !== "'", level);
        if (end < 0) return -1;
        j = end - 1;
      } else if (c === '(') open++;
      else if (c === ')' && --open === 0) return j + 1;
    }
    return -1;
  };

  let i = 0;
  while (i < n && ok) {
    const c = text[i];
    // A word that has started ends the wait for the command after a pipe.
    if (word) piped = false;
    if (c === '"' || c === "'" || c === '`') {
      const ansi = c === "'" && text[i - 1] === '$';
      const end = closeQuote(i, c, c !== "'" || ansi);
      if (end < 0) {
        ok = false;
        break;
      }
      word ??= { a: i, quotes: [] };
      word.quotes.push({ a: i + 1, b: end - 1, q: c });
      i = end;
    } else if (c === '\\') {
      // A continued line joins; any other escaped character belongs to the word.
      if (text[i + 1] === '\n') endWord(i);
      else word ??= { a: i, quotes: [] };
      i += 2;
    } else if (c === '#' && !word) {
      const eol = text.indexOf('\n', i);
      i = eol < 0 ? n : eol;
    } else if (c === ' ' || c === '\t' || c === '\r') {
      endWord(i);
      i++;
    } else if (c === '\n') {
      endWord(i);
      let next = i + 1;
      for (const doc of pending) {
        let p = next;
        let found = false;
        while (p <= n) {
          const eol = text.indexOf('\n', p);
          const line = text.slice(p, eol < 0 ? n : eol).replace(/\r$/, '');
          if ((doc.tabs ? line.replace(/^\t+/, '') : line) === doc.delim) {
            doc.a = next;
            doc.b = p;
            next = eol < 0 ? n : eol + 1;
            found = true;
            break;
          }
          if (eol < 0) break;
          p = eol + 1;
        }
        if (!found) {
          ok = false;
          break;
        }
      }
      pending = [];
      if (depth === 0 && !piped) endUnit(i, next);
      else endCmd(i);
      i = next;
    } else if (c === '<' && text[i + 1] === '<' && text[i + 2] === '<') {
      // A here-string (`<<< "text"`): the text is an ordinary word.
      endWord(i);
      i += 3;
    } else if (c === '<' && text[i + 1] === '<') {
      endWord(i);
      const m = /<<(-?)[ \t]*(?:'([^'\n]*)'|"([^"\n]*)"|\\?([\w.-]+))/y;
      m.lastIndex = i;
      const h = m.exec(text);
      if (!h) {
        ok = false;
        break;
      }
      // A quoted delimiter keeps the body as it is; otherwise \" in it is a plain quote.
      const raw = h[2] !== undefined || h[3] !== undefined || h[0].includes('\\');
      const doc = { tabs: h[1] === '-', delim: h[2] ?? h[3] ?? h[4], raw, a: 0, b: 0 };
      pending.push(doc);
      docs.push(doc);
      i = m.lastIndex;
    } else if (c === '>') {
      // `2>&1` and `>&2` are not files.
      if (word && /^\d*&?$/.test(text.slice(word.a, i))) word = null;
      endWord(i);
      const dup = /^>&\d*-?/.exec(text.slice(i, i + 5));
      if (dup) i += dup[0].length;
      else {
        redirect = true;
        i += text[i + 1] === '>' || text[i + 1] === '|' ? 2 : 1;
      }
    } else if (c === '&' && text[i + 1] === '>') {
      endWord(i);
      i++;
    } else if (c === ';' || c === '&' || c === '|') {
      const two = text[i + 1] === c;
      const pipe = c === '|' && !two;
      const len = two || (pipe && text[i + 1] === '&') ? 2 : 1;
      // PowerShell takes a pipe at the start of the next line: join the line before it.
      const last = units.at(-1);
      if (pipe && last && depth === 0 && !word && !words.length && !cmds.length) {
        if (/^(?:\s|#[^\n]*\n)*$/.test(text.slice(last.end, i))) {
          units.pop();
          ({ cmds, docs, writes, start: unitStart } = last);
        }
      }
      endCmd(i);
      if (depth === 0 && !pipe) endUnit(i, i + len);
      piped = pipe;
      i += len;
    } else if (c === '(') {
      parens.push(Boolean(word || words.length) || /[$<>@]/.test(text[i - 1] ?? ''));
      endCmd(i);
      depth++;
      i++;
    } else if (c === ')') {
      endCmd(i);
      parens.pop();
      depth--;
      if (depth < 0) ok = false;
      i++;
    } else {
      word ??= { a: i, quotes: [] };
      i++;
    }
  }
  if (depth !== 0 || pending.length) ok = false;
  if (ok) endUnit(n, n);
  return { ok, units };
}

/** The words that run another command, which the command name comes after. */
const SKIPPED_WORD =
  /^(?:\w+=.*|-.*|\d+[smhd]?|sudo|doas|nohup|env|nice|ionice|timeout|setsid|stdbuf|time|then|do|else|elif|if|while|until|!)$/s;
const unquoted = s => s.replace(/["']/g, '');
const baseName = s => unquoted(s).split(/[\\/]/).pop();

/** The index of the word that names the command (after assignments and wrappers), or -1. */
function commandIndex(text, cmd) {
  for (let i = 0; i < cmd.words.length; i++) {
    if (!SKIPPED_WORD.test(text.slice(cmd.words[i].a, cmd.words[i].b))) return i;
  }
  return -1;
}
const commandName = (text, cmd) => {
  const i = commandIndex(text, cmd);
  return i < 0 ? '' : baseName(text.slice(cmd.words[i].a, cmd.words[i].b)).replace(/\.exe$/i, '');
};

const SEARCHERS = new Set(['grep', 'egrep', 'fgrep', 'rg']);
const SHELL_RUNNERS = new Set(['ssh', 'plink', 'bash', 'sh', 'dash', 'zsh', 'su']);

/**
 * The command with the search patterns of grep and rg blanked out (`grep -E "reboot|ifup"` looks a
 * word up, it does not run it), also inside the command strings given to ssh and `bash -c`. Same
 * length as the input, so offsets stay valid. A pattern holding `$(` or a backtick runs something
 * and stays, and so does every pattern of a search whose output is used (`$(...)`, backticks, a
 * file, a later command in the pipe).
 */
function maskSearchPatterns(text, level = 0, used = false) {
  const parsed = parseShell(text);
  if (!parsed.ok) return text;
  const out = text.split('');
  const blank = (a, b) => {
    for (let i = a; i < b; i++) if (out[i] !== '\n') out[i] = 'x';
  };
  const recurse = (a, b, unescape, runs) => {
    if (level >= 2) return;
    // Inside a double-quoted string \" is a quote of the inner command; inside single quotes the
    // backslash is real.
    const source = text.slice(a, b);
    const inner = unescape ? source.replace(/\\(["$`\\])/g, ' $1') : source;
    const masked = maskSearchPatterns(inner, level + 1, used || runs);
    for (let i = 0; i < masked.length; i++) if (masked[i] !== inner[i]) out[a + i] = masked[i];
  };
  for (const unit of parsed.units) {
    const names = unit.cmds.map(c => commandName(text, c));
    // The first command from which only readers follow: before it a match may be run.
    let readersFrom = names.length;
    const runsInput = n =>
      names[n] === 'awk' &&
      unit.cmds[n].words.some(w => /system|\||getline|>/.test(text.slice(w.a, w.b)));
    while (readersFrom > 0 && READERS.has(names[readersFrom - 1]) && !runsInput(readersFrom - 1))
      readersFrom--;
    const toFile = unit.writes.some(w => baseName(w) !== 'null');
    for (const [n, cmd] of unit.cmds.entries()) {
      const at = commandIndex(text, cmd);
      if (at < 0) continue;
      const name = names[n];
      const args = cmd.words.slice(at + 1);
      // A search whose output is run (`grep '^rm' x | ssh`) is not only a search.
      if (SEARCHERS.has(name) && n + 1 >= readersFrom && !used && !toFile && !cmd.sub) {
        const raw = args.map(w => text.slice(w.a, w.b));
        if (raw.some(r => r.startsWith('--pre'))) continue;
        const explicit = raw.flatMap((r, i) => (r === '-e' ? [i + 1] : []));
        const first = raw.findIndex(r => !r.startsWith('-'));
        for (const i of explicit.length ? explicit : first < 0 ? [] : [first]) {
          for (const q of args[i]?.quotes ?? []) {
            if (q.q === "'" || (q.q !== '`' && !/\$\(|`/.test(text.slice(q.a, q.b))))
              blank(q.a, q.b);
          }
        }
      } else if (SHELL_RUNNERS.has(name)) {
        for (const w of args)
          for (const q of w.quotes) {
            // The inner command's output is this one's: used if this one's is.
            const runs = cmd.sub || q.q === '`' || toFile || n + 1 < readersFrom;
            recurse(q.a, q.b, q.q === '"', runs);
          }
      }
    }
    if (names.some(name => SHELL_RUNNERS.has(name))) {
      for (const d of unit.docs) recurse(d.a, d.b, !d.raw, false);
    }
  }
  return out.join('');
}

/** Names of the Pi: a command that mentions one is judged even without an ssh word of its own. */
const PI_NAMES = /foundry-pi|192\.168\.1\.191|\.ts\.net\b/;
/** Commands that only read the files they name. */
const READERS = new Set(
  'grep egrep fgrep rg cat head tail ls wc sed awk diff stat git echo printf cut sort uniq tr'.split(
    ' '
  )
);
/**
 * Commands that write no file content, so no later command can run something they made. `sed`,
 * `awk`, `sort` and `git` can edit files.
 */
const NO_CONTENT = new Set(
  [...READERS, 'rm', 'rmdir', 'mkdir', 'cd', 'pushd', 'popd'].filter(
    name => !['sed', 'awk', 'sort', 'git'].includes(name)
  )
);
/** Commands that run a file they name, so a file written in the same command may reach the Pi. */
const RUNS_FILES = new Set(
  'node python python3 py deno bun ruby perl bash sh dash zsh su pwsh powershell source . start start-process'.split(
    ' '
  )
);
/** Commands that set a variable or run a file: what they take in can reach a later ssh. */
const FEEDERS = new Set(
  'read mapfile readarray typeset set source . bash sh dash zsh su pwsh powershell'.split(' ')
);
/** The file names in a piece of a command: the last part of each path-like word. */
const fileNames = (text, out = new Set()) => {
  for (const [token] of text.matchAll(/[^\s'"`;&|()<>=:,{}]+/g)) {
    if (token.includes('/') || token.includes('.') || token.includes('\\') || token.startsWith('$'))
      out.add(baseName(token));
  }
  return out;
};

/** The plain arguments of a command: a file it names needs no dot or slash. */
const argWords = (text, cmd) =>
  cmd.words
    .slice(commandIndex(text, cmd) + 1)
    .map(w => text.slice(w.a, w.b))
    .filter(w => !w.startsWith('-'));

/**
 * The parts of the command that can reach the Pi, and the whole command when that cannot be told.
 * Dropped: a pipeline with no ssh, scp, sftp, rsync or plink in it and no Pi name. Kept anyway:
 * assignments and loops (their values go into a later remote command), `cd` (it says where fed
 * files are), a command named by a variable, and one that writes a file another part may run.
 */
function remoteParts(command) {
  const masked = maskSearchPatterns(command);
  const parsed = parseShell(masked);
  const whole = { text: masked, units: parsed.ok ? parsed.units : [] };
  if (
    !parsed.ok ||
    /\w\s*\(\)\s*\{|\bfunction\s+\w|\balias\s|\beval\b|(?:\bdone|\bfi|\besac)\b[^\n;]{0,80}\||@["'][ \t]*\r?\n/.test(
      masked
    )
  ) {
    return whole;
  }
  const { units } = parsed;
  const isData = u =>
    u.docs.length > 0 &&
    u.cmds.every(c => ['cat', 'tee'].includes(commandName(masked, c))) &&
    (u.writes.length > 0 || u.cmds.some(c => commandName(masked, c) === 'tee'));
  const textOf = u => {
    const head = masked.slice(u.start, u.end);
    return [head, ...u.docs.filter(d => d.a >= u.end).map(d => masked.slice(d.a, d.b))].join('\n');
  };
  const keep = units.map(u => {
    const data = isData(u);
    const own = data ? masked.slice(u.start, u.end) : textOf(u);
    if (REMOTE.test(own) || PI_NAMES.test(own)) return true;
    return u.cmds.some(c => {
      const words = c.words.map(w => masked.slice(w.a, w.b));
      const name = words[commandIndex(masked, c)] ?? '';
      const short = commandName(masked, c);
      return (
        /^["']?\$/.test(name) ||
        /^(?:\w+\+?=|(?:export|local|declare|readonly|for|while|until|if|case|select|do|then|done|fi|esac)$)/.test(
          words[0]
        ) ||
        /^(?:cd|pushd|popd)$/.test(name) ||
        FEEDERS.has(short) ||
        /\.(?:sh|ps1)$/i.test(short) ||
        (short === 'printf' && words.includes('-v'))
      );
    });
  });
  // A dropped part that can make a file a kept part names is kept too (`echo x > f; cat f | ssh`),
  // and so on down the chain.
  const makers = units.map(u => {
    const writes = u.writes.filter(w => baseName(w) !== 'null');
    if (!writes.length && u.cmds.every(c => NO_CONTENT.has(commandName(masked, c)))) return null;
    const names = fileNames(isData(u) ? masked.slice(u.start, u.end) : textOf(u));
    for (const w of writes) names.add(baseName(w));
    for (const c of u.cmds) {
      if (NO_CONTENT.has(commandName(masked, c))) continue;
      for (const arg of argWords(masked, c)) names.add(baseName(arg));
    }
    return names;
  });
  const wanted = new Set();
  // A glob read here (`cat dir/*.sh | ssh`) may name any file made before it.
  let anyFile = false;
  const read = arg => {
    const name = baseName(arg);
    // A glob, or an unquoted brace list (`x{1,2}.sh`).
    if (/[*?[]/.test(name) || (!/["']/.test(arg) && /\{[^}]*(?:,|\.\.)/.test(arg))) anyFile = true;
    wanted.add(name);
  };
  const want = i => {
    const u = units[i];
    fileNames(textOf(u), wanted);
    // A local command's arguments, and `< f`, name files even without a dot or a slash. The
    // words of ssh are the remote command: its `ls /tmp/*` is no local glob.
    for (const c of u.cmds) {
      const words = c.words.map(w => masked.slice(w.a, w.b));
      words.forEach((w, n) => {
        if (/^<[^<(]/.test(w)) read(w.slice(1));
        if (words[n - 1] === '<' && !w.startsWith('-')) read(w);
      });
      if (!/^(?:ssh|plink)$/.test(commandName(masked, c))) argWords(masked, c).forEach(read);
    }
  };
  keep.forEach((k, i) => k && want(i));
  for (const u of units) {
    for (const c of u.cmds) {
      const first = masked.slice(
        c.words[commandIndex(masked, c)]?.a,
        c.words[commandIndex(masked, c)]?.b
      );
      // `node x.mjs`, `bash x.sh` or `./x`.
      if (RUNS_FILES.has(commandName(masked, c).toLowerCase()) || first.includes('/')) {
        fileNames(c.words.map(w => masked.slice(w.a, w.b)).join(' '), wanted);
        argWords(masked, c).forEach(read);
      }
    }
  }
  for (let round = 0; ; round++) {
    let changed = false;
    makers.forEach((names, i) => {
      if (keep[i] || !names || !(anyFile || [...names].some(n => n && wanted.has(n)))) return;
      keep[i] = true;
      changed = true;
      want(i);
    });
    if (!changed) break;
    if (round > 5) return whole;
  }
  const kept = units.filter((_, i) => keep[i]);
  return { text: kept.map(textOf).join('\n'), units };
}

/** A path as Node on Windows reads it: Git Bash writes C:/Users as /c/Users. */
const nativePath = p =>
  process.platform === 'win32' ? p.replace(/^\/([a-zA-Z])\//, (_, d) => `${d.toUpperCase()}:/`) : p;

/** The folder of the call and every folder the command moves to with a literal `cd`. */
function commandDirs(command, cwd) {
  const dirs = [cwd];
  for (const m of command.matchAll(
    /(?:^|[;&|(\n])[^\S\n]*(?:cd|pushd)[^\S\n]+("[^"\n$]+"|'[^'\n]+'|[^\s;&|)"'$]+)/g
  )) {
    dirs.push(path.resolve(dirs.at(-1), nativePath(unquoted(m[1]))));
    if (dirs.length > 8) break;
  }
  return dirs;
}

/**
 * Repo scripts that open ssh themselves and change the Pi; the switch (if any) makes them a look.
 * A name with a folder is matched with it (`pull.ps1` alone is too common). A test lists every
 * script that opens ssh, so a new one cannot slip past.
 */
export const PI_SCRIPTS = new Map(
  Object.entries({
    'push-world.ps1': /^-NoUpload$/i,
    'push-back.ps1': null,
    'switch-world.ps1': /^-DryRun$/i,
    'pull-snapshot.ps1': /^-DryRun$/i,
    'pull-restic.ps1': /^-DryRun$/i,
    'record-pull.ps1': null,
    'set-discord-token.ps1': null,
    'put-runner-token.sh': null,
    'session-notes/pull.ps1': /^-DryRun$/i,
  })
);
const PI_SCRIPT_NAME = new RegExp(
  [...PI_SCRIPTS.keys()]
    .map(k => k.split('/').pop())
    .join('|')
    .replaceAll('.', '\\.'),
  'i'
);
const SCRIPT_RUNNERS = new Set([
  'pwsh',
  'powershell',
  'bash',
  'sh',
  'source',
  '.',
  'start',
  'start-process',
]);
/** Commands that name a script without running it. */
const SCRIPT_READERS = new Set([
  ...READERS,
  ...'gh code notepad npx npm node prettier eslint rm cp mv get-content gc type select-string sls get-help test-path get-item get-childitem dir copy-item write-output write-host'.split(
    ' '
  ),
]);

/** The listed script a word names, or ''. */
function listedScript(word, command) {
  const full = unquoted(word).replaceAll('\\', '/').toLowerCase();
  for (const key of PI_SCRIPTS.keys()) {
    if (full === key || full.endsWith(`/${key}`)) return key;
    // `.\pull.ps1` from inside its folder.
    const [dir, base] = key.split('/');
    if (base && baseName(full) === base && command.toLowerCase().includes(dir)) return key;
  }
  return '';
}

/** The repo scripts this command runs that change the Pi (reading or testing them does not count). */
function piScriptsRun(command, level = 0) {
  if (!PI_SCRIPT_NAME.test(command)) return [];
  const parsed = parseShell(command);
  // Not sure how it splits (a PowerShell backtick, say): naming the script is enough to ask.
  if (!parsed.ok) return [PI_SCRIPT_NAME.exec(command)[0].toLowerCase()];
  const out = [];
  for (const unit of parsed.units) {
    for (const cmd of unit.cmds) {
      const at = commandIndex(command, cmd);
      if (at < 0) continue;
      const raw = cmd.words.map(w => command.slice(w.a, w.b));
      const name = commandName(command, cmd).toLowerCase();
      if (SCRIPT_READERS.has(name)) continue;
      if (SCRIPT_RUNNERS.has(name) && level < 2) {
        for (const w of cmd.words.slice(at + 1)) {
          for (const q of w.quotes) out.push(...piScriptsRun(command.slice(q.a, q.b), level + 1));
        }
      }
      // Any word: `$out = .\push-world.ps1`, `try { ... }`, `pwsh -File ...`.
      for (const word of raw) {
        const script = listedScript(word, command);
        if (!script) continue;
        const safe = PI_SCRIPTS.get(script);
        if (!(safe && raw.some(r => safe.test(r)))) out.push(script);
      }
    }
  }
  return out;
}

/** Firewall commands that only show the rules, and `passwd -S`, are blanked before the rules run. */
const FIREWALL_READS = {
  iptables: args => readsRules(args),
  ip6tables: args => readsRules(args),
  nft: args => {
    const rest = args.filter(
      a => !/^(?:-[najsyT]+|--(?:handle|numeric|json|stateless|terse))$/.test(a)
    );
    return rest[0] === 'list' || /^(?:-v|-V|--version)$/.test(rest[0] ?? '');
  },
  ufw: args =>
    /^(?:status|version|--version|show)$/.test(args[0] ?? '') ||
    (args[0] === 'app' && /^(?:list|info)$/.test(args[1] ?? '')),
  'firewall-cmd': args =>
    args.length > 0 &&
    args.every(a =>
      /^--(?:list|get|query|info)[\w-]*(?:=\S*)?$|^--(?:state|version|permanent|zone=\S+)$/.test(a)
    ),
};
function readsRules(args) {
  if (args.length === 1 && /^(?:-V|--version)$/.test(args[0])) return true;
  let lists = false;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '-t' || a === '--table') i++;
    else if (/^-[SLnvxw]+$/.test(a)) lists ||= /[SL]/.test(a);
    else if (a === '--list' || a === '--list-rules') lists = true;
    else if (!/^(?:--line-numbers|--numeric|--verbose|--exact|\d+|[A-Z][A-Z0-9_-]*)$/.test(a))
      return false;
  }
  return lists;
}
const maskReads = text =>
  text
    .replace(
      /\b(iptables|ip6tables|nft|ufw|firewall-cmd)\b([^\n;&|()<>'"`]*)/g,
      (all, tool, rest) => {
        const args = rest
          .replace(/(?<=\s)\d$/, '')
          .trim()
          .split(/\s+/)
          .filter(Boolean);
        // `nft list ruleset \; flush ruleset`: nft joins its arguments, so a backslash is unsure.
        const plain = !args.some(a => a.includes('\\'));
        return plain && FIREWALL_READS[tool](args) ? `_${rest}` : all;
      }
    )
    .replace(/\bpasswd(?=[^\S\n]+(?:-S|--status)\b(?![^\n;&|]{0,80}[^\S\n]-[a-zA-RT-Z]))/g, '_');

/** apt that installs or upgrades (not a simulation), dpkg -i, pip, npm and friends. */
const APT_OPTIONS =
  /(?:(?:(?:-[otc]|--option|--config-file|--target-release|--default-release)\s+(?!-)\S+\s+)|-\S+\s+)*/y;
const installsPackages = text =>
  scan(text, /\b(?:apt|apt-get|aptitude)\s+/g, APT_OPTIONS, (t, from, to) => {
    if (t.slice(from, to).split(/\s+/).some(isSimulate)) return false;
    const verb =
      /(?:install|reinstall|upgrade|dist-upgrade|full-upgrade|build-dep)\b((?:[ \t]+-\S+)*)/y;
    verb.lastIndex = to;
    const m = verb.exec(t);
    return Boolean(m) && !m[1].split(/\s+/).some(isSimulate);
  }) ||
  scan(text, /\bdpkg\s+/g, /(?:-\S+\s+)*/y, (t, from, to) =>
    /(?:^|\s)(?:-i|--install|--unpack|--configure)(?=\s|$)/.test(t.slice(from, to + 12))
  ) ||
  scan(text, /\b(?:pip3?|snap|dietpi-software)[ \t]+/g, /(?:-\S+[ \t]+)*/y, tailAt(/install\b/y)) ||
  scan(
    text,
    /\b(?:npm|pnpm|yarn)[ \t]+/g,
    /(?:-\S+[ \t]+)*/y,
    tailAt(/(?:install|i|ci|add)(?=\s|$|[;&|)'"])/y)
  );
/** `-s`, `-qs` and friends: apt only prints what it would do. */
const isSimulate = w =>
  w === '--simulate' ||
  w === '--dry-run' ||
  w === '--no-act' ||
  (/^-[a-zA-Z]+$/.test(w) && w.includes('s'));

/** `docker compose ... up` and the lib.sh wrapper for it: it creates and replaces containers. */
const composeUp = text =>
  followedInCommand(
    text,
    [{ re: /\b(?:stack_compose|docker-compose)\b|(?<![\w./-])compose(?![\w.-])/g }],
    /(?<=\s)up(?=\s|$|[;&|)'"`])/g
  );

/**
 * Writing a file under /opt (deleting and permissions in our own folders stay with their rules).
 * One pass over the commands of a line, each regex linear in the command it reads.
 */
const OPT_PATH = /^(?:[\w.-]+@)?(?:[\w.-]+:)?\/opt(?:\/|$)/;
const OPT_ARG = String.raw`[ \t=]*["']?\/opt(?=\/|["'\s)]|$)`;
const optArg = options => new RegExp(String.raw`(?:^|[ \t])(?:${options})${OPT_ARG}`);
/** Tool, then the option that names where it writes. */
const OPT_OUTPUTS = [
  [/\bcurl\b/, optArg('-o|--output')],
  [/\bwget\b/, optArg('-O|-P|--output-document|--directory-prefix')],
  [/\bunzip\b/, optArg('-d')],
  [/\bdd\b/, new RegExp(String.raw`\bof=["']?\/opt\/`)],
  [/\btar\b/, optArg('-C|--directory'), /(?:^|[ \t])(?:-[a-zA-Z]*x|x[a-zA-Z]*f\b|--extract)/],
];
const OPT_COPIERS = /\b(?:cp|ln|install|scp|rsync)\b/;
const OPT_CHANGERS =
  /\b(?:tee|mv|truncate|touch|mkdir)\b|\bgit[ \t]+-C[ \t]+["']?\/opt\S*[ \t]+(?:pull|checkout|reset|clone|merge|apply)\b/;
const IN_PLACE = /(?:^|\s)(?:-[a-zA-Z]*i[a-zA-Z.]*|--in-place(?:=\S*)?)(?=\s|$)/;
/** A `sed` script (`s|a|b|`), whose delimiter is not a shell separator. */
const SED_SCRIPT = /\bs([|#,/])(?:(?!\1)[^\n]){0,200}\1(?:(?!\1)[^\n]){0,200}\1[a-z0-9]*;?/g;
/** The arguments of a command that are not options or redirects, the command first. */
const plainArgs = part =>
  part
    .replace(/\d{0,3}>[ \t]*\S+/g, ' ')
    .split(/\s+/)
    .map(a => unquote(a).replace(/[)'"]+$/, ''))
    .filter(a => a && !a.startsWith('-'));

/** A write relative to the folder, after a `cd /opt/...`. */
function writesAfterCd(parts) {
  return parts.some(
    part =>
      /\bgit[ \t]+(?:pull|checkout|reset|clone|merge|apply)\b|\btee\b/.test(part) ||
      (/\btar\b/.test(part) && /(?:^|[ \t])(?:-[a-zA-Z]*x|x[a-zA-Z]*f\b|--extract)/.test(part)) ||
      (/\bsed\b/.test(part) && IN_PLACE.test(part)) ||
      />>?[ \t]*["']?(?![\/&$\d'"])[\w.~-]/.test(part) ||
      (/\b(?:cp|mv|ln|install)\b/.test(part) &&
        !plainArgs(part.slice(/\b(?:cp|mv|ln|install)\b/.exec(part).index))
          .at(-1)
          .startsWith('/'))
  );
}

function writesUnderOpt(source) {
  if (!source.includes('/opt')) return false;
  // `2>&1` would split a command, and so would the delimiter of a sed script.
  const text = source.replace(/\d{0,3}>&\d{0,3}-?/g, ' ').replace(SED_SCRIPT, 'S ');
  if (/>>?\|?[ \t]*["']?\/opt(?=\/|["'\s;&|)]|$)/m.test(text)) return true;
  const parts = text.split(/[\n;&|]/);
  const cd = parts.findIndex(p => /\bcd[ \t]+["']?\/opt\b/.test(p));
  if (cd >= 0 && writesAfterCd(parts.slice(cd + 1))) return true;
  for (const part of parts) {
    if (!part.includes('/opt')) continue;
    for (const [tool, target, needs] of OPT_OUTPUTS) {
      if (tool.test(part) && target.test(part) && (!needs || needs.test(part))) return true;
    }
    const changer = OPT_CHANGERS.exec(part);
    if (changer && /[\s"']\/opt(?=\/|["'\s)]|$)/.test(part.slice(changer.index))) return true;
    if (/\bsed\b/.test(part) && IN_PLACE.test(part) && /[\s"']\/opt(?=\/|["'\s)]|$)/.test(part))
      return true;
    const copier = OPT_COPIERS.exec(part);
    if (!copier) continue;
    // Any argument after the command and the first source may be a destination, or -t's folder.
    const args = plainArgs(part.slice(copier.index));
    if (args.slice(2).some(a => OPT_PATH.test(a))) return true;
    const t = /(?:^|\s)(?:-t|--target-directory)[ \t=]*(\S+)/.exec(part.slice(copier.index));
    if (t && OPT_PATH.test(unquote(t[1]))) return true;
  }
  return false;
}

/** Asked for commands written out, not for the reviewed stage scripts piped from the repo. */
const DIRECT_ASK = [
  [installsPackages, 'installing or upgrading packages'],
  [composeUp, 'creating or replacing containers (docker compose up)'],
  [writesUnderOpt, 'writing files under /opt'],
];

/** Rules that deny: the machine may not boot or log in again. */
const DENY = [
  [/--no-preserve-root/, 'rm --no-preserve-root'],
  [rmWhole, 'recursive delete of / , a system folder or the home folder'],
  [word('mkfs(?:\\.\\w+)?|wipefs|shred'), 'formatting or wiping a disk'],
  [ddToDevice, 'dd writing to a device'],
  [/>\s*\/dev\/(?:sd|mmcblk|nvme|hd|vd|mtd)/, 'writing straight to a disk device'],
  [recursiveModeOnSystem, 'recursive permission change on / or a system folder'],
  [
    text => scan(text, /\b(?:userdel|deluser)\s+/g, /(?:-\S+\s+)*/y, tailAt(/root\b/y)),
    'removing the root user',
  ],
  [/\bpasswd\s+-[dl]\s+root\b/, 'locking or blanking the root password'],
  [/:\(\)\s*\{\s*:\|:&\s*\};:/, 'fork bomb'],
];

/** dpkg with -r, -P, --remove or --purge among its options. */
const dpkgRemove = text =>
  scan(text, /\bdpkg\s+/g, /(?:-\S+\s+)*/y, (t, from, to) => {
    const remove = /(?:-r|-P|--remove|--purge)\b/y;
    for (let p = from; p <= to; p++) {
      if (p > from && !/\s/.test(t[p - 1])) continue;
      remove.lastIndex = p;
      if (remove.test(t)) return true;
    }
    return false;
  });

/** apt with `-o X=y`, `-c file` or `-t release` (an option and its argument) before remove. */
const aptRemoveAfterArgs = text =>
  scan(
    text,
    /\b(?:apt|apt-get|aptitude)\s+/g,
    /(?:(?:-[otc]|--option|--config-file|--target-release|--default-release)\s+(?!-)\S+\s+|-\S+\s+)*/y,
    tailAt(/(?:remove|purge|autoremove)\b/y)
  );

const REMOTE_ACCESS_UNITS =
  'ssh|sshd|dropbear|networking|systemd-networkd|NetworkManager|tailscaled';

/** systemctl stop, disable, mask, restart or kill of an SSH or network service on the same line. */
function stopsRemoteAccess(text) {
  const start = /\bsystemctl[ \t]+/g;
  const options = /(?:-\S+[ \t]+)*/y;
  const verb = /(?:stop|disable|mask|restart|kill)[ \t]+/y;
  const next = /\S+[ \t]+/y;
  const unit = new RegExp(
    String.raw`["']?(?:${REMOTE_ACCESS_UNITS})(?:\.service|\.socket)?\b`,
    'y'
  );
  while (start.exec(text)) {
    options.lastIndex = start.lastIndex;
    options.exec(text);
    let p = options.lastIndex;
    verb.lastIndex = p;
    if (verb.test(text)) {
      for (p = verb.lastIndex; ; p = next.lastIndex) {
        unit.lastIndex = p;
        if (unit.test(text)) return true;
        next.lastIndex = p;
        if (!next.test(text)) break;
      }
    }
    start.lastIndex = Math.max(start.lastIndex, p);
  }
  return false;
}

/** The same through `service`, `/etc/init.d` or by killing the daemon. */
const SERVICE_STOP = new RegExp(
  String.raw`\bservice[ \t]+["']?(?:${REMOTE_ACCESS_UNITS})["']?[ \t]+["']?(?:stop|restart|force-stop|force-reload)\b|/etc/init\.d/(?:ssh|dropbear|networking)[ \t]+["']?(?:stop|restart|force-stop|force-reload)\b`
);
const killsRemoteAccess = text =>
  scan(
    text,
    /\b(?:pkill|killall)\s+/g,
    /(?:-\S+\s+)*/y,
    tailAt(/["']?(?:sshd?|dropbear|tailscaled|NetworkManager|systemd-networkd)\b/y)
  );

/** Network changes: `ip link set eth0 down`, `ifconfig eth0 down`, `nmcli con down x`. */
const NETWORK_CHANGE_VERB =
  /(?<=\s)(?:set|add|del|delete|flush|change|replace|down|up|append|prepend)(?=\s|$|[;&|)'"`])/g;
const networkChanges = text =>
  followedInCommand(
    text,
    [{ re: new RegExp(`${AT}(?:ip|ifconfig)(?=[^\\S\\n])`, 'gm') }],
    NETWORK_CHANGE_VERB
  ) ||
  followedInCommand(
    text,
    [{ re: /\bnmcli\b/g }],
    /(?<=\s)(?:down|off|delete|del|modify|disconnect)(?=\s|$|[;&|)'"`])/g
  ) ||
  scan(text, /\btailscale\s+/g, /(?:-\S+\s+)*/y, tailAt(/(?:down|logout)\b/y));

/** Recursive chmod, chown or chgrp of an absolute path outside our own folders. */
const MODE_CHANGE = /\b(?:chmod|chown|chgrp)\s+([^\n;&|)]*)/g;
function modeChanges(text) {
  const ask = [];
  const deny = [];
  for (const m of text.matchAll(MODE_CHANGE)) {
    const words = m[1].trim().split(/\s+/);
    const end = words.indexOf('--');
    const options = end < 0 ? words : words.slice(0, end);
    // Anchored with one run of letters: `[a-zA-Z]*R[a-zA-Z]*$` re-read -RRR..._ from every R.
    if (!options.some(w => /^-(?:[a-zA-Z]*R|-recursive$)/.test(w))) continue;
    for (const raw of words) {
      const target = unquote(raw);
      if (!target.startsWith('/') || target.includes('$')) continue;
      const need = absoluteNeed(target.replace(/\/\*$/, '') || '/');
      if (need === 'deny') deny.push('recursive permission change on / or a system folder');
      else if (need) ask.push(`recursive permission change outside our own folders (${target})`);
    }
  }
  return { ask, deny };
}

/** The SSH keys path kept in a variable (keys=/root/.ssh/authorized_keys; mv "$tmp" "$keys"). */
function keysPathInVariable(text) {
  const start = /(?:^|[\s;&|(])\w+=["']?/gm;
  const value = /[^\s"';&|]*/y;
  while (start.exec(text)) {
    const from = start.lastIndex;
    value.lastIndex = from;
    value.exec(text);
    if (text.slice(from, value.lastIndex).includes('authorized_keys')) return true;
    start.lastIndex = value.lastIndex;
  }
  return false;
}

/** Commands that write, copy, move or delete, before a path later in the same command. */
const WRITERS = [
  { re: />/g },
  { re: /\btee\b/g },
  { re: /\btee\b\s+-a/g },
  { re: /\bsed\s+-i/g, run: true },
  { re: /\bcp\b/g },
  { re: /\bmv\b/g },
  { re: /\brm\b/g },
  { re: /\bln\b/g },
  { re: /\btruncate\b/g },
  { re: /\binstall\b/g },
  { re: /\b(?:chmod|chown|chgrp|chattr)\b/g },
];
const KEY_WRITERS = [
  { re: />/g },
  { re: /\btee\b/g },
  { re: /\bsed\s+-i/g, run: true },
  { re: /\brm\b/g },
  { re: /\bcp\b/g },
  { re: /\bmv\b/g },
  { re: /\binstall\b/g },
  { re: /\b(?:chmod|chown|chattr)\b/g },
];
// A folder name matches with or without a slash after it (/etc/ssh, /etc/ssh/sshd_config).
const CRITICAL_ETC =
  /\/etc\/(?:passwd|shadow|group|gshadow|sudoers|fstab|hosts|hostname|ssh(?:\/|(?![\w.-]))|network(?:\/|(?![\w.-]))|systemd\/network(?:\/|(?![\w.-]))|crypttab|default\/grub)/g;
// The boot files (dietpiEnv.txt, config.txt, cmdline.txt, the kernel and the firmware).
const BOOT_FILES = /\/boot(?:\/|(?![\w.-]))/g;

/**
 * Docker commands that stop, restart or delete containers and images on the host (the Pi runs the stack in containers):
 * `docker rm`, `docker kill`, `docker stop`, `docker restart`, `docker system prune` (and the other prune/rm/stop/restart
 * verbs), `docker compose ... down|rm|kill|stop|restart` and `compose up --force-recreate`. Read-only ones (ps, logs,
 * inspect, compose ps/config) stay free.
 */
const dockerDestroys = text =>
  scan(
    text,
    /\bdocker[ \t]+/g,
    /(?:(?:-H|--host|--context|-c|--config|-l|--log-level|--tlscacert|--tlscert|--tlskey)[ \t]+(?!-)\S+[ \t]+|-\S+[ \t]+)*/y,
    tailAt(
      /(?:(?:rm|rmi|kill|stop|restart)\b|(?:system|container|image|volume|network)[ \t]+(?:prune|rm|rmi|kill|stop|restart)\b)/y
    )
  ) ||
  followedInCommand(
    text,
    // docker's global options may sit between `docker` and `compose` (docker --context x compose down).
    [
      {
        re: /\bdocker(?:-compose\b|(?:[ \t]+(?:(?:-H|--host|--context|-c|--config|-l|--log-level|--tlscacert|--tlscert|--tlskey)[ \t]+(?!-)\S+|-\S+))*[ \t]+compose\b)/g,
      },
    ],
    /(?:\b(?:down|rm|kill|stop|restart)\b|--force-recreate\b)/g
  );

/**
 * Rules that ask: allowed only with the user's explicit OK, every time.
 * Decision (L113, 2026-11-07): `docker restart`, `compose restart` and `compose up --force-recreate` ask like `docker stop`.
 * A raw ssh command never goes through the stage 24 quiet-table check, so the guard is the only place that asks.
 * `ps` stays free; `compose up` asks too (DIRECT_ASK, unless a reviewed stage script does it). `TEST_ALLOW_CUTOVER=1` (container tests only) lets `MODE=up` start the live project unguarded.
 */
const ASK = [
  [
    dockerDestroys,
    'stopping, restarting or removing containers (docker rm, kill, stop, restart, prune, compose down, compose up --force-recreate)',
  ],
  [/\bTEST_ALLOW_CUTOVER=[^\s=]/, 'forcing the stage 24 cutover test switch on a real host'],
  [
    // /etc/passwd is a file, not the passwd command (writing it asks as a critical file).
    (
      run => text =>
        run(text.replaceAll('/etc/passwd', '/etc/_'))
    )(
      word(
        'useradd|adduser|userdel|deluser|usermod|groupadd|addgroup|groupdel|delgroup|groupmod|chpasswd|passwd'
      )
    ),
    'users or groups',
  ],
  [
    word('fdisk|sfdisk|cfdisk|gdisk|sgdisk|parted|mkswap|resize2fs|e2fsck|fsck|tune2fs|losetup'),
    'disks or partitions',
  ],
  [
    text =>
      scan(
        text,
        /\b(?:apt|apt-get|aptitude)\s+/g,
        /(?:-\S+\s+)*/y,
        tailAt(/(?:remove|purge|autoremove)\b/y)
      ),
    'removing packages',
  ],
  [aptRemoveAfterArgs, 'removing packages'],
  [dpkgRemove, 'removing packages'],
  [word('reboot|shutdown|poweroff|halt'), 'reboot or shutdown'],
  [
    text =>
      scan(
        text,
        /\bsystemctl\s+/g,
        /(?:-\S+\s+)*/y,
        tailAt(/(?:reboot|poweroff|halt|kexec|rescue|emergency)\b/y)
      ),
    'reboot or shutdown',
  ],
  [word('ufw|iptables|ip6tables|nft|firewall-cmd'), 'firewall'],
  [stopsRemoteAccess, 'SSH or network service'],
  [SERVICE_STOP, 'SSH or network service'],
  [killsRemoteAccess, 'SSH or network service'],
  [word('ifdown|ifup'), 'network settings'],
  [networkChanges, 'network settings'],
  [text => followedInCommand(text, WRITERS, CRITICAL_ETC), 'critical file in /etc'],
  [text => followedInCommand(text, WRITERS, BOOT_FILES), 'boot files in /boot'],
  [text => followedInCommand(text, KEY_WRITERS, /authorized_keys/g), 'SSH login keys'],
  [keysPathInVariable, 'SSH login keys (path in a variable)'],
  [/\bdietpi-backup\s+-1\b/, 'restoring a system snapshot'],
  [
    text =>
      followedInCommand(
        text,
        [
          { re: /\b(?:rm|mv|rsync|truncate|cp|tee)\b/g },
          // The tool itself, not the word inside the snapshot folder's path.
          { re: /(?<!\/mnt\/)(?<![\w.])dietpi-backup(?=[ \t])/g },
        ],
        /\/mnt\/dietpi-backup/g
      ) || />>?\|?[ \t]*["']?\/mnt\/dietpi-backup/.test(text),
    'deleting system snapshots',
  ],
  [
    text => followedInCommand(text, [{ re: /\bxargs\b/g }], /\b(?:rm|unlink|shred)\b/g),
    'deleting paths read from input (xargs rm)',
  ],
];

const WHOLE_SYSTEM = new RegExp(String.raw`^/(?:(?:${SYSTEM_DIRS})/?)?\*?$`);
const DELETE_WHOLE = 'recursive delete of / , a system folder or the home folder';
const isOwn = p => OWN_PREFIXES.some(o => p === o.replace(/\/$/, '') || p.startsWith(o));

/** A word without the quotes around it (a loop: `["']+$` re-reads a run of quotes per start). */
function unquote(word) {
  let a = 0;
  let b = word.length;
  while (a < b && (word[a] === '"' || word[a] === "'")) a++;
  while (b > a && (word[b - 1] === '"' || word[b - 1] === "'")) b--;
  return word.slice(a, b);
}

/** 'deny' or 'ask' for a recursive delete of an absolute path, or null below our own folders. */
function absoluteNeed(raw) {
  const p = path.posix.normalize(raw);
  // A wildcard in the first folder (/e*c, /{etc,usr}) may hit a system folder.
  if (WHOLE_SYSTEM.test(raw) || WHOLE_SYSTEM.test(p) || /^\/[^/]*[*?[{]/.test(p)) return 'deny';
  return isOwn(raw) && isOwn(p) ? null : 'ask';
}

/** The same for a path in the home folder (~, ~/x). */
const homeNeed = raw => (/^~\/?\*?$/.test(path.posix.normalize(raw)) ? 'deny' : 'ask');

/** A relative path that means the whole current folder or above it (., .., ../x, *, .*). */
function wholeFolder(raw) {
  const p = path.posix.normalize(raw).replace(/\/+$/, '');
  const first = p.split('/')[0];
  return (
    p === '.' ||
    p === '..' ||
    p.startsWith('../') ||
    (/^[*?.]+$/.test(first) && first.includes('*'))
  );
}

/**
 * What a recursive delete of a path without `$` needs, as [decision, reason] or null. `cwd` is the
 * folder an earlier `cd` in the same script moved to ('~' or '~/x' in the home folder, null when
 * not known: then only "everything here" paths ask, as the folder may be / or the home folder).
 */
function deleteNeed(target, cwd) {
  if (target.startsWith('/')) {
    const need = absoluteNeed(target);
    return (
      need && [
        need,
        need === 'deny' ? DELETE_WHOLE : `recursive delete outside our own folders (${target})`,
      ]
    );
  }
  if (target === '~' || target.startsWith('~/')) {
    const need = homeNeed(target);
    return [
      need,
      need === 'deny' ? DELETE_WHOLE : `recursive delete in the home folder (${target})`,
    ];
  }
  if (cwd === null) {
    return wholeFolder(target)
      ? ['ask', `recursive delete of the current folder or above it (${target})`]
      : null;
  }
  const full = path.posix.normalize(`${cwd}/${target}`);
  const need = full.startsWith('~')
    ? homeNeed(full)
    : full.startsWith('/')
      ? absoluteNeed(full)
      : 'ask';
  return (
    need && [
      need,
      need === 'deny'
        ? DELETE_WHOLE
        : `recursive delete outside our own folders (${target} in ${cwd})`,
    ]
  );
}

/** The folder `cd <arg>` moves to, from the folder before it (see deleteNeed). */
function cdTarget(arg, cwd) {
  if (arg === undefined) return '~';
  const t = arg.replace(/["']/g, '');
  if (t === '' || t === '-' || /[$`*?[{\\]/.test(t) || /^~[^/]/.test(t)) return null;
  const absolute = t.startsWith('/') || t.startsWith('~');
  if (!absolute && cwd === null) return null;
  const full = path.posix.normalize(absolute ? t : `${cwd}/${t}`);
  return full.startsWith('/') || full === '~' || full.startsWith('~/') ? full : null;
}

const CD =
  /(?:^|[;&|({\n'"]|\$\(|\b(?:then|do|else)(?=\s))[^\S\n]*(?:builtin[^\S\n]+)?(cd|pushd|popd)(?=[\s;&|)'"]|$)/gm;
const CD_OPTIONS = /(?:[^\S\n]+-[LPe@]+(?=\s|$))*/y;
const CD_ARG = /[^\S\n]+((?:"[^"\n]*"|'[^'\n]*'|[^\s;&|)'"])+)/y;
const RM = /\brm\s+((?:-[a-zA-Z-]+\s+)*)([^\n;&|)]*)/g;
const FIND = /\bfind(?=\s)/g;
const FIND_OPTIONS = /(?:[^\S\n]+(?:-[HLP]+|-O\d*|-D[^\S\n]+\S+)(?=\s|$))*/y;
const FIND_PATH = /[^\S\n]+(?![-!(),])((?:"[^"\n]*"|'[^'\n]*'|\\.|[^\s;&|()'"\\])+)/y;

/**
 * Recursive deletes outside our own folders (or of an unguarded variable), `find` deleting what it
 * finds, and deletes of relative paths after a `cd` (cd / && rm -rf *). `starts` are the offsets
 * where a new script begins in `text`: the folder is not known again there.
 */
function deletes(text, starts) {
  const events = [];
  for (const m of text.matchAll(CD)) {
    const at = m.index + m[0].length;
    let arg;
    if (m[1] !== 'popd') {
      CD_OPTIONS.lastIndex = at;
      CD_OPTIONS.exec(text);
      CD_ARG.lastIndex = CD_OPTIONS.lastIndex;
      const a = CD_ARG.exec(text);
      if (a) arg = a[1];
    }
    // At the word itself: the match may begin with the newline that ends the script before.
    events.push({ at: at - m[1].length, cd: arg, reset: m[1] === 'popd' });
  }
  // The remote side of ssh starts in its own folder: a local `cd` before it does not count.
  for (const m of text.matchAll(/(?:^|[\s;&|(])(?:ssh|plink)(?:\.exe)?(?=\s|$)/g)) {
    events.push({ at: m.index, cd: null, reset: true });
  }
  for (const m of text.matchAll(RM)) {
    const words = (m[2] ?? '').trim().split(/\s+/);
    // GNU rm reads options after the paths too (rm /srv/data -rf), up to a `--`.
    const before = (m[1] ?? '').trim().split(/\s+/);
    const end = words.indexOf('--');
    const flags = before.includes('--')
      ? before
      : [...before, ...(end < 0 ? words : words.slice(0, end))];
    // Per word and anchored (a superset of the old /\s-[a-zA-Z]*[rR][a-zA-Z]*\b/, which re-read
    // -rrr..._ from every r).
    if (!flags.some(w => /^-(?:[a-zA-Z]*[rR]|-recursive\b)/.test(w))) continue;
    events.push({ at: m.index, rm: words });
  }
  findDeletes(text, events);
  events.sort((a, b) => a.at - b.at);

  const ask = [];
  const deny = [];
  let cwd = null;
  let next = 0;
  for (const e of events) {
    while (next < starts.length && starts[next] <= e.at) {
      cwd = null;
      next++;
    }
    if ('cd' in e) {
      cwd = e.reset ? null : cdTarget(e.cd, cwd);
      continue;
    }
    for (const raw of e.rm ?? e.find) {
      const target = unquote(raw);
      if (!target || (e.rm && target.startsWith('-'))) continue;
      if (target.includes('$')) {
        // ${VAR:?} fails when VAR is empty; $tmp is our own mktemp folder.
        if (/\$\{\w+:\?\}/.test(target) || /^\$\{?tmp\}?(?:["']?\/|$)/.test(target)) continue;
        if (e.rm) {
          ask.push(`recursive delete of a variable path without a guard (${target})`);
        } else {
          // find "$stage/dist" -delete: an empty variable leaves /dist, which is harmless; a bare
          // variable or one before a system folder leaves / or that folder.
          const bare = withoutVariables(target) || '/';
          const first = bare.split('/').filter(Boolean)[0];
          if (!first || new RegExp(`^(?:${SYSTEM_DIRS})$`).test(first)) {
            ask.push(`find deleting below a variable path without a guard (${target})`);
          }
        }
        continue;
      }
      const need = deleteNeed(target, cwd);
      if (need)
        (need[0] === 'deny' ? deny : ask).push(e.find ? `find -delete: ${need[1]}` : need[1]);
    }
  }
  return { ask, deny };
}

/**
 * A path with its variables (${x}, $x, $1) left out, what an empty value leaves. A loop: the
 * regex /\$\{[^}]*\}|.../g read to the end of the path from every `${` without a `}`.
 */
function withoutVariables(s) {
  const name = /\w+/y;
  let out = '';
  let close = -1; // the next `}` at or after i + 2, or -2 when there is none left
  for (let i = 0; i < s.length; ) {
    if (s[i] !== '$') {
      out += s[i++];
      continue;
    }
    if (s[i + 1] === '{' && close !== -2) {
      if (close < i + 2) {
        const at = s.indexOf('}', i + 2);
        close = at === -1 ? -2 : at;
      }
      if (close >= 0) {
        i = close + 1;
        continue;
      }
    }
    name.lastIndex = i + 1;
    if (name.test(s)) i = name.lastIndex;
    else if (i + 1 < s.length && s[i + 1] !== '\n') i += 2;
    else out += s[i++];
  }
  return out;
}

/** `find <paths> ... -delete` (or -exec rm) events, pushed to `events` with their start paths. */
function findDeletes(text, events) {
  const seps = positions(text, /[\n&|]|(?<!\\);/g);
  const dels = positions(text, /(?<=^|[\s'"])-delete(?=\s|$|[;&|)'"])/g);
  const execs = positions(text, /(?<=^|[\s'"])-(?:exec|execdir|ok|okdir)(?=[\s'"])/g);
  const removers = positions(text, /\b(?:rm|unlink|shred)\b/g);
  FIND.lastIndex = 0;
  for (let m; (m = FIND.exec(text)); ) {
    FIND_OPTIONS.lastIndex = FIND.lastIndex;
    FIND_OPTIONS.exec(text);
    let end = FIND_OPTIONS.lastIndex;
    const paths = [];
    for (;;) {
      FIND_PATH.lastIndex = end;
      const p = FIND_PATH.exec(text);
      if (!p) break;
      paths.push(p[1]);
      end = FIND_PATH.lastIndex;
    }
    // A `find` among the paths is a path, not a command: go on after them.
    FIND.lastIndex = end;
    const stop = firstAtOrAfter(seps, end);
    const exec = firstAtOrAfter(execs, end);
    if (
      firstAtOrAfter(dels, end) < stop ||
      (exec < stop && firstAtOrAfter(removers, exec) < stop)
    ) {
      events.push({ at: m.index, find: paths.length ? paths : ['.'] });
    }
  }
}

/**
 * The words of each `cat a b |` (quoted words may hold ; & or |, so `cat "a;b.txt" |` is still
 * read). From one point the scan is fixed: plain characters, quoted strings, and a stop at the
 * first | ; & < > or unclosed quote. Tables of the next special character and the next quote of
 * each kind give every `cat` its stop in one step, where the old single regex re-read the rest
 * of the command from every `cat` without a pipe after it.
 */
function catPipeWords(command) {
  const n = command.length;
  const nextSpecial = new Int32Array(n + 1).fill(n);
  const nextDq = new Int32Array(n + 2).fill(-1);
  const nextSq = new Int32Array(n + 2).fill(-1);
  for (let i = n - 1; i >= 0; i--) {
    const c = command[i];
    nextSpecial[i] = '|;&<>"\''.includes(c) ? i : nextSpecial[i + 1];
    nextDq[i] = c === '"' ? i : nextDq[i + 1];
    nextSq[i] = c === "'" ? i : nextSq[i + 1];
  }
  // stopAt[i] for a special character at i: where the scan that reaches i stops.
  const stopAt = new Int32Array(n + 1).fill(n);
  for (let i = n - 1; i >= 0; i--) {
    const c = command[i];
    if (c !== '"' && c !== "'") {
      stopAt[i] = i;
      continue;
    }
    const close = (c === '"' ? nextDq : nextSq)[i + 1];
    stopAt[i] = close < 0 ? i : stopAt[nextSpecial[close + 1]];
  }
  const out = [];
  const start = /\bcat\s/g;
  for (let m; (m = start.exec(command)); ) {
    const from = m.index + m[0].length;
    const stop = stopAt[nextSpecial[from]];
    if (command[stop] !== '|') {
      start.lastIndex = m.index + 1;
      continue;
    }
    for (const t of command.slice(from, stop).matchAll(/"[^"]+"|'[^']+'|[^\s]+/g)) out.push(t[0]);
    start.lastIndex = stop + 1;
  }
  return out;
}

/** Names ending in .sh, quoted or not (what /("…\.sh"|'…\.sh'|[^\s'"|;&<>]+\.sh)\b/g found). */
function shNames(command) {
  const out = [];
  const plain = c => c !== undefined && !/[\s'"|;&<>]/.test(c);
  const wordChar = c => c !== undefined && /\w/.test(c);
  let i = 0;
  while (i < command.length) {
    const c = command[i];
    if (c === '"' || c === "'") {
      const close = command.indexOf(c, i + 1);
      const inside = close < 0 ? '' : command.slice(i + 1, close);
      if (inside.length >= 4 && inside.endsWith('.sh') && wordChar(command[close + 1])) {
        out.push(command.slice(i, close + 1));
        i = close + 1;
      } else {
        i++;
      }
      continue;
    }
    if (!plain(c)) {
      i++;
      continue;
    }
    // A plain run: the name runs from its start to the last `.sh` with a word end after it.
    let end = i;
    let last = -1;
    while (plain(command[end])) {
      if (end >= i + 1 && command.startsWith('.sh', end) && !wordChar(command[end + 3])) last = end;
      end++;
    }
    if (last >= 0 && last + 3 <= end) out.push(command.slice(i, last + 3));
    i = end;
  }
  return out;
}

/** Whether a file is one of the reviewed stage or drill scripts of this project (a worktree counts). */
function isStageFile(file, cwd) {
  const root = path.resolve(cwd.split(/[\\/]\.claude[\\/]worktrees[\\/]/)[0]);
  const full = path.resolve(file);
  return (
    full.startsWith(root + path.sep) &&
    /[\\/]scripts[\\/]pi[\\/](?:remote|drill)[\\/][^\\/]+$/.test(full)
  );
}

/**
 * Local script files the command feeds to the remote side, looked up from the call's folder and the
 * folders it moves to with `cd`.
 */
function fedFiles(command, cwd, outsideStages = false, dirs = [cwd]) {
  const names = new Set();
  for (const m of command.matchAll(/<\s*("[^"]+"|'[^']+'|\S+)/g)) names.add(m[1]);
  for (const t of catPipeWords(command)) names.add(t);
  for (const t of shNames(command)) names.add(t);
  const texts = [];
  const seen = new Set();
  for (const name of names) {
    const clean = nativePath(name.replace(/^["']|["']$/g, ''));
    for (const dir of path.isAbsolute(clean) ? [''] : dirs) {
      const full = dir ? path.join(dir, clean) : clean;
      // outsideStages: only files that are not the reviewed stage scripts.
      if (seen.has(full) || (outsideStages && isStageFile(full, cwd))) continue;
      seen.add(full);
      try {
        if (existsSync(full) && statSync(full).isFile() && statSync(full).size < 2_000_000) {
          texts.push(readFileSync(full, 'utf8'));
        }
      } catch {
        // unreadable: the command text is still checked
      }
    }
  }
  return texts;
}

/** ssh options that take an argument (the next word is not the host). */
const SSH_ARG_OPTS = new Set(
  '-B -b -c -D -E -e -F -I -i -J -L -l -m -O -o -p -Q -R -S -W -w'.split(' ')
);

/** hostAt[i]: the first word from i on that is not an option (or one of its arguments). */
function hostTable(words) {
  const hostAt = new Int32Array(words.length + 2).fill(words.length);
  for (let i = words.length - 1; i >= 0; i--) {
    const step = SSH_ARG_OPTS.has(words[i]) || words[i] === '-P' ? 2 : 1;
    hostAt[i] = words[i].startsWith('-') ? hostAt[Math.min(i + step, words.length)] : i;
  }
  return hostAt;
}

/**
 * The remote command of `ssh [options] host command...` written without quotes, put on a line of
 * its own so the command-position rules see it (`ssh foundry-pi reboot`). Each ssh on a line gets
 * the words up to the next tool (`ssh localhost "ssh foundry-pi reboot"`, `bash -c 'ssh ...'`);
 * no word is copied twice.
 */
function unquotedRemoteCommands(command) {
  const out = [];
  for (const line of command.split('\n')) {
    const words = line.trim().split(/\s+/);
    const tools = words.map(w => TOOL_WORD.exec(w)?.[1]);
    if (!tools.some(t => t === 'ssh' || t === 'plink')) continue;
    const hostAt = hostTable(words);
    const nextTool = new Int32Array(words.length + 1).fill(words.length);
    for (let i = words.length - 1; i >= 0; i--) nextTool[i] = tools[i] ? i : nextTool[i + 1];
    let covered = 0;
    for (let at = 0; at < words.length; at++) {
      if (tools[at] !== 'ssh' && tools[at] !== 'plink') continue;
      const from = Math.max(hostAt[at + 1] + 1, covered);
      const to = Math.max(from, nextTool[Math.min(from, words.length)]);
      covered = to;
      const rest = words.slice(from, to).join(' ');
      if (rest) out.push(rest.replace(/^['"]/, ''));
    }
  }
  return out;
}

const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);

/**
 * The hosts a command reaches with ssh, scp, sftp, rsync or plink, or null when one cannot be told
 * (a jump host, a proxy or a HostName override counts as "cannot tell": it may lead to another
 * machine). Used only to let commands through whose every target is this machine, which in
 * practice means a test container (the user's pick, 2026-10-05); the Pi is never reached as
 * localhost.
 */
function remoteHosts(command) {
  if (/(?:^|\s)-J\S*|\bProxy(?:Jump|Command)\b|\bHostName\b/i.test(command)) return null;
  const hosts = [];
  let found = 0;
  for (const line of command.split('\n')) {
    const words = line.trim().split(/\s+/);
    const tools = words.map(w => TOOL_WORD.exec(w)?.[1]);
    found += tools.filter(Boolean).length;
    const hostAt = hostTable(words);
    for (let at = 0; at < words.length; at++) {
      const tool = tools[at];
      if (!tool) continue;
      if (tool === 'scp' || tool === 'rsync') {
        // Targets are the arguments with host:path; stop at the next command separator, or after
        // the next scp or rsync, which reads the same words on from there.
        for (let i = at + 1; i < words.length && !/^[;&|]/.test(words[i]); i++) {
          const m = words[i].match(/^["']?(?:[^@\s:"']+@)?(\[[^\]]+\]|[^:\s/"'@]+):/);
          if (m) hosts.push(m[1]);
          if (tools[i] === 'scp' || tools[i] === 'rsync') break;
        }
        continue;
      }
      const i = hostAt[at + 1];
      if (i >= words.length) return null;
      hosts.push(words[i].replace(/^["']|["']$/g, '').replace(/^[^@]+@/, ''));
    }
  }
  // A tool inside a word (x;ssh;y) whose target was not read: cannot tell.
  if ((command.match(REMOTE_ALL)?.length ?? 0) > found) return null;
  return hosts.length ? hosts : null;
}

/** Drop comment lines: a rule named in a comment is not a command. */
const notComment = line => !/^\s*#/.test(line);

const hit = (rule, text) => (typeof rule === 'function' ? rule(text) : rule.test(text));

/**
 * The player connector's Cloudflare script (scripts/pi/player-connector-cloudflare.mjs) runs ssh
 * itself, so its command line has no `ssh` word for the rules below to see. `--apply` creates
 * Cloudflare objects and sends the login table to the Pi: always the user's OK.
 */
const CLOUDFLARE_APPLY = /player-connector-cloudflare\.mjs(?:[^\n]|[\\`]\r?\n)*?[\s'"]--apply\b/;
const CLOUDFLARE_REASON =
  'player-connector-cloudflare.mjs --apply creates Cloudflare tokens, an Access application, a tunnel route and DNS, and sends the player login table to the Pi';

/**
 * The normal decision first (deny wins), then the scripts that open ssh themselves (the Cloudflare
 * --apply and the repo's PC scripts) join the ask list.
 */
export function decide(command, cwd = process.cwd()) {
  const base = decideRemote(command, cwd);
  const extra = piScriptsRun(command).map(n => `${n} changes the Pi over ssh`);
  if (CLOUDFLARE_APPLY.test(command)) extra.push(CLOUDFLARE_REASON);
  if (!extra.length || base?.decision === 'deny') return base;
  return { decision: 'ask', reasons: [...new Set([...(base?.reasons ?? []), ...extra])] };
}

const STACK_WRAPPER_DESTROYS =
  /\bstack_docker[ \t]+(?:-\S+[ \t]+)*(?:(?:rm|rmi|kill|stop|restart)\b|(?:system|container|image|volume|network)[ \t]+(?:prune|rm|rmi|kill|stop|restart)\b)|\bstack_compose\b[^\n]*(?:\b(?:down|rm|kill|stop|restart)\b|--force-recreate\b)/;

function decideRemote(command, cwd) {
  if (!REMOTE.test(command)) return null;
  // Only the parts that reach the other machine, with search patterns blanked (remoteParts).
  const kept = remoteParts(command).text;
  if (!REMOTE.test(kept)) return null;
  const hosts = remoteHosts(kept);
  if (hosts && hosts.every(h => LOCAL_HOSTS.has(h.toLowerCase()))) return null;
  const dirs = commandDirs(command, cwd);
  // The command, its unquoted remote part and each fed file, without comment lines; `starts` are
  // the offsets where each one begins in the joined text.
  const parts = [kept, ...unquotedRemoteCommands(kept), ...fedFiles(kept, cwd, false, dirs)]
    .map(p => p.split('\n').filter(notComment))
    .filter(lines => lines.length)
    .map(lines => lines.join('\n'));
  const starts = [];
  let offset = 0;
  for (const p of parts) {
    starts.push(offset);
    offset += p.length + 1;
  }
  const text = maskReads(parts.join('\n'));
  const removal = deletes(text, starts);
  const modes = modeChanges(text);
  const deny = [
    ...DENY.filter(([rule]) => hit(rule, text)).map(([, why]) => why),
    ...removal.deny,
    ...modes.deny,
  ];
  if (deny.length) return { decision: 'deny', reasons: [...new Set(deny)] };
  // lib.sh's stack_docker and stack_compose wrap the container verbs for the reviewed stage scripts (so the 20 bundles that
  // carry lib.sh do not ask). Written in the command itself or in a file that is not a stage script they ask like plain docker.
  const direct = maskReads(
    [kept, ...unquotedRemoteCommands(kept), ...fedFiles(kept, cwd, true, dirs)]
      .flatMap(p => p.split('\n').filter(notComment))
      .join('\n')
      // A continued line is one command (`docker compose -f x \` then `up -d`).
      .replace(/\\\r?\n/g, ' ')
  );
  const wrapperAsk = STACK_WRAPPER_DESTROYS.test(direct)
    ? [
        'stopping, restarting or removing containers (stack_docker, stack_compose: the wrappers of lib.sh)',
      ]
    : [];
  const ask = [
    ...ASK.filter(([rule]) => hit(rule, text)).map(([, why]) => why),
    ...wrapperAsk,
    ...DIRECT_ASK.filter(([rule]) => hit(rule, direct)).map(([, why]) => why),
    ...removal.ask,
    ...modes.ask,
  ];
  if (ask.length) return { decision: 'ask', reasons: [...new Set(ask)] };
  return null;
}

/**
 * Permission modes in which Claude Code shows an "ask" to the user. In the others (bypass
 * permissions, auto, don't ask, or no mode given) an "ask" would be answered without the user
 * (seen live on 2026-10-04 in bypass mode), so it becomes a "deny".
 */
const MODES_THAT_ASK = new Set(['default', 'acceptEdits', 'plan']);

export function finalDecision(decision, mode) {
  if (decision === 'ask' && !MODES_THAT_ASK.has(mode ?? '')) return 'deny';
  return decision;
}

function main() {
  let raw = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', chunk => (raw += chunk));
  process.stdin.on('end', () => {
    let command;
    let cwd = process.cwd();
    let mode;
    try {
      const payload = JSON.parse(raw);
      command = String(payload?.tool_input?.command ?? '');
      if (typeof payload?.cwd === 'string') cwd = payload.cwd;
      if (typeof payload?.permission_mode === 'string') mode = payload.permission_mode;
    } catch {
      return; // not a payload we understand: allow
    }
    const result = decide(command, cwd);
    if (!result) return;
    const decision = finalDecision(result.decision, mode);
    const list = result.reasons.join('; ');
    const reason =
      result.decision === 'deny'
        ? `Blocked by .claude/hooks/guard-remote-commands.mjs (the Pi safety rule): ${list}. This can make the machine unusable; the user runs it by hand if it is really needed.`
        : decision === 'deny'
          ? `Blocked by .claude/hooks/guard-remote-commands.mjs: the Pi safety rule needs the user's explicit OK for: ${list}. This session runs in "${mode ?? 'an unknown'}" permission mode, where an approval prompt would be answered without the user. Ask the user in chat; to approve, the user switches this session to the default permission mode and confirms the prompt.`
          : `The Pi safety rule (CLAUDE.md) needs the user's explicit OK for: ${list}. Confirm only if you asked for exactly this.`;
    process.stdout.write(
      JSON.stringify({
        hookSpecificOutput: {
          hookEventName: 'PreToolUse',
          permissionDecision: decision,
          permissionDecisionReason: reason,
        },
      })
    );
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
