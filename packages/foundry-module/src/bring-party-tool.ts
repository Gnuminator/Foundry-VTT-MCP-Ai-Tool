/**
 * The canvas side of "Bring the party here" (I-197): faded copies of the party follow the GM's
 * mouse, a small list ticks who comes, one click places them, Esc or a right click cancels.
 *
 * The copies are drawn on the GM's own canvas only and written nowhere, so no player sees them.
 * Placing and undoing are in `bring-party.ts`.
 */
import {
  partyEntries,
  placeParty,
  setTicked,
  spotsFor,
  undoPlacement,
  type Level,
  type PartyEntry,
  type Placed,
} from './bring-party.js';
import { MODULE_ID } from './constants.js';
import { toGmMessage } from './gm-message.js';
import type { GridLike, Point } from './party-place.js';

type Rec = Record<string, unknown>;

/** The parts of PIXI and Foundry the tool touches. */
interface Display {
  visible: boolean;
  width: number;
  height: number;
  alpha: number;
  position: { set(x: number, y: number): void };
  parent?: { removeChild(child: Display): void } | null;
  addChild(child: Display): void;
  destroy(options: { children: boolean }): void;
}
interface Ring extends Display {
  lineStyle(width: number, color: number, alpha: number): void;
  drawCircle(x: number, y: number, radius: number): void;
}
interface Dialog {
  render(options: { force: boolean }): Promise<unknown>;
  close(): Promise<unknown>;
  addEventListener(type: 'close', listener: () => void): void;
  element: HTMLElement;
}
interface ToolGlobals {
  PIXI: {
    Container: new () => Display;
    Graphics: new () => Ring;
    Sprite: new (texture: unknown) => Display;
  };
  foundry: {
    canvas: { loadTexture(src: string): Promise<unknown> };
    applications: {
      api: {
        DialogV2: (new (options: Rec) => Dialog) & { wait(options: Rec): Promise<unknown> };
      };
    };
  };
  Hooks: {
    on(hook: string, fn: () => void): number;
    off(hook: string, id: number): void;
  };
  canvas?: {
    ready?: boolean;
    scene?: Rec;
    // `base` stays finite; `bottom` is -Infinity on a level without one.
    level?: { id?: string; elevation?: { base?: number } };
    mousePosition?: Point;
    tokens?: { controlled: { id: string }[] };
    app: { view: EventTarget };
    interface: Display;
    canvasCoordinatesFromClient(point: Point): Point;
  };
}
const g = (): ToolGlobals => globalThis as unknown as ToolGlobals;

const RING_COLOR = 0x3399ff;
/** A right button that moved less than this is a click; more is a pan. */
const CLICK_SLOP = 8;

interface Session {
  cancel(): void;
}

let session: Session | null = null;

const escape = (value: string): string =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function listContent(entries: readonly PartyEntry[]): string {
  const rows = entries
    .map(
      entry =>
        `<label class="bring-party-row${entry.ownerKey ? ' summon' : ''}">` +
        `<input type="checkbox" data-key="${escape(entry.key)}"${entry.ticked ? ' checked' : ''}>` +
        `<span>${escape(entry.name)}</span>${entry.tokenId ? '' : '<em>will be added</em>'}</label>`
    )
    .join('');
  return (
    '<div class="mcp-bring-party">' +
    `${rows}<p>Click the map to place them. Esc or right-click cancels.</p></div>`
  );
}

/** One faded copy: the token's art and a blue ring, drawn on the GM's own canvas. */
async function ghost(entry: PartyEntry, size: number): Promise<Display> {
  const { PIXI, foundry } = g();
  const holder = new PIXI.Container();
  const w = entry.footprint.w * size;
  const h = entry.footprint.h * size;
  if (entry.image) {
    try {
      const texture = await foundry.canvas.loadTexture(entry.image);
      if (texture) {
        const sprite = new PIXI.Sprite(texture);
        sprite.width = w;
        sprite.height = h;
        sprite.alpha = 0.55;
        holder.addChild(sprite);
      }
    } catch (error) {
      console.warn(`[${MODULE_ID}] No picture for ${entry.name}:`, error);
    }
  }
  const ring = new PIXI.Graphics();
  ring.lineStyle(Math.max(2, size * 0.04), RING_COLOR, 0.9);
  ring.drawCircle(w / 2, h / 2, Math.min(w, h) / 2);
  holder.addChild(ring);
  holder.visible = false;
  return holder;
}

function viewedLevel(): Level | null {
  const level = g().canvas?.level;
  if (!level?.id) return null;
  return { id: level.id, elevation: level.elevation?.base ?? 0 };
}

async function afterPlacing(placed: Placed): Promise<void> {
  if (placed.left.length > 0) {
    ui.notifications.warn(`No free room for ${placed.left.join(', ')}.`);
  }
  if (placed.moved.length === 0 && placed.added.length === 0) return;
  const answer = await g().foundry.applications.api.DialogV2.wait({
    window: { title: 'Bring the party here' },
    content: '<p>The party is here.</p>',
    buttons: [
      { action: 'undo', label: 'Undo', icon: 'fa-solid fa-rotate-left' },
      { action: 'ok', label: 'OK', default: true },
    ],
    rejectClose: false,
  });
  if (answer !== 'undo') return;
  await undoPlacement(placed);
  ui.notifications.info('The party is back where it was.');
}

/** Start the tool; a second click on the toolbar button puts it away. */
export async function openBringPartyHere(): Promise<void> {
  if (!game.user?.isGM) return;
  if (session) {
    session.cancel();
    return;
  }
  const { canvas, foundry, PIXI, Hooks } = g();
  if (!canvas?.ready || !canvas.scene) {
    ui.notifications.warn('Open a map first.');
    return;
  }
  const scene = canvas.scene;
  const grid = scene.grid as GridLike;
  const warnings: string[] = [];
  const selected = (canvas.tokens?.controlled ?? []).map(t => t.id);
  const entries = partyEntries(scene, grid, selected, warnings);
  if (entries.length === 0) {
    ui.notifications.warn(
      'No party to bring: make a group actor with the player characters in it.'
    );
    return;
  }
  for (const warning of warnings) ui.notifications.warn(warning);

  const layer = new PIXI.Container();
  const ghosts = new Map<string, Display>();
  let at: Point = { x: canvas.mousePosition?.x ?? 0, y: canvas.mousePosition?.y ?? 0 };
  let done = false;
  let frame = 0;

  const draw = (): void => {
    frame = 0;
    const spots = spotsFor(scene, entries, at);
    for (const [key, holder] of ghosts) {
      const spot = spots.get(key);
      holder.visible = !!spot;
      if (spot) holder.position.set(spot.x, spot.y);
    }
  };
  const redraw = (): void => {
    frame ||= requestAnimationFrame(draw);
  };

  const dialog = new foundry.applications.api.DialogV2({
    window: { title: 'Bring the party here' },
    position: { width: 280, left: 90, top: 80 },
    content: listContent(entries),
    buttons: [{ action: 'cancel', label: 'Cancel' }],
  });

  const onCanvas = (event: Event): boolean => event.target === canvas.app.view;
  const point = (event: PointerEvent): Point =>
    canvas.canvasCoordinatesFromClient({ x: event.clientX, y: event.clientY });
  let rightDown: Point | null = null;

  const move = (event: PointerEvent): void => {
    if (!onCanvas(event)) return;
    at = point(event);
    redraw();
  };
  const down = (event: PointerEvent): void => {
    if (!onCanvas(event)) return;
    if (event.button === 2) rightDown = { x: event.clientX, y: event.clientY };
    if (event.button !== 0) return;
    // Foundry never sees this click, so no token is picked or dragged by it.
    event.preventDefault();
    event.stopImmediatePropagation();
    at = point(event);
    const chosen = entries.map(entry => ({ ...entry }));
    // A click that can place nobody keeps the tool and its ticks.
    if (spotsFor(scene, chosen, at).size === 0) {
      ui.notifications.warn(
        chosen.some(e => e.ticked) ? 'No free room there.' : 'Nobody is ticked.'
      );
      return;
    }
    stop();
    placeParty(scene, chosen, at, viewedLevel())
      .then(afterPlacing)
      .catch(error => {
        console.error(`[${MODULE_ID}] Could not bring the party:`, error);
        ui.notifications.error(toGmMessage('bring the party here', error));
      });
  };
  const up = (event: PointerEvent): void => {
    if (event.button !== 2 || !rightDown) return;
    const moved = Math.hypot(event.clientX - rightDown.x, event.clientY - rightDown.y);
    rightDown = null;
    if (moved < CLICK_SLOP && onCanvas(event)) stop();
  };
  const key = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopImmediatePropagation();
    stop();
  };

  function stop(): void {
    if (done) return;
    done = true;
    session = null;
    if (frame) cancelAnimationFrame(frame);
    window.removeEventListener('pointermove', move, true);
    window.removeEventListener('pointerdown', down, true);
    window.removeEventListener('pointerup', up, true);
    window.removeEventListener('keydown', key, true);
    Hooks.off('canvasTearDown', tearDown);
    layer.parent?.removeChild(layer);
    layer.destroy({ children: true });
    void dialog.close();
  }
  const tearDown = Hooks.on('canvasTearDown', () => stop());
  session = { cancel: stop };

  await dialog.render({ force: true });
  dialog.addEventListener('close', () => stop());
  dialog.element.addEventListener('change', (event: Event) => {
    const box = event.target as HTMLInputElement;
    if (!box.dataset.key) return;
    setTicked(entries, box.dataset.key, box.checked);
    for (const other of dialog.element.querySelectorAll('input[data-key]')) {
      const input = other as HTMLInputElement;
      input.checked = entries.find(e => e.key === input.dataset.key)?.ticked ?? false;
    }
    redraw();
  });

  for (const entry of entries) {
    const holder = await ghost(entry, grid.size);
    if (done) return;
    ghosts.set(entry.key, holder);
    layer.addChild(holder);
  }
  canvas.interface.addChild(layer);
  window.addEventListener('pointermove', move, true);
  window.addEventListener('pointerdown', down, true);
  window.addEventListener('pointerup', up, true);
  window.addEventListener('keydown', key, true);
  redraw();
}
