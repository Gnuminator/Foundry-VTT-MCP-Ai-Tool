import { describe, expect, it } from 'vitest';

import {
  chipRows,
  linePosition,
  nextAreaName,
  renderNoticeHtml,
  snapBox,
  whoText,
  type NoticeCharacter,
  type NoticeDraft,
} from './notice-model.js';

const party: NoticeCharacter[] = [
  { id: 'a', name: 'Anna', prc: 14, inv: 9 },
  { id: 'b', name: 'Bo', prc: 13, inv: 16 },
  { id: 'c', name: '<Cy>', prc: 10, inv: 10 },
];

const draft: NoticeDraft = {
  sceneId: 's',
  regionId: 'r',
  regionName: 'Area 1',
  sense: 'prc',
  dc: 13,
  named: false,
  only: '',
  text: 'Cold air comes from the wall.',
  saved: false,
};

describe('who would notice', () => {
  it('names the characters on the difficulty line', () => {
    expect(whoText(party, draft)).toBe('Anna or Bo would notice, whoever walks in first.');
    expect(whoText(party, { ...draft, dc: 14 })).toBe('Anna would notice it.');
    expect(whoText(party, { ...draft, dc: 20 })).toContain('Nobody would notice this today');
    expect(whoText(party, { ...draft, sense: 'inv', dc: 16 })).toBe('Bo would notice it.');
  });

  it('a named character ignores the score', () => {
    expect(whoText(party, { ...draft, named: true, only: 'c', dc: 30 })).toContain('Only <Cy>');
    expect(whoText(party, { ...draft, named: true })).toContain('Pick the character');
  });
});

describe('the window', () => {
  it('shows the sentence and the line, lit at or above the difficulty', () => {
    const html = renderNoticeHtml(draft, party);
    expect(html).toContain('of at least');
    expect(html).toMatch(/fmb-notice-lit" data-actor="a"/);
    expect(html).not.toMatch(/fmb-notice-lit" data-actor="c"/);
    expect(html).toContain('&lt;Cy&gt;');
  });

  it('stacks chips that would overlap, however large the party', () => {
    const rows = chipRows(Array.from({ length: 6 }, () => ({ at: 40, label: 'Anna 13' })));
    expect(new Set(rows).size).toBe(6);
    expect(
      chipRows([
        { at: 90, label: 'Anna 13' },
        { at: 10, label: 'Bo 7' },
      ])
    ).toEqual([0, 0]);
  });

  it('hides the difficulty line for a named character', () => {
    const html = renderNoticeHtml({ ...draft, named: true, only: 'a' }, party);
    expect(html).not.toContain('fmb-notice-slider');
    expect(html).not.toContain('data-field="dc"');
    expect(html).toContain('whatever the score');
  });

  it('says who already noticed a used spot, escaped', () => {
    const html = renderNoticeHtml(
      { ...draft, used: { actorId: 'c', actorName: '<Cy>', at: '' } },
      party
    );
    expect(html).toContain('&lt;Cy&gt; already noticed this');
  });
});

describe('the box and its name', () => {
  it('takes the lowest free area number', () => {
    expect(nextAreaName([])).toBe('Area 1');
    expect(nextAreaName(['Area 1', ' area 3', 'Hall'])).toBe('Area 2');
  });

  it('snaps a drag outwards to whole squares', () => {
    expect(snapBox({ x: 250, y: 120 }, { x: 110, y: 130 }, 100)).toEqual({
      x: 100,
      y: 100,
      width: 200,
      height: 100,
    });
    expect(snapBox({ x: 5, y: 5 }, { x: 5, y: 5 }, 100)).toEqual({
      x: 0,
      y: 0,
      width: 100,
      height: 100,
    });
  });

  it('keeps a score inside the line', () => {
    expect(linePosition(5)).toBe(0);
    expect(linePosition(15)).toBe(50);
    expect(linePosition(40)).toBe(100);
  });
});
