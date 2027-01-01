#!/usr/bin/env node
/**
 * Stage the wiki (D-097 decision 5): copy the GM, player and Foundry basics guides into the
 * Starlight project in docs/wiki, so the site renders the same markdown as the dashboard help and
 * the GM coach skill. Everything it writes is gitignored.
 *
 *   docs/wiki/src/content/docs/index.md            docs/wiki/index.md (the home page)
 *   docs/wiki/src/content/docs/{gm,player,foundry}/ the guides; each README.md becomes index.md
 *   docs/wiki/public/images/                       only the images and clips the pages use
 *   docs/wiki/public/gm/downloads/foundry-gm-coach.zip   from `npm run gm-coach`
 *   docs/wiki/src/assets/logo.svg, public/favicon.png    the brand
 *   docs/wiki/src/sidebar.generated.json           the grouped sidebar
 *
 * Two sides (the user, 2026-11-02): the player side is /player/ plus a copy of the Foundry basics a
 * player needs at /player/foundry/ (PLAYER_FOUNDRY); the GM side is /gm/ plus all of /foundry/.
 * The sidebar of each side shows only its own pages (docs/wiki/src/routeData.mjs filters it), the
 * home page asks "player or GM?", and every GM page starts with a "For the GM" label. A player page
 * must not link to a GM page (staging fails); a link in a player copy of a Foundry page to a page
 * the player side lacks becomes plain text.
 *
 * Links: a link between the staged pages becomes the page's site URL (Starlight does not resolve
 * .md links); a link to any other repo file becomes a GitHub link, the same rule as the dashboard
 * help. The first `# H1` of a page is dropped (Starlight prints the title). The sidebar groups
 * follow SIDEBAR below; a page not named there falls into a last group, so a new guide page needs
 * no wiki change.
 *
 * Then: `npm ci --prefix docs/wiki && npm run build --prefix docs/wiki` builds build/wiki/site
 * (the wiki workflow does all three).
 *
 *   node scripts/wiki/stage.mjs
 */
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildStub as buildCoach } from '../../tools/gm-coach/build.mjs';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const wikiDir = path.join(repo, 'docs', 'wiki');
const docsOut = path.join(wikiDir, 'src', 'content', 'docs');
const publicOut = path.join(wikiDir, 'public');
const buildRoot = path.join(repo, 'build', 'wiki');
const GITHUB = 'https://github.com/Gnuminator/Foundry-VTT-MCP-Ai-Tool';
/** The Pages base path; keep equal to `base` in docs/wiki/astro.config.mjs. */
export const BASE = '/Foundry-VTT-MCP-Ai-Tool';

/** Repo folder (forward slashes) to its place in the staged tree. */
const SECTIONS = [
  { from: 'docs/gm', to: 'gm' },
  { from: 'docs/player', to: 'player' },
  { from: 'docs/foundry', to: 'foundry' },
];
/** The Danish twins (docs/da/README.md): staged under da/, not part of the sidebar list. */
const DA_SECTIONS = [
  { from: 'docs/da/gm', to: 'da/gm' },
  { from: 'docs/da/player', to: 'da/player' },
];
const HOME = 'docs/wiki/index.md';
const HOME_DA = 'docs/wiki/index.da.md';
/** True for a page of the Danish tree: its links to other pages stay in Danish (or its fallback). */
const isDanish = repoPath => repoPath.startsWith('docs/da/') || repoPath === HOME_DA;
/** The Foundry basics a player needs, in reading order; staged twice (/foundry/ and /player/foundry/). */
export const PLAYER_FOUNDRY = [
  'screen-tour',
  'worlds-and-joining',
  'chat-and-dice',
  'tokens',
  'combat',
  'measuring-and-templates',
  'glossary',
];
/**
 * Where the player copy of a Foundry basics page goes, or null when the player side has no copy.
 * The Danish twins of these pages (docs/da/foundry/, see docs/da/README.md) go to da/player/foundry/
 * only: the Danish GM side keeps showing the English Foundry basics.
 */
export const playerFoundryPath = repoPath => {
  const m = /^docs\/(da\/)?foundry\/([a-z0-9-]+)\.md$/.exec(repoPath);
  if (!m || !PLAYER_FOUNDRY.includes(m[2])) return null;
  return `${m[1] ? 'da/' : ''}player/foundry/${m[2]}.md`;
};
const GM_LABEL = '<p class="audience audience-gm">For the GM</p>';
const GM_LABEL_DA = '<p class="audience audience-gm">Til GM\'en</p>';
const COACH_MARKER = '<!-- wiki:coach-download -->';
const COACH_LINE =
  'On the wiki you can download it here: [foundry-gm-coach.zip](downloads/foundry-gm-coach.zip).';
const COACH_LINE_DA =
  'På wikien kan du hente den her: [foundry-gm-coach.zip](../../gm/downloads/foundry-gm-coach.zip).';

/** Sidebar groups (board A, 2026-10-29): label and page slugs, in order. GM side, then player side. */
const SIDEBAR = [
  {
    label: 'Start here',
    pages: [
      'gm',
      'gm/first-15-minutes',
      'gm/first-hour',
      'gm/first-hour-quest',
      'gm/getting-started',
      'gm/glossary',
      'gm/claude-plans',
    ],
  },
  {
    label: 'One-time setups',
    pages: [
      'gm/connect-claude-desktop',
      'gm/setup-dashboard',
      'gm/setup-gm-coach',
      'gm/setup-obsidian-sync',
      'gm/setup-obsidian-plugin',
      'gm/setup-tv-table',
    ],
  },
  {
    label: 'Game night',
    pages: [
      'gm/right-now',
      'gm/fight-card',
      'gm/who-sees-this',
      'gm/before-session',
      'gm/before-session-quest',
      'gm/game-night-runbook',
      'gm/after-session',
      'gm/tv-table-viewer',
    ],
  },
  {
    label: 'The tool',
    pages: [
      'gm/dashboard',
      'gm/dashboard-header',
      'gm/dashboard-panels',
      'gm/dashboard-drawers',
      'gm/dashboard-player-pages',
      'gm/gm-windows',
      'gm/notice',
      'gm/loot-with-item-piles',
      'gm/live-views',
      'gm/features',
      'gm/asking-claude',
      'gm/gm-coach',
      'gm/cookbook',
      'gm/obsidian',
    ],
  },
  {
    label: 'Your campaign',
    pages: [
      'gm/prep-and-expectations',
      'gm/prepare-session-0',
      'gm/prepare-session-0-quest',
      'gm/death-and-new-characters',
    ],
  },
  { label: 'When it breaks', pages: ['gm/troubleshooting', 'gm/never-and-only-if'] },
  { label: 'Foundry basics', pages: ['foundry'], rest: 'foundry' },
  { label: 'Player guides', pages: ['player'], rest: 'player' },
  { label: 'Foundry basics for players', pages: [], rest: 'player/foundry' },
];
const LAST_GROUP = 'More guides';
/** The Danish name of each sidebar group and of the overview links ("Foundry basics" stays English). */
const DA_LABELS = {
  'Player or GM?': 'Spiller eller GM?',
  'Start here': 'Kom i gang',
  'One-time setups': 'Engangsopsætning',
  'Game night': 'Spilaften',
  'The tool': 'Værktøjet',
  'Your campaign': 'Din kampagne',
  'When it breaks': 'Når noget går galt',
  'Foundry basics': 'Foundry basics',
  'Player guides': 'Spillerguides',
  'Foundry basics for players': 'Foundry basics til spillere',
  'More guides': 'Flere guides',
  'GM guides overview': 'GM-guides, oversigt',
  'Player guide': 'Spillerguide',
  'Foundry basics overview': 'Foundry basics, oversigt',
};

/** Repo-relative path (forward slashes) of a staged page's source, mapped into the staged tree. */
function stagedPathOf(repoPath, playerSide = false) {
  if (playerSide) {
    const copy = playerFoundryPath(repoPath);
    if (copy !== null) return copy;
  }
  if (repoPath === HOME) return 'index.md';
  if (repoPath === HOME_DA) return 'da/index.md';
  for (const s of [...SECTIONS, ...DA_SECTIONS]) {
    if (repoPath.startsWith(`${s.from}/`)) return `${s.to}/${repoPath.slice(s.from.length + 1)}`;
  }
  if (repoPath.startsWith('docs/images/')) return `images/${repoPath.slice('docs/images/'.length)}`;
  return null;
}

const toPosix = p => p.split(path.sep).join('/');

/**
 * True when `offset` of `line` sits inside an inline code span. A span opens with a run of N
 * backticks and closes at the next run of exactly N, so a double-backtick span can hold single
 * backticks; a backslash-escaped backtick is no delimiter. An unclosed run is plain text.
 */
export function insideCodeSpan(line, offset) {
  const runAt = i => {
    let n = 1;
    while (line[i + n] === '`') n++;
    return n;
  };
  for (let i = 0; i < line.length; i++) {
    if (line[i] === '\\') {
      i++; // outside a span only: a backslash is no escape inside one (`C:\dir\`)
    } else if (line[i] === '`') {
      const n = runAt(i);
      let close = -1;
      for (let j = i + n; j < line.length; j++) {
        if (line[j] !== '`') continue;
        const m = runAt(j);
        if (m === n) {
          close = j;
          break;
        }
        j += m - 1;
      }
      if (close === -1) {
        i += n - 1; // an unclosed run is plain text
      } else {
        if (offset > i && offset < close) return true;
        i = close + n - 1;
      }
    }
  }
  return false;
}

/**
 * In the player copy of a Foundry page, a link to a page the player side does not carry becomes its
 * plain text, so a player never lands on a GM page.
 */
export function stripOffSideLinks(text, repoPath) {
  return text.replace(/(?<!!)\[([^\]]+)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g, (match, label, target) => {
    if (/^[a-z][a-z0-9+.-]*:/i.test(target) || target.startsWith('#') || target.startsWith('/'))
      return match;
    const file = target.split('#')[0];
    const resolved = path.posix.normalize(path.posix.join(path.posix.dirname(repoPath), file));
    return /^docs\/(da\/)?(gm|foundry)\/.+\.md$/.test(resolved) && !playerFoundryPath(resolved)
      ? label
      : match;
  });
}

/** Returns a function: true for the lines that open, close or sit inside a fenced code block. */
function fenceTracker() {
  let fence = null;
  return line => {
    const f = /^\s*(`{3,}|~{3,})/.exec(line);
    if (f) {
      if (fence === null) fence = f[1][0];
      else if (f[1][0] === fence) fence = null;
      return true;
    }
    return fence !== null;
  };
}

/**
 * Rewrite the relative links of one page. Links inside code fences stay as they are.
 * @param {string} text the page
 * @param {string} repoPath where the page lives in the repo (forward slashes)
 * @param {Set<string>} images collects the repo paths of the images the page uses
 * @param {{ playerCopy?: boolean }} [opts] playerCopy: this is the player-side copy of a Foundry page
 */
export function rewriteLinks(text, repoPath, images, opts = {}) {
  const playerCopy = opts.playerCopy === true;
  const playerSide =
    playerCopy || repoPath.startsWith('docs/player/') || repoPath.startsWith('docs/da/player/');
  const staged = playerCopy ? playerFoundryPath(repoPath) : stagedPathOf(repoPath);
  const inCode = fenceTracker();
  if (playerCopy) text = stripOffSideLinks(text, repoPath);
  return text
    .split('\n')
    .map(line => {
      if (inCode(line)) return line;
      return line.replace(
        /(!?)\]\(([^)\s]+)((?:\s+"[^"]*")?)\)/g,
        (match, bang, target, title, offset) => {
          // A link shown inside an inline code span is an example, not a link.
          if (insideCodeSpan(line, offset)) return match;
          if (
            /^[a-z][a-z0-9+.-]*:/i.test(target) ||
            target.startsWith('#') ||
            target.startsWith('/')
          ) {
            return match;
          }
          const hash = target.indexOf('#');
          const file = hash === -1 ? target : target.slice(0, hash);
          const anchor = hash === -1 ? '' : target.slice(hash);
          const resolved = path.posix.normalize(
            path.posix.join(path.posix.dirname(repoPath), file)
          );
          if (
            (repoPath.startsWith('docs/player/') || repoPath.startsWith('docs/da/player/')) &&
            /^docs\/(da\/)?(gm|foundry)\/.+\.md$/.test(resolved) &&
            !playerFoundryPath(resolved)
          ) {
            throw new Error(
              `${repoPath}: the link ${target} leaves the player side (${resolved} is a GM page)`
            );
          }
          let to = stagedPathOf(resolved, playerSide);
          // A Danish page stays in Danish: a page with no twin (the Foundry basics) is its English
          // page shown under /da/ (Starlight's fallback page, with a note that it is not translated).
          if (to !== null && isDanish(repoPath) && /\.md$/.test(to) && !to.startsWith('da/')) {
            to = `da/${to}`;
          }
          if (to !== null && existsSync(path.join(repo, resolved))) {
            if (to.startsWith('images/')) images.add(resolved);
            const rel =
              path.posix.relative(path.posix.dirname(staged), to) || path.posix.basename(to);
            return `${bang}](${rel}${anchor}${title})`;
          }
          // A link into a staged section to a file that is not there is a typo, not a GitHub link.
          if (to !== null && !existsSync(path.join(repo, resolved))) {
            throw new Error(
              `${repoPath}: the link ${target} points to ${resolved}, which does not exist`
            );
          }
          // docs/da/foundry is staged only as the player copy, so a Danish GM page linking it would
          // become a GitHub link without a word: link the English page (../../foundry/) instead.
          if (resolved.startsWith('docs/da/foundry/')) {
            throw new Error(
              `${repoPath}: the link ${target} points into docs/da/foundry, which is not staged; link ../../foundry/ instead`
            );
          }
          const isDir =
            existsSync(path.join(repo, resolved)) &&
            statSync(path.join(repo, resolved)).isDirectory();
          return `${bang}](${GITHUB}/${isDir ? 'tree' : 'blob'}/main/${resolved}${anchor}${title})`;
        }
      );
    })
    .join('\n');
}

/** Site URL (with the base) of a staged page, e.g. `gm/first-hour.md` to `/base/gm/first-hour/`. */
export function pageUrl(stagedPath) {
  const slug = stagedPath
    .replace(/\.md$/, '')
    .replace(/(^|\/)(README|index)$/, '')
    .replace(/\/$/, '');
  return slug === '' ? `${BASE}/` : `${BASE}/${slug}/`;
}

/** The GitHub-style anchor of a heading (what the dashboard help and the old wiki used). */
const slugOf = heading =>
  heading
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .replace(/\s/g, '-');

const escapeAttr = s => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;');

/**
 * Turn the staged-relative links of a page into site URLs, show a clip written as an image as a
 * <video>, and drop the first H1. Links inside code fences stay as they are.
 * @param {string} text a page after rewriteLinks
 * @param {string} stagedPath the page's place in the staged tree (e.g. `gm/first-hour.md`)
 */
export function toSite(text, stagedPath) {
  const inCode = fenceTracker();
  const dir = path.posix.dirname(stagedPath);
  let dropped = false;
  let inFront = text.startsWith('---\n');
  return text
    .split('\n')
    .map((line, i) => {
      if (inFront) {
        if (i > 0 && line === '---') {
          inFront = false;
          // Every GM page says who it is for, at the top.
          if (stagedPath.startsWith('gm/')) return `${line}\n\n${GM_LABEL}\n`;
          if (stagedPath.startsWith('da/gm/')) return `${line}\n\n${GM_LABEL_DA}\n`;
          return line;
        }
        return line;
      }
      if (inCode(line)) return line;
      if (!dropped && /^# /.test(line)) {
        dropped = true;
        // Starlight prints the title itself; the empty anchor keeps `page/#the-title` links alive.
        return `<a id="${slugOf(line.slice(2))}"></a>`;
      }
      const siteUrl = target => {
        if (/^[a-z][a-z0-9+.-]*:/i.test(target) || target.startsWith('/')) return null;
        const hash = target.indexOf('#');
        const file = hash === -1 ? target : target.slice(0, hash);
        if (file === '') return null;
        const staged = path.posix.normalize(path.posix.join(dir, file));
        return /\.md$/.test(staged)
          ? pageUrl(staged) + (hash === -1 ? '' : target.slice(hash))
          : `${BASE}/${staged}`;
      };
      // A clip written as an image becomes a <video>.
      const withClips = line.replace(
        /!\[([^\]]*)\]\(([^)\s]+\.(?:mp4|webm))\)/gi,
        (m, label, target) => {
          const url = siteUrl(target);
          return url === null
            ? m
            : `<video src="${url}" controls muted loop playsinline preload="metadata" aria-label="${escapeAttr(label)}"></video>`;
        }
      );
      // A time in a heading's last parentheses, "(15 minutes)", becomes a chip; the heading text
      // stays as it is, so slugs and anchors do not move.
      const chipped = withClips.replace(
        /^(#{2,6} .*?)\s*(\((?:about |ca\. )?\d+(?:-\d+)? (?:minutes?|hours?|minutter|timer?)(?: before| før)?\))\s*$/,
        '$1 <span class="chip">$2</span>'
      );
      // A link's text can wrap onto the line before, so only the `](target)` part is matched.
      return chipped.replace(/\]\(([^)\s]+)((?:\s+"[^"]*")?)\)/g, (m, target, title, offset) => {
        if (insideCodeSpan(chipped, offset)) return m;
        const url = siteUrl(target);
        return url === null ? m : `](${url}${title})`;
      });
    })
    .join('\n');
}

/** The .md pages of a section in nav order: as its README links them, then the rest A to Z. */
export function navOrder(readme, files) {
  const linked = [];
  for (const m of readme.matchAll(/\]\(([a-z0-9-]+\.md)(?:#[^)]*)?\)/gi)) {
    if (files.includes(m[1]) && !linked.includes(m[1]) && m[1] !== 'README.md') linked.push(m[1]);
  }
  const rest = files.filter(f => f !== 'README.md' && !linked.includes(f)).sort();
  return ['README.md', ...linked, ...rest];
}

/**
 * The grouped sidebar for Starlight. Pages named in SIDEBAR go where it puts them; a group with a
 * `rest` section also takes every page of that section it does not name (README order, then
 * A to Z); any other staged page falls into the last group.
 * @param {string[]} slugs every staged page slug (`gm`, `gm/first-hour`, ...)
 * @param {Record<string, string[]>} order the nav order of each section's slugs
 */
export function buildSidebar(slugs, order) {
  const placed = new Set();
  const groups = SIDEBAR.map(g => {
    const items = [];
    for (const slug of g.pages) {
      if (slugs.includes(slug)) {
        items.push(slug);
        placed.add(slug);
      }
    }
    if (g.rest) {
      for (const slug of order[g.rest] ?? []) {
        if (!placed.has(slug)) {
          items.push(slug);
          placed.add(slug);
        }
      }
    }
    return { label: g.label, items };
  }).filter(g => g.items.length > 0);
  const left = slugs.filter(s => s !== 'index' && !placed.has(s));
  if (left.length > 0) groups.push({ label: LAST_GROUP, items: left.sort() });
  const labels = {
    gm: 'GM guides overview',
    player: 'Player guide',
    foundry: 'Foundry basics overview',
  };
  const asItem = slug => ({
    slug,
    ...(labels[slug] ? { label: labels[slug], translations: { da: DA_LABELS[labels[slug]] } } : {}),
  });
  return [
    { slug: 'index', label: 'Player or GM?', translations: { da: DA_LABELS['Player or GM?'] } },
    ...groups.map(g => ({
      label: g.label,
      ...(DA_LABELS[g.label] ? { translations: { da: DA_LABELS[g.label] } } : {}),
      items: g.items.map(asItem),
    })),
  ];
}

/** Size budget per home page loop (the page must load in under 3 s: poster first, clip on view). */
export const SHOWCASE_BUDGET = { clipBytes: 2_500_000, posterBytes: 150_000 };

/**
 * The home page loops (docs/wiki/index*.md, `data-src` / `poster` under images/showcase/): every
 * file the pages name must exist in docs/images/showcase and fit the budget, then the files are
 * copied to public/images/showcase. Throws with the list of problems.
 */
export function stageShowcase() {
  const prefix = `${BASE}/images/showcase/`;
  const names = new Set();
  for (const page of [HOME, HOME_DA]) {
    const file = path.join(repo, page);
    if (!existsSync(file)) continue;
    for (const m of readFileSync(file, 'utf8').matchAll(/(?:data-src|poster)="([^"]+)"/g)) {
      if (m[1].startsWith(prefix)) names.add(m[1].slice(prefix.length));
      else if (m[1].includes('images/showcase/'))
        throw new Error(`${page}: loop media "${m[1]}" does not start with ${prefix}`);
    }
  }
  if (names.size === 0) return;
  const srcDir = path.join(repo, 'docs', 'images', 'showcase');
  const problems = [];
  for (const name of names) {
    const file = path.join(srcDir, name);
    if (!existsSync(file)) {
      problems.push(`${name} is missing in docs/images/showcase`);
      continue;
    }
    const limit = name.endsWith('.mp4') ? SHOWCASE_BUDGET.clipBytes : SHOWCASE_BUDGET.posterBytes;
    const size = statSync(file).size;
    if (size > limit) problems.push(`${name} is ${size} bytes, over the budget of ${limit}`);
  }
  if (problems.length > 0) {
    throw new Error(`home page loops: ${problems.join('; ')} (npm run demo:loops)`);
  }
  for (const name of names) {
    const out = path.join(publicOut, 'images', 'showcase', name);
    mkdirSync(path.dirname(out), { recursive: true });
    copyFileSync(path.join(srcDir, name), out);
  }
}

function stagePage(repoPath, images, playerCopy = false) {
  const text = readFileSync(path.join(repo, repoPath), 'utf8').replace(/\r\n/g, '\n');
  let staged = rewriteLinks(text, repoPath, images, { playerCopy });
  // The download link goes in after the rewrite: the zip exists only in the staged tree.
  if (/^docs\/(da\/)?gm\/setup-gm-coach\.md$/.test(repoPath)) {
    if (!staged.includes(COACH_MARKER))
      throw new Error(`${repoPath} lost its ${COACH_MARKER} line`);
    staged = staged.replace(
      COACH_MARKER,
      repoPath.startsWith('docs/da/') ? COACH_LINE_DA : COACH_LINE
    );
  }
  const rel = playerCopy ? playerFoundryPath(repoPath) : stagedPathOf(repoPath);
  const outRel = rel.replace(/(^|\/)README\.md$/, '$1index.md');
  const out = path.join(docsOut, outRel);
  mkdirSync(path.dirname(out), { recursive: true });
  writeFileSync(out, toSite(staged, rel));
  return outRel.replace(/\.md$/, '').replace(/\/index$/, '');
}

function main() {
  rmSync(docsOut, { recursive: true, force: true });
  rmSync(publicOut, { recursive: true, force: true });
  rmSync(path.join(wikiDir, 'src', 'assets'), { recursive: true, force: true });
  mkdirSync(docsOut, { recursive: true });
  const images = new Set();
  const slugs = [];
  /** @type {Record<string, string[]>} */
  const order = {};

  slugs.push(stagePage(HOME, images));
  for (const s of SECTIONS) {
    if (!existsSync(path.join(repo, s.from))) continue;
    const files = readdirSync(path.join(repo, s.from)).filter(f => f.endsWith('.md'));
    slugs.push(...files.map(f => stagePage(`${s.from}/${f}`, images)));
    const readme = readFileSync(path.join(repo, s.from, 'README.md'), 'utf8');
    order[s.to] = navOrder(readme, files).map(f =>
      f === 'README.md' ? s.to : `${s.to}/${f.replace(/\.md$/, '')}`
    );
  }
  order['player/foundry'] = PLAYER_FOUNDRY.map(name =>
    stagePage(`docs/foundry/${name}.md`, images, true)
  );
  slugs.push(...order['player/foundry']);

  // The Danish pages: Starlight's `da` locale. They are not in the sidebar list: its `slug` entries
  // show the Danish page where there is one and the English page otherwise.
  if (existsSync(path.join(repo, HOME_DA))) stagePage(HOME_DA, images);
  for (const s of DA_SECTIONS) {
    if (!existsSync(path.join(repo, s.from))) continue;
    for (const f of readdirSync(path.join(repo, s.from)).filter(n => n.endsWith('.md'))) {
      stagePage(`${s.from}/${f}`, images);
    }
  }
  // The Danish Foundry basics for players (da/player/foundry/); a page with no twin falls back to
  // the English page, as before.
  for (const name of PLAYER_FOUNDRY) {
    const twin = `docs/da/foundry/${name}.md`;
    if (existsSync(path.join(repo, twin))) stagePage(twin, images, true);
  }

  for (const img of images) {
    const out = path.join(publicOut, stagedPathOf(img));
    mkdirSync(path.dirname(out), { recursive: true });
    copyFileSync(path.join(repo, img), out);
  }
  stageShowcase();
  mkdirSync(path.join(wikiDir, 'src', 'assets'), { recursive: true });
  copyFileSync(
    path.join(repo, 'docs/images/brand/logo.svg'),
    path.join(wikiDir, 'src', 'assets', 'logo.svg')
  );
  copyFileSync(
    path.join(repo, 'docs/images/brand/favicon-32.png'),
    path.join(publicOut, 'favicon.png')
  );

  const coach = buildCoach(path.join(buildRoot, 'coach'));
  mkdirSync(path.join(publicOut, 'gm', 'downloads'), { recursive: true });
  copyFileSync(coach.zipFile, path.join(publicOut, 'gm', 'downloads', 'foundry-gm-coach.zip'));

  writeFileSync(
    path.join(wikiDir, 'src', 'sidebar.generated.json'),
    `${JSON.stringify(buildSidebar(slugs, order), null, 2)}\n`
  );
  console.log(
    `wiki: staged ${toPosix(path.relative(repo, docsOut))} (${slugs.length} page(s), ${images.size} image(s)); build with`
  );
  console.log('  npm ci --prefix docs/wiki && npm run build --prefix docs/wiki');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
