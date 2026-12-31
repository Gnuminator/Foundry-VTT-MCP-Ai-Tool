import { describe, expect, it, vi } from 'vitest';

import { LIGHT_CHECK_MS, NAP_HOLD_MS, Nap, presenceOf } from './nap.js';

const BRIDGE = { activeUsers: [{ name: 'Assistant GM' }] };
const PERSON = { activeUsers: [{ name: 'Assistant GM' }, { name: 'Ebbe' }] };

interface Harness {
  nap: Nap;
  state: { world: unknown; pageOpen: boolean; sessionOpen: boolean };
  onWake: () => void;
  readWorld: () => Promise<unknown>;
  advance: (ms: number) => void;
  pass: (minutes: number) => Promise<void>;
}

function harness(world: unknown = BRIDGE): Harness {
  let now = 1_000_000;
  const state = { world, pageOpen: false, sessionOpen: false };
  const onWake = vi.fn();
  const readWorld = vi.fn(
    (): Promise<unknown> =>
      state.world instanceof Error ? Promise.reject(state.world) : Promise.resolve(state.world)
  );
  const nap = new Nap({
    now: (): number => now,
    bridgeUser: 'Assistant GM',
    pageOpen: (): boolean => state.pageOpen,
    sessionOpen: (): boolean => state.sessionOpen,
    readWorld,
    onWake,
  });
  return {
    nap,
    state,
    onWake,
    readWorld,
    advance: (ms: number): void => {
      now += ms;
    },
    /** Minutes of light checks, one each minute. */
    async pass(minutes: number): Promise<void> {
      for (let i = 0; i < minutes; i++) {
        now += LIGHT_CHECK_MS;
        await nap.check();
      }
    },
  };
}

describe('presenceOf', () => {
  it('does not count the bridge user as a person', () => {
    expect(presenceOf(BRIDGE, 'Assistant GM')).toBe('nobody');
    expect(presenceOf(PERSON, 'assistant gm')).toBe('someone');
  });

  it('cannot tell from a missing, empty or broken list', () => {
    expect(presenceOf({}, 'Assistant GM')).toBe('unknown');
    expect(presenceOf({ activeUsers: [] }, 'Assistant GM')).toBe('unknown');
    expect(presenceOf(null, 'Assistant GM')).toBe('unknown');
  });
});

describe('the nap', () => {
  it('sleeps ten minutes after the last use, with only the bridge user in the world', async () => {
    const h = harness();
    await h.pass(9);
    expect(h.nap.asleep()).toBe(false);
    await h.pass(2);
    expect(h.nap.asleep()).toBe(true);
  });

  it.each([
    ['a page is open', { pageOpen: true }],
    ['a play session runs', { sessionOpen: true }],
    ['a person is in the world', { world: PERSON }],
  ])('stays awake while %s', async (_what, change) => {
    const h = harness();
    Object.assign(h.state, change);
    await h.pass(30);
    expect(h.nap.asleep()).toBe(false);
    expect(h.onWake).not.toHaveBeenCalled();
  });

  it('stays awake when who is in the world cannot be read', async () => {
    const h = harness(new Error('module not connected'));
    await h.pass(30);
    expect(h.nap.asleep()).toBe(false);
  });

  it('wakes at once on a page request, and only once', async () => {
    const h = harness();
    await h.pass(30);
    expect(h.nap.asleep()).toBe(true);
    h.nap.use();
    h.nap.use();
    expect(h.nap.asleep()).toBe(false);
    expect(h.onWake).toHaveBeenCalledTimes(1);
  });

  it('notices a person joining at the next light check', async () => {
    const h = harness();
    await h.pass(30);
    h.state.world = PERSON;
    await h.pass(1);
    expect(h.nap.asleep()).toBe(false);
    expect(h.onWake).toHaveBeenCalledTimes(1);
  });

  it('gives a page that just closed ten more minutes', async () => {
    const h = harness();
    h.state.pageOpen = true;
    await h.pass(30);
    h.state.pageOpen = false;
    await h.pass(9);
    expect(h.nap.asleep()).toBe(false);
    await h.pass(2);
    expect(h.nap.asleep()).toBe(true);
  });

  it('does not read who is in the world while a page is open', async () => {
    const h = harness();
    h.state.pageOpen = true;
    await h.pass(5);
    expect(h.readWorld).not.toHaveBeenCalled();
  });

  it('lets every timer run while awake, and each at its own slow pace while asleep', async () => {
    const h = harness();
    expect(h.nap.due('combat', 600_000)).toBe(true);
    expect(h.nap.due('combat', 600_000)).toBe(true);
    await h.pass(30);
    expect(h.nap.due('combat', 600_000)).toBe(true);
    h.advance(4000);
    expect(h.nap.due('combat', 600_000)).toBe(false);
    expect(h.nap.due('errors', 600_000)).toBe(true);
    await h.pass(10);
    expect(h.nap.due('combat', 600_000)).toBe(true);
    expect(NAP_HOLD_MS).toBe(600_000);
  });
});
