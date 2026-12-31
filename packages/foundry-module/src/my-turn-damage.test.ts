import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./usage-recorder.js', () => ({ trackUsage: vi.fn() }));

import type * as Damage from './my-turn-damage.js';

let damage: typeof Damage;
const stored = new Map<string, string>();
const messages = new Map<string, Record<string, unknown>>();
const chatAction = vi.fn();
const combat = { id: 'fight', started: true, round: 1, combatant: { id: 'c1' } };

let clickY = 5;

class FakeEl {
  className = '';
  textContent = '';
  type = '';
  children: FakeEl[] = [];
  private clicks: Array<(e: object) => void> = [];
  addEventListener(_type: string, fn: (e: object) => void): void {
    this.clicks.push(fn);
  }
  click(): void {
    for (const fn of this.clicks) fn({ clientY: clickY });
  }
  append(...items: FakeEl[]): void {
    this.children.push(...items);
  }
  all(): FakeEl[] {
    return [this, ...this.children.flatMap(c => c.all())];
  }
}

const row = (): FakeEl | null => damage.damageRow(() => {}) as unknown as FakeEl | null;
const labels = (): string[] =>
  row()
    ?.all()
    .map(e => e.textContent)
    .filter(Boolean) ?? [];
const click = (label: string): void => {
  const found = row()
    ?.all()
    .find(e => e.textContent === label);
  if (!found) throw new Error(`no button ${label}`);
  found.click();
};

const activity = (name: string, type = 'attack'): object => ({
  activity: { uuid: `Item.${name}.Activity.a`, type },
  item: { name },
});

/** A usage card and, for an attack, its attack roll message. */
function attack(
  name: string,
  { total = 17, isCritical = false, actor = 'barnon', blind = false, author = 'me' } = {}
): void {
  const cardId = `card-${name}`;
  const card = {
    id: cardId,
    type: 'usage',
    author: { id: author },
    speaker: { actor },
    system: { ...activity(name), buttons: [{ action: 'rollDamage' }] },
    getAssociatedActivity: (): object => ({ onChatAction: chatAction }),
    getAssociatedRolls: (): unknown[] => [],
  };
  const roll = {
    id: `roll-${name}`,
    type: 'attack',
    blind,
    author: { id: author },
    speaker: { actor },
    rolls: [{ total, isCritical }],
    system: { ...activity(name), origin: { id: cardId } },
  };
  messages.set(cardId, card);
  messages.set(roll.id, roll);
  damage.noteDamageMessage(card, combat);
  damage.noteDamageMessage(roll, combat);
}

const damageRoll = (name: string): boolean =>
  damage.noteDamageMessage(
    { type: 'damage', system: { ...activity(name), origin: `card-${name}` } },
    combat
  );

beforeEach(async () => {
  vi.resetModules();
  stored.clear();
  messages.clear();
  chatAction.mockReset();
  vi.unstubAllGlobals();
  clickY = 5;
  vi.stubGlobal('sessionStorage', {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => stored.set(key, value),
  });
  vi.stubGlobal('document', { createElement: () => new FakeEl() });
  vi.stubGlobal('game', {
    user: { id: 'me' },
    messages: { get: (id: string) => messages.get(id) },
    actors: { get: (id: string) => ({ isOwner: id === 'barnon' }) },
  });
  vi.stubGlobal('fromUuidSync', () => null);
  damage = await import('./my-turn-damage.js');
});

describe('the damage button', () => {
  it('shows the total and the same wording whether it hits or not', () => {
    attack('Flail', { total: 3 });
    expect(labels()).toEqual(['Flail: 3 to hit', 'If it hits: roll damage', 'It missed']);
    attack('Flail2', { total: 30 });
    expect(labels()).toContain('If it hits: roll damage');
  });

  it('offers the critical on a natural 20', () => {
    attack('Flail', { isCritical: true });
    expect(labels()).toEqual(['Flail: 17 to hit', 'Roll critical damage', 'It missed']);
  });

  it('gives nothing away about a blind roll', () => {
    attack('Flail', { isCritical: true, blind: true });
    expect(labels()).toEqual(['Flail', 'If it hits: roll damage', 'It missed']);
  });

  it('keeps the newest button when a closed window belonged to another card', () => {
    attack('Flail');
    attack('Axe');
    click('Roll damage: Flail: 17 to hit');
    damageRoll('Axe');
    expect(labels()).toContain('Flail: 17 to hit');
  });

  it('holds the button while the dice roll, and a damage roll meanwhile settles it', async () => {
    let land: () => void = () => {};
    const redraw = vi.fn();
    damage.holdDamage('roll-Flail', new Promise<void>(done => (land = done)), redraw);
    attack('Flail');
    expect(row()).toBeNull();
    expect(damage.hasDamage()).toBe(false);
    land();
    await vi.waitFor(() => expect(redraw).toHaveBeenCalled());
    expect(row()).not.toBeNull();
    damage.holdDamage('roll-Axe', new Promise<void>(done => (land = done)), redraw);
    attack('Axe');
    damageRoll('Axe');
    land();
    expect(labels()).toContain('Flail: 17 to hit');
    expect(labels()).not.toContain('Axe: 17 to hit');
  });

  it("ignores another player's attack and a character you do not own", () => {
    attack('Flail', { author: 'other' });
    attack('Bite', { actor: 'wolf' });
    expect(row()).toBeNull();
  });

  it('gives a save spell its own button from the card alone', () => {
    const card = {
      id: 'card-fire',
      type: 'usage',
      author: { id: 'me' },
      speaker: { actor: 'barnon' },
      system: { ...activity('Fire', 'save'), buttons: [{ action: 'rollDamage' }] },
    };
    messages.set(card.id, card);
    expect(damage.noteDamageMessage(card, combat)).toBe(true);
    expect(labels()).toEqual(['Fire', 'Roll damage', 'Clear']);
  });

  it('runs the card action with its own attack roll and the card as the click origin', async () => {
    attack('Flail');
    attack('Axe');
    click('Roll damage: Flail: 17 to hit');
    await vi.waitFor(() => expect(chatAction).toHaveBeenCalled());
    const [event, target, message] = chatAction.mock.calls[0] as [
      { target: { closest(): { dataset: { messageId: string } } } },
      { dataset: { action: string } },
      { getAssociatedRolls(type: string): Array<{ id: string }> },
    ];
    expect(target.dataset.action).toBe('rollDamage');
    expect(event.target.closest().dataset.messageId).toBe('card-Flail');
    expect(message.getAssociatedRolls('attack').map(m => m.id)).toEqual(['roll-Flail']);
  });

  it('lowers a click near the bottom so the damage window stays on screen', async () => {
    vi.stubGlobal('innerHeight', 900);
    clickY = 700;
    attack('Flail');
    click('If it hits: roll damage');
    await vi.waitFor(() => expect(chatAction).toHaveBeenCalled());
    expect((chatAction.mock.calls[0]?.[0] as { clientY: number }).clientY).toBe(500);
  });

  it('leaves with the damage roll, the older one staying', () => {
    attack('Flail');
    attack('Axe');
    expect(damageRoll('Flail')).toBe(true);
    expect(labels()).toEqual(['Axe: 17 to hit', 'If it hits: roll damage', 'It missed']);
    damageRoll('Axe');
    expect(row()).toBeNull();
  });

  it('leaves with It missed, the turn, the fight and a deleted card', () => {
    attack('Flail');
    click('It missed');
    expect(row()).toBeNull();
    attack('Flail');
    damage.pruneDamage({ ...combat, combatant: { id: 'c2' } });
    expect(row()).toBeNull();
    attack('Flail');
    damage.pruneDamage(null);
    expect(row()).toBeNull();
    attack('Flail');
    damage.forgetDamageMessage('card-Flail');
    expect(row()).toBeNull();
  });

  it('keeps the button over a reload', async () => {
    attack('Flail');
    vi.resetModules();
    damage = await import('./my-turn-damage.js');
    damage.loadDamage();
    expect(labels()).toContain('Flail: 17 to hit');
  });
});
