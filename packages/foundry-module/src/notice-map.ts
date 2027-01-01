/**
 * Notice (I-231) on the GM's map: dragging the box for a new spot, and the yellow dashed boxes
 * that mark the spots. The boxes are drawn here on the GM's canvas only (the Region itself shows
 * only on the Region layer), so players see nothing. The "Notice" tab of a box opens its window;
 * dragging the tab moves the spot.
 */
import type { NoticeSpot } from '@gnuminator/shared';

import { MODULE_ID } from './constants.js';
import { snapBox, type Box } from './notice-model.js';
import { listSpots } from './notice-server.js';

const YELLOW = 0xf2d88a;

interface Point {
  x: number;
  y: number;
}

interface RegionDoc {
  id: string;
  name: string;
  shapes: Array<{
    type: string;
    x?: number;
    y?: number;
    width?: number;
    height?: number;
    toObject?(): Record<string, unknown>;
  }>;
  update(changes: Record<string, unknown>): Promise<unknown>;
}

/** The parts of Foundry's canvas and PIXI this file touches. */
interface Display {
  eventMode?: string;
  cursor?: string;
  hitArea?: unknown;
  position: { set(x: number, y: number): void; x: number; y: number };
  addChild(child: Display): Display;
  removeChildren(): Display[];
  destroy(options?: unknown): void;
  on(event: string, fn: (e: PointerLike) => void): Display;
  off(event: string, fn: (e: PointerLike) => void): Display;
  getLocalPosition?: unknown;
}
interface Graphics extends Display {
  lineStyle(width: number, color: number, alpha?: number): Graphics;
  moveTo(x: number, y: number): Graphics;
  lineTo(x: number, y: number): Graphics;
  beginFill(color: number, alpha?: number): Graphics;
  drawRect(x: number, y: number, w: number, h: number): Graphics;
  endFill(): Graphics;
  clear(): Graphics;
}
interface PointerLike {
  button?: number;
  getLocalPosition(target: unknown): Point;
  stopPropagation(): void;
}
interface PixiLike {
  Container: new () => Display;
  Graphics: new () => Graphics;
  Text: new (text: string, style: Record<string, unknown>) => Display;
  Rectangle: new (x: number, y: number, w: number, h: number) => unknown;
}

interface CanvasLike {
  ready?: boolean;
  stage?: Display;
  grid?: { size?: number };
  dimensions?: { rect?: { x: number; y: number; width: number; height: number } };
  scene?: {
    id: string;
    regions?: { contents: RegionDoc[]; get(id: string): RegionDoc | undefined };
  } | null;
}

const canvasNow = (): CanvasLike | undefined =>
  (globalThis as unknown as { canvas?: CanvasLike }).canvas;
const pixi = (): PixiLike => (globalThis as unknown as { PIXI: PixiLike }).PIXI;

/** The box of a Region drawn as one rectangle (the only shape this tool makes). */
export function regionBox(region: Pick<RegionDoc, 'shapes'>): Box | null {
  const shape = region.shapes[0];
  if (shape?.type !== 'rectangle') return null;
  const { x, y, width, height } = shape;
  return [x, y, width, height].every(v => typeof v === 'number')
    ? { x: x!, y: y!, width: width!, height: height! }
    : null;
}

function dashed(g: Graphics, box: Box): void {
  const dash = 14;
  const gap = 9;
  const sides: Array<[Point, Point]> = [
    [
      { x: box.x, y: box.y },
      { x: box.x + box.width, y: box.y },
    ],
    [
      { x: box.x + box.width, y: box.y },
      { x: box.x + box.width, y: box.y + box.height },
    ],
    [
      { x: box.x + box.width, y: box.y + box.height },
      { x: box.x, y: box.y + box.height },
    ],
    [
      { x: box.x, y: box.y + box.height },
      { x: box.x, y: box.y },
    ],
  ];
  g.lineStyle(4, YELLOW, 1);
  for (const [a, b] of sides) {
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    for (let at = 0; at < length; at += dash + gap) {
      const from = at / length;
      const to = Math.min(length, at + dash) / length;
      g.moveTo(a.x + (b.x - a.x) * from, a.y + (b.y - a.y) * from);
      g.lineTo(a.x + (b.x - a.x) * to, a.y + (b.y - a.y) * to);
    }
  }
}

let layer: Display | null = null;
let spots: NoticeSpot[] = [];
let spotsScene = '';
let openSpot: (regionId: string) => void = () => undefined;

function dropLayer(): void {
  layer?.destroy({ children: true });
  layer = null;
}

/** The box of a spot that is not saved yet (it has no Region). */
let pending: { sceneId: string; box: Box } | null = null;
/** A tab is being dragged: a redraw now would destroy what the pointer holds. */
let dragging = false;

export function showPendingBox(next: { sceneId: string; box: Box } | null): void {
  pending = next;
  drawNoticeBoxes();
}

/** Draw the boxes of the viewed scene from the spots already read. */
function drawNoticeBoxes(): void {
  if (dragging) return;
  dropLayer();
  const canvas = canvasNow();
  const scene = canvas?.scene;
  if (!game.user?.isGM || !canvas?.ready || !canvas.stage || !scene) return;
  const { Container, Graphics, Text } = pixi();
  layer = new Container();
  if (pending?.sceneId === scene.id) {
    const outline = new Graphics();
    dashed(outline, pending.box);
    layer.addChild(outline);
  }
  for (const spot of scene.id === spotsScene ? spots : []) {
    const region = scene.regions?.get(spot.regionId);
    const box = region ? regionBox(region) : null;
    if (!region || !box) continue;
    const group = new Container();
    const outline = new Graphics();
    dashed(outline, box);
    group.addChild(outline);
    const label = new Text(spot.used ? 'Notice (used)' : 'Notice', {
      fontFamily: 'Signika, sans-serif',
      fontSize: 22,
      fill: 0x1a1d1c,
    });
    const tab = new Container();
    const back = new Graphics();
    back
      .beginFill(YELLOW, 0.95)
      .drawRect(0, 0, spot.used ? 150 : 80, 30)
      .endFill();
    tab.addChild(back);
    label.position.set(8, 2);
    tab.addChild(label);
    tab.position.set(box.x, box.y - 32);
    tab.eventMode = 'static';
    tab.cursor = 'pointer';
    bindTab(tab, group, region, box);
    group.addChild(tab);
    layer.addChild(group);
  }
  canvas.stage.addChild(layer);
}

/** Click the tab: open the window. Drag it: move the box by whole grid squares. */
function bindTab(tab: Display, group: Display, region: RegionDoc, box: Box): void {
  tab.on('pointerdown', (event: PointerLike) => {
    if (event.button !== 0 && event.button !== undefined) return;
    event.stopPropagation();
    const stage = canvasNow()?.stage;
    if (!stage) return;
    const start = event.getLocalPosition(stage);
    let delta: Point = { x: 0, y: 0 };
    let dragged = false;
    const move = (e: PointerLike): void => {
      const now = e.getLocalPosition(stage);
      delta = { x: now.x - start.x, y: now.y - start.y };
      if (Math.hypot(delta.x, delta.y) > 8) dragged = true;
      if (dragged) group.position.set(delta.x, delta.y);
    };
    const up = (): void => {
      stage.off('globalpointermove', move);
      stage.off('pointerup', up);
      stage.off('pointerupoutside', up);
      dragging = false;
      if (!dragged) {
        drawNoticeBoxes();
        openSpot(region.id);
        return;
      }
      const size = canvasNow()?.grid?.size ?? 100;
      const x = Math.round((box.x + delta.x) / size) * size;
      const y = Math.round((box.y + delta.y) / size) * size;
      region
        .update({ shapes: [{ type: 'rectangle', ...box, x, y, rotation: 0 }] })
        .catch((error: unknown) => {
          console.warn(`[${MODULE_ID}] Could not move the Notice box:`, error);
          drawNoticeBoxes();
        });
    };
    dragging = true;
    stage.on('globalpointermove', move);
    stage.on('pointerup', up);
    stage.on('pointerupoutside', up);
  });
}

/** Read the viewed scene's spots from the server again and redraw. Quiet when it is not there. */
export async function refreshNoticeBoxes(): Promise<void> {
  const sceneId = canvasNow()?.scene?.id;
  if (!game.user?.isGM || !sceneId) return;
  try {
    const list = await listSpots(sceneId);
    if (canvasNow()?.scene?.id !== sceneId) return;
    spots = list;
    spotsScene = sceneId;
    drawNoticeBoxes();
  } catch (error) {
    console.warn(`[${MODULE_ID}] Could not read the Notice spots:`, error);
  }
}

/** The dashed boxes follow the scene and its Regions. */
export function installNoticeMap(open: (regionId: string) => void): void {
  openSpot = open;
  Hooks.on('canvasReady', () => void refreshNoticeBoxes());
  Hooks.on('canvasTearDown', () => {
    dragging = false;
    dropLayer();
  });
  Hooks.on('updateRegion', () => drawNoticeBoxes());
  Hooks.on('deleteRegion', () => drawNoticeBoxes());
  // An undone delete brings the Region back under the same id: its box returns.
  Hooks.on('createRegion', () => drawNoticeBoxes());
  // Only a Notice whisper can change a spot ("used"), not every roll in the chat.
  Hooks.on('createChatMessage', (message: unknown) => {
    const flags = (message as { flags?: Record<string, { notice?: unknown } | undefined> }).flags;
    if (flags?.[MODULE_ID]?.notice) void refreshNoticeBoxes();
  });
  // The server link can come after the canvas is ready.
  setTimeout(() => void refreshNoticeBoxes(), 5000);
}

let cancelPlacing: (() => void) | null = null;

/**
 * Let the GM drag a box on the map. Resolves with the snapped box, or null when it is cancelled
 * (right click or Escape).
 */
export function dragBox(): Promise<Box | null> {
  cancelPlacing?.();
  const canvas = canvasNow();
  const stage = canvas?.stage;
  const area = canvas?.dimensions?.rect;
  if (!canvas?.ready || !stage || !area) return Promise.resolve(null);
  const { Container, Graphics, Rectangle } = pixi();
  const cover = new Container();
  cover.eventMode = 'static';
  cover.cursor = 'crosshair';
  cover.hitArea = new Rectangle(area.x, area.y, area.width, area.height);
  const preview = new Graphics();
  cover.addChild(preview);
  stage.addChild(cover);

  return new Promise(resolve => {
    let from: Point | null = null;
    const finish = (box: Box | null): void => {
      cancelPlacing = null;
      globalThis.removeEventListener('keydown', key, true);
      cover.destroy({ children: true });
      resolve(box);
    };
    const key = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      finish(null);
    };
    const size = canvas.grid?.size ?? 100;
    cover.on('pointerdown', (e: PointerLike) => {
      e.stopPropagation();
      if (e.button === 2) return finish(null);
      from = e.getLocalPosition(stage);
    });
    cover.on('globalpointermove', (e: PointerLike) => {
      if (!from) return;
      const box = snapBox(from, e.getLocalPosition(stage), size);
      preview.clear();
      dashed(preview, box);
    });
    const release = (e: PointerLike): void => {
      if (from) finish(snapBox(from, e.getLocalPosition(stage), size));
    };
    cover.on('pointerup', release);
    cover.on('pointerupoutside', release);
    globalThis.addEventListener('keydown', key, true);
    cancelPlacing = (): void => finish(null);
  });
}
