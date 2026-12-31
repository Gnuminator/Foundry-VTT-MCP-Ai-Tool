/**
 * The "Fight here" window (I-193): every creature on the scene with a tick box, the party and what
 * the party can see ticked (or exactly the selected tokens), then **Set up the fight** puts the
 * ticked ones in one encounter and rolls for the monsters. Players roll their own, and the GM
 * starts with Foundry's **Start Combat** as before. Ticked tokens get an orange ring that only
 * this browser draws.
 *
 * {@link renderFightHtml} is pure; {@link setUpFight} and the collecting of tokens talk to Foundry.
 */
import { escapeHtml } from './ai-changes-model.js';
import { MODULE_ID } from './constants.js';
import { findEmptyEncounter } from './fight-guards.js';
import {
  centreOf,
  fightRows,
  REASON_WORDS,
  type FightGrid,
  type FightRow,
  type FightToken,
  type Point,
} from './fight-here.js';
import { canOpenGmWindow, createPanelWindow } from './gm-windows.js';
import { wallsOf } from './scene-walls.js';

export const FIGHT_HERE_TITLE = 'Fight here';
export const FIGHT_HERE_ICON = 'fa-solid fa-list-check';

const RUNNING_MESSAGE =
  'A fight is already running. End it first, or add creatures with the crossed swords.';
const NOTHING_TICKED_MESSAGE = 'Tick at least one creature.';

type Rec = Record<string, unknown>;

interface TokenDocLike {
  id: string;
  name?: string | null;
  x: number;
  y: number;
  width?: number;
  height?: number;
  elevation?: number;
  level?: string | null;
  hidden?: boolean;
  actorId?: string | null;
  flags?: Record<string, Record<string, unknown> | undefined>;
  actor?: {
    type?: string;
    hasPlayerOwner?: boolean;
    statuses?: { has(id: string): boolean };
    system?: { attributes?: { hp?: { value?: number; max?: number } } };
    flags?: Record<string, Record<string, unknown> | undefined>;
  } | null;
}

interface SceneLike {
  id: string;
  name?: string | null;
  grid?: { size?: number; distance?: number; units?: string };
  tokens?: { contents?: TokenDocLike[] };
}

interface CombatantLike {
  id?: string;
  tokenId?: string | null;
  isNPC?: boolean;
  initiative?: number | null;
  actor?: { type?: string; hasPlayerOwner?: boolean } | null;
}

interface CombatDocLike {
  id?: string;
  active?: boolean;
  round?: number;
  started?: boolean;
  combatants?: { size?: number; contents?: CombatantLike[] };
  activate?(options?: Record<string, unknown>): Promise<unknown>;
  createEmbeddedDocuments(
    type: string,
    data: Rec[],
    options?: Rec
  ): Promise<Array<{ id?: string }>>;
  rollInitiative(ids: string[]): Promise<unknown>;
}

interface CanvasLike {
  scene?: SceneLike | null;
  tokens?: {
    controlled?: Array<{ id: string }>;
    get?(id: string): { center?: Point; w?: number; h?: number } | undefined;
  };
  interface?: { addChild(child: unknown): unknown };
}

const canvasNow = (): CanvasLike | undefined => (globalThis as { canvas?: CanvasLike }).canvas;

/** Creature actor types; a party group, encounter or vehicle is not ticked here. */
const CREATURES = new Set(['character', 'npc']);

/** What the rule needs to know about one token; null for tokens that are not creatures. */
export function toFightToken(doc: TokenDocLike): FightToken | null {
  const actor = doc.actor;
  if (!actor || !CREATURES.has(actor.type ?? '')) return null;
  // Item Piles drops loot as tokens with an actor.
  const pile = doc.flags?.['item-piles'] ?? actor.flags?.['item-piles'];
  if ((pile?.data as { enabled?: unknown } | undefined)?.enabled === true) return null;
  const practice = doc.flags?.[MODULE_ID]?.practice === true;
  const isParty = actor.type === 'character' && (actor.hasPlayerOwner === true || practice);
  const hp = actor.system?.attributes?.hp;
  const down =
    actor.statuses?.has('dead') === true ||
    (typeof hp?.value === 'number' && Number(hp.max) > 0 && hp.value <= 0);
  return {
    id: doc.id,
    name: doc.name || 'Unknown',
    x: doc.x,
    y: doc.y,
    width: doc.width ?? 1,
    height: doc.height ?? 1,
    elevation: doc.elevation ?? 0,
    level: typeof doc.level === 'string' && doc.level ? doc.level : null,
    hidden: doc.hidden === true,
    invisible: actor.statuses?.has('invisible') === true,
    isParty,
    down,
  };
}

/** The rows of the scene on the canvas, for the tokens selected when the window opened. */
export function sceneRows(scene: SceneLike, selected: readonly string[]): FightRow[] {
  const docs = scene.tokens?.contents ?? [];
  const byId = new Map(docs.map(d => [d.id, d]));
  const tokens = docs.map(toFightToken).filter((t): t is FightToken => t !== null);
  const grid: FightGrid = {
    size: scene.grid?.size ?? 100,
    distance: scene.grid?.distance ?? 5,
    units: scene.grid?.units,
  };
  return fightRows({
    tokens,
    selected,
    grid,
    sees: (viewer, to) => {
      const walls = wallsOf(
        scene as unknown as Rec,
        byId.get(viewer.id) as unknown as Rec,
        'sight'
      );
      return !walls.blocked(centreOf(viewer, grid.size), to);
    },
  });
}

/** The encounters shown for the scene in view. */
function encounters(): CombatDocLike[] {
  return (game.combats as unknown as { combats?: CombatDocLike[] } | undefined)?.combats ?? [];
}

const isRunning = (c: CombatDocLike): boolean => c.started === true || Number(c.round ?? 0) > 0;

/** A fight that has begun, which "Fight here" leaves alone. */
function runningFight(): CombatDocLike | null {
  return encounters().find(c => isRunning(c) && (c.combatants?.size ?? 0) > 0) ?? null;
}

/** The encounter to fill: one being set up, else an empty one; null when a new one is needed. */
function encounterToFill(): CombatDocLike | null {
  const viewed = (game.combats as unknown as { viewed?: CombatDocLike | null }).viewed;
  const waiting = encounters().filter(c => !isRunning(c) && (c.combatants?.size ?? 0) > 0);
  if (viewed && waiting.some(c => c.id === viewed.id)) return viewed;
  return waiting[0] ?? findEmptyEncounter(encounters());
}

/** The token ids already in an encounter. */
function tokensIn(combat: CombatDocLike | null): Set<string> {
  return new Set((combat?.combatants?.contents ?? []).map(c => c.tokenId ?? ''));
}

export interface FightView {
  sceneName: string;
  rows: Array<FightRow & { checked: boolean; inFight: boolean }>;
  /** Why the button is off (a running fight). */
  blocked: string | null;
}

const WHY = (reason: FightRow['reason']): string => (reason ? REASON_WORDS[reason] : '');

export function renderFightHtml(view: FightView): string {
  const item = (row: FightView['rows'][number]): string => {
    const notes = [
      row.isParty ? 'hero' : '',
      row.hidden && row.checked ? 'joins hidden' : '',
      row.down && row.reason !== 'down' ? '0 hit points' : '',
      row.inFight ? 'already in the fight' : '',
      !row.ticked ? WHY(row.reason) : '',
    ].filter(Boolean);
    const id = escapeHtml(row.id);
    return `<li class="fmb-gm-row fmb-fight-row" data-token="${id}">
      <label class="fmb-fight-label">
        <input type="checkbox" data-action="fightTick" data-token="${id}" name="t-${id}"${row.checked ? ' checked' : ''}${row.inFight ? ' disabled' : ''}>
        <span class="fmb-gm-main"><strong>${escapeHtml(row.name)}</strong>${notes.length ? ` <span class="fmb-gm-muted">${escapeHtml(notes.join(', '))}</span>` : ''}</span>
      </label>
    </li>`;
  };
  const top = view.rows.filter(r => r.ticked);
  const rest = view.rows.filter(r => !r.ticked);
  if (!view.rows.length) {
    return '<p class="fmb-ai-notice fmb-gm-empty">There are no creatures on this scene.</p>';
  }
  const selection = rest.some(r => r.reason === 'notSelected');
  const restTitle = selection ? 'Not selected' : 'Not in sight of the party';
  const list = (rows: FightView['rows']): string =>
    `<ul class="fmb-ai-list fmb-gm-list">${rows.map(item).join('')}</ul>`;
  const count = view.rows.filter(r => r.checked && !r.inFight).length;
  return `${view.blocked ? `<p class="fmb-ai-notice">${escapeHtml(view.blocked)}</p>` : ''}
    <div class="fmb-fight-lists">
      <h3 class="fmb-fight-head">In the fight</h3>
      ${top.length ? list(top) : '<p class="fmb-gm-muted">Nobody. Tick the ones that fight.</p>'}
      ${rest.length ? `<h3 class="fmb-fight-head">${restTitle}</h3>${list(rest)}` : ''}
    </div>
    <div class="fmb-ai-toolbar">
      <span class="fmb-gm-muted">${count} to add</span>
      <button type="button" class="fmb-ai-btn" data-action="fightSetUp"${view.blocked || count === 0 ? ' disabled' : ''}>Set up the fight</button>
    </div>`;
}

/** What the GM selected when opening the window, and what they ticked or unticked since. */
let selection: string[] = [];
let overrides = new Map<string, boolean>();
/** The scene the selection and the ticks were made on. */
let openedScene: string | null = null;
/** What the window shows now; the button acts on exactly this. */
let drawn: FightView | null = null;
let settingUp = false;
let rings: { clear(): unknown; destroy(): void; [key: string]: unknown } | null = null;
let pointed: string | null = null;

function currentView(): FightView {
  const scene = canvasNow()?.scene;
  if (!scene) return { sceneName: '', rows: [], blocked: null };
  const inFight = tokensIn(encounterToFill());
  if (scene.id !== openedScene) {
    // Another scene than the one the window was opened on: its selection and ticks do not apply.
    openedScene = scene.id;
    selection = [];
    overrides = new Map();
  }
  return {
    sceneName: scene.name ?? '',
    blocked: runningFight() ? RUNNING_MESSAGE : null,
    rows: sceneRows(scene, selection).map(row => ({
      ...row,
      inFight: inFight.has(row.id),
      checked: inFight.has(row.id) || (overrides.get(row.id) ?? row.ticked),
    })),
  };
}

/** The rows last drawn, with the ticks made since; what the GM sees is what gets added. */
async function setUpFromWindow(): Promise<void> {
  if (settingUp || !canOpenGmWindow() || !drawn) return;
  if (canvasNow()?.scene?.id !== openedScene) {
    panel.redraw();
    return;
  }
  settingUp = true;
  try {
    const view: FightView = {
      ...drawn,
      blocked: runningFight() ? RUNNING_MESSAGE : null,
      rows: drawn.rows.map(r => ({
        ...r,
        checked: r.inFight || (overrides.get(r.id) ?? r.ticked),
      })),
    };
    if (await setUpFight(view)) await panel.close();
  } finally {
    settingUp = false;
  }
}

interface GraphicsLike {
  lineStyle(width: number, colour: number, alpha?: number): unknown;
  drawCircle(x: number, y: number, radius: number): unknown;
  clear(): unknown;
  destroy(): void;
  eventMode?: string;
  [key: string]: unknown;
}

function clearRings(): void {
  if (!rings) return;
  try {
    rings.destroy();
  } catch {
    // The canvas took it down already.
  }
  rings = null;
}

/** Orange rings on the ticked tokens (and a white one on the name pointed at), this browser only. */
function drawRings(view: FightView): void {
  const canvas = canvasNow();
  const Graphics = (globalThis as { PIXI?: { Graphics?: new () => GraphicsLike } }).PIXI?.Graphics;
  if (!canvas?.interface || !Graphics) return;
  clearRings();
  const g = new Graphics();
  g.eventMode = 'none';
  for (const row of view.rows) {
    const token = canvas.tokens?.get?.(row.id);
    if (!token?.center) continue;
    const radius = (Math.max(token.w ?? 100, token.h ?? 100) / 2) * 1.08;
    if (row.id === pointed) {
      g.lineStyle(8, 0xffffff, 1);
      g.drawCircle(token.center.x, token.center.y, radius + 8);
    }
    if (row.checked) {
      g.lineStyle(6, 0xff8c00, 1);
      g.drawCircle(token.center.x, token.center.y, radius);
    }
  }
  rings = g;
  canvas.interface.addChild(g);
}

const pointerBound = new WeakSet<HTMLElement>();

function bindPointing(content: HTMLElement): void {
  if (pointerBound.has(content)) return;
  pointerBound.add(content);
  const point = (id: string | null): void => {
    if (id === pointed) return;
    pointed = id;
    drawRings(drawn ?? currentView());
  };
  content.addEventListener('mouseover', event => {
    const row = (event.target as HTMLElement).closest<HTMLElement>('li[data-token]');
    point(row?.dataset.token ?? null);
  });
  content.addEventListener('mouseleave', () => point(null));
}

/** Put the ticked tokens in one encounter and roll initiative for the monsters. */
export async function setUpFight(view: FightView): Promise<boolean> {
  const scene = canvasNow()?.scene;
  if (!scene) return false;
  if (view.blocked) {
    ui.notifications.warn(view.blocked);
    return false;
  }
  const picked = view.rows.filter(r => r.checked && !r.inFight);
  if (!picked.length) {
    ui.notifications.warn(NOTHING_TICKED_MESSAGE);
    return false;
  }
  const docs = new Map((scene.tokens?.contents ?? []).map(d => [d.id, d]));
  let combat = encounterToFill();
  if (!combat) {
    const Combat = (
      CONFIG as unknown as { Combat: { documentClass: { create(d: Rec): Promise<CombatDocLike> } } }
    ).Combat.documentClass;
    combat = await Combat.create({ scene: scene.id, active: true });
  } else if (!combat.active) {
    await combat.activate?.({ render: false });
  }
  const data = picked.map(row => {
    const doc = docs.get(row.id);
    return {
      tokenId: row.id,
      sceneId: scene.id,
      actorId: doc?.actorId ?? null,
      hidden: doc?.hidden === true,
    };
  });
  // The GM ticked the hidden ones on purpose: the question of the crossed swords is not asked.
  const created = await combat.createEmbeddedDocuments('Combatant', data, {
    [MODULE_ID]: { hiddenAsked: true },
  });
  const ids = new Set(created.map(c => c.id));
  const monsters = (combat.combatants?.contents ?? [])
    .filter(
      c =>
        ids.has(c.id) &&
        c.initiative === null &&
        c.actor?.type !== 'character' &&
        c.actor?.hasPlayerOwner !== true
    )
    .map(c => c.id as string);
  if (monsters.length) await combat.rollInitiative(monsters);
  (ui as unknown as { combat?: { render(o: object): unknown } }).combat?.render({ combat });
  (ui as unknown as { sidebar?: { changeTab(t: string, g: string): void } }).sidebar?.changeTab(
    'combat',
    'primary'
  );
  return true;
}

const panel = createPanelWindow({
  id: 'fmb-gm-fight-here',
  title: FIGHT_HERE_TITLE,
  icon: FIGHT_HERE_ICON,
  width: 380,
  height: 520,
  left: 90,
  top: 40,
  hooks: [
    'createToken',
    'updateToken',
    'deleteToken',
    'createCombat',
    'updateCombat',
    'deleteCombat',
    'createCombatant',
    'deleteCombatant',
    'canvasReady',
    'createWall',
    'updateWall',
    'deleteWall',
    'createActiveEffect',
    'deleteActiveEffect',
    'updateActor',
  ],
  render: () => {
    drawn = currentView();
    drawRings(drawn);
    return renderFightHtml(drawn);
  },
  bindContent: bindPointing,
  onClose: () => {
    pointed = null;
    clearRings();
  },
  actions: {
    fightTick: target => {
      const id = target.dataset.token;
      if (!id) return;
      overrides.set(id, (target as HTMLInputElement).checked);
      panel.redraw();
    },
    fightSetUp: () => setUpFromWindow(),
  },
});

/** Open the window for the tokens selected right now. */
export async function openFightHereWindow(): Promise<boolean> {
  selection = (canvasNow()?.tokens?.controlled ?? []).map(t => t.id);
  overrides = new Map();
  openedScene = canvasNow()?.scene?.id ?? null;
  pointed = null;
  const opened = await panel.open();
  // An already open window is redrawn for the new selection.
  if (opened) panel.redraw();
  return opened;
}

/** Forget the window (tests). */
export const resetFightHereForTests = (): void => {
  panel.reset();
  selection = [];
  overrides = new Map();
  openedScene = null;
  drawn = null;
  settingUp = false;
  rings = null;
};

/** The token HUD button beside the crossed swords (`renderTokenHUD`). */
export function addFightHereButton(element: HTMLElement): void {
  if (!canOpenGmWindow()) return;
  const swords = element.querySelector<HTMLElement>('[data-action="combat"]');
  if (!swords || element.querySelector('[data-action="fmbFightHere"]')) return;
  const button = element.ownerDocument.createElement('button');
  button.type = 'button';
  button.className = 'control-icon';
  button.dataset.action = 'fmbFightHere';
  button.dataset.tooltip = FIGHT_HERE_TITLE;
  button.setAttribute('aria-label', FIGHT_HERE_TITLE);
  button.innerHTML = `<i class="${FIGHT_HERE_ICON}" inert></i>`;
  button.addEventListener('click', event => {
    event.preventDefault();
    void openFightHereWindow();
  });
  swords.after(button);
}

/** Put the button on every token HUD. */
export function registerFightHereButton(): void {
  Hooks.on('renderTokenHUD', (_app: unknown, element: unknown) => {
    if (element instanceof HTMLElement) addFightHereButton(element);
  });
}
