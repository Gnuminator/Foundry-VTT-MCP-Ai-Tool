#!/usr/bin/env node
// PreToolUse guard: lanes write the vault Backlog only through scripts/backlog.mjs (item `backlog-tool`).
//
// Hand edits of Backlog.md from many sessions raced the live board, which rewrites the file, and a
// fold script once doubled it. `scripts/backlog.mjs` pulls, makes a one-item edit, checks it, commits
// and pushes with retries. This hook refuses the other ways a lane could write the file:
//   - Edit, Write, MultiEdit or NotebookEdit on vault `Dev/Foundry AI Tool/Backlog.md` or
//     `Backlog done.md`;
//   - a Bash or PowerShell command that names one of those files and writes it (a `>` redirect to it,
//     writeFileSync or appendFileSync, Set-Content, Add-Content, Out-File, tee, sed -i, perl -i,
//     Move-Item, Copy-Item, mv, cp, git add or git commit, or a script that opens it for writing:
//     python open(f, 'w'), fs.openSync, write_text), unless it runs scripts/backlog.mjs;
//   - a git command in the vault that sweeps files in or throws them away without naming them
//     (commit -a, add -A, add . or a directory, checkout or restore of . or a directory, reset
//     --hard, stash), since that would take Backlog.md along or discard it.
// Only for a lane (see isLane: CLAUDE_PROJECT_DIR or the transcript folder, never the payload cwd).
// The planner (main checkout) and the board stay free to edit. Reads are always allowed.
//
// Reads the hook payload (JSON) on stdin; prints a deny decision or nothing. Fails open on an
// unparseable payload, like the sibling hooks.

import path from 'node:path';
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const FILE_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);
const SHELL_TOOLS = new Set(['Bash', 'PowerShell']);
const BACKLOG_PATH = /(^|\/)dev\/foundry ai tool\/backlog( done)?\.md$/;
const NAMES = /backlog( done)?\.md/i;
/** A redirect and its target as one shell word, which may be partly quoted (`"$D"/Backlog.md`). */
const REDIRECTS = />>?\s*((?:"[^"]*"|'[^']*'|\\ |[^\s"'|;&<>])+)/g;
const redirectsToBacklog = (/** @type {string} */ cmd) =>
  [...cmd.matchAll(REDIRECTS)].some(m => NAMES.test(m[1].replace(/["']/g, '')));
/**
 * A redirect to a variable whose value could not be followed, assigned from text that names one of
 * the files (`F="$(find "$V" -name Backlog.md)"`).
 */
const redirectsToUnknown = (/** @type {string} */ body, /** @type {string} */ cmd) =>
  [...body.matchAll(REDIRECTS)].some(m =>
    [...m[1].matchAll(/\$\{?([A-Za-z_]\w*)/g)].some(([, name]) =>
      new RegExp(`\\b${name}\\s*=[^;\\n]*backlog( done)?\\.md`, 'i').test(cmd)
    )
  );
/** Code that writes, looked for in the whole command: a script spans lines and pipes. */
const SCRIPT_WRITES = [
  /\b(writeFileSync|appendFileSync|writeFile|appendFile|createWriteStream)\b/,
  // a script that opens the file for writing: python open(f, 'w'), fs.openSync, Path.write_text
  /\bopen(Sync)?\s*\([^,)]*,\s*(mode\s*=\s*)?["'][rbtU]*[wax+]/,
  /\.open\s*\(\s*(mode\s*=\s*)?["'][rbtU]*[wax+]/, // pathlib.Path(f).open('w')
  /\b(write_text|write_bytes)\s*\(/,
  /\b(WriteAll(Text|Lines|Bytes)|AppendAll(Text|Lines)|StreamWriter)\b/i, // [IO.File]::WriteAllText
  /\b(shutil\.(copy\w*|move)|os\.(replace|rename)|(copyFile|rename)(Sync)?)\s*\(/,
];
/** Shell commands that write: they count only in the segment that names the file. */
const SHELL_WRITES = [
  /\b(Set-Content|Add-Content|Out-File|Move-Item|Copy-Item|Remove-Item)\b/i,
  /\btee\b/,
  /\b(sed|perl)\b[\s\S]*\s-i/,
  /(^|[\s;&|(`])(mv|cp|rm)(\s|$)/,
];
// run on one segment, so a `|` or `;` here is inside quotes
const GIT_WRITE = /\bgit\b[\s\S]*\b(add|commit|checkout|restore)\b[\s\S]*backlog( done)?\.md/i;
/** These take their files from the pipe, so a piped segment names them for the next one. */
const PIPE_FED = /\b(xargs|Move-Item|Copy-Item|Remove-Item)\b/i;
/**
 * A segment whose files this hook cannot see: a substitution, an unknown variable, a glob. The shell
 * does not expand single-quoted text, or a glob in any quotes (a PowerShell cmdlet does).
 */
const hidesFiles = (/** @type {string} */ seg) => {
  const quoted = /"(?:\\.|[^"\\])*"|'[^']*'/g;
  const expanded = seg.replace(quoted, q => (q.startsWith('"') ? q : "''"));
  if (/\$\(|`|\$\{?[A-Za-z_]|\bxargs\b/.test(expanded)) return true;
  const cmdlet = /\b(Move-Item|Copy-Item|Remove-Item|Set-Content|Add-Content|Out-File)\b/i.test(
    seg
  );
  return /[*?]/.test(cmdlet ? seg : seg.replace(quoted, '""'));
};

/** A message is text, never a path: `-m x`, `--message x` and, on a commit, `-qm x` or `-am x`. */
const stripMessages = (/** @type {string} */ cmd) => {
  // a word stays where the message was, so the flag does not take the next path as its value
  const put = (/** @type {string} */ _m, /** @type {string} */ flag) =>
    flag.endsWith('=') ? `${flag}MSG` : `${flag.trimEnd()} MSG`;
  return cmd
    .replace(/(\s(?:-m|--message)[\s=]*)("(?:\\.|[^"\\])*"|'[^']*')/g, put)
    .replace(
      /(\bcommit\b(?:[^;&|\n"']|"[^"]*"|'[^']*')*?\s-[a-zA-Z]*m\s*)("(?:\\.|[^"\\])*"|'[^']*')/g,
      put
    );
};

/** A backslash at the end of a line joins it with the next one. */
const joinLines = (/** @type {string} */ cmd) => cmd.replace(/\\\r?\n/g, ' ');

/** The command cut at `separator`, but only where it stands outside quotes. */
const splitOutside = (/** @type {string} */ cmd, /** @type {string} */ separator) => {
  const parts = [''];
  const token = new RegExp(`"(?:\\\\.|[^"\\\\])*"|'[^']*'|(${separator})|[\\s\\S]`, 'g');
  for (const m of cmd.matchAll(token)) {
    if (m[1] !== undefined) parts.push('');
    else parts[parts.length - 1] += m[0];
  }
  return parts;
};

/**
 * Put the value of a plain assignment (`F="x"`, `$p = 'x'`) in place of `$F` in what follows.
 * A value holding a variable that is still unknown, or a substitution, is not followed.
 */
export function expandVars(/** @type {string} */ cmd) {
  const vars = new Map();
  // inside double quotes the value goes in as it is; outside, one with a space is quoted so it stays one word
  const use = (/** @type {string} */ t) =>
    t.replace(/"[^"]*"|'[^']*'|\$\{[A-Za-z_]\w*\}|\$[A-Za-z_]\w*/g, q => {
      if (q.startsWith("'")) return q;
      const put = (/** @type {string} */ m, /** @type {string} */ a, /** @type {string} */ b) =>
        vars.get(a ?? b) ?? m;
      const out = q.replace(/\$\{([A-Za-z_]\w*)\}|\$([A-Za-z_]\w*)/g, put);
      return !q.startsWith('"') && out !== q && /\s/.test(out) ? `"${out}"` : out;
    });
  return cmd
    .split(/(;|&&|\|\||\n)/)
    .map(part => {
      const seg = use(part);
      const m =
        /^\s*(?:export\s+|local\s+)?\$?([A-Za-z_]\w*)\s*=\s*(?:"([^"]*)"|'([^']*)'|(\$\((?:[^()]|\([^()]*\))*\)|`[^`]*`|[^\s"';&|]*))\s*$/.exec(
          seg
        );
      if (m) {
        const value = m[2] ?? m[3] ?? m[4] ?? '';
        // what a substitution answers is unknown; one that names the Backlog may answer with it
        if (!/\$\(|\x60/.test(value)) vars.set(m[1], value);
        else if (NAMES.test(value)) vars.set(m[1], 'Backlog.md');
        else vars.delete(m[1]);
      }
      return seg;
    })
    .join('');
}

/** What the shell would run inside `$(...)` or backticks; single-quoted text is not run. */
const substitutions = (/** @type {string} */ cmd) =>
  [
    ...cmd
      .replace(/"([^"]*)"|'[^']*'/g, (m, d) => (d === undefined ? '' : m))
      .matchAll(/\$\(((?:[^()]|\([^()]*\))*)\)|`([^`]*)`/g),
  ].map(m => m[1] ?? m[2]);

/** The command line a shell is handed with `-c` or `-Command`: it runs, quoted as it is. */
const shellStrings = (/** @type {string} */ cmd) =>
  [
    ...cmd.matchAll(
      /\b(?:bash|sh|zsh|pwsh|powershell)(?:\.exe)?\b[^"'\n;&|]*?\s-(?:c|lc|command)\s+("(?:\\.|[^"\\])*"|'[^']*')/gi
    ),
  ].map(m => m[1].slice(1, -1));

/** A shell command that writes one of the files. */
function writesBacklog(/** @type {string} */ raw) {
  const cmd = joinLines(raw);
  // a substitution runs even inside a message, which is otherwise only text
  if ([...substitutions(cmd), ...shellStrings(cmd)].some(writesBacklog)) return true;
  const body = expandVars(stripMessages(cmd));
  if (
    redirectsToBacklog(body) ||
    redirectsToUnknown(body, cmd) ||
    SCRIPT_WRITES.some(re => re.test(body))
  )
    return true;
  // a redirect into a substitution can name anything
  if (/>>?\s*["']?(\$\(|\x60)/.test(body)) return true;
  for (const pipeline of splitOutside(body, ';|&&|\\|\\||\\n|(?<!>)&(?![>\\d])')) {
    let fed = false;
    for (const seg of splitOutside(pipeline, '\\|')) {
      if (GIT_WRITE.test(seg)) return true;
      if (SHELL_WRITES.some(re => re.test(seg))) {
        if (NAMES.test(seg) || hidesFiles(seg) || (fed && PIPE_FED.test(seg))) return true;
      }
      fed ||= NAMES.test(seg);
    }
  }
  return false;
}

/** A path that is the vault repo or inside it (`player-vault` does not count). */
const VAULT_PATH = /obsidian[\\/]+vault|(^|[\\/])vault([\\/]|$)/i;
const CD =
  /(?:\bcd|\bpushd|\bSet-Location|\bPush-Location|\s-C)\s+(?:-Path\s+|-LiteralPath\s+)?("[^"]*"|'[^']*'|\S+)/gi;
const unquote = (/** @type {string} */ w) => w.replace(/^["']|["']$/g, '');
const isGlob = (/** @type {string} */ w) => /[*?[]/.test(w);
/** A pathspec that names no single file: `.`, a directory, a glob. */
const sweepsPath = (/** @type {string} */ w) => {
  const last =
    w
      .replace(/[\\/]+$/, '')
      .split(/[\\/]/)
      .pop() ?? '';
  return /[\\/]$/.test(w) || isGlob(w) || !/\.[A-Za-z0-9]+$/.test(last);
};

/**
 * The text a heredoc feeds to a command that only stores it (cat, tee, a redirect) is data, not
 * commands. A heredoc fed to a shell or an interpreter stays.
 */
const dropHeredocData = (/** @type {string} */ cmd) =>
  cmd.replace(
    /^([^\n]*?)<<-?\s*(["']?)([A-Za-z_]\w*)\2([^\n]*)\n([\s\S]*?)\n[ \t]*\3[ \t]*(?=\n|$)/gm,
    (m, before, q, tag, after) =>
      /\b(bash|sh|zsh|pwsh|powershell|python|node|perl|ssh)\b/i.test(`${before} ${after}`)
        ? m
        : `${before}${after}`
  );

/** The command split on ; & | and newlines that are outside quotes. */
const splitSegments = (/** @type {string} */ cmd) =>
  cmd.match(/(?:"(?:\\.|[^"\\])*"|'[^']*'|[^;&|\n"']|["'])+/g) ?? [];

/**
 * A git command in the vault that sweeps in files without naming them, so it would take (or
 * throw away) Backlog.md along: `commit -a`/`--all` or a commit with a directory or glob,
 * `add -A`/`-u`/`--all`/`.`/a directory/a glob, `checkout`/`restore` of `.` or a directory,
 * `reset --hard`, `stash`. A named file that is not the Backlog (`git add Waiting.md`) stays allowed.
 * The vault context is tracked per command segment: the payload cwd, a `cd`/`pushd`/`Set-Location`/
 * `-C` into the vault, or a vault path in the segment; a `cd` elsewhere ends it.
 */
export function sweepsVault(/** @type {string} */ cmd, /** @type {string} */ cwd = '') {
  let dir = norm(cwd).replace(/\/+$/, '');
  let inVault = VAULT_PATH.test(dir);
  // a commit message and a redirect are not arguments
  const body = expandVars(stripMessages(joinLines(dropHeredocData(cmd))))
    // redirects only outside quotes: a quoted `<b@x>` is a value
    .replace(/"[^"]*"|'[^']*'|[^"']+/g, q =>
      /^["']/.test(q) ? q : q.replace(/\*?\d*>&\d+|\*?\d*>>?\s*[^\s;&|]+|<\s*[^\s;&|]+/g, ' ')
    );
  for (const seg of splitSegments(body)) {
    const before = dir; // a shell string applies its own cd to this
    let gitC = false; // `git -C <path>` applies to this command only
    for (const m of seg.matchAll(CD)) {
      if (/^\s-C/.test(m[0])) gitC = VAULT_PATH.test(unquote(m[1]));
      else {
        // keep the real current folder: a relative move (down or `..`) resolves against it, an
        // absolute path, `~` or a variable replaces it; a variable ending in `vault` is the vault
        const t = unquote(m[1]).replace(/\\/g, '/');
        if (/^\$(env:)?\w*vault(\/.*)?$/i.test(t)) dir = `/vault${t.replace(/^[^/]*/, '')}`;
        else if (/^(\/|~|\$|[A-Za-z]:)/.test(t)) dir = t;
        else dir = path.posix.normalize(dir ? `${dir}/${t}` : t);
        inVault = VAULT_PATH.test(dir);
      }
    }
    // a git command inside a substitution or a shell's -c string runs in the folder reached so far
    if ([...substitutions(seg), ...shellStrings(seg)].some(inner => sweepsVault(inner, before)))
      return true;
    const words = (seg.match(/"[^"]*"|'[^']*'|\S+/g) ?? []).map(unquote);
    const g = words.findIndex(w => /^git(\.exe)?$/i.test(w.replace(/^.*[\\/]/, '')));
    if (g < 0) continue;
    if (!inVault && !gitC && !VAULT_PATH.test(seg)) continue;
    const sub = words.findIndex(
      (w, i) => i > g && /^(add|commit|checkout|restore|reset|stash)$/.test(w)
    );
    if (sub < 0) continue;
    const rest = words.slice(sub + 1);
    const takesValue = (/** @type {number} */ i) =>
      /^(-[a-zA-Z]*m|--message|-F|--file|-C|-c|--author|--date|--fixup|--squash|--trailer|-t|--template|-s|--source)$/.test(
        rest[i - 1] ?? ''
      );
    const flag = (/** @type {string} */ w, /** @type {number} */ i) =>
      /^--?[a-zA-Z]/.test(w) && !takesValue(i);
    const paths = rest.filter((w, i) => w !== '--' && !flag(w, i) && !takesValue(i));
    const afterDashes = rest.includes('--') ? rest.slice(rest.indexOf('--') + 1) : [];
    const flags = rest.filter(flag);
    // a variable can stand for the Backlog: then no word of the command names it
    if (paths.some(w => NAMES.test(w)) && /^(add|commit|checkout|restore)$/.test(words[sub]))
      return true;
    switch (words[sub]) {
      case 'commit':
        // a combined `-am` carries -a; -m takes a value, which is not a flag
        if (flags.some(w => w === '--all' || (/^-[a-zA-Z]+$/.test(w) && w.includes('a'))))
          return true;
        if (paths.some(sweepsPath)) return true;
        break;
      case 'add':
        // -A or -u with named files touches only those; with none it sweeps
        if (
          paths.length === 0 &&
          flags.some(
            w => /^(--all|--update|--no-all|--ignore-removal)$/.test(w) || /^-[a-zA-Z]*[Au]/.test(w)
          )
        )
          return true;
        if (paths.some(sweepsPath)) return true;
        break;
      case 'restore':
        // restore never takes a branch: every path word must be one file
        if (paths.some(sweepsPath)) return true;
        break;
      case 'checkout':
        // a branch name is not a path: only `.`, a directory or a glob, or the words after `--`
        if (flags.some(w => w === '-f' || w === '--force')) return true;
        if (paths.some(w => w === '.' || /[\\/]$/.test(w) || isGlob(w))) return true;
        if (afterDashes.some(sweepsPath)) return true;
        break;
      case 'reset':
        if (flags.includes('--hard')) return true;
        break;
      case 'stash':
        if (paths.length === 0 || /^(push|save)$/.test(paths[0])) return true;
        break;
    }
  }
  return false;
}

const norm = (/** @type {unknown} */ p) =>
  String(p ?? '')
    .replace(/\\/g, '/')
    .toLowerCase();

const WORKTREE_DIR = /\/\.claude\/worktrees\//;
const WORKTREE_PROJECT = /--claude-worktrees-/i;

/**
 * A lane session, found the way context-alert.mjs does it (never by the payload cwd, which moves
 * with every cd): the project dir is inside `.claude/worktrees/`, or the transcript sits in a
 * worktree project folder.
 */
export function isLane(/** @type {{ transcript_path?: string }} */ input, env = process.env) {
  return (
    WORKTREE_DIR.test(`${norm(env.CLAUDE_PROJECT_DIR)}/`) ||
    WORKTREE_PROJECT.test(String(input?.transcript_path ?? ''))
  );
}

/** Main's copy of the tool: a lane branched before it merged has none of its own. */
export function toolPath(env = process.env) {
  const dir = String(env.CLAUDE_PROJECT_DIR ?? '')
    .replace(/\\/g, '/')
    .replace(/\/+$/, '');
  const root = dir.replace(/\/\.claude\/worktrees\/.*$/i, '');
  return root ? `${root}/scripts/backlog.mjs` : 'scripts/backlog.mjs';
}

export const advice = (/** @type {NodeJS.ProcessEnv} */ env = process.env) =>
  "lanes write the Backlog only through scripts/backlog.mjs (it pulls, edits one item, checks, commits and pushes with retries); run main's copy: " +
  `\`node "${toolPath(env)}" claim <id> "<session title>" --link <claude:// link>\`, ` +
  '`progress <id> "<text>"` (replaces the progress line), `release <id>`, `low <area> "<text>"`, `status` to read. ' +
  'The planner and the board edit the file directly.';

/** A command that is one plain call of the tool: no second command, pipe or redirect outside quotes. */
const isToolCall = (/** @type {string} */ cmd) =>
  /^\s*(&\s*)?node(\.exe)?\s+(?:"[^"]*|'[^']*|[^\s"']*)scripts[\\/]backlog\.mjs/i.test(cmd) &&
  !/[;&|<>\n]/.test(cmd.replace(/"[^"]*"|'[^']*'/g, '')) &&
  !hasSubstitution(cmd);

/**
 * A backtick or `$(` the shell would run: bash expands both inside double quotes, so only a
 * single-quoted segment hides one (an apostrophe inside double quotes is literal).
 */
const hasSubstitution = (/** @type {string} */ s) =>
  /`|\$\(/.test(s.replace(/"([^"]*)"|'[^']*'/g, (_m, d) => d ?? ''));

/** The deny reason, or null when the call is allowed. */
export function decide(
  /** @type {string} */ toolName,
  /** @type {any} */ input,
  env = process.env
) {
  if (!isLane(input ?? {}, env)) return null;
  const args = input?.tool_input ?? {};
  if (FILE_TOOLS.has(toolName)) {
    const file = norm(args.file_path ?? args.notebook_path);
    return BACKLOG_PATH.test(file)
      ? `this ${toolName} targets the vault Backlog; ${advice(env)}`
      : null;
  }
  if (SHELL_TOOLS.has(toolName)) {
    const cmd = String(args.command ?? '');
    if (isToolCall(cmd)) return null;
    if (sweepsVault(cmd, input?.cwd))
      return `this git command in the vault would take Backlog.md along or throw it away (commit -a, add -A, add . or a directory, checkout or restore of . or a directory, reset --hard, stash); name the files you mean. ${advice(env)}`;
    if (!NAMES.test(cmd)) return null;
    if (writesBacklog(cmd))
      return `this command looks like it writes the vault Backlog; ${advice(env)}`;
  }
  return null;
}

export function run(/** @type {any} */ input, env = process.env) {
  try {
    const reason = decide(String(input?.tool_name ?? ''), input, env);
    if (!reason) return '';
    return JSON.stringify({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'deny',
        permissionDecisionReason: `Blocked by .claude/hooks/guard-backlog.mjs: ${reason}`,
      },
    });
  } catch {
    return '';
  }
}

function main() {
  let input;
  try {
    input = JSON.parse(readFileSync(0, 'utf8'));
  } catch {
    return; // not a payload we understand: allow
  }
  const out = run(input);
  if (out) process.stdout.write(`${out}\n`);
}

const self = fileURLToPath(import.meta.url);
if (
  process.argv[1] &&
  pathToFileURL(path.resolve(process.argv[1])).href === pathToFileURL(self).href
) {
  main();
}
