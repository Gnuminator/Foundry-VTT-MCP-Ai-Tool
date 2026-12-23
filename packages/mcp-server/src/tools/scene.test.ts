import { describe, expect, it } from 'vitest';

import { makeTools } from '../test-support/make-tool-harness.js';

import { SceneTools } from './scene.js';

/**
 * Tests for SceneTools: a thin, deterministic layer over FoundryClient.query.
 * Pattern: validate args → dispatch correct `foundry-mcp-bridge.*` method →
 * propagate foundry-side failures (always throw) → transform / shape the result.
 *
 * Both handlers do non-trivial shaping via private format* helpers; we cover the
 * key transformations on representative mock responses.
 */

// ---------------------------------------------------------------------------
// getToolDefinitions
// ---------------------------------------------------------------------------

describe('SceneTools.getToolDefinitions', () => {
  it('exposes the four scene tools with object input schemas', () => {
    const { tools } = makeTools(SceneTools);
    const defs = tools.getToolDefinitions();
    expect(defs.map(d => d.name)).toEqual([
      'get-current-scene',
      'get-world-info',
      'list-scenes',
      'switch-scene',
    ]);
    for (const d of defs) {
      expect((d.inputSchema as any).type).toBe('object');
    }
  });

  it('list-scenes has no required fields', () => {
    const { tools } = makeTools(SceneTools);
    const def = tools.getToolDefinitions().find(d => d.name === 'list-scenes')!;
    expect((def.inputSchema as any).required).toBeUndefined();
  });

  it('switch-scene requires scene', () => {
    const { tools } = makeTools(SceneTools);
    const def = tools.getToolDefinitions().find(d => d.name === 'switch-scene')!;
    expect((def.inputSchema as any).required).toEqual(['scene']);
  });

  it('get-current-scene has no required fields', () => {
    const { tools } = makeTools(SceneTools);
    const defs = tools.getToolDefinitions();
    const def = defs.find(d => d.name === 'get-current-scene')!;
    expect((def.inputSchema as any).required).toBeUndefined();
  });

  it('get-world-info has no required fields', () => {
    const { tools } = makeTools(SceneTools);
    const defs = tools.getToolDefinitions();
    const def = defs.find(d => d.name === 'get-world-info')!;
    expect((def.inputSchema as any).required).toBeUndefined();
  });

  it('get-current-scene declares includeTokens and includeHidden properties', () => {
    const { tools } = makeTools(SceneTools);
    const defs = tools.getToolDefinitions();
    const def = defs.find(d => d.name === 'get-current-scene')!;
    const props = (def.inputSchema as any).properties;
    expect(props).toHaveProperty('includeTokens');
    expect(props).toHaveProperty('includeHidden');
  });
});

// ---------------------------------------------------------------------------
// handleGetCurrentScene
// ---------------------------------------------------------------------------

describe('SceneTools.handleGetCurrentScene', () => {
  /** Minimal valid scene payload returned by the bridge. */
  const minimalScene = {
    id: 'scene-abc',
    name: 'Dungeon Level 1',
    active: true,
    width: 3000,
    height: 2000,
    padding: 0.25,
    background: 'dungeon.jpg',
    navigation: true,
    walls: 12,
    lights: 4,
    sounds: 2,
    notes: [],
    tokens: [],
  };

  it('dispatches foundry-mcp-bridge.getActiveScene with no extra params', async () => {
    const { tools, query } = makeTools(SceneTools, () => minimalScene);
    await tools.handleGetCurrentScene({});
    expect(query).toHaveBeenCalledWith('foundry-mcp-bridge.getActiveScene');
    expect(query).toHaveBeenCalledTimes(1);
  });

  it('shapes the response: top-level fields id/name/active/dimensions/hasBackground/navigation/elements', async () => {
    const { tools } = makeTools(SceneTools, () => minimalScene);
    const result = await tools.handleGetCurrentScene({});
    expect(result.id).toBe('scene-abc');
    expect(result.name).toBe('Dungeon Level 1');
    expect(result.active).toBe(true);
    expect(result.dimensions).toEqual({ width: 3000, height: 2000, padding: 0.25 });
    expect(result.hasBackground).toBe(true);
    expect(result.navigation).toBe(true);
    expect(result.elements).toEqual({ walls: 12, lights: 4, sounds: 2, notes: 0 });
  });

  it('hasBackground is false when background is falsy', async () => {
    const { tools } = makeTools(SceneTools, () => ({ ...minimalScene, background: undefined }));
    const result = await tools.handleGetCurrentScene({});
    expect(result.hasBackground).toBe(false);
  });

  it('includes token list and summary when includeTokens is true (default)', async () => {
    const scene = {
      ...minimalScene,
      tokens: [
        {
          id: 't1',
          name: 'Goblin',
          x: 100,
          y: 200,
          width: 1,
          height: 1,
          actorId: 'a1',
          disposition: -1,
          hidden: false,
          img: 'goblin.png',
        },
        {
          id: 't2',
          name: 'Guard',
          x: 300,
          y: 400,
          width: 1,
          height: 1,
          actorId: null,
          disposition: 1,
          hidden: false,
          img: '',
        },
      ],
    };
    const { tools } = makeTools(SceneTools, () => scene);
    const result = await tools.handleGetCurrentScene({ includeTokens: true });
    expect(result.tokens).toHaveLength(2);
    expect(result.tokenSummary.total).toBe(2);
    expect(result.tokenSummary.byDisposition.hostile).toBe(1);
    expect(result.tokenSummary.byDisposition.friendly).toBe(1);
    expect(result.tokenSummary.hasActors).toBe(1);
    expect(result.tokenSummary.withoutActors).toBe(1);
  });

  it('omits token list and summary when includeTokens is false', async () => {
    const scene = {
      ...minimalScene,
      tokens: [
        {
          id: 't1',
          name: 'Goblin',
          x: 100,
          y: 200,
          width: 1,
          height: 1,
          actorId: 'a1',
          disposition: -1,
          hidden: false,
          img: 'goblin.png',
        },
      ],
    };
    const { tools } = makeTools(SceneTools, () => scene);
    const result = await tools.handleGetCurrentScene({ includeTokens: false });
    expect(result.tokens).toBeUndefined();
    expect(result.tokenSummary).toBeUndefined();
  });

  it('filters out hidden tokens when includeHidden is false (default)', async () => {
    const scene = {
      ...minimalScene,
      tokens: [
        {
          id: 't1',
          name: 'Goblin',
          x: 0,
          y: 0,
          width: 1,
          height: 1,
          actorId: null,
          disposition: -1,
          hidden: false,
          img: '',
        },
        {
          id: 't2',
          name: 'Hidden Spy',
          x: 0,
          y: 0,
          width: 1,
          height: 1,
          actorId: null,
          disposition: 0,
          hidden: true,
          img: '',
        },
      ],
    };
    const { tools } = makeTools(SceneTools, () => scene);
    const result = await tools.handleGetCurrentScene({ includeTokens: true, includeHidden: false });
    expect(result.tokens).toHaveLength(1);
    expect(result.tokens[0].name).toBe('Goblin');
    expect(result.tokenSummary.total).toBe(1);
  });

  it('includes hidden tokens when includeHidden is true', async () => {
    const scene = {
      ...minimalScene,
      tokens: [
        {
          id: 't1',
          name: 'Goblin',
          x: 0,
          y: 0,
          width: 1,
          height: 1,
          actorId: null,
          disposition: -1,
          hidden: false,
          img: '',
        },
        {
          id: 't2',
          name: 'Hidden Spy',
          x: 0,
          y: 0,
          width: 1,
          height: 1,
          actorId: null,
          disposition: 0,
          hidden: true,
          img: '',
        },
      ],
    };
    const { tools } = makeTools(SceneTools, () => scene);
    const result = await tools.handleGetCurrentScene({ includeTokens: true, includeHidden: true });
    expect(result.tokens).toHaveLength(2);
    expect(result.tokenSummary.total).toBe(2);
  });

  it('shapes individual token fields correctly', async () => {
    const scene = {
      ...minimalScene,
      tokens: [
        {
          id: 't1',
          name: 'Orc',
          x: 150,
          y: 250,
          width: 2,
          height: 2,
          actorId: 'actor-99',
          disposition: -1,
          hidden: false,
          img: 'orc.png',
        },
      ],
    };
    const { tools } = makeTools(SceneTools, () => scene);
    const result = await tools.handleGetCurrentScene({ includeTokens: true });
    const token = result.tokens[0];
    expect(token).toEqual({
      id: 't1',
      name: 'Orc',
      position: { x: 150, y: 250 },
      size: { width: 2, height: 2 },
      actorId: 'actor-99',
      disposition: 'hostile',
      hidden: false,
      hasImage: true,
    });
  });

  it('maps disposition numbers to names: -1→hostile, 0→neutral, 1→friendly, other→unknown', async () => {
    const makeToken = (id: string, disposition: number): Record<string, unknown> => ({
      id,
      name: id,
      x: 0,
      y: 0,
      width: 1,
      height: 1,
      actorId: null,
      disposition,
      hidden: false,
      img: '',
    });
    const scene = {
      ...minimalScene,
      tokens: [makeToken('h', -1), makeToken('n', 0), makeToken('f', 1), makeToken('u', 99)],
    };
    const { tools } = makeTools(SceneTools, () => scene);
    const result = await tools.handleGetCurrentScene({ includeTokens: true });
    const names = result.tokens.map((t: any) => t.disposition);
    expect(names).toEqual(['hostile', 'neutral', 'friendly', 'unknown']);
  });

  it('includes notes array when scene has notes', async () => {
    const scene = {
      ...minimalScene,
      notes: [
        { id: 'n1', text: 'A short note', x: 100, y: 200 },
        { id: 'n2', text: 'x'.repeat(200), x: 300, y: 400 },
      ],
    };
    const { tools } = makeTools(SceneTools, () => scene);
    const result = await tools.handleGetCurrentScene({});
    expect(result.notes).toHaveLength(2);
    expect(result.notes[0]).toEqual({
      id: 'n1',
      text: 'A short note',
      position: { x: 100, y: 200 },
    });
    // Long text is truncated to 100 chars (97 + '...')
    expect(result.notes[1].text).toHaveLength(100);
    expect(result.notes[1].text.endsWith('...')).toBe(true);
  });

  it('elements.notes counts note array length', async () => {
    const scene = {
      ...minimalScene,
      notes: [
        { id: 'n1', text: 'Note 1', x: 0, y: 0 },
        { id: 'n2', text: 'Note 2', x: 0, y: 0 },
      ],
    };
    const { tools } = makeTools(SceneTools, () => scene);
    const result = await tools.handleGetCurrentScene({});
    expect(result.elements.notes).toBe(2);
  });

  it('uses default args (includeTokens=true, includeHidden=false) when args are empty', async () => {
    const scene = {
      ...minimalScene,
      tokens: [
        {
          id: 't1',
          name: 'Goblin',
          x: 0,
          y: 0,
          width: 1,
          height: 1,
          actorId: 'a1',
          disposition: -1,
          hidden: false,
          img: 'g.png',
        },
      ],
    };
    const { tools } = makeTools(SceneTools, () => scene);
    const result = await tools.handleGetCurrentScene({});
    // includeTokens defaults true → tokens present
    expect(result.tokens).toHaveLength(1);
    // includeHidden defaults false → hidden token excluded (none hidden here, just verify key present)
    expect(result.tokenSummary).toBeDefined();
  });

  it('throws (wraps message) when the Foundry client throws', async () => {
    const { tools } = makeTools(SceneTools, () => {
      throw new Error('bridge offline');
    });
    await expect(tools.handleGetCurrentScene({})).rejects.toThrow(
      'Failed to get current scene: bridge offline'
    );
  });

  it('throws with Unknown error message when client throws a non-Error', async () => {
    const { tools } = makeTools(SceneTools, () => {
      // eslint-disable-next-line @typescript-eslint/only-throw-error -- the test throws a non-Error on purpose
      throw 'oops';
    });
    await expect(tools.handleGetCurrentScene({})).rejects.toThrow(
      'Failed to get current scene: Unknown error'
    );
  });

  it('throws (ZodError) when includeTokens is not a boolean', async () => {
    const { tools } = makeTools(SceneTools, () => minimalScene);
    await expect(tools.handleGetCurrentScene({ includeTokens: 'yes' })).rejects.toThrow();
  });
});

// ---------------------------------------------------------------------------
// handleGetWorldInfo
// ---------------------------------------------------------------------------

describe('SceneTools.handleGetWorldInfo', () => {
  /** Representative world payload returned by the bridge. */
  const worldPayload = {
    id: 'world-1',
    title: 'The Forgotten Realm',
    system: 'dnd5e',
    systemVersion: '3.3.1',
    foundryVersion: '11.315',
    users: [
      { id: 'u1', name: 'GM Chris', isGM: true, active: true },
      { id: 'u2', name: 'Player A', isGM: false, active: true },
      { id: 'u3', name: 'Player B', isGM: false, active: false },
    ],
  };

  it('dispatches foundry-mcp-bridge.getWorldInfo with no params', async () => {
    const { tools, query } = makeTools(SceneTools, () => worldPayload);
    await tools.handleGetWorldInfo({});
    expect(query).toHaveBeenCalledWith('foundry-mcp-bridge.getWorldInfo');
    expect(query).toHaveBeenCalledTimes(1);
  });

  it('shapes top-level id and title', async () => {
    const { tools } = makeTools(SceneTools, () => worldPayload);
    const result = await tools.handleGetWorldInfo({});
    expect(result.id).toBe('world-1');
    expect(result.title).toBe('The Forgotten Realm');
  });

  it('shapes system object with id and version', async () => {
    const { tools } = makeTools(SceneTools, () => worldPayload);
    const result = await tools.handleGetWorldInfo({});
    expect(result.system).toEqual({ id: 'dnd5e', version: '3.3.1' });
  });

  it('shapes foundry object with version', async () => {
    const { tools } = makeTools(SceneTools, () => worldPayload);
    const result = await tools.handleGetWorldInfo({});
    expect(result.foundry).toEqual({ version: '11.315' });
  });

  it('computes users summary: total, active, gms, players', async () => {
    const { tools } = makeTools(SceneTools, () => worldPayload);
    const result = await tools.handleGetWorldInfo({});
    expect(result.users).toEqual({ total: 3, active: 2, gms: 1, players: 2 });
  });

  it("does not count the TV's Table user as a player or offer it as a name to pick", async () => {
    const users = [
      ...worldPayload.users,
      { id: 'u9', name: 'Table', active: true, isGM: false, tableViewer: true },
    ];
    const { tools } = makeTools(SceneTools, () => ({ ...worldPayload, users }));
    const result = await tools.handleGetWorldInfo({});
    expect(result.users).toEqual({ total: 4, active: 3, gms: 1, players: 2 });
    expect(result.playerUsers.map((u: { name: string }) => u.name)).not.toContain('Table');
  });

  it('computes activeUsers list filtered to active users only', async () => {
    const { tools } = makeTools(SceneTools, () => worldPayload);
    const result = await tools.handleGetWorldInfo({});
    expect(result.activeUsers).toEqual([
      { id: 'u1', name: 'GM Chris', isGM: true },
      { id: 'u2', name: 'Player A', isGM: false },
    ]);
  });

  it('handles empty users array gracefully', async () => {
    const { tools } = makeTools(SceneTools, () => ({ ...worldPayload, users: [] }));
    const result = await tools.handleGetWorldInfo({});
    expect(result.users).toEqual({ total: 0, active: 0, gms: 0, players: 0 });
    expect(result.activeUsers).toEqual([]);
  });

  it('handles missing users (undefined) gracefully', async () => {
    const { tools } = makeTools(SceneTools, () => ({ ...worldPayload, users: undefined }));
    const result = await tools.handleGetWorldInfo({});
    expect(result.users.total).toBe(0);
    expect(result.activeUsers).toEqual([]);
  });

  it('is callable with undefined args (ignores args entirely)', async () => {
    const { tools, query } = makeTools(SceneTools, () => worldPayload);
    await tools.handleGetWorldInfo(undefined);
    expect(query).toHaveBeenCalledWith('foundry-mcp-bridge.getWorldInfo');
  });

  it('throws (wraps message) when the Foundry client throws', async () => {
    const { tools } = makeTools(SceneTools, () => {
      throw new Error('connection refused');
    });
    await expect(tools.handleGetWorldInfo({})).rejects.toThrow(
      'Failed to get world information: connection refused'
    );
  });

  it('throws with Unknown error message when client throws a non-Error', async () => {
    const { tools } = makeTools(SceneTools, () => {
      // eslint-disable-next-line @typescript-eslint/only-throw-error -- the test throws a non-Error on purpose
      throw 42;
    });
    await expect(tools.handleGetWorldInfo({})).rejects.toThrow(
      'Failed to get world information: Unknown error'
    );
  });
});

// ---------------------------------------------------------------------------
// M3: Foundry's secret disposition (-2)
// ---------------------------------------------------------------------------

describe('SceneTools token disposition: secret (M3)', () => {
  const scene = {
    id: 'scene1',
    name: 'Arena',
    active: true,
    width: 4000,
    height: 3000,
    padding: 0.25,
    background: 'arena.jpg',
    navigation: true,
    walls: 0,
    lights: 0,
    sounds: 0,
    notes: [],
    tokens: [-2, -1, 0, 1].map(disposition => ({
      id: `t${disposition}`,
      name: `t${disposition}`,
      x: 0,
      y: 0,
      width: 1,
      height: 1,
      actorId: null,
      disposition,
      hidden: false,
      img: '',
    })),
  };

  it('names -2 "secret" (TOKEN_DISPOSITIONS.SECRET) instead of "unknown"', async () => {
    const { tools } = makeTools(SceneTools, () => scene);
    const result = await tools.handleGetCurrentScene({ includeTokens: true });
    expect(result.tokens.map((t: any) => t.disposition)).toEqual([
      'secret',
      'hostile',
      'neutral',
      'friendly',
    ]);
  });

  it('counts secret tokens under byDisposition.secret, not unknown', async () => {
    const { tools } = makeTools(SceneTools, () => scene);
    const result = await tools.handleGetCurrentScene({ includeTokens: true });
    expect(result.tokenSummary.byDisposition).toMatchObject({
      secret: 1,
      hostile: 1,
      neutral: 1,
      friendly: 1,
      unknown: 0,
    });
  });
});

// ---------------------------------------------------------------------------
// listScenes
// ---------------------------------------------------------------------------

describe('SceneTools.listScenes', () => {
  it('throws when the module refuses', async () => {
    const { tools } = makeTools(SceneTools, () => ({ success: false, error: 'Access denied' }));
    await expect(tools.listScenes({})).rejects.toThrow('Failed to list scenes: Access denied');
  });

  it('dispatches list-scenes to foundryClient.query with filter and activeOnly', async () => {
    const payload = { success: true, scenes: [] };
    const { tools, query } = makeTools(SceneTools, () => payload);
    const result = await tools.listScenes({ filter: 'tavern', activeOnly: true });
    expect(query).toHaveBeenCalledWith('foundry-mcp-bridge.list-scenes', {
      filter: 'tavern',
      include_active_only: true,
    });
    expect(result).toBe(payload);
  });

  it('omits filter when not a string and defaults activeOnly to false', async () => {
    const { tools, query } = makeTools(SceneTools, () => ({ success: true, scenes: [] }));
    await tools.listScenes({});
    expect(query).toHaveBeenCalledWith('foundry-mcp-bridge.list-scenes', {
      filter: undefined,
      include_active_only: false,
    });
  });

  it('handles null/undefined input gracefully', async () => {
    const { tools, query } = makeTools(SceneTools, () => ({ success: true, scenes: [] }));
    await tools.listScenes(undefined);
    expect(query).toHaveBeenCalledWith('foundry-mcp-bridge.list-scenes', {
      filter: undefined,
      include_active_only: false,
    });
  });

  it('throws when query throws', async () => {
    const { tools } = makeTools(SceneTools, () => {
      throw new Error('bridge offline');
    });
    await expect(tools.listScenes({})).rejects.toThrow('Failed to list scenes: bridge offline');
  });
});

// ---------------------------------------------------------------------------
// switchScene
// ---------------------------------------------------------------------------

describe('SceneTools.switchScene', () => {
  it('dispatches switch-scene to foundryClient.query with the scene', async () => {
    const payload = { success: true };
    const { tools, query } = makeTools(SceneTools, () => payload);
    const result = await tools.switchScene({
      scene: 'Tavern Scene',
      optimize_view: false,
    });
    expect(query).toHaveBeenCalledWith('foundry-mcp-bridge.switch-scene', {
      scene_identifier: 'Tavern Scene',
      optimize_view: false,
    });
    expect(result).toBe(payload);
  });

  it.each([
    ['Current scene', true],
    ['The old mill', false],
  ])('warns when players see the scene as "%s": %s', async (playerName, warns) => {
    const { tools } = makeTools(SceneTools, name =>
      name === 'foundry-mcp-bridge.switch-scene'
        ? { success: true, sceneId: 's1', sceneName: 'Death House' }
        : { schema: 1, scene: { id: 's1', name: playerName }, tokens: [] }
    );
    const result = (await tools.switchScene({ scene: 'Death House' })) as { warning?: string };
    expect(typeof result.warning === 'string').toBe(warns);
  });

  it('switches without a warning when the players view cannot be read', async () => {
    const { tools } = makeTools(SceneTools, name => {
      if (name !== 'foundry-mcp-bridge.switch-scene') throw new Error('bridge offline');
      return { success: true, sceneId: 's1' };
    });
    await expect(tools.switchScene({ scene: 'Death House' })).resolves.toEqual({
      success: true,
      sceneId: 's1',
    });
  });

  it('defaults optimize_view to true when not provided', async () => {
    const { tools, query } = makeTools(SceneTools, () => ({ success: true }));
    await tools.switchScene({ scene: 'Forest' });
    expect(query).toHaveBeenCalledWith('foundry-mcp-bridge.switch-scene', {
      scene_identifier: 'Forest',
      optimize_view: true,
    });
  });

  it('throws when the module refuses', async () => {
    const { tools } = makeTools(SceneTools, () => ({ success: false, error: 'Access denied' }));
    await expect(tools.switchScene({ scene: 'Forest' })).rejects.toThrow(
      'Failed to switch scene: Access denied'
    );
  });

  it('throws when scene is missing', async () => {
    const { tools, query } = makeTools(SceneTools);
    await expect(tools.switchScene({})).rejects.toThrow('scene is required');
    expect(query).not.toHaveBeenCalled();
  });

  it('throws when called with null/undefined input', async () => {
    const { tools, query } = makeTools(SceneTools);
    await expect(tools.switchScene(undefined)).rejects.toThrow('scene is required');
    expect(query).not.toHaveBeenCalled();
  });

  it('throws when scene is only whitespace', async () => {
    const { tools, query } = makeTools(SceneTools);
    await expect(tools.switchScene({ scene: '   ' })).rejects.toThrow('scene is required');
    expect(query).not.toHaveBeenCalled();
  });

  it('throws when query throws', async () => {
    const { tools } = makeTools(SceneTools, () => {
      throw new Error('scene not found');
    });
    await expect(tools.switchScene({ scene: 'Ghost Scene' })).rejects.toThrow(
      'Failed to switch scene: scene not found'
    );
  });
});
