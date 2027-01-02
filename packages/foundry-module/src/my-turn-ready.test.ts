import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./usage-recorder.js', () => ({ trackUsage: vi.fn() }));

import {
  attackNow,
  expireReady,
  installReadyExpiry,
  readiedActors,
  readiedOf,
  readyIt,
  readyOptions,
  triggerText,
  type ReadyActor,
  type ReadyOption,
} from './my-turn-ready.js';
import { useFromMessage } from './spent-actions.js';

const used = vi.fn();
const chat = vi.fn();

const item = (name: string, type: string, level: number, kind = 'attack'): object => ({
  name,
  type,
  system: {
    level,
    equipped: true,
    activities: { values: () => [{ uuid: `Actor.b.Item.${name}`, type: kind }] },
  },
});

interface Effect {
  id: string;
  flags: Record<string, never>;
}

function actorWith(effects: Effect[] = []): ReadyActor & { effects: Effect[] } {
  const actor = {
    id: 'barnon',
    name: 'Barnon <b>',
    isOwner: true,
    effects,
    items: [
      item('Greatsword', 'weapon', 0),
      item('Fire Bolt', 'spell', 0),
      item('Sacred Flame', 'spell', 0, 'save'),
      item('Fireball', 'spell', 3, 'save'),
      item('Bless', 'spell', 1, 'utility'),
      item('Bag', 'container', 0),
    ] as never,
    createEmbeddedDocuments: vi.fn(async (_type: string, data: object[]): Promise<void> => {
      actor.effects.push({ id: 'e1', ...data[0] } as never);
    }),
    deleteEmbeddedDocuments: vi.fn(async (_type: string, ids: string[]): Promise<void> => {
      actor.effects = actor.effects.filter(e => !ids.includes(e.id));
    }),
  };
  return actor;
}

const combat = (actorId: string, round: number): never =>
  ({
    id: 'fight',
    started: true,
    round,
    combatant: { actor: { id: actorId } },
    combatants: [],
  }) as never;

const greatsword: ReadyOption = {
  name: 'Greatsword',
  activity: { uuid: 'Actor.b.Item.Greatsword' },
  equipped: true,
};

beforeEach(() => {
  used.mockReset();
  used.mockResolvedValue({});
  chat.mockReset();
  vi.stubGlobal('CONST', {});
  vi.stubGlobal('ChatMessage', { create: chat, getSpeaker: () => ({ actor: 'barnon' }) });
  vi.stubGlobal('fromUuid', async () => ({ use: used }));
  vi.stubGlobal('game', { user: { id: 'me', isGM: false } });
});

describe('Ready', () => {
  it('offers weapon attacks and cantrips, never levelled spells', () => {
    expect(readyOptions(actorWith()).map(o => o.name)).toEqual([
      'Greatsword',
      'Fire Bolt',
      'Sacred Flame',
    ]);
  });

  it('trims a trigger that already says when', () => {
    expect(triggerText('  When the door opens. ')).toBe('the door opens');
  });

  it('puts the hourglass on the character and tells the table, spending the action', async () => {
    const actor = actorWith();
    await readyIt(actor, greatsword, 'the door opens', combat('barnon', 2));
    expect(readiedOf(actor)?.data).toMatchObject({ itemName: 'Greatsword', round: 2 });
    const message = chat.mock.calls[0]?.[0] as { content: string; flags: object };
    expect(message.content).toContain('Barnon &lt;b&gt; readies Greatsword');
    expect(message.content).toContain('When the door opens.');
    expect(useFromMessage({ id: 'm', ...message }, 'fight', 1)).toMatchObject({
      actorId: 'barnon',
      activation: 'action',
    });
  });

  it('does nothing without a trigger', async () => {
    const actor = actorWith();
    await readyIt(actor, greatsword, '  ', combat('barnon', 2));
    expect(chat).not.toHaveBeenCalled();
    expect(readiedOf(actor)).toBeNull();
  });

  it('Now! uses the attack marked as the reaction and drops the hourglass', async () => {
    const actor = actorWith();
    await readyIt(actor, greatsword, 'x', combat('barnon', 1));
    await attackNow(actor);
    expect(readiedOf(actor)).toBeNull();
    const config = used.mock.calls[0]?.[2] as { data: { flags: object } };
    const card = {
      id: 'u',
      type: 'usage',
      speaker: { actor: 'barnon' },
      system: { activation: { type: 'action' }, item: { name: 'Greatsword', type: 'weapon' } },
      flags: config.data.flags,
    };
    expect(useFromMessage(card, 'fight', 1)?.activation).toBe('reaction');
    expect(useFromMessage({ ...card, flags: {} }, 'fight', 1)?.activation).toBe('action');
  });

  it('a double click on Now! attacks once', async () => {
    const actor = actorWith();
    await readyIt(actor, greatsword, 'x', combat('barnon', 1));
    await Promise.all([attackNow(actor), attackNow(actor)]);
    expect(used).toHaveBeenCalledTimes(1);
  });

  it('a closed use window keeps the attack readied', async () => {
    used.mockResolvedValue(undefined);
    const actor = actorWith();
    await readyIt(actor, greatsword, 'x', combat('barnon', 1));
    await attackNow(actor);
    expect(readiedOf(actor)).not.toBeNull();
  });

  it('keeps it through the others, drops it on the next own turn or when the fight ends', async () => {
    const actor = actorWith();
    await readyIt(actor, greatsword, 'x', combat('barnon', 2));
    await expireReady([actor], [combat('wolf', 2)]);
    await expireReady([actor], [combat('barnon', 2)]);
    expect(readiedOf(actor)).not.toBeNull();
    await expireReady([actor], [combat('barnon', 3)]);
    expect(readiedOf(actor)).toBeNull();

    await readyIt(actor, greatsword, 'x', combat('barnon', 2));
    await expireReady([actor], []);
    expect(readiedOf(actor)).toBeNull();
  });

  it("leaves another player's character alone, and the GM only cleans for the absent", async () => {
    const actor = actorWith();
    await readyIt(actor, greatsword, 'x', combat('barnon', 1));
    actor.isOwner = false;
    await expireReady([actor], []);
    expect(readiedOf(actor)).not.toBeNull();

    actor.testUserPermission = (): boolean => true;
    const players = [{ active: true, isGM: false }];
    vi.stubGlobal('game', {
      user: { id: 'gm', isGM: true },
      users: Object.assign(players, { activeGM: { id: 'gm' } }),
    });
    await expireReady([actor], []);
    expect(readiedOf(actor)).not.toBeNull();
    players[0] = { active: false, isGM: false };
    await expireReady([actor], []);
    expect(readiedOf(actor)).toBeNull();
  });

  it("ending a fight drops an unlinked token's hourglass", async () => {
    const actor = actorWith();
    await readyIt(actor, greatsword, 'x', combat('barnon', 1));
    const hooks: Record<string, (arg: unknown) => void> = {};
    vi.stubGlobal('Hooks', {
      on: (name: string, fn: (arg: unknown) => void) => {
        hooks[name] = fn;
      },
    });
    vi.stubGlobal('game', { user: { id: 'me', isGM: false }, actors: [], combats: [] });
    installReadyExpiry();
    hooks.deleteCombat?.({ id: 'fight', combatants: [{ actor }] });
    await vi.waitFor(() => expect(readiedOf(actor)).toBeNull());
  });

  it('lists only owned characters holding an attack in this fight', async () => {
    const actor = actorWith();
    await readyIt(actor, greatsword, 'x', combat('barnon', 1));
    const fight = { id: 'fight', started: true, combatants: [{ name: 'Barnon', actor }] };
    expect(readiedActors(fight).map(r => r.name)).toEqual(['Barnon']);
    expect(readiedActors({ ...fight, id: 'other' })).toEqual([]);
  });
});
