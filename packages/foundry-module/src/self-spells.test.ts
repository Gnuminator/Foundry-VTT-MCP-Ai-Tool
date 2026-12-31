import { describe, expect, it, vi } from 'vitest';

import { applyToCaster, isSelfAppliedSpell, removeRefunded } from './self-spells.js';

type Activity = Parameters<typeof applyToCaster>[0];

const effect = (expiry: string | null): Record<string, unknown> => ({
  id: 'fx',
  uuid: 'Actor.a.Item.s.ActiveEffect.fx',
  duration: { expiry },
  toObject: (): object => ({
    name: 'Shield',
    duration: { value: 1, units: 'rounds', expiry },
    system: {},
    flags: {},
  }),
  update: vi.fn(),
  constructor: { getEffectStart: (): object => ({ round: 1 }) },
});

function caster(effects: Record<string, unknown>[] = []): Record<string, unknown> {
  return {
    isOwner: true,
    effects,
    createEmbeddedDocuments: vi.fn(),
    deleteEmbeddedDocuments: vi.fn(),
  };
}

function shield(
  actor: Record<string, unknown>,
  {
    type = 'spell',
    identifier = 'shield',
    expiry = 'sourceStart',
  }: { type?: string; identifier?: string; expiry?: string | null } = {}
): Activity {
  return {
    uuid: 'Actor.a.Item.s.Activity.x',
    type: 'utility',
    actor,
    item: { type, system: { identifier } },
    applicableEffects: [{ _id: 'p', getEffect: async () => effect(expiry) }],
  } as unknown as Activity;
}

const results = { message: { uuid: 'ChatMessage.m', system: { level: 1 } } };

describe('applyToCaster', () => {
  it('puts the spell effect on the caster, keyed like the Apply button', async () => {
    const actor = caster();
    expect(await applyToCaster(shield(actor), results)).toBe(1);
    const [type, data] = vi.mocked(actor.createEmbeddedDocuments as () => void).mock
      .calls[0] as unknown as [string, Array<Record<string, unknown>>];
    expect(type).toBe('ActiveEffect');
    expect(data[0]).toMatchObject({
      name: 'Shield',
      disabled: false,
      transfer: false,
      duration: { expiry: 'sourceStart' },
      system: { origin: { message: 'ChatMessage.m', profile: 'p' } },
      _stats: { duplicateSource: 'Actor.a.Item.s.ActiveEffect.fx' },
    });
  });

  it('counts from the caster next turn when the effect has no such expiry', async () => {
    const actor = caster();
    await applyToCaster(shield(actor, { expiry: 'turnStart' }), results);
    const data = vi.mocked(actor.createEmbeddedDocuments as () => void).mock.calls[0] as unknown[];
    expect((data[1] as Array<{ duration: object }>)[0].duration).toMatchObject({
      expiry: 'sourceStart',
      value: null,
    });
  });

  it('refreshes the effect already there instead of adding a second', async () => {
    const update = vi.fn();
    const actor = caster([
      { id: 'old', _stats: { duplicateSource: 'Actor.a.Item.s.ActiveEffect.fx' }, update },
    ]);
    expect(await applyToCaster(shield(actor), results)).toBe(1);
    expect(update).toHaveBeenCalledWith(expect.objectContaining({ disabled: false }));
    expect(actor.createEmbeddedDocuments).not.toHaveBeenCalled();
  });

  it('leaves an item called Shield, other spells and other actors alone', async () => {
    const actor = caster();
    for (const activity of [
      shield(actor, { type: 'equipment' }),
      shield(actor, { identifier: 'mage-armor' }),
      shield({ ...actor, isOwner: false }),
    ]) {
      expect(await applyToCaster(activity, results)).toBe(0);
    }
    expect(actor.createEmbeddedDocuments).not.toHaveBeenCalled();
    expect(isSelfAppliedSpell(undefined)).toBe(false);
  });
});

describe('removeRefunded', () => {
  const card = (actor: Record<string, unknown>, deltas: unknown = null): object => ({
    uuid: 'ChatMessage.m',
    system: { deltas },
    getAssociatedActivity: () => shield(actor),
  });

  it('removes the effect that came from a refunded card only', async () => {
    const actor = caster([
      { id: 'mine', system: { origin: { message: 'ChatMessage.m' } } },
      { id: 'other', system: { origin: { message: 'ChatMessage.n' } } },
    ]);
    expect(await removeRefunded(card(actor) as never, { system: { deltas: null } })).toBe(1);
    expect(actor.deleteEmbeddedDocuments).toHaveBeenCalledWith('ActiveEffect', ['mine']);
  });

  it('does nothing on other card updates or while the cost is still spent', async () => {
    const actor = caster([{ id: 'mine', system: { origin: { message: 'ChatMessage.m' } } }]);
    expect(await removeRefunded(card(actor) as never, { system: { targets: [] } })).toBe(0);
    expect(
      await removeRefunded(card(actor, { item: {} }) as never, { system: { deltas: {} } })
    ).toBe(0);
    expect(actor.deleteEmbeddedDocuments).not.toHaveBeenCalled();
  });
});
