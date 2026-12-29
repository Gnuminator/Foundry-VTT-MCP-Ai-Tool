/**
 * Counts clicks and keybindings on Foundry's own controls for the usage log
 * (`docs/design/USAGE-LOG.md`, "Clicks inside Foundry").
 *
 * One passive, delegated listener per client maps what was clicked to a fixed
 * name from `usage-click-names.ts`. Only fixed words reach the log: never item,
 * actor or journal names, typed text or ids. A control that is not in the list
 * counts as its area's `other`. Clicks on plain space and the map are not
 * counted. Events are merged per name between flushes, so a busy night does not
 * flood the socket.
 */
import { MODULE_ID } from './constants.js';
import { isTableViewerUser } from './table-viewer-user.js';
import { CLICK_NAMES } from './usage-click-names.js';
import { usageRecorder } from './usage-recorder.js';

/** World setting that turns the counting off (default on). */
export const CLICK_COUNT_SETTING = 'usageClickCounting';

/** One element on the way from the clicked node up to the root, as plain data. */
export interface ElementInfo {
  tag: string;
  id: string;
  classes: readonly string[];
  attrs: Readonly<Record<string, string>>;
}

interface ClickContext {
  /** Ids of the active modules, to name a module's own windows. */
  moduleIds: readonly string[];
}

const KNOWN: ReadonlySet<string> = new Set(CLICK_NAMES);
const MAX_DEPTH = 40;

/** `camelCase` or `snake_case` code identifiers as `kebab-case`; anything else becomes empty. */
export function slug(value: string | undefined): string {
  if (!value || !/^[A-Za-z][A-Za-z0-9_-]{0,39}$/.test(value)) return '';
  return value
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replace(/_/g, '-')
    .toLowerCase();
}

function pick(name: string, fallback: string): string {
  return KNOWN.has(name) ? name : fallback;
}

/** The nearest element (the clicked one first) that matches. */
function find(path: readonly ElementInfo[], test: (e: ElementInfo) => boolean): ElementInfo | null {
  return path.find(test) ?? null;
}

const has = (e: ElementInfo, cls: string): boolean => e.classes.includes(cls);
const attr = (path: readonly ElementInfo[], key: string): string | undefined =>
  find(path, e => key in e.attrs)?.attrs[key];

/** Whether the clicked node (or a near ancestor) is something a person operates. */
function isControl(path: readonly ElementInfo[]): boolean {
  return path
    .slice(0, 6)
    .some(
      e =>
        e.tag === 'button' ||
        e.tag === 'a' ||
        e.tag === 'summary' ||
        (e.tag === 'input' && /^(checkbox|radio|submit|button)$/.test(e.attrs.type ?? '')) ||
        e.tag === 'select' ||
        'data-action' in e.attrs ||
        'data-tool' in e.attrs ||
        'data-control' in e.attrs ||
        has(e, 'rollable') ||
        has(e, 'control') ||
        has(e, 'slot') ||
        has(e, 'directory-item') ||
        has(e, 'context-item')
    );
}

/** The module id that a window belongs to, or null. */
function moduleOf(root: ElementInfo, moduleIds: readonly string[]): string | null {
  const words = [root.id.toLowerCase(), ...root.classes.map(c => c.toLowerCase())];
  // The AI Tool's own windows are marked `fmb-`, not with the module id.
  if (words.some(w => w.startsWith('fmb-'))) return MODULE_ID;
  return (
    moduleIds.find(id => {
      const low = id.toLowerCase();
      return words.some(w => w === low || w.startsWith(`${low}-`));
    }) ?? null
  );
}

/** A module id as a name segment. */
function moduleSlug(id: string): string {
  return id.toLowerCase().replace(/[^a-z0-9]+/g, '-');
}

function hotbar(path: readonly ElementInfo[]): string {
  if (find(path, e => has(e, 'slot'))) return 'module.core.hotbar.slot';
  return pick(`module.core.hotbar.${slug(attr(path, 'data-action'))}`, 'module.core.hotbar.other');
}

function sidebarTabs(path: readonly ElementInfo[]): string {
  if (attr(path, 'data-action') === 'toggleState') return 'module.core.sidebar.toggle';
  return pick(`module.core.sidebar.${slug(attr(path, 'data-tab'))}`, 'module.core.sidebar.other');
}

function sceneControls(path: readonly ElementInfo[]): string {
  const action = attr(path, 'data-action');
  if (action === 'tool') {
    return pick(`module.core.tool.${slug(attr(path, 'data-tool'))}`, 'module.core.tool.other');
  }
  return pick(
    `module.core.controls.${slug(attr(path, 'data-control'))}`,
    'module.core.controls.other'
  );
}

function combat(path: readonly ElementInfo[]): string {
  return pick(`module.core.combat.${slug(attr(path, 'data-action'))}`, 'module.core.combat.other');
}

function chatCard(path: readonly ElementInfo[]): string {
  return pick(`module.chat.card.${slug(attr(path, 'data-action'))}`, 'module.chat.card.other');
}

function directory(path: readonly ElementInfo[]): string {
  const action = attr(path, 'data-action');
  if (action === 'createEntry') return 'module.core.directory.create';
  if (action === 'createFolder' || action === 'toggleFolder') return 'module.core.directory.folder';
  if (find(path, e => has(e, 'directory-item'))) return 'module.core.directory.open-entry';
  return 'module.core.directory.other';
}

function sidebarContent(path: readonly ElementInfo[], tab: string): string {
  if (find(path, e => has(e, 'chat-message'))) return chatCard(path);
  if (tab === 'chat') {
    return pick(`module.core.chat.${slug(attr(path, 'data-action'))}`, 'module.core.chat.other');
  }
  if (tab === 'combat') return combat(path);
  if (tab === 'settings') return 'module.core.settings.button';
  return directory(path);
}

/** Which item section of a sheet the click was in. */
function sheetSection(path: readonly ElementInfo[]): string {
  if (find(path, e => 'data-favorite-id' in e.attrs)) return 'favorite';
  const tab = find(path, e => e.tag === 'section' && 'data-tab' in e.attrs)?.attrs['data-tab'];
  if (tab === 'inventory' || tab === 'features' || tab === 'spells') return tab;
  if (tab === 'details') return 'favorite';
  return 'other';
}

function sheetRoll(path: readonly ElementInfo[]): string {
  const type = attr(path, 'data-type');
  if (type === 'skill') {
    const key = attr(path, 'data-key');
    return pick(`module.sheet.skill.${slug(key)}`, 'module.sheet.skill.other');
  }
  if (type === 'ability') {
    const ability = slug(attr(path, 'data-ability'));
    const save = find(path, e => has(e, 'saving-throw')) !== null;
    const prefix = save ? 'module.sheet.save' : 'module.sheet.check';
    return pick(`${prefix}.${ability}`, `${prefix}.other`);
  }
  return pick(`module.sheet.roll.${slug(type)}`, 'module.sheet.roll.other');
}

const SHEET_ACTIONS: Readonly<Record<string, string>> = {
  use: '', // section-dependent, see below
  useFavorite: 'module.sheet.use.favorite',
  'activity-use': 'module.sheet.use.activity',
  showDocument: 'module.sheet.item.open',
  toggleExpand: 'module.sheet.item.expand',
  toggleDescription: 'module.sheet.item.expand',
  equip: 'module.sheet.item.equip',
  prepare: 'module.sheet.item.prepare',
  increase: 'module.sheet.item.quantity',
  decrease: 'module.sheet.item.quantity',
  toggleInspiration: 'module.sheet.inspiration',
  filter: 'module.sheet.filter',
  sort: 'module.sheet.filter',
  group: 'module.sheet.filter',
  clear: 'module.sheet.filter',
  currency: 'module.sheet.currency',
  toggleCondition: 'module.sheet.condition',
  toggle: 'module.sheet.effect',
  togglePip: 'module.sheet.pip',
  toggleDeathTray: 'module.sheet.pip',
  addDocument: 'module.sheet.add',
  changeMode: 'module.sheet.edit-mode',
};

function sheet(path: readonly ElementInfo[]): string {
  const action = attr(path, 'data-action');
  if (action === 'tab') {
    return pick(`module.sheet.tab.${slug(attr(path, 'data-tab'))}`, 'module.sheet.tab.other');
  }
  if (action === 'roll') return sheetRoll(path);
  if (action === 'rest') {
    return pick(`module.sheet.rest.${slug(attr(path, 'data-type'))}`, 'module.sheet.other');
  }
  if (action === 'use') {
    return pick(`module.sheet.use.${sheetSection(path)}`, 'module.sheet.use.other');
  }
  if (action !== undefined && action in SHEET_ACTIONS && SHEET_ACTIONS[action]) {
    return SHEET_ACTIONS[action];
  }
  return 'module.sheet.other';
}

function windowClick(
  path: readonly ElementInfo[],
  root: ElementInfo,
  ctx: ClickContext
): string | null {
  const header = find(path, e => has(e, 'window-header'));
  if (header) {
    return attr(path, 'data-action') === 'close'
      ? 'module.core.window.close'
      : 'module.core.window.header';
  }
  const owner = moduleOf(root, ctx.moduleIds);
  if (owner) {
    const name = `module.ext.${moduleSlug(owner)}.click`;
    return name;
  }
  // dnd5e's roll and activity dialogs (advantage, normal, disadvantage, use).
  if (has(root, 'roll-configuration') || has(root, 'activity-usage')) {
    return pick(
      `module.sheet.roll-dialog.${slug(attr(path, 'data-action'))}`,
      'module.sheet.roll-dialog.other'
    );
  }
  // Before the sheet check: dnd5e styles journals as `dnd5e2 sheet` too.
  if (has(root, 'journal-sheet') || has(root, 'journal-entry')) {
    return find(path, e => 'data-page-id' in e.attrs)
      ? 'module.core.journal.page'
      : 'module.core.journal.other';
  }
  if (has(root, 'dnd5e2') && has(root, 'sheet')) return sheet(path);
  if (has(root, 'dialog')) {
    return pick(
      `module.core.dialog.${slug(attr(path, 'data-action'))}`,
      'module.core.dialog.other'
    );
  }
  if (root.id === 'settings-config') return 'module.core.window.settings';
  if (has(root, 'macro-config') || has(root, 'macro-sheet')) {
    return 'module.core.window.macro-config';
  }
  if (has(root, 'compendium') || has(root, 'compendium-directory')) {
    return 'module.core.window.compendium';
  }
  return 'module.core.window.other';
}

/**
 * The control name for a click, or null for a click that is not counted (plain
 * space, the map). `path` runs from the clicked element up to the root.
 */
export function classifyClick(path: readonly ElementInfo[], ctx: ClickContext): string | null {
  if (path.length === 0 || !isControl(path)) return null;
  const byId = (id: string): boolean => path.some(e => e.id === id);
  if (byId('context-menu') || path.some(e => has(e, 'context-item'))) {
    return 'module.core.context-menu';
  }
  if (byId('hotbar')) return hotbar(path);
  if (byId('sidebar-tabs')) return sidebarTabs(path);
  if (byId('scene-controls')) return sceneControls(path);
  if (byId('scene-navigation')) {
    return attr(path, 'data-action') === 'viewScene'
      ? 'module.core.navigation.scene'
      : 'module.core.navigation.other';
  }
  if (byId('players')) return 'module.core.players.other';
  if (byId('token-hud')) {
    return pick(
      `module.core.token-hud.${slug(attr(path, 'data-action'))}`,
      'module.core.token-hud.other'
    );
  }
  // Popped-out sidebar tabs and the chat log outside #sidebar count the same way.
  const tab = find(path, e => has(e, 'sidebar-tab'))?.attrs['data-tab'];
  if (tab) return sidebarContent(path, slug(tab));
  if (find(path, e => has(e, 'chat-message'))) return chatCard(path);
  const root = find(path, e => has(e, 'application') || has(e, 'window-app'));
  if (root) return windowClick(path, root, ctx);
  return 'module.core.other';
}

/** The keybinding name of an action (`core.executeMacro3`), or null. */
export function keyName(namespace: string, action: string, moduleIds: readonly string[]): string {
  if (namespace === 'core' || namespace === 'dnd5e') {
    let id = slug(action);
    if (/^execute-macro\d$/.test(id)) id = 'execute-macro';
    else if (/^swap-macro-page\d$/.test(id)) id = 'swap-macro-page';
    else if (id.startsWith('pan-')) id = 'pan';
    else if (id.startsWith('zoom-')) id = 'zoom';
    return pick(`module.key.${namespace}.${id}`, 'module.key.other');
  }
  return moduleIds.includes(namespace)
    ? `module.ext.${moduleSlug(namespace)}.key`
    : 'module.key.other';
}

export interface PressedKey {
  code: string;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  metaKey: boolean;
}

interface KeyBindingEntry {
  key: string;
  modifiers?: readonly string[];
}

/**
 * The first keybinding the pressed keys match (`namespace.action` to
 * bindings, as in `game.keybindings.bindings`). Bindings on a bare modifier key
 * are skipped, or every shift press would count.
 */
export function matchKeybinding(
  pressed: PressedKey,
  bindings: Iterable<[string, readonly KeyBindingEntry[]]>
): [namespace: string, action: string] | null {
  if (/^(Shift|Control|Alt|Meta|Os)(Left|Right)$/.test(pressed.code)) return null;
  const held = new Set<string>();
  if (pressed.ctrlKey || pressed.metaKey) held.add('Control');
  if (pressed.shiftKey) held.add('Shift');
  if (pressed.altKey) held.add('Alt');
  for (const [id, entries] of bindings) {
    const dot = id.indexOf('.');
    if (dot < 0) continue;
    const match = entries.some(b => {
      if (b.key !== pressed.code) return false;
      const wanted = b.modifiers ?? [];
      return wanted.length === held.size && wanted.every(m => held.has(m));
    });
    if (match) return [id.slice(0, dot), id.slice(dot + 1)];
  }
  return null;
}

// ---------------------------------------------------------------------------
// Browser side
// ---------------------------------------------------------------------------

function describe(el: Element): ElementInfo {
  const attrs: Record<string, string> = {};
  for (const a of Array.from(el.attributes)) {
    if (a.name.startsWith('data-') || a.name === 'type') attrs[a.name] = a.value;
  }
  return {
    tag: el.tagName.toLowerCase(),
    id: el.id,
    classes: Array.from(el.classList),
    attrs,
  };
}

function elementPath(target: EventTarget | null): ElementInfo[] {
  const path: ElementInfo[] = [];
  let el = target instanceof Element ? target : null;
  while (el && el !== document.body && path.length < MAX_DEPTH) {
    path.push(describe(el));
    el = el.parentElement;
  }
  return path;
}

/** The few things this file reads from Foundry's globals and documents. */
interface FoundryGame {
  modules: { entries(): Iterable<[string, { active?: boolean }]> };
  keybindings: { bindings: Iterable<[string, readonly KeyBindingEntry[]]> };
}

interface AppLike {
  document?: { documentName?: string; type?: string };
  element?: Element;
}

interface UserLike {
  name?: unknown;
  isGM?: boolean;
}

const foundryGame = (): FoundryGame => game as unknown as FoundryGame;

function activeModuleIds(): string[] {
  return [...foundryGame().modules.entries()].filter(([, m]) => m.active).map(([id]) => id);
}

/**
 * The GM's automated Assistant GM browser and the TV (table viewer) user are
 * left out: they are not people choosing controls.
 */
export function isCountedUser(user: UserLike | null | undefined, webdriver: boolean): boolean {
  if (!user || isTableViewerUser(user)) return false;
  if (typeof user.name === 'string' && user.name.trim().toLowerCase() === 'assistant gm') {
    return false;
  }
  return !(webdriver && user.isGM === true);
}

function enabled(): boolean {
  try {
    if (game.settings.get(MODULE_ID, CLICK_COUNT_SETTING) === false) return false;
  } catch {
    return false;
  }
  return isCountedUser(game.user, navigator.webdriver === true);
}

function onClick(event: Event): void {
  try {
    if (!enabled()) return;
    const name = classifyClick(elementPath(event.target), { moduleIds: activeModuleIds() });
    if (name) usageRecorder.countControl(name);
  } catch (error) {
    console.warn(`[${MODULE_ID}] Click counting failed:`, error);
  }
}

function onKey(event: KeyboardEvent): void {
  try {
    if (event.repeat || !enabled()) return;
    const el = event.target instanceof HTMLElement ? event.target : null;
    if (el && (el.isContentEditable || el.closest('input, textarea, select, [contenteditable]'))) {
      return;
    }
    const match = matchKeybinding(event, foundryGame().keybindings.bindings);
    if (!match) return;
    usageRecorder.countControl(keyName(match[0], match[1], activeModuleIds()));
  } catch (error) {
    console.warn(`[${MODULE_ID}] Key counting failed:`, error);
  }
}

/** Sheet and module window openings, however they were opened. */
function onWindowRender(
  app: AppLike | undefined,
  _element: unknown,
  _context: unknown,
  options: { isFirstRender?: boolean } | undefined
): void {
  try {
    if (!options?.isFirstRender || !enabled()) return;
    const doc = app?.document;
    const kind = doc?.documentName;
    if (kind === 'Actor') {
      usageRecorder.countControl(
        pick(`module.sheet.open.${slug(doc?.type)}`, 'module.sheet.other'),
        'view'
      );
    } else if (kind === 'Item') {
      usageRecorder.countControl('module.sheet.open.item', 'view');
    } else if (kind === 'JournalEntry') {
      usageRecorder.countControl('module.sheet.open.journal', 'view');
    } else {
      const root = app?.element ? describe(app.element) : null;
      const owner = root ? moduleOf(root, activeModuleIds()) : null;
      if (owner) usageRecorder.countControl(`module.ext.${moduleSlug(owner)}.open`, 'view');
    }
  } catch (error) {
    console.warn(`[${MODULE_ID}] Window counting failed:`, error);
  }
}

let installed = false;

/** Install the listeners once per client. */
export function installClickCounting(): void {
  if (installed || typeof document === 'undefined') return;
  installed = true;
  // Capture phase: sheets and HUDs stop propagation on their own buttons.
  document.addEventListener('click', onClick, { capture: true, passive: true });
  window.addEventListener('keydown', onKey, { capture: true, passive: true });
  Hooks.on('renderApplicationV2', onWindowRender);
}
