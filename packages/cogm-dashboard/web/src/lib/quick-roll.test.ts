import { describe, expect, it } from 'vitest';

import {
  DEFAULT_PICK,
  cleanPick,
  pickLabel,
  postState,
  rollArgs,
  rollFailText,
  rollOptions,
  sentSummary,
} from './quick-roll';

describe('postState', () => {
  it('blocks a post that went in or may have, and leaves a clear failure to press again', () => {
    expect(postState({ status: 'done' })).toBe('sent');
    expect(postState({ status: 'failed', mayHaveApplied: true })).toBe('unsure');
    expect(postState({ status: 'failed' })).toBeNull();
    expect(postState({ status: 'refused' })).toBeNull();
  });
});

describe('rollArgs', () => {
  it('asks for an ability check as an ability roll', () => {
    expect(rollArgs({ ...DEFAULT_PICK, what: 'check:str' }, 'Ilvara')).toEqual({
      rollType: 'ability',
      rollTarget: 'str',
      targetPlayer: 'Ilvara',
      isPublic: false,
      userConfirmedVisibility: true,
    });
  });

  it('sends a save, a lower-case skill, the DC and an advantage choice', () => {
    const pick = { what: 'save:dex', dc: '15', isPublic: true, advantage: 'advantage' } as const;
    expect(rollArgs(pick, 'Ivarro')).toMatchObject({
      rollType: 'save',
      rollTarget: 'dex',
      isPublic: true,
      dc: 15,
      flavor: 'DC 15',
      advantage: 'advantage',
    });
    expect(rollArgs({ ...DEFAULT_PICK, what: 'skill:Sleight of Hand' }, 'x')).toMatchObject({
      rollType: 'skill',
      rollTarget: 'sleight of hand',
    });
  });

  it('leaves out an empty or zero DC', () => {
    expect(rollArgs({ ...DEFAULT_PICK, dc: '' }, 'x')).not.toHaveProperty('dc');
    expect(rollArgs({ ...DEFAULT_PICK, dc: '0' }, 'x')).not.toHaveProperty('dc');
  });
});

describe('cleanPick', () => {
  it('repairs anything unknown', () => {
    expect(cleanPick(null)).toEqual(DEFAULT_PICK);
    expect(cleanPick({ what: 'bogus', dc: 'abc', advantage: 'x' })).toEqual(DEFAULT_PICK);
    expect(cleanPick({ what: 'save:wis', dc: '12', isPublic: true })).toMatchObject({
      what: 'save:wis',
      dc: '12',
      isPublic: true,
    });
  });
});

describe('labels', () => {
  it('names every option once', () => {
    const values = rollOptions().flatMap(g => g.options.map(o => o.value));
    expect(new Set(values).size).toBe(values.length);
    expect(values).toHaveLength(30);
  });

  it('words the toast', () => {
    const pick = { ...DEFAULT_PICK, what: 'save:dex', dc: '14' };
    expect(pickLabel(pick)).toBe('Dexterity save');
    expect(sentSummary(pick, ['Ilvara'], [])).toBe('✓ Sent: Dexterity save DC 14 to Ilvara');
    expect(sentSummary(pick, ['A', 'B'], [{ name: 'C', error: 'offline' }])).toBe(
      '✓ Sent: Dexterity save DC 14 to 2 characters. Not sent: C: offline'
    );
    expect(sentSummary(pick, [], [{ name: 'C', error: 'offline' }])).toBe(
      '✗ Dexterity save DC 14 not sent. C: offline'
    );
  });

  it('says a request with no answer may have been sent', () => {
    const pick = { ...DEFAULT_PICK, what: 'save:dex', dc: '14' };
    const late = { name: 'C', error: 'no answer from Foundry', maybeSent: true };
    expect(sentSummary(pick, [], [late])).toBe(
      '✗ Dexterity save DC 14 not confirmed. C: no answer from Foundry. It may have been sent, check chat.'
    );
    expect(sentSummary(pick, ['A'], [late, { name: 'D', error: 'offline' }])).toBe(
      '✓ Sent: Dexterity save DC 14 to A. Not sent: D: offline. Not confirmed: C: no answer from Foundry. It may have been sent, check chat.'
    );
  });
});

describe('rollFailText', () => {
  it('uses a fixed sentence on a 5xx with no kind (a proxy gave up)', () => {
    expect(rollFailText({ status: 524 }, 'Try again in a moment.')).toBe(
      'The answer did not come back.'
    );
  });

  it('keeps the words of a tool refusal, a timeout, a 4xx and a network error', () => {
    expect(rollFailText({ status: 422, kind: 'tool' }, 'Nobody is logged in.')).toBe(
      'Nobody is logged in.'
    );
    expect(rollFailText({ status: 502, kind: 'timeout' }, 'Took too long.')).toBe('Took too long.');
    expect(rollFailText({ status: 403 }, 'Not allowed.')).toBe('Not allowed.');
    expect(rollFailText(new Error('offline'), 'offline')).toBe('offline');
  });
});
