#!/usr/bin/env node
/**
 * Build the "Foundry GM coach" skill for the GM's own Claude account (D-097): SKILL.md from this
 * folder plus reference pages, as a folder and as the zip claude.ai takes (Settings, Plugins, Skills).
 *
 *   references/foundry/     docs/foundry (plain steps with Foundry's own words)
 *   references/foundry-ui/  the Foundry 14 / dnd5e 6 UI pages of .claude/skills/foundry-core-ui,
 *                           without the parts that only serve automation and our test server
 *   references/gm/          docs/gm (the GM guides, the same pages as the dashboard help)
 *   references/player/      docs/player (so the coach can help players too)
 *
 * No campaign or book text goes in: only those four sources, all in the public repo.
 *
 *   node tools/gm-coach/build.mjs              build into tools/gm-coach/dist/
 *   node tools/gm-coach/build.mjs --out <dir>  build somewhere else (tests, the docs site)
 */
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32, deflateRawSync } from 'node:zlib';

export const SKILL_NAME = 'foundry-gm-coach';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '..', '..');

/** Where each reference folder comes from. */
export const SOURCES = [
  { from: '.claude/skills/foundry-core-ui/reference', to: 'references/foundry-ui', clean: true },
  // Named like its repo folder, so the guides' `../foundry/...` links resolve inside the skill.
  { from: 'docs/foundry', to: 'references/foundry', clean: false },
  { from: 'docs/gm', to: 'references/gm', clean: false },
  { from: 'docs/player', to: 'references/player', clean: false },
];

/** Sections of the Foundry pages that only serve automation, our test server or the page's author. */
export const DROPPED_SECTIONS = [
  'Driving it from automation',
  'Safety in the test world',
  'Verification checklist',
  'Sources',
];

/** The status line a packed Foundry reference page gets unless it has a "verified on" stamp. */
export const DRAFT_STATUS =
  "> Status: draft, read from Foundry's documentation and code; mostly not clicked through in a running game.";

/** Paragraphs that only tell the page's author how it was written or tested. */
const AUTHOR_PARAGRAPHS = /^(Tag legend|Test-world facts|Ground truth)\b/;

/** A code span that is a file of the source code or a folder on somebody's PC. */
const isFilePath = code =>
  /^[A-Za-z]:[\\/]/.test(code) ||
  /\.(mjs|hbs|pegjs)\b/.test(code) ||
  (code.includes('/') && /\.(cjs|js|css|ts|json|md|ps1)\b/.test(code)) ||
  /^(app(-[\d.]+)?|templates|client|common|public|dist|lang)\//.test(code);

/** A code span that is a CSS selector or an HTML element or attribute. */
const isSelector = code =>
  /^<[a-z-]+[ >]/.test(code) ||
  /^[#.][A-Za-z_-]/.test(code) ||
  /^\[(data-|aria-|name=)/.test(code) ||
  /^(button|div|input|a|img|li|ul|aside|nav|form|select|section|span|dialog|header|footer|textarea|label|prose-mirror|search|p|h\d)([[.#:]| \S*\[)/.test(
    code
  ) ||
  /^(data-[a-z]|aria-[a-z]+=|role=)/.test(code);

const CODE_SPAN = /`([^`\n]+)`/g;

/** What a form element is called in words. */
const ELEMENT_WORDS = { input: 'input field', select: 'dropdown', textarea: 'text box' };

/** Whether a piece of text holds a selector or a file path. */
const hasCodeNote = text =>
  [...text.matchAll(CODE_SPAN)].some(m => isFilePath(m[1]) || isSelector(m[1]));

/**
 * A page without "Automation:" notes, `[unverified]` marks, CSS selectors and file paths: the coach
 * answers a person, who cannot use any of them.
 * @param {string} text
 */
function stripCodeNotes(text) {
  return (
    text
      .replace(
        /\s*Automation(?: gotcha|-relevant `game` methods)?:[\s\S]*?(?=\s*(?:Gotcha:|\[unverified|\[verified)|\n\s*\n|\n\s*- |\n#|$)/g,
        ''
      )
      .replace(/\s*Selectors?:? (?:`[^`\n]*`(?:,\s*|\s+(?:and|or)\s+)?)+(?: when shown)?\./g, '')
      // A form element the sentence talks about keeps its plain name.
      .replace(/`<(input|select|textarea)\b[^`\n]*>`/g, (_, tag) => ELEMENT_WORDS[tag])
      .replace(/\s*`?\[(un)?verified(?::\s*[^\]]*|,[^\]]*)?\]`?/g, '')
      // In a parenthesis, the parts that hold a selector or path go; an empty one goes whole.
      .replace(/(\s*)\(([^()]*)\)/g, (whole, space, inner) => {
        if (!hasCodeNote(inner)) return whole;
        const kept = (inner.match(/(`[^`]*`|[^,;`])+/g) ?? []).filter(part => !hasCodeNote(part));
        return kept.length > 0 ? `${space}(${kept.join(',').trim()})` : '';
      })
      // Elsewhere the sentence needs something in the gap.
      .replace(CODE_SPAN, (whole, code) => {
        if (isFilePath(code)) return "Foundry's files";
        return isSelector(code) ? '…' : whole;
      })
      // The pages name the test server's address; the GM's server is another one.
      .replace(/http:\/\/localhost:\d+/g, '<server address>')
      .replace(/[ \t]+$/gm, '')
  );
}

/**
 * A Foundry reference page as the coach gets it: one status line, without the dropped `## `
 * sections, the "Source:" / "Sources:" paragraphs, the paragraphs for the page's author, and the
 * selectors and file paths.
 * @param {string} text
 */
export function cleanReferencePage(text) {
  const out = [];
  let skipping = false;
  let inSources = false;
  for (const line of text.split(/\r?\n/)) {
    const heading = /^##\s+(.*)$/.exec(line);
    if (heading) {
      skipping = DROPPED_SECTIONS.some(name => heading[1].trim().startsWith(name));
      inSources = false;
    }
    if (skipping) continue;
    if (/^(- )?Sources?( for [^:]*)?:/.test(line) || AUTHOR_PARAGRAPHS.test(line)) {
      inSources = true;
      continue;
    }
    if (inSources) {
      // Such a paragraph runs to the next blank line, heading or bullet.
      if (line.trim() === '' || /^(#|- )/.test(line)) inSources = false;
      else continue;
    }
    if (line.startsWith('> Status:')) {
      // A real "verified on ..." stamp stays; a draft gets the one short line.
      out.push(/^> Status:\s*verified on /i.test(line) ? line : DRAFT_STATUS);
      continue;
    }
    out.push(line);
  }
  // The pages carry no status of their own: the coach still has to know they are not clicked through.
  if (!out.some(line => line.startsWith('> Status:'))) {
    const title = out.findIndex(line => line.startsWith('# '));
    if (title >= 0) out.splice(title + 1, 0, '', DRAFT_STATUS);
  }
  return stripCodeNotes(out.join('\n')).replace(/\n{3,}/g, '\n\n');
}

/**
 * The front matter of SKILL.md: `name` and `description`.
 * @param {string} text
 */
export function frontMatter(text) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  if (!m) return {};
  const fields = Object.fromEntries(
    m[1]
      .split(/\r?\n/)
      .map(line => /^(\w+):\s*(.*)$/.exec(line))
      .filter(Boolean)
      .map(([, key, value]) => [key, value.trim()])
  );
  return { name: fields.name, description: fields.description };
}

/**
 * Files of the skill: published path inside the skill folder -> content.
 * @returns {Map<string, string>}
 */
export function collectFiles() {
  const files = new Map();
  files.set('SKILL.md', readFileSync(path.join(here, 'SKILL.md'), 'utf8'));
  for (const source of SOURCES) {
    const dir = path.join(repo, source.from);
    for (const name of readdirSync(dir)
      .filter(n => n.endsWith('.md'))
      .sort()) {
      const text = readFileSync(path.join(dir, name), 'utf8');
      files.set(`${source.to}/${name}`, source.clean ? cleanReferencePage(text) : text);
    }
  }
  return files;
}

/** DOS date and time for the zip entries: a fixed date, so a build is the same byte for byte. */
const DOS_TIME = 0;
const DOS_DATE = ((2026 - 1980) << 9) | (1 << 5) | 1;

/**
 * A zip (deflate) of the given entries; names use forward slashes.
 * @param {Array<{name: string, data: Buffer}>} entries
 */
export function zip(entries) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const { name, data } of entries) {
    const nameBuf = Buffer.from(name, 'utf8');
    const packed = deflateRawSync(data);
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4); // version needed
    local.writeUInt16LE(0x0800, 6); // UTF-8 names
    local.writeUInt16LE(8, 8); // deflate
    local.writeUInt16LE(DOS_TIME, 10);
    local.writeUInt16LE(DOS_DATE, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(packed.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    locals.push(local, nameBuf, packed);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4); // version made by
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt16LE(DOS_TIME, 12);
    central.writeUInt16LE(DOS_DATE, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(packed.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, nameBuf);
    offset += local.length + nameBuf.length + packed.length;
  }
  const centralSize = centrals.reduce((n, b) => n + b.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralSize, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, ...centrals, end]);
}

/**
 * Build the skill folder and zip into `outDir`.
 * @param {string} outDir
 * @returns {{folder: string, zipFile: string, files: Map<string, string>}}
 */
export function build(outDir) {
  const files = collectFiles();
  const folder = path.join(outDir, SKILL_NAME);
  rmSync(folder, { recursive: true, force: true });
  for (const [name, text] of files) {
    const target = path.join(folder, ...name.split('/'));
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, text);
  }
  const zipFile = path.join(outDir, `${SKILL_NAME}.zip`);
  const entries = [...files].map(([name, text]) => ({
    name: `${SKILL_NAME}/${name}`,
    data: Buffer.from(text, 'utf8'),
  }));
  writeFileSync(zipFile, zip(entries));
  return { folder, zipFile, files };
}

/**
 * Write one skill (folder and zip) under `outDir`.
 * @param {string} outDir
 * @param {string} skillName
 * @param {Map<string, string>} files
 */
export function write(outDir, skillName, files) {
  const folder = path.join(outDir, skillName);
  rmSync(folder, { recursive: true, force: true });
  for (const [name, text] of files) {
    const target = path.join(folder, ...name.split('/'));
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, text);
  }
  const zipFile = path.join(outDir, `${skillName}.zip`);
  const entries = [...files].map(([name, text]) => ({
    name: `${skillName}/${name}`,
    data: Buffer.from(text, 'utf8'),
  }));
  writeFileSync(zipFile, zip(entries));
  return { folder, zipFile, files };
}

/**
 * Pages that travel inside the stub (zip and plugin) so the coach can still answer on game night
 * when the table's server is down: published path in the skill folder -> source in the repo.
 */
export const OFFLINE_PAGES = {
  'references/game-night-runbook.md': 'docs/gm/game-night-runbook.md',
  'references/troubleshooting.md': 'docs/gm/troubleshooting.md',
};

/** The stub's files: SKILL.md plus the offline pages, published path -> text. */
export function stubFiles() {
  const files = new Map([['SKILL.md', readFileSync(path.join(here, 'stub', 'SKILL.md'), 'utf8')]]);
  for (const [to, from] of Object.entries(OFFLINE_PAGES)) {
    files.set(to, readFileSync(path.join(repo, from), 'utf8'));
  }
  return files;
}

/**
 * Build the thin stub skill (what the GM uploads to claude.ai): SKILL.md from `stub/` plus the
 * offline pages (game night runbook and troubleshooting, for when the server is down). The
 * coaching rules and reference pages are served by the backend's `get-skill-guide` tool, built
 * from `collectFiles()` (scripts/skill-guides.mjs), so a deploy updates them.
 * @param {string} outDir
 */
export function buildStub(outDir) {
  return write(outDir, SKILL_NAME, stubFiles());
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const i = process.argv.indexOf('--out');
  const outDir = i > -1 ? path.resolve(process.argv[i + 1]) : path.join(here, 'dist');
  const { zipFile, files } = process.argv.includes('--full') ? build(outDir) : buildStub(outDir);
  const bytes = [...files.values()].reduce((n, t) => n + Buffer.byteLength(t), 0);
  console.log(
    `gm-coach: ${files.size} files, ${Math.round(bytes / 1024)} KB of text -> ${zipFile}`
  );
}
