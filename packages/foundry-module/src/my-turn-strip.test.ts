import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./usage-recorder.js', () => ({ trackUsage: vi.fn() }));
vi.mock('./log.js', () => ({ logInfo: vi.fn() }));

import {
  addUse,
  beginTurn,
  canAct,
  emptyState,
  forCombat,
  removeMessage,
  spentOf,
} from './my-turn-strip-model.js';

interface World {
  isGM: boolean;
  enabled: boolean;
  owner: boolean;
  hp: number;
  statuses: Set<string>;
  round: number;
}

let world: World;
/** The handlers the strip registered, by hook name. */
let hooks: Map<string, (...args: unknown[]) => unknown>;
const redraw = (): void => void hooks.get('updateCombat')?.();
const noteUse = (message: object): void => void hooks.get('createChatMessage')?.(message);
const holdEndTurn = (changes: object, options: object, userId: string): boolean =>
  hooks.get('preUpdateCombat')?.(combat, changes, options, userId) !== false;
const load = async (): Promise<void> => {
  hooks = new Map();
  (await import('./my-turn-strip.js')).installTurnStrip();
};
let nextTurns: number;

const combat = {
  id: 'fight',
  started: true,
  get round(): number {
    return world.round;
  },
  get combatant(): {
    id: string;
    name: string;
    actor: { id: string; name: string; isOwner: boolean; statuses: Set<string> };
  } {
    const actor = {
      id: 'barnon',
      name: 'Barnon',
      isOwner: world.owner,
      statuses: world.statuses,
      system: { attributes: { hp: { value: world.hp } } },
    };
    return { id: 'c1', name: 'Barnon', actor };
  },
  async nextTurn(): Promise<void> {
    if (holdEndTurn({ turn: 1 }, { direction: 1 }, 'me')) nextTurns += 1;
  },
};

const endTurn = (): boolean => holdEndTurn({ turn: 1 }, { direction: 1 }, 'me');

const usage = (id: string, activation: string, actor = 'barnon'): object => ({
  id,
  type: 'usage',
  speaker: { actor },
  system: { activation: { type: activation }, item: { name: 'Axe', type: 'weapon' } },
});

/** Just enough of an element for the strip. */
class FakeEl {
  id = '';
  className = '';
  type = '';
  title = '';
  textContent = '';
  children: FakeEl[] = [];
  parent: FakeEl | null = null;
  private clicks: Array<() => void> = [];
  classList = {
    add: (name: string): void => {
      this.className += ` ${name}`;
    },
  };
  constructor(public tag: string) {}
  setAttribute(): void {}
  addEventListener(_type: string, fn: () => void): void {
    this.clicks.push(fn);
  }
  click(): void {
    for (const fn of this.clicks) fn();
  }
  append(...items: FakeEl[]): void {
    for (const item of items) {
      item.parent = this;
      this.children.push(item);
    }
  }
  prepend(item: FakeEl): void {
    item.parent = this;
    this.children.unshift(item);
  }
  remove(): void {
    if (this.parent) this.parent.children = this.parent.children.filter(c => c !== this);
    this.parent = null;
  }
  replaceWith(item: FakeEl): void {
    const parent = this.parent;
    if (!parent) return;
    item.parent = parent;
    parent.children = parent.children.map(c => (c === this ? item : c));
    this.parent = null;
  }
  /** This element and everything inside it. */
  all(): FakeEl[] {
    return [this, ...this.children.flatMap(c => c.all())];
  }
  get text(): string {
    return this.all()
      .map(e => e.textContent)
      .join(' ');
  }
}

let body: FakeEl;
const byId = (id: string): FakeEl | null => body.all().find(e => e.id === id) ?? null;
const bar = (): FakeEl | null => byId('mcp-turn-strip');
const stored = new Map<string, string>();

const click = (label: string): void => {
  const found = bar()
    ?.all()
    .find(e => e.tag === 'button' && e.textContent === label);
  if (!found) throw new Error(`no button ${label}`);
  found.click();
};

const shown = (): string => bar()?.text ?? '';

beforeEach(async () => {
  vi.resetModules();
  stored.clear();
  body = new FakeEl('body');
  const bottom = new FakeEl('div');
  bottom.id = 'ui-bottom';
  body.append(bottom);
  vi.stubGlobal('document', {
    body,
    getElementById: byId,
    createElement: (tag: string) => new FakeEl(tag),
  });
  vi.stubGlobal('sessionStorage', {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => stored.set(key, value),
  });
  vi.stubGlobal('Hooks', {
    on: (name: string, fn: (...args: unknown[]) => unknown) => hooks.set(name, fn),
  });
  world = { isGM: false, enabled: true, owner: true, hp: 20, statuses: new Set(), round: 1 };
  nextTurns = 0;
  vi.stubGlobal('game', {
    get user() {
      return { id: 'me', isGM: world.isGM };
    },
    combat,
    actors: { get: (id: string) => ({ id, isOwner: id === 'barnon' && world.owner }) },
    settings: { get: () => world.enabled, register: vi.fn() },
  });
  await load();
});

describe('the strip model', () => {
  it('counts uses per slot and takes back a deleted card', () => {
    const state = emptyState('fight');
    addUse(state, 'a', { activation: 'bonus', messageId: 'm1' });
    addUse(state, 'a', { activation: 'bonus', messageId: 'm1' });
    expect(state.actors.a?.uses).toHaveLength(1);
    expect(spentOf(state, 'a')).toEqual({ action: false, bonus: true, reaction: false });
    removeMessage(state, 'm1');
    expect(spentOf(state, 'a').bonus).toBe(false);
  });

  it('resets on a later own turn only, never when the fight is stepped back', () => {
    const state = emptyState('fight');
    beginTurn(state, 'a', 2);
    addUse(state, 'a', { activation: 'action', messageId: 'm1' });
    beginTurn(state, 'a', 2);
    beginTurn(state, 'a', 1);
    expect(spentOf(state, 'a').action).toBe(true);
    beginTurn(state, 'a', 3);
    expect(spentOf(state, 'a').action).toBe(false);
  });

  it('starts over in a new fight', () => {
    const state = emptyState('fight');
    addUse(state, 'a', { activation: 'action', messageId: null });
    expect(forCombat(state, 'fight')).toBe(state);
    expect(forCombat(state, 'other').actors).toEqual({});
  });

  it('knows who cannot act', () => {
    const actor = (hp: number, statuses: string[] = []): object => ({
      statuses: new Set(statuses),
      system: { attributes: { hp: { value: hp } } },
    });
    expect(canAct(actor(5))).toBe(true);
    expect(canAct(actor(0))).toBe(false);
    expect(canAct(actor(5, ['stunned']))).toBe(false);
    expect(canAct(actor(5, ['prone']))).toBe(true);
  });
});

describe('the strip', () => {
  it('shows on your own turn with the three slots and End turn', () => {
    expect(shown()).toContain('Your turn: Barnon');
    for (const label of ['Action', 'Bonus action', 'Reaction', 'End turn']) {
      expect(shown()).toContain(label);
    }
  });

  it('is absent for the GM, for another character and when switched off', () => {
    for (const change of [{ isGM: true }, { owner: false }, { enabled: false }]) {
      Object.assign(world, { isGM: false, owner: true, enabled: true }, change);
      redraw();
      expect(bar()).toBeNull();
      expect(endTurn()).toBe(true);
    }
  });

  it('asks once with the action unspent, and the second End turn ends it', () => {
    expect(endTurn()).toBe(false);
    expect(shown()).toContain('You still have your action.');
    click('Keep my turn');
    expect(shown()).toContain('Your turn: Barnon');
    expect(endTurn()).toBe(true);
  });

  it('ends the turn from the question', async () => {
    endTurn();
    click('End turn');
    await vi.waitFor(() => expect(nextTurns).toBe(1));
  });

  it('asks again on the next own turn', () => {
    expect(endTurn()).toBe(false);
    expect(endTurn()).toBe(true);
    world.round = 2;
    redraw();
    expect(endTurn()).toBe(false);
  });

  it('still asks after only a bonus action', () => {
    noteUse(usage('m1', 'bonus'));
    expect(endTurn()).toBe(false);
  });

  it('does not ask after an action, and marks it spent', () => {
    noteUse(usage('m1', 'action'));
    redraw();
    const spent = bar()
      ?.all()
      .filter(e => e.className.includes('mcp-turn-strip-spent'));
    expect(spent?.map(e => e.textContent)).toEqual(['Action']);
    expect(endTurn()).toBe(true);
  });

  it('takes the question down when the action is used while it is open', () => {
    endTurn();
    noteUse(usage('m1', 'action'));
    redraw();
    expect(shown()).toContain('Your turn: Barnon');
  });

  it("ignores a summon's own use", () => {
    noteUse(usage('m1', 'action', 'wolf'));
    expect(endTurn()).toBe(false);
  });

  it('does not ask a character who cannot act', () => {
    world.hp = 0;
    expect(endTurn()).toBe(true);
    world.hp = 20;
    world.statuses = new Set(['stunned']);
    expect(endTurn()).toBe(true);
  });

  it('leaves other updates alone: another user, a backward step, a turn index rewrite', () => {
    expect(holdEndTurn({ turn: 1 }, { direction: 1 }, 'gm')).toBe(true);
    expect(holdEndTurn({ turn: 1 }, { direction: -1 }, 'me')).toBe(true);
    expect(holdEndTurn({ turn: 1 }, {}, 'me')).toBe(true);
    expect(holdEndTurn({}, { direction: 1 }, 'me')).toBe(true);
  });

  it('keeps the count over a reload', async () => {
    noteUse(usage('m1', 'action'));
    vi.resetModules();
    await load();
    expect(endTurn()).toBe(true);
  });
});
