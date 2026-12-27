import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MODULE_ID } from './constants.js';
import {
  damageOriginOf,
  installDamageOriginHooks,
  noteDamageApply,
  stampDamageOrigin,
} from './damage-origin.js';

const actor = { uuid: 'Actor.specter' };
const card = { originatingMessage: { id: 'card1' } };
const hpUpdate = { 'system.attributes.hp.value': 75 };

beforeEach(() => {
  vi.useRealTimers();
  stampDamageOrigin(actor, hpUpdate, {}); // consume what a test left behind
});

describe('damage origin across browsers', () => {
  it('writes the card into the HP update options, keeping the other marker keys', () => {
    noteDamageApply(actor, card);
    const options: Record<string, unknown> = { [MODULE_ID]: { changeId: 'c1' } };
    stampDamageOrigin(actor, hpUpdate, options);
    expect(options[MODULE_ID]).toEqual({ changeId: 'c1', damageMessageId: 'card1' });
    expect(damageOriginOf(options)).toBe('card1');
  });

  it('accepts a nested update and stamps only once', () => {
    noteDamageApply(actor, card);
    const first: Record<string, unknown> = {};
    stampDamageOrigin(actor, { system: { attributes: { hp: { value: 3 } } } }, first);
    const second: Record<string, unknown> = {};
    stampDamageOrigin(actor, hpUpdate, second);
    expect(damageOriginOf(first)).toBe('card1');
    expect(damageOriginOf(second)).toBeNull();
  });

  it('leaves other actors, other updates and applications without a card alone', () => {
    noteDamageApply(actor, card);
    const options: Record<string, unknown> = {};
    stampDamageOrigin({ uuid: 'Actor.other' }, hpUpdate, options);
    stampDamageOrigin(actor, { name: 'Renamed' }, options);
    expect(damageOriginOf(options)).toBeNull();

    noteDamageApply(actor, {}); // the token HP bar: no card
    stampDamageOrigin(actor, hpUpdate, options);
    expect(damageOriginOf(options)).toBeNull();
  });

  it('forgets an application that never updated the actor', () => {
    vi.useFakeTimers();
    noteDamageApply(actor, card);
    vi.advanceTimersByTime(6_000);
    const options: Record<string, unknown> = {};
    stampDamageOrigin(actor, hpUpdate, options);
    expect(damageOriginOf(options)).toBeNull();
  });

  it('listens on the dnd5e apply and the actor update', () => {
    const hooks: Record<string, (...args: unknown[]) => void> = {};
    (globalThis as any).Hooks = {
      on: (name: string, fn: (...args: unknown[]) => void): void => {
        hooks[name] = fn;
      },
    };
    installDamageOriginHooks();
    hooks['dnd5e.preApplyDamage']?.(actor, 5, {}, card);
    const options: Record<string, unknown> = {};
    hooks['preUpdateActor']?.(actor, hpUpdate, options);
    expect(damageOriginOf(options)).toBe('card1');

    // Applied but never written (another module blocked it): a later edit gets no card.
    hooks['dnd5e.preApplyDamage']?.(actor, 5, {}, card);
    hooks['dnd5e.applyDamage']?.(actor, 5, card);
    const later: Record<string, unknown> = {};
    hooks['preUpdateActor']?.(actor, hpUpdate, later);
    expect(damageOriginOf(later)).toBeNull();
  });
});
