import { describe, expect, it, vi } from 'vitest';

import { targetSelf } from './self-targets.js';

const actor = {
  uuid: 'Actor.a',
  name: 'Gnome',
  system: { attributes: { ac: { value: 15 } } },
};
const token = { uuid: 'Scene.s.Token.t', name: 'Gnome', texture: { src: 'g.webp' }, actor };
const scenes = { get: (): object => ({ tokens: { get: (): typeof token => token } }) };

type Message = Parameters<typeof targetSelf>[0] & { updateSource: ReturnType<typeof vi.fn> };

function message(type: string, affects: string, activityType = 'utility'): Message {
  return {
    type,
    speaker: { scene: 's', token: 't' },
    getAssociatedActivity: (): { type: string; target: object; actor: typeof actor } => ({
      type: activityType,
      target: { affects: { type: affects } },
      actor,
    }),
    updateSource: vi.fn(),
  };
}

describe('targetSelf', () => {
  it('replaces whatever was targeted with the user of a Self activity', () => {
    for (const type of ['usage', 'damage', 'healing']) {
      const msg = message(type, 'self');
      expect(targetSelf(msg, scenes)).toBe(true);
      expect(msg.updateSource).toHaveBeenCalledWith({
        'system.targets': [
          { actor: 'Actor.a', ac: 15, img: 'g.webp', name: 'Gnome', token: 'Scene.s.Token.t' },
        ],
      });
    }
  });

  it('leaves other activities, other cards and a card without an activity alone', () => {
    for (const msg of [
      message('usage', 'creature'),
      message('usage', ''),
      message('attack', 'self'),
      message('usage', 'self', 'attack'),
      message('damage', 'self', 'save'),
      { ...message('usage', 'self'), getAssociatedActivity: (): undefined => undefined },
    ]) {
      expect(targetSelf(msg, scenes)).toBe(false);
      expect(msg.updateSource).not.toHaveBeenCalled();
    }
  });

  it('records the actor itself when it has no token', () => {
    const msg = { ...message('usage', 'self'), speaker: {} };
    expect(targetSelf(msg, scenes)).toBe(true);
    expect(msg.updateSource).toHaveBeenCalledWith({
      'system.targets': [{ actor: 'Actor.a', ac: 15, img: undefined, name: 'Gnome' }],
    });
  });
});
