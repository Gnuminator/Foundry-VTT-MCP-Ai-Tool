/**
 * The "Notice" GM window (I-231): the GM drags a box where the characters will stand, then fills
 * in one sentence. The party stands on the difficulty line with their real passive scores; dragging
 * the line lights up the names that would notice. The spot is saved on the AI Tool server; Foundry
 * holds only a plain Region with a neutral name, so Undo (or "Remove spot") takes it away.
 */
import { MODULE_ID } from './constants.js';
import { createPanelWindow } from './gm-windows.js';
import { showNoticeCard } from './notice-card.js';
import { dragBox, refreshNoticeBoxes, regionBox } from './notice-map.js';
import {
  NOTICE_DEFAULT_DC,
  nextAreaName,
  notices,
  renderNoticeHtml,
  renderLine,
  whoText,
  type NoticeCharacter,
  type NoticeDraft,
} from './notice-model.js';
import { listSpots, removeSpot, saveSpot } from './notice-server.js';
import { isPartyMember, type PartyActorLike } from './party-window.js';
import { bindFields } from './window-fields.js';

interface ActorLike extends PartyActorLike {
  system?: PartyActorLike['system'] & { skills?: { inv?: { passive?: unknown } } };
}

interface SceneLike {
  id: string;
  regions: { contents: Array<{ id: string; name: string; shapes: never[] }> };
  createEmbeddedDocuments(
    type: string,
    data: Array<Record<string, unknown>>
  ): Promise<Array<{ id: string }>>;
  deleteEmbeddedDocuments(type: string, ids: string[]): Promise<unknown>;
}

function viewedScene(): SceneLike | null {
  return (
    ((globalThis as unknown as { canvas?: { scene?: SceneLike | null } }).canvas?.scene ?? null) ||
    null
  );
}

export function partyCharacters(): NoticeCharacter[] {
  const out: NoticeCharacter[] = [];
  for (const actor of game.actors as unknown as Iterable<ActorLike>) {
    if (!isPartyMember(actor) || !actor.id) continue;
    const prc = actor.system?.skills?.prc?.passive;
    const inv = actor.system?.skills?.inv?.passive;
    out.push({
      id: actor.id,
      name: actor.name ?? 'Unknown',
      prc: typeof prc === 'number' ? prc : 0,
      inv: typeof inv === 'number' ? inv : 0,
    });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

let draft: NoticeDraft | null = null;
let problem = '';

/** Update the line, the sentence and the number while the slider moves, without a redraw. */
function paint(content: HTMLElement): void {
  if (!draft) return;
  const characters = partyCharacters();
  const line = content.querySelector('.fmb-notice-line');
  if (line) line.outerHTML = renderLine(characters, draft);
  const who = content.querySelector('.fmb-notice-who');
  if (who) who.textContent = whoText(characters, draft);
  const dc = content.querySelector<HTMLInputElement>('input[data-field="dc"]');
  if (dc && dc !== content.ownerDocument.activeElement) dc.value = String(draft.dc);
  const slider = content.querySelector<HTMLInputElement>('input[data-field="slider"]');
  if (slider && slider !== content.ownerDocument.activeElement) slider.value = String(draft.dc);
}

/** Keep what the GM types in the draft; a change of rule redraws the window. */
export function setNoticeField(field: string, value: string | boolean): 'redraw' | 'paint' | null {
  if (!draft) return null;
  if (field === 'named') {
    draft.named = value === true;
    return 'redraw';
  }
  if (field === 'only') draft.only = String(value);
  else if (field === 'sense') draft.sense = value === 'inv' ? 'inv' : 'prc';
  else if (field === 'dc' || field === 'slider') {
    const dc = Number(value);
    if (!Number.isInteger(dc) || dc < 1) return null;
    draft.dc = dc;
  } else if (field === 'text') {
    draft.text = String(value);
    return null;
  } else return null;
  return 'paint';
}

function bindContent(content: HTMLElement): void {
  bindFields(content, (field, _position, value) => {
    const effect = setNoticeField(field, value);
    if (effect === 'redraw') panel.redraw();
    else if (effect === 'paint') paint(content);
  });
}

/** The spot as the server keeps it, or an error naming what is missing. */
function spotFromDraft(d: NoticeDraft): Parameters<typeof saveSpot>[0] {
  const character = partyCharacters().find(c => c.id === d.only);
  if (d.named && !character) throw new Error('Pick the character who notices it');
  return {
    sceneId: d.sceneId,
    regionId: d.regionId,
    sense: d.sense,
    dc: d.dc,
    text: d.text,
    ...(d.named && character ? { only: character.id, onlyName: character.name } : {}),
  };
}

export async function saveNotice(): Promise<void> {
  if (!draft) return;
  if (!draft.text.trim()) {
    ui.notifications.warn('Write what they notice first.');
    return;
  }
  await saveSpot(spotFromDraft(draft));
  draft.saved = true;
  delete draft.used;
  const nobody = !partyCharacters().some(c => notices(c, draft!));
  ui.notifications.info(
    nobody ? 'Spot saved. Nobody would notice it today.' : 'Spot saved. Undo in Changes removes it.'
  );
  await refreshNoticeBoxes();
  panel.redraw();
}

export async function removeNotice(): Promise<void> {
  if (!draft) return;
  const scene = viewedScene();
  if (scene?.id !== draft.sceneId) {
    ui.notifications.warn('Go to the scene of this spot first.');
    return;
  }
  const { regionId, sceneId, saved } = draft;
  if (saved) await removeSpot(sceneId, regionId);
  if (scene.regions.contents.some(r => r.id === regionId)) {
    await scene.deleteEmbeddedDocuments('Region', [regionId]);
  }
  draft = null;
  await refreshNoticeBoxes();
  await panel.close();
}

/** Put the card on the GM's own screen. */
export function testNotice(): void {
  if (!draft) return;
  if (!draft.text.trim()) {
    ui.notifications.warn('Write what they notice first.');
    return;
  }
  showNoticeCard(draft.text.trim(), '');
}

const panel = createPanelWindow({
  id: 'fmb-gm-notice',
  title: 'Notice',
  icon: 'fa-solid fa-eye',
  width: 420,
  height: 540,
  left: 100,
  top: 80,
  hooks: ['updateActor', 'createActor', 'deleteActor', 'deleteRegion'],
  render: () => {
    if (draft && !viewedScene()?.regions.contents.some(r => r.id === draft!.regionId)) {
      return renderNoticeHtml(null, [], 'This spot is gone, or it is on another scene.');
    }
    return renderNoticeHtml(draft, partyCharacters(), problem);
  },
  bindContent,
  actions: {
    noticeSave: () => saveNotice(),
    noticeTest: () => testNotice(),
    noticeRemove: () => removeNotice(),
  },
});

async function show(): Promise<boolean> {
  const opened = await panel.open();
  if (opened) panel.redraw();
  return opened;
}

/** The toolbar button: drag a box, then fill in the sentence. */
export async function startNotice(): Promise<void> {
  const scene = viewedScene();
  if (!scene) {
    ui.notifications.warn('Open a scene first.');
    return;
  }
  ui.notifications.info(
    'Notice: drag a box on the map where the characters will stand. Right click or Escape cancels.'
  );
  const box = await dragBox();
  if (!box || viewedScene()?.id !== scene.id) return;
  const name = nextAreaName(scene.regions.contents.map(r => r.name));
  // The name says nothing and the Region shows only on the Region layer: players can read both.
  const [region] = await scene.createEmbeddedDocuments('Region', [
    {
      name,
      color: '#f2d88a',
      visibility: (globalThis as unknown as { CONST?: { REGION_VISIBILITY?: { LAYER?: number } } })
        .CONST?.REGION_VISIBILITY?.LAYER,
      shapes: [{ type: 'rectangle', ...box, rotation: 0 }],
    },
  ]);
  if (!region) return;
  draft = {
    sceneId: scene.id,
    regionId: region.id,
    regionName: name,
    sense: 'prc',
    dc: NOTICE_DEFAULT_DC,
    named: false,
    only: '',
    text: '',
    saved: false,
  };
  problem = '';
  await show();
}

/** A click on a spot's tab: the same window, filled in from the server. */
export async function openSpotWindow(regionId: string): Promise<void> {
  const scene = viewedScene();
  const region = scene?.regions.contents.find(r => r.id === regionId);
  if (!scene || !region || !regionBox(region)) return;
  try {
    const spot = (await listSpots(scene.id)).find(s => s.regionId === regionId);
    if (!spot) return;
    draft = {
      sceneId: scene.id,
      regionId,
      regionName: region.name,
      sense: spot.sense,
      dc: spot.dc,
      named: !!spot.only,
      only: spot.only ?? '',
      text: spot.text,
      ...(spot.used ? { used: spot.used } : {}),
      saved: true,
    };
    problem = '';
  } catch (error) {
    console.warn(`[${MODULE_ID}] Could not read the Notice spot:`, error);
    draft = null;
    problem = 'The AI Tool server did not answer, so the spot cannot be read now.';
  }
  await show();
}

/** Forget the window (tests). */
export function resetNoticeWindowForTests(): void {
  draft = null;
  problem = '';
  panel.reset();
}
