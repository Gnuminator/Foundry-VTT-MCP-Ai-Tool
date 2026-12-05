/**
 * setNpcOnStage on the Foundry mock: who may go on stage, what the Table TV is allowed to read,
 * and how the stored setting changes. The text players see is the stored `label`: it is the true
 * name only when the GM said the players know it (`nameKnown`) or a visible token already shows
 * it; otherwise null, so an unknown name never reaches the TV.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MODULE_ID } from './constants.js';
import { setNpcOnStage } from './npc-on-stage.js';
import { stageCaption } from './npc-on-stage-model.js';
import { createTestWorld, makeToken, type TestWorld } from './test-support/foundry-mock/index.js';

let world: TestWorld;
let restore: () => void;

const stored = (): Record<string, unknown> | undefined =>
  world.settings.get(`${MODULE_ID}.npcOnStage`) as Record<string, unknown> | undefined;

beforeEach(() => {
  world = createTestWorld();
  world.addUser({ id: 'p1', name: 'Alice', isGM: false });
  world.addActor({
    id: 'hrafne',
    name: 'Hrafne the Seer',
    type: 'npc',
    img: 'tokens/hrafne.webp',
    ownership: { default: 0 },
  });
  world.addActor({ id: 'hero', name: 'Silvera', type: 'character', ownership: { p1: 3 } });
  restore = world.install();
});

afterEach(() => restore());

describe('setNpcOnStage', () => {
  it('refuses a player character', async () => {
    await expect(setNpcOnStage({ actorId: 'hero' })).rejects.toThrow(
      'Silvera is a player character; only NPCs go on stage.'
    );
    expect(stored()).toBeUndefined();
  });

  it('refuses an actor that is not there, and a request with no actor', async () => {
    await expect(setNpcOnStage({ actorId: 'nobody' })).rejects.toThrow(/Actor not found/);
    await expect(setNpcOnStage({ actorName: 'Nobody' })).rejects.toThrow(/Actor not found/);
    await expect(setNpcOnStage({})).rejects.toThrow(/Actor not found/);
  });

  it('gives the duplicate-name error when two NPCs share the name', async () => {
    world.addActor({ id: 'hrafne2', name: 'hrafne the seer ', type: 'npc' });
    await expect(setNpcOnStage({ actorName: 'Hrafne the Seer' })).rejects.toThrow(
      'More than one actor is named "Hrafne the Seer"; use actorId.'
    );
    expect(stored()).toBeUndefined();
    // The id still works.
    await expect(setNpcOnStage({ actorId: 'hrafne2' })).resolves.toMatchObject({ success: true });
  });

  it('finds an NPC by name, ignoring case and surrounding spaces', async () => {
    const reply = await setNpcOnStage({ actorName: '  HRAFNE the seer ' });
    expect(reply.onStage?.actorId).toBe('hrafne');
  });

  it('puts the NPC on stage with the portrait and no name the players do not know', async () => {
    const reply = await setNpcOnStage({ actorId: 'hrafne' });
    expect(reply).toEqual({
      success: true,
      onStage: { actorId: 'hrafne', name: 'Hrafne the Seer', nameShown: false },
      previous: null,
    });
    expect(stored()).toMatchObject({ actorId: 'hrafne', label: null, img: 'tokens/hrafne.webp' });
    expect(JSON.stringify(stored())).not.toContain('Hrafne');
    expect(stageCaption(stored() as never)).not.toContain('Hrafne');
  });

  it('shows the true name when the GM says the players know it', async () => {
    const reply = await setNpcOnStage({ actorId: 'hrafne', nameKnown: true });
    expect(reply.onStage?.nameShown).toBe(true);
    expect(stored()).toMatchObject({ label: 'Hrafne the Seer' });
  });

  it('shows only the name a visible token carries, which is not the true name', async () => {
    world.addScene({
      id: 's1',
      active: true,
      tokens: [
        makeToken({
          id: 't1',
          actorId: 'hrafne',
          name: 'Old woman',
          displayName: 50,
          hidden: false,
        }),
      ],
    });
    world.setActiveScene('s1');
    const reply = await setNpcOnStage({ actorId: 'hrafne' });
    expect(reply.onStage?.nameShown).toBe(false);
    expect(stored()).toMatchObject({ label: 'Old woman' });
    expect(JSON.stringify(stored())).not.toContain('Hrafne');
  });

  it('reports who was on stage before', async () => {
    await setNpcOnStage({ actorId: 'hrafne' });
    world.addActor({ id: 'ismark', name: 'Ismark', type: 'npc' });
    const reply = await setNpcOnStage({ actorId: 'ismark' });
    expect(reply.previous).toEqual({ actorId: 'hrafne' });
    expect(stored()).toMatchObject({ actorId: 'ismark' });
  });

  it('clear empties the stage and reports who left', async () => {
    await setNpcOnStage({ actorId: 'hrafne' });
    const reply = await setNpcOnStage({ clear: true });
    expect(reply).toEqual({ success: true, onStage: null, previous: { actorId: 'hrafne' } });
    expect(stored()).toEqual({});
  });

  it('clear on an empty stage is fine and has no previous', async () => {
    const reply = await setNpcOnStage({ clear: true });
    expect(reply).toEqual({ success: true, onStage: null, previous: null });
  });
});
