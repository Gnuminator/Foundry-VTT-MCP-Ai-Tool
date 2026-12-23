/**
 * From the real session event tracker to the real player feed: a monster on another scene must
 * never reach the players, even with its name shown to everyone on that scene (its token is
 * not hidden, `displayName` ALWAYS). The dashboard's canary tests write the visibility mark by
 * hand, so only this path shows what the module stamps.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { projectEvents } from '../../cogm-dashboard/src/player/projection.js';
import { EventTracker } from './session-events.js';
import {
  createTestWorld,
  makeActor,
  makeToken,
  type TestWorld,
} from './test-support/foundry-mock/index.js';

let world: TestWorld;
let restore: () => void;

beforeEach(() => {
  world = createTestWorld();
  restore = world.install();
});

afterEach(() => {
  restore();
});

const ALWAYS = 50;

/** An unlinked monster token on `scene`, with the synthetic actor Foundry makes for it. */
function monsterToken(id: string, name: string): ReturnType<typeof makeToken> {
  const actor = makeActor({
    id: 'base',
    uuid: `Scene.x.Token.${id}.Actor.base`,
    name,
    type: 'npc',
    system: { attributes: { hp: { value: 20, max: 20 } } },
  });
  const token = makeToken({ id, name, actorId: 'base', actorLink: false, displayName: ALWAYS });
  token.actor = actor;
  actor.token = token;
  return token;
}

function feedAfterDamage(monsterOnActiveScene: boolean): string[] {
  const ogre = monsterToken('ogre', 'Grell the Ogre');
  world.addScene({
    id: 'here',
    name: 'Barovia',
    active: true,
    tokens: monsterOnActiveScene ? [ogre] : [],
  });
  world.addScene({ id: 'there', name: 'Crypt', tokens: monsterOnActiveScene ? [] : [ogre] });

  const tracker = new EventTracker();
  tracker.registerHooks();
  const actor = ogre.actor as { system: unknown };
  const hooks = (
    globalThis as unknown as { Hooks: { callAll: (n: string, ...a: unknown[]) => void } }
  ).Hooks;
  const change = (value: number): unknown => ({ system: { attributes: { hp: { value } } } });
  hooks.callAll('updateActor', actor, change(20));
  hooks.callAll('updateActor', actor, change(0));
  hooks.callAll('createActiveEffect', {
    name: 'Prone',
    parent: actor,
    statuses: new Set(['prone']),
  });

  return projectEvents(tracker.getSessionLog({}) as never).map(e => e.text);
}

describe('player feed and monsters on another scene', () => {
  it('says nothing about a monster on a scene the players are not on', () => {
    const feed = feedAfterDamage(false);
    expect(feed.join(' ')).not.toContain('Grell');
    expect(feed).toEqual([]);
  });

  it('tells players about the same monster on their scene (the control)', () => {
    const feed = feedAfterDamage(true);
    expect(feed).toContain('Grell the Ogre was hit.');
    expect(feed).toContain('Grell the Ogre went down.');
    expect(feed).toContain('Grell the Ogre is now Prone.');
  });
});
