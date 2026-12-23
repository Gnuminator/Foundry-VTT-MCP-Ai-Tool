/**
 * Who `sendChatMessage` speaks as: an NPC by its token on the scene players are on, a player
 * character by its own name, and a refusal when the name players know is not clear.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTestWorld, type TestWorld } from '../test-support/foundry-mock/index.js';
import { makeToken } from '../test-support/foundry-mock/documents.js';
import { FoundryDataAccess } from '../data-access.js';

let world: TestWorld;
let restore: () => void;
let da: FoundryDataAccess;

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  world = createTestWorld();
  restore = world.install();
  da = new FoundryDataAccess();
});

afterEach(() => {
  restore();
  vi.restoreAllMocks();
});

type TokenSpec = { id: string; name: string; actorId: string; hidden?: boolean };

function addScene(id: string, active: boolean, tokens: TokenSpec[]): void {
  world.addScene({ id, name: id, active, tokens: tokens.map(t => makeToken(t)) });
}

function addNpc(extra: Record<string, unknown> = {}): void {
  world.addActor({ id: 'npc', name: 'Noble', type: 'npc', ...extra });
}

function posted(): Array<{ speaker: Record<string, unknown> }> {
  return Array.from(world.messages.contents) as unknown as Array<{
    speaker: Record<string, unknown>;
  }>;
}

const say = (extra: Record<string, unknown>): ReturnType<FoundryDataAccess['sendChatMessage']> =>
  da.sendChatMessage({ message: 'Hello', ...extra });

describe('sendChatMessage: the name players read', () => {
  it('speaks as the NPC token on the players scene, not as the actor', async () => {
    addNpc();
    addScene('play', true, [{ id: 't1', name: 'Ismark', actorId: 'npc' }]);

    const result = await say({ speakerActorName: 'Noble' });

    expect(result.speaker).toBe('Ismark');
    expect(posted()[0]?.speaker).toEqual({
      scene: 'play',
      actor: 'npc',
      token: 't1',
      alias: 'Ismark',
    });
  });

  it('uses the players scene, not the one the GM is viewing', async () => {
    addNpc();
    addScene('play', true, [{ id: 't1', name: 'Ismark', actorId: 'npc' }]);
    addScene('prep', false, [{ id: 't2', name: 'Traitor', actorId: 'npc' }]);
    world.setActiveScene('prep');

    expect((await say({ speakerActorId: 'npc' })).speaker).toBe('Ismark');
  });

  it('takes a token name or id as the speaker name', async () => {
    addNpc();
    addScene('play', true, [
      { id: 't1', name: 'Ismark', actorId: 'npc' },
      { id: 't2', name: 'Stranger', actorId: 'npc' },
    ]);

    expect((await say({ speakerActorName: 'stranger' })).speaker).toBe('Stranger');
    expect((await say({ speakerActorName: 't1' })).speaker).toBe('Ismark');
    expect((await say({ speakerActorId: 'npc', speakerActorName: 'Stranger' })).speaker).toBe(
      'Stranger'
    );
  });

  it('refuses when the tokens on the scene are named differently, and posts nothing', async () => {
    addNpc();
    addScene('play', true, [
      { id: 't1', name: 'Ismark', actorId: 'npc' },
      { id: 't2', name: 'Stranger', actorId: 'npc', hidden: true },
    ]);

    await expect(say({ speakerActorId: 'npc' })).rejects.toThrow(
      /"Ismark" \(t1\), "Stranger" \(t2, hidden\).*speakerActorName/
    );
    expect(posted()).toHaveLength(0);
  });

  it('speaks when several tokens share one name', async () => {
    addNpc();
    addScene('play', true, [
      { id: 't1', name: 'Guard', actorId: 'npc' },
      { id: 't2', name: 'Guard', actorId: 'npc' },
    ]);

    expect((await say({ speakerActorId: 'npc' })).speaker).toBe('Guard');
  });

  it('uses the actor name without a token when no token is named otherwise', async () => {
    addNpc({ prototypeToken: { name: 'Noble' } });
    addScene('play', true, []);

    expect((await say({ speakerActorId: 'npc' })).speaker).toBe('Noble');
    expect(posted()[0]?.speaker.token).toBeNull();
  });

  it('refuses without a token when a token elsewhere is named differently', async () => {
    addNpc();
    addScene('play', true, []);
    addScene('other', false, [{ id: 't9', name: 'Ismark', actorId: 'npc' }]);

    await expect(say({ speakerActorName: 'Noble' })).rejects.toThrow(/"Ismark"/);
    expect(posted()).toHaveLength(0);
    expect((await say({ speakerActorId: 'npc', speakerActorName: 'Ismark' })).speaker).toBe(
      'Ismark'
    );
  });

  it('refuses without a token when the prototype token is named differently', async () => {
    addNpc({ prototypeToken: { name: 'Commoner' } });

    await expect(say({ speakerActorId: 'npc' })).rejects.toThrow(/"Commoner"/);
  });

  it('does not count the actor name as a pick, though the prototype carries it', async () => {
    addNpc({ prototypeToken: { name: 'Noble' } });
    addScene('play', true, []);
    addScene('other', false, [{ id: 't9', name: 'Ismark', actorId: 'npc' }]);

    await expect(say({ speakerActorName: 'Noble' })).rejects.toThrow(
      /"Ismark".*Place the token on the active scene/
    );
    await expect(say({ speakerActorId: 'npc', speakerActorName: 'Noble' })).rejects.toThrow(
      /"Ismark"/
    );
    expect(posted()).toHaveLength(0);
  });

  it('refuses a speaker that matches nothing instead of posting as the GM', async () => {
    addNpc();

    await expect(say({ speakerActorName: 'Ghost' })).rejects.toThrow(/No speaker matches "Ghost"/);
    await expect(say({ speakerActorId: 'nope' })).rejects.toThrow(/No speaker matches "nope"/);
    expect(posted()).toHaveLength(0);
    expect((await say({})).speaker).toBe('Gamemaster');
  });

  it('keeps a player character under its own name', async () => {
    world.addActor({ id: 'pc', name: 'Silvera', type: 'character', hasPlayerOwner: true });
    addScene('play', true, [{ id: 't1', name: 'Hooded Figure', actorId: 'pc' }]);

    expect((await say({ speakerActorName: 'Hooded Figure' })).speaker).toBe('Silvera');
  });

  it('does not refuse a whisper only the GM reads, but does for a player', async () => {
    addNpc();
    addScene('play', true, [
      { id: 't1', name: 'Ismark', actorId: 'npc' },
      { id: 't2', name: 'Stranger', actorId: 'npc' },
    ]);
    world.addUser({ id: 'gm1', name: 'Danni', isGM: true });
    world.addUser({ id: 'u1', name: 'Alice', isGM: false });
    const whisper = (to: string): ReturnType<FoundryDataAccess['sendChatMessage']> =>
      say({ speakerActorId: 'npc', messageType: 'whisper', whisperTargets: [to] });

    expect((await whisper('Danni')).speaker).toBe('Noble');
    await expect(whisper('Alice')).rejects.toThrow(/different names/);
    expect(posted()).toHaveLength(1);
  });
});
