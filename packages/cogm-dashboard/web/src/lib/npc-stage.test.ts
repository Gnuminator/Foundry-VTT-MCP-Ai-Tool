import { describe, expect, it } from 'vitest';

import { combatNpcs, stageArgs, stageStatus } from './npc-stage';

describe('npc stage', () => {
  it('builds the tool arguments from a picked actor or a combat name', () => {
    expect(stageArgs({ actorId: 'a1' }, false)).toEqual({ actorId: 'a1' });
    expect(stageArgs({ actorName: 'Wolf' }, true)).toEqual({ actorName: 'Wolf', nameKnown: true });
  });

  it('says who is on stage and what the TV shows', () => {
    expect(stageStatus(null)).toBe('Pick an NPC to put on the TV.');
    expect(stageStatus({ onStage: null })).toBe('Nobody on stage.');
    expect(stageStatus({ onStage: { actorId: 'a', name: 'Hrafne', nameShown: true } })).toContain(
      'shows the name'
    );
    expect(stageStatus({ onStage: { actorId: 'a', name: 'Hrafne', nameShown: false } })).toContain(
      '"?"'
    );
  });

  it('lists the living NPCs of the fight once per actor, by actor id', () => {
    expect(
      combatNpcs([
        { name: 'Jorr', isPC: true, defeated: false, actorId: 'pc' },
        { name: 'Wolf 1', isPC: false, defeated: false, actorId: 'w' },
        { name: 'Wolf 2', isPC: false, defeated: false, actorId: 'w' },
        { name: 'Vistani guard', isPC: false, defeated: false, actorId: 'g' },
        { name: 'Bat', isPC: false, defeated: true, actorId: 'b' },
        { name: 'Old', isPC: false, defeated: false },
      ])
    ).toEqual([
      { actorId: 'w', label: 'Wolf 1' },
      { actorId: 'g', label: 'Vistani guard' },
      { actorName: 'Old', label: 'Old' },
    ]);
  });
});
