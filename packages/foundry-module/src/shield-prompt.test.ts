import { describe, expect, it } from 'vitest';

import {
  addHit,
  attackerName,
  removeHit,
  shownHit,
  type Open,
  findShield,
  fromAttacker,
  isItsPlayer,
  isNamed,
  judgeAttack,
  lowestSlot,
  parseNames,
  quieten,
  type AttackMessageLike,
  type PromptActor,
} from './shield-prompt.js';

function ebbe({
  slots = { spell1: { value: 2 } },
  prepared = 1,
  identifier = 'shield',
  hp = 20,
}: {
  slots?: Record<string, { value: number; level?: number }>;
  prepared?: number;
  identifier?: string;
  hp?: number;
} = {}): PromptActor {
  return {
    id: 'ebbe',
    uuid: 'Actor.ebbe',
    name: 'Ebbe',
    isOwner: true,
    items: [{ type: 'spell', system: { identifier, method: 'spell', prepared } }],
    system: { attributes: { ac: { value: 15 }, hp: { value: hp } }, spells: slots },
  };
}

function attack(
  total: number,
  { isCritical = false, isFumble = false, ac = 15, target = 'Actor.ebbe' } = {}
): AttackMessageLike {
  return {
    type: 'attack',
    rolls: [{ total, isCritical, isFumble }],
    system: { targets: [{ actor: target, ac }] },
  };
}

describe('judgeAttack', () => {
  it('says Shield stops a hit of 17 against AC 15, with the lowest slot', () => {
    expect(judgeAttack(attack(17), ebbe())).toEqual({
      stops: true,
      slot: { key: 'spell1', left: 2, label: '2 level 1 slots left' },
    });
  });

  it('says Shield is not enough for 20, 25 or a natural 20', () => {
    expect(judgeAttack(attack(20), ebbe())?.stops).toBe(false);
    expect(judgeAttack(attack(25), ebbe())?.stops).toBe(false);
    expect(judgeAttack(attack(16, { isCritical: true }), ebbe())?.stops).toBe(false);
  });

  it('shows nothing for a miss, a fumble, full cover or another target', () => {
    expect(judgeAttack(attack(14), ebbe())).toBeNull();
    expect(judgeAttack(attack(30, { isFumble: true }), ebbe())).toBeNull();
    expect(
      judgeAttack(
        { ...attack(17), system: { targets: [{ actor: 'Actor.ebbe', ac: null }] } },
        ebbe()
      )
    ).toBeNull();
    expect(judgeAttack(attack(17, { target: 'Actor.other' }), ebbe())).toBeNull();
    expect(judgeAttack({ ...attack(17), type: 'damage' }, ebbe())).toBeNull();
  });

  it('shows nothing without a slot, a prepared Shield or the hit points to act', () => {
    expect(judgeAttack(attack(17), ebbe({ slots: { spell1: { value: 0 } } }))).toBeNull();
    expect(judgeAttack(attack(17), ebbe({ prepared: 0 }))).toBeNull();
    expect(judgeAttack(attack(17), ebbe({ identifier: 'shield-of-faith' }))).toBeNull();
    expect(judgeAttack(attack(17), ebbe({ hp: 0 }))).toBeNull();
  });
});

describe('lowestSlot', () => {
  it('takes the lowest level left and names pact slots', () => {
    expect(lowestSlot(ebbe({ slots: { spell1: { value: 0 }, spell2: { value: 1 } } }))).toEqual({
      key: 'spell2',
      left: 1,
      label: '1 level 2 slot left',
    });
    expect(lowestSlot(ebbe({ slots: { pact: { value: 2, level: 2 } } }))?.label).toBe(
      '2 pact slots left'
    );
    expect(lowestSlot(ebbe({ slots: {} }))).toBeNull();
  });
});

describe('who gets it', () => {
  it('matches the listed names and ids without regard to case', () => {
    const names = parseNames(' Ebbe , , abc123 ');
    expect(names).toEqual(['ebbe', 'abc123']);
    expect(isNamed({ id: 'x', name: 'EBBE' }, names)).toBe(true);
    expect(isNamed({ id: 'ABC123' }, names)).toBe(true);
    expect(isNamed({ id: 'x', name: 'Gideon' }, names)).toBe(false);
    expect(parseNames('')).toEqual([]);
  });

  it('is the assigned player alone, else any owner, never a GM', () => {
    const player = { id: 'p1', isGM: false, character: { id: 'ebbe' } };
    const other = { id: 'p2', isGM: false, character: null };
    expect(isItsPlayer(ebbe(), player, [player, other])).toBe(true);
    expect(isItsPlayer(ebbe(), other, [player, other])).toBe(false);
    expect(isItsPlayer(ebbe(), other, [other])).toBe(true);
    expect(isItsPlayer(ebbe(), { id: 'gm', isGM: true }, [])).toBe(false);
    expect(isItsPlayer({ ...ebbe(), isOwner: false }, player, [player])).toBe(false);
  });

  it('never names a monster the player could not already read', () => {
    const message = { speaker: { alias: 'Strahd von Zarovich' } };
    const stranger = { name: 'Hooded stranger', displayName: 50 };
    expect(attackerName(message, stranger)).toBe('Strahd von Zarovich');
    expect(attackerName({ ...message, whisper: ['gm'] }, stranger)).toBe('Hooded stranger');
    expect(attackerName({ ...message, blind: true }, { ...stranger, displayName: 0 })).toBe(
      'Something'
    );
    expect(attackerName(message, { ...stranger, hidden: true })).toBe('Something');
    expect(
      attackerName(message, { ...stranger, actor: { statuses: new Set(['invisible']) } })
    ).toBe('Something');
  });

  it('closes only for the damage of the same token', () => {
    const attack = { attackerId: 'goblin', attackerTokenId: 'a' };
    expect(fromAttacker({ actor: 'goblin', token: 'a' }, attack)).toBe(true);
    expect(fromAttacker({ actor: 'goblin', token: 'b' }, attack)).toBe(false);
    expect(fromAttacker({ actor: 'goblin' }, attack)).toBe(true);
    expect(fromAttacker({ actor: 'wolf', token: 'a' }, attack)).toBe(false);
  });

  it('keeps Cast Shield through a second attack before the damage', () => {
    const hit = (id: string, stops: boolean, attackerId = 'goblin'): Open => ({
      hits: [{ attackId: id, attackerId, attackerTokenId: 'a', attacker: attackerId, stops }],
      actorId: 'ebbe',
      slot: { key: 'spell1', left: 2, label: '2 level 1 slots left' },
    });
    const goblin = (h: { attackerId: string | null }): boolean => h.attackerId === 'goblin';

    // 25 then 17, then the first damage roll: Shield can still stop the second.
    const unstoppableFirst = addHit(hit('1', false), hit('2', true));
    expect(shownHit(unstoppableFirst)?.attackId).toBe('2');
    expect(removeHit(unstoppableFirst, goblin)?.hits.map(h => h.attackId)).toEqual(['2']);

    // 17 then 25: the button stays; rolling the 17's damage ends the chance.
    const stoppableFirst = addHit(hit('1', true), hit('2', false));
    expect(shownHit(stoppableFirst)?.attackId).toBe('1');
    const ended = removeHit(stoppableFirst, goblin) as Open;
    expect(shownHit(ended)).toBeUndefined();

    // ... and the 25 still takes its own damage roll, not the next hit's.
    const afterwards = removeHit(addHit(ended, hit('3', true)), goblin) as Open;
    expect(shownHit(afterwards)?.attackId).toBe('3');

    // A wolf and a goblin, the goblin's damage rolled: the bar names the wolf.
    const two = addHit(hit('1', true, 'wolf'), hit('2', true));
    const left = removeHit(two, goblin) as Open;
    expect(shownHit(left)?.attacker).toBe('wolf');
    expect(removeHit(left, goblin)).toBe(left);

    // Only unstoppable hits: the OK bar waits for each damage roll.
    const none = addHit(hit('1', false), hit('2', false));
    expect(removeHit(removeHit(none, goblin) as Open, goblin)).toBeNull();
  });

  it('keeps a dismissed hit counted, so its damage roll leaves the next bar', () => {
    const hit = (id: string, stops: boolean): Open => ({
      hits: [
        { attackId: id, attackerId: 'goblin', attackerTokenId: 'a', attacker: 'goblin', stops },
      ],
      actorId: 'ebbe',
      slot: { key: 'spell1', left: 2, label: '2 level 1 slots left' },
    });
    // 25, OK, 17, one damage roll: the bar stays.
    const dismissed = quieten(hit('1', false));
    expect(shownHit(dismissed)).toBeUndefined();
    const next = addHit(dismissed, hit('2', true));
    const left = removeHit(next, () => true) as Open;
    expect(shownHit(left)?.attackId).toBe('2');
  });

  it('finds Shield on the identifier only', () => {
    expect(findShield(ebbe())).not.toBeNull();
    expect(findShield(ebbe({ identifier: 'mage-armor' }))).toBeNull();
  });
});
