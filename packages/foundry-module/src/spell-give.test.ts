/* eslint-disable @typescript-eslint/explicit-function-return-type -- small fakes of Foundry */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./change-journal.js', () => ({ changeJournal: { breakGroup: vi.fn() } }));

import { MODULE_ID } from './constants.js';
import {
  SPELL_GIVE_SOCKET,
  changeHolder,
  giveSpellEffect,
  holders,
  isGivableActivity,
  onCardCreated,
  onSpellGiveRequest,
  type ActivityDoc,
  type ActorDoc,
  type CardDoc,
  type EffectDoc,
} from './spell-give.js';
import { listNames, viewOf } from './spell-give-card.js';

const g = globalThis as Record<string, unknown>;

let nextId = 0;
const effectsOf = (): EffectDoc[] => [];

function actor(name: string, type = 'character'): ActorDoc & { list: EffectDoc[] } {
  const list = effectsOf();
  const doc = {
    id: name,
    uuid: `Actor.${name}`,
    name,
    type,
    list,
    effects: Object.assign(list, { get: (id: string) => list.find(e => e.id === id) }),
    createEmbeddedDocuments: vi.fn(async (_type: string, data: unknown[]) => {
      for (const d of data as Array<Record<string, any>>) {
        list.push({ id: `e${nextId++}`, uuid: `E${nextId}`, update: vi.fn(), ...d });
      }
    }),
    deleteEmbeddedDocuments: vi.fn(async (_type: string, ids: string[]) => {
      for (const id of ids)
        list.splice(
          list.findIndex(e => e.id === id),
          1
        );
    }),
  };
  return doc;
}

const ebbe = () => actors.ebbe;
let actors: Record<string, ActorDoc & { list: EffectDoc[] }>;
let tokens: Array<{
  actor: ActorDoc;
  disposition: number;
  hidden?: boolean;
  displayName?: number;
}>;
let emitted: unknown[];
let warnings: string[];
let card: CardDoc;
let activity: ActivityDoc;

beforeEach(() => {
  actors = {
    ebbe: actor('Ebbe'),
    gideon: actor('Gideon'),
    barnon: actor('Barnon'),
    jorr: actor('Jorr'),
    ismark: actor('Ismark', 'npc'),
    wolf: actor('Wolf', 'npc'),
  };
  tokens = [
    { actor: actors.ismark, disposition: 1 },
    { actor: actors.wolf, disposition: -1 },
  ];
  emitted = [];
  warnings = [];
  activity = {
    type: 'utility',
    actor: actors.ebbe,
    item: { type: 'spell', name: 'Bless', system: { identifier: 'bless' } },
    target: { affects: { type: 'creature', count: 3 } },
    applicableEffects: [{ getEffect: async () => ({ uuid: 'Src', name: 'Blessed' }) }],
  };
  actors.ebbe.list.push({ id: 'conc', uuid: 'C', update: vi.fn() });
  card = {
    id: 'm1',
    uuid: 'ChatMessage.m1',
    type: 'usage',
    author: { id: 'player' },
    speaker: { scene: 's1' },
    system: { concentration: 'conc', level: 1, targets: [] },
    getAssociatedActivity: () => activity,
    getAssociatedActor: () => actors.ebbe,
  };
  g.game = {
    user: { id: 'gm', isGM: true },
    users: {
      activeGM: { id: 'gm' },
      get: (id: string) =>
        ({ gm: { isGM: true }, player: { isGM: false }, other: { isGM: false } })[id],
    },
    settings: { get: () => true },
    actors: {
      party: {
        system: {
          members: ['ebbe', 'gideon', 'barnon', 'jorr'].map(k => ({ actor: actors[k] })),
        },
      },
    },
    messages: { get: (id: string) => (id === card.id ? card : undefined) },
    scenes: { get: () => ({ tokens }) },
    socket: { emit: (_c: string, data: unknown) => emitted.push(data) },
  };
  g.ui = { notifications: { warn: (t: string) => warnings.push(t) } };
  g.CONST = { TOKEN_DISPLAY_MODES: { NONE: 0, HOVER: 30, ALWAYS: 50 } };
  g.fromUuid = async (uuid: string) =>
    Object.values(actors).find(a => a.uuid === uuid) ??
    tokens.find(t => `Token.${t.actor.name}` === uuid) ??
    null;
  g.customElements = {
    get: () =>
      class {
        chatMessage!: CardDoc;
        async _prepareEffectData(source: { name: string }) {
          return {
            action: 'create',
            data: {
              name: source.name,
              system: { origin: { message: this.chatMessage.uuid } },
              flags: { dnd5e: { dependentOn: 'C' } },
            },
          };
        }
      },
  };
});

afterEach(() => {
  delete g.game;
  delete g.ui;
  delete g.CONST;
  delete g.fromUuid;
  delete g.customElements;
});

const blessed = () => holders(card).map(a => a.name);

describe('isGivableActivity', () => {
  it('takes a buff for others and leaves the rest', () => {
    expect(isGivableActivity(activity)).toBe(true);
    for (const other of [
      { ...activity, type: 'save' },
      { ...activity, target: { affects: { type: 'self' } } },
      { ...activity, target: { affects: { type: 'creature' }, template: { type: 'sphere' } } },
      { ...activity, range: { units: 'self' } },
      { ...activity, item: { type: 'spell', system: { identifier: 'hex' } } },
      { ...activity, item: { type: 'weapon' } },
      { ...activity, applicableEffects: [] },
      {
        ...activity,
        applicableEffects: [...activity.applicableEffects!, ...activity.applicableEffects!],
      },
    ]) {
      expect(isGivableActivity(other)).toBe(false);
    }
  });
});

describe('giving the effect', () => {
  it('gives the card data with the module flag and the concentration tie', async () => {
    expect(await giveSpellEffect(card, actors.gideon)).toEqual({ ok: true });
    expect(actors.gideon.list[0]).toMatchObject({
      name: 'Blessed',
      flags: { dnd5e: { dependentOn: 'C' }, [MODULE_ID]: { given: card.uuid } },
    });
  });

  it('refuses a fourth friend, an enemy and an ended Concentration', async () => {
    for (const a of [actors.gideon, actors.barnon, actors.jorr]) await giveSpellEffect(card, a);
    expect(await giveSpellEffect(card, ebbe())).toEqual({
      ok: false,
      reason: 'Bless reaches 3 at this slot level. Click someone off first.',
    });
    expect(await giveSpellEffect(card, actors.wolf)).toMatchObject({ ok: false });
    actors.ebbe.list.length = 0;
    expect(await giveSpellEffect(card, ebbe())).toEqual({
      ok: false,
      reason: 'Concentration ended. Bless is off everyone.',
    });
  });

  it('takes two clicks at once in turn, so the reach holds', async () => {
    activity.target!.affects!.count = 1;
    const [a, b] = await Promise.all([
      changeHolder(card, actors.gideon, false),
      changeHolder(card, actors.barnon, false),
    ]);
    expect([a.ok, b.ok]).toEqual([true, false]);
  });

  it('does not add a second Bless from another caster', async () => {
    g.fromUuidSync = () => ({
      item: { system: { identifier: 'bless' } },
      actor: { uuid: 'Actor.Other', name: 'Gideon' },
    });
    actors.barnon.list.push({
      id: 'x',
      uuid: 'X',
      update: vi.fn(),
      system: { origin: { message: 'ChatMessage.other', activity: 'A' } },
    });
    expect(await giveSpellEffect(card, actors.barnon)).toEqual({
      ok: false,
      reason: 'Barnon already has Bless from Gideon.',
    });
    delete g.fromUuidSync;
  });

  it('takes it off on a second click', async () => {
    await changeHolder(card, actors.gideon, false);
    await changeHolder(card, actors.gideon, true);
    expect(actors.gideon.list).toHaveLength(0);
  });
});

describe('a recast', () => {
  it('replaces the old buff that is going away instead of updating it', async () => {
    const old = {
      id: 'old',
      uuid: 'O',
      update: vi.fn(),
      flags: { dnd5e: { dependentOn: 'gone' } },
    };
    actors.gideon.list.push(old);
    g.fromUuidSync = () => null;
    let calls = 0;
    g.customElements = {
      get: () =>
        class {
          async _prepareEffectData() {
            calls += 1;
            return actors.gideon.effects.get('old')
              ? { action: 'update', data: { _id: 'old' } }
              : {
                  action: 'create',
                  data: { system: { origin: { message: card.uuid } } },
                };
          }
        },
    };
    expect(await giveSpellEffect(card, actors.gideon)).toEqual({ ok: true });
    expect(calls).toBe(2);
    expect(old.update).not.toHaveBeenCalled();
    expect(actors.gideon.list.map(e => e.id)).not.toContain('old');
    expect(blessed()).toEqual(['Gideon']);
    delete g.fromUuidSync;
  });

  it('goes on to the others when one write fails', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.mocked(actors.barnon.createEmbeddedDocuments).mockRejectedValueOnce(new Error('no'));
    card.system!.targets = [actors.gideon, actors.barnon, actors.jorr].map(a => ({
      actor: a.uuid,
    }));
    await onCardCreated(card);
    expect(blessed()).toEqual(['Gideon', 'Jorr']);
    expect(emitted).toEqual([
      expect.objectContaining({ text: expect.stringContaining('Barnon did not get it') }),
    ]);
  });
});

describe('who counts and what a player sees', () => {
  it('counts a holder outside the party and keeps their face', async () => {
    const guest = actor('Guest');
    actors.guest = guest;
    tokens.push({ actor: guest, disposition: 0 });
    await giveSpellEffect(card, guest);
    activity.target!.affects!.count = 1;
    expect(holders(card).map(a => a.name)).toEqual(['Guest']);
    expect(await giveSpellEffect(card, actors.gideon)).toMatchObject({ ok: false });
    tokens[2].hidden = true;
    expect(viewOf(card)!.faces.find(f => f.name === 'Guest')!.given).toBe(true);
  });

  it('shows a player only known creatures, under the token name', () => {
    (g.game as any).user = { id: 'player', isGM: false };
    tokens[0] = {
      ...tokens[0],
      name: 'Old man',
      displayName: 30,
      object: { visible: false },
    } as never;
    expect(viewOf(card)!.faces.map(f => f.name)).not.toContain('Old man');
    (tokens[0] as any).object.visible = true;
    const names = viewOf(card)!.faces.map(f => f.name);
    expect(names).toContain('Old man');
    expect(names).not.toContain('Ismark');
  });

  it('hides a name the token does not show to players', () => {
    (g.game as any).user = { id: 'player', isGM: false };
    tokens[0] = {
      ...tokens[0],
      name: 'Old man',
      displayName: 0,
      object: { visible: true },
    } as never;
    const names = viewOf(card)!.faces.map(f => f.name);
    expect(names).toContain('Unknown creature');
    expect(names).not.toContain('Old man');
  });
});

describe('the auto-give', () => {
  const target = (a: ActorDoc) => ({ actor: a.uuid });

  it('gives to the targeted friends and skips an enemy', async () => {
    card.system!.targets = [
      target(actors.gideon),
      target(actors.barnon),
      target(actors.jorr),
      { token: 'Token.Wolf' },
    ];
    await onCardCreated(card);
    expect(blessed()).toEqual(['Gideon', 'Barnon', 'Jorr']);
    expect(emitted).toEqual([]);
  });

  it('tells the caster when one too many is targeted', async () => {
    card.system!.targets = [ebbe(), actors.gideon, actors.barnon, actors.jorr].map(target);
    await onCardCreated(card);
    expect(blessed()).toHaveLength(3);
    expect(emitted).toEqual([
      expect.objectContaining({ userId: 'player', text: expect.stringContaining('reaches 3') }),
    ]);
  });

  it('does nothing for an enemy caster or on another GM client', async () => {
    card.system!.targets = [target(actors.gideon)];
    card.getAssociatedActor = () => actors.wolf;
    await onCardCreated(card);
    card.getAssociatedActor = () => actors.ebbe;
    (g.game as any).users.activeGM = { id: 'else' };
    await onCardCreated(card);
    expect(actors.gideon.list).toHaveLength(0);
  });
});

describe('a face click over the socket', () => {
  const request = () => ({
    type: SPELL_GIVE_SOCKET,
    messageId: card.id,
    actorUuid: actors.gideon.uuid,
  });

  it('gives for the card author', async () => {
    await onSpellGiveRequest(request(), 'player');
    expect(blessed()).toEqual(['Gideon']);
  });

  it("refuses someone else's card", async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await onSpellGiveRequest(request(), 'other');
    expect(blessed()).toEqual([]);
    expect(emitted).toEqual([expect.objectContaining({ userId: 'other' })]);
  });

  it('leaves other message types alone', async () => {
    expect(await onSpellGiveRequest({ type: 'x' }, 'player')).toBe(false);
  });
});

describe('the card', () => {
  it('asks who gets it, then names who has it', async () => {
    expect(viewOf(card)).toMatchObject({
      header: 'Bless · Ebbe · level 1 · Concentration',
      line: 'Who gets it?',
      count: '0 of 3',
    });
    expect(viewOf(card)!.faces.map(f => f.actor.name)).toEqual([
      'Ebbe',
      'Gideon',
      'Barnon',
      'Jorr',
      'Ismark',
    ]);
    await giveSpellEffect(card, actors.gideon);
    await giveSpellEffect(card, actors.barnon);
    expect(viewOf(card)).toMatchObject({
      line: 'Given to Gideon and Barnon: +1d4 on attacks and saves.',
      count: '2 of 3',
    });
    actors.ebbe.list.length = 0;
    expect(viewOf(card)!.line).toBe('Concentration ended. Bless is off everyone.');
  });

  it('joins names', () => {
    expect(listNames(['A', 'B', 'C'])).toBe('A, B and C');
  });
});
