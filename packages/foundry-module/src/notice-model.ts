/**
 * Notice (I-231), the pure part: who would notice a spot, the words the window says about it, the
 * neutral name of a new Region, the window's HTML and the box a drag makes. No Foundry calls.
 */
import type { NoticeSense, NoticeSpot } from '@gnuminator/shared';

import { escapeHtml } from './ai-changes-model.js';

export const NOTICE_DEFAULT_DC = 13;
const NOTICE_DC_LOW = 5;
const NOTICE_DC_HIGH = 25;
const SENSE_WORDS: Record<NoticeSense, string> = {
  prc: 'Perception',
  inv: 'Investigation',
};

export interface NoticeCharacter {
  id: string;
  name: string;
  prc: number;
  inv: number;
}

/** The window's half-made spot. */
export interface NoticeDraft {
  sceneId: string;
  /** Empty until the first save makes the Region. */
  regionId: string;
  /** The dragged box of a spot that is not saved yet. */
  box?: Box;
  regionName: string;
  sense: NoticeSense;
  dc: number;
  /** "Only one named character notices it", with `only` the actor id. */
  named: boolean;
  only: string;
  text: string;
  used?: NoticeSpot['used'];
  /** Whether the server already has this spot. */
  saved: boolean;
}

function scoreOf(character: NoticeCharacter, sense: NoticeSense): number {
  return sense === 'inv' ? character.inv : character.prc;
}

/** Whether this character would get the line. */
export function notices(
  character: NoticeCharacter,
  draft: Pick<NoticeDraft, 'sense' | 'dc' | 'named' | 'only'>
): boolean {
  return draft.named ? character.id === draft.only : scoreOf(character, draft.sense) >= draft.dc;
}

function orList(names: string[]): string {
  if (names.length < 2) return names.join('');
  return `${names.slice(0, -1).join(', ')} or ${names[names.length - 1]}`;
}

/** The window's one sentence about who would get the line. */
export function whoText(
  characters: readonly NoticeCharacter[],
  draft: Pick<NoticeDraft, 'sense' | 'dc' | 'named' | 'only'>
): string {
  const who = characters.filter(c => notices(c, draft)).map(c => c.name);
  if (draft.named) {
    return who.length
      ? `Only ${who[0]} would notice it, whatever the score.`
      : 'Pick the character who notices it.';
  }
  if (!who.length) return 'Nobody would notice this today. You would have to send it yourself.';
  if (who.length === 1) return `${who[0]} would notice it.`;
  return `${orList(who)} would notice, whoever walks in first.`;
}

/** "Area 3": the lowest number no Region of the scene uses, so the name says nothing. */
export function nextAreaName(names: Iterable<string>): string {
  const taken = new Set<string>();
  for (const name of names) taken.add(name.trim().toLowerCase());
  let n = 1;
  while (taken.has(`area ${n}`)) n += 1;
  return `Area ${n}`;
}

/** Where a score sits on the line, in percent (the ends are clamped). */
export function linePosition(score: number): number {
  const span = NOTICE_DC_HIGH - NOTICE_DC_LOW;
  const at = ((score - NOTICE_DC_LOW) / span) * 100;
  return Math.round(Math.min(100, Math.max(0, at)));
}

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** A dragged box snapped outwards to whole grid squares (at least one square). */
export function snapBox(
  from: { x: number; y: number },
  to: { x: number; y: number },
  grid: number
): Box {
  const size = grid > 0 ? grid : 100;
  const left = Math.floor(Math.min(from.x, to.x) / size) * size;
  const top = Math.floor(Math.min(from.y, to.y) / size) * size;
  const right = Math.max(left + size, Math.ceil(Math.max(from.x, to.x) / size) * size);
  const bottom = Math.max(top + size, Math.ceil(Math.max(from.y, to.y) / size) * size);
  return { x: left, y: top, width: right - left, height: bottom - top };
}

function option(value: string, label: string, selected: boolean): string {
  return `<option value="${escapeHtml(value)}"${selected ? ' selected' : ''}>${escapeHtml(label)}</option>`;
}

/** Rough widths in percent of the line, for a 12px chip in the window's default width. */
const CHIP_CHAR = 2.1;
const CHIP_PAD = 5;

/**
 * The row of each chip, so that no two overlap: taken in order of score, a chip goes in the first
 * row whose last chip ends left of where it starts.
 */
export function chipRows(chips: ReadonlyArray<{ at: number; label: string }>): number[] {
  const rows = new Array<number>(chips.length).fill(0);
  const ends: number[] = [];
  const order = chips.map((_, i) => i).sort((a, b) => chips[a].at - chips[b].at);
  for (const i of order) {
    const { at, label } = chips[i];
    const half = (label.length * CHIP_CHAR + CHIP_PAD) / 2;
    let row = ends.findIndex(end => end <= at - half);
    if (row < 0) row = ends.length;
    ends[row] = at + half;
    rows[i] = row;
  }
  return rows;
}

/** The names on the difficulty line: each at its score, lit when they would notice. */
export function renderLine(characters: readonly NoticeCharacter[], draft: NoticeDraft): string {
  const placed = characters.map(c => ({
    at: linePosition(scoreOf(c, draft.sense)),
    label: `${c.name} ${scoreOf(c, draft.sense)}`,
  }));
  const rows = chipRows(placed);
  const chips = characters
    .map((c, i) => {
      const lit = notices(c, draft) ? ' fmb-notice-lit' : '';
      return `<span class="fmb-notice-chip${lit}" data-actor="${escapeHtml(c.id)}" style="left:${placed[i].at}%;top:${rows[i] * 20}px">${escapeHtml(placed[i].label)}</span>`;
    })
    .join('');
  const height = Math.max(4, ...rows.map(r => r + 1)) * 20 + 6;
  return `<div class="fmb-notice-line" style="height:${height}px">${chips}</div>`;
}

export function renderNoticeHtml(
  draft: NoticeDraft | null,
  characters: readonly NoticeCharacter[],
  problem = ''
): string {
  if (problem) return `<p class="fmb-ai-notice">${escapeHtml(problem)}</p>`;
  if (!draft) return '<p class="fmb-ai-notice">Drag a box on the map to mark a spot.</p>';
  const senses = (['prc', 'inv'] as const)
    .map(s => option(s, SENSE_WORDS[s], draft.sense === s))
    .join('');
  const names = [
    option('', 'Pick a character', draft.only === ''),
    ...characters.map(c => option(c.id, c.name, draft.only === c.id)),
  ].join('');
  const rule = draft.named
    ? `<p class="fmb-notice-sentence">Only <select data-field="only">${names}</select> notices it, whatever the score.</p>`
    : `<p class="fmb-notice-sentence">The first character to walk in notices it with passive <select data-field="sense">${senses}</select> of at least <input type="number" data-field="dc" min="1" max="40" value="${draft.dc}">.</p>`;
  const line = draft.named
    ? ''
    : `${renderLine(characters, draft)}<input type="range" class="fmb-notice-slider" data-field="slider" aria-label="Difficulty" min="${NOTICE_DC_LOW}" max="${NOTICE_DC_HIGH}" value="${Math.min(
        NOTICE_DC_HIGH,
        Math.max(NOTICE_DC_LOW, draft.dc)
      )}">`;
  const used = draft.used
    ? `<p class="fmb-ai-notice">${escapeHtml(draft.used.actorName)} already noticed this. Saving again makes it ready.</p>`
    : '';
  return `<div class="fmb-notice">
    <p class="fmb-gm-muted">${escapeHtml(draft.regionName)}: the box where they stand.</p>
    ${used}${rule}
    <label class="fmb-notice-mode"><input type="checkbox" data-field="named"${draft.named ? ' checked' : ''}> Only one named character</label>
    ${line}
    <p class="fmb-notice-who">${escapeHtml(whoText(characters, draft))}</p>
    <label class="fmb-notice-text">They notice:<textarea data-field="text" maxlength="600" rows="3">${escapeHtml(draft.text)}</textarea></label>
    <div class="fmb-ai-toolbar">
      <button type="button" data-action="noticeSave">Save spot</button>
      <button type="button" data-action="noticeTest">Show it to me as a test</button>
      <button type="button" data-action="noticeRemove">Remove spot</button>
    </div>
  </div>`;
}
