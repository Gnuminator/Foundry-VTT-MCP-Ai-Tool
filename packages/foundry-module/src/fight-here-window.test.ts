/**
 * Tests for the "Fight here" window (I-193): the token reading, the HTML, Set up the fight against
 * a fake combat, and the button on the token HUD.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MODULE_ID } from './constants.js';
import {
  addFightHereButton,
  renderFightHtml,
  resetFightHereForTests,
  sceneRows,
  setUpFight,
  toFightToken,
  type FightView,
} from './fight-here-window.js';
import { GM_WINDOWS_SETTING } from './gm-windows.js';
import { createTestWorld, type TestWorld } from './test-support/foundry-mock/index.js';

const g = globalThis as any;

const token = (id: string, over: Record<string, any> = {}): any => ({
  id,
  name: id,
  x: 0,
  y: 0,
  width: 1,
  height: 1,
  actorId: `actor-${id}`,
  actor: { type: 'npc', system: { attributes: { hp: { value: 5, max: 5 } } } },
  ...over,
});

const hero = (id: string, over: Record<string, any> = {}): any =>
  token(id, { actor: { type: 'character', hasPlayerOwner: true }, ...over });

const row = (
  id: string,
  over: Partial<FightView['rows'][number]> = {}
): FightView['rows'][number] => ({
  id,
  name: id,
  ticked: true,
  checked: true,
  inFight: false,
  isParty: false,
  hidden: false,
  down: false,
  reason: null,
  feet: 5,
  ...over,
});

describe('reading a token', () => {
  it('skips what is not a creature, and loot piles', () => {
    expect(toFightToken(token('v', { actor: { type: 'vehicle' } }))).toBeNull();
    expect(toFightToken(token('n', { actor: null }))).toBeNull();
    expect(
      toFightToken(token('p', { flags: { 'item-piles': { data: { enabled: true } } } }))
    ).toBeNull();
  });

  it('counts owned and practice characters as party, and notes the downed', () => {
    expect(toFightToken(hero('a'))?.isParty).toBe(true);
    expect(toFightToken(token('b', { actor: { type: 'character' } }))?.isParty).toBe(false);
    expect(
      toFightToken(
        token('c', {
          actor: { type: 'character' },
          flags: { [MODULE_ID]: { practice: true } },
        })
      )?.isParty
    ).toBe(true);
    expect(
      toFightToken(
        token('d', { actor: { type: 'npc', system: { attributes: { hp: { value: 0, max: 7 } } } } })
      )?.down
    ).toBe(true);
  });

  it('ticks the party and what it can see, and leaves a hidden creature out', () => {
    const rows = sceneRows(
      {
        id: 's',
        grid: { size: 100, distance: 5 },
        tokens: {
          contents: [hero('h'), token('seen', { x: 200 }), token('lurker', { hidden: true })],
        },
      },
      []
    );
    expect(rows.filter(r => r.ticked).map(r => r.id)).toEqual(['h', 'seen']);
  });
});

describe('the Fight here HTML', () => {
  it('lists ticked and unticked rows with reasons, and escapes names', () => {
    const html = renderFightHtml({
      sceneName: 's',
      blocked: null,
      rows: [
        row('h', { name: '<img onerror=x>', isParty: true }),
        row('w', { ticked: false, checked: false, reason: 'wall' }),
      ],
    });
    expect(html).not.toContain('<img onerror');
    expect(html).toContain('&lt;img');
    expect(html).toContain('behind a wall or closed door');
    expect(html).toContain('1 to add');
  });

  it('turns the button off for a running fight', () => {
    const html = renderFightHtml({ sceneName: 's', blocked: 'busy', rows: [row('a')] });
    expect(html).toContain('busy');
    expect(html).toContain('data-action="fightSetUp" disabled');
  });

  it('says so on a scene with no creatures', () => {
    expect(renderFightHtml({ sceneName: 's', blocked: null, rows: [] })).toContain('no creatures');
  });
});

describe('Set up the fight', () => {
  let world: TestWorld;
  let restore: () => void;
  let combat: any;
  let created: any[];

  beforeEach(() => {
    world = createTestWorld({ foundryVersion: '14.370', currentUser: { isGM: true } });
    restore = world.install();
    created = [];
    combat = {
      id: 'c',
      active: true,
      combatants: { size: 0, contents: [] as any[] },
      createEmbeddedDocuments: vi.fn(async (_type: string, data: any[]) => {
        const docs = data.map((d, i) => ({
          id: `cb${i}`,
          tokenId: d.tokenId,
          initiative: null,
          actor: { type: d.tokenId.startsWith('h') ? 'character' : 'npc' },
        }));
        combat.combatants = { size: docs.length, contents: docs };
        return docs;
      }),
      rollInitiative: vi.fn(async () => undefined),
    };
    g.CONFIG.Combat = {
      documentClass: {
        create: vi.fn(async (data: any) => {
          created.push(data);
          return combat;
        }),
      },
    };
    g.game.combats = { combats: [], viewed: null };
    g.canvas = {
      scene: {
        id: 'scene',
        tokens: { contents: [hero('h'), token('seen'), token('lurker', { hidden: true })] },
      },
    };
    g.ui.sidebar = { changeTab: vi.fn() };
    resetFightHereForTests();
  });

  afterEach(() => {
    delete g.canvas;
    restore();
    vi.restoreAllMocks();
  });

  it('puts the ticked tokens in a new encounter and rolls for monsters only', async () => {
    const ok = await setUpFight({
      sceneName: 's',
      blocked: null,
      rows: [
        row('h', { isParty: true }),
        row('seen'),
        row('lurker', { checked: false, ticked: false }),
      ],
    });
    expect(ok).toBe(true);
    expect(created).toEqual([{ scene: 'scene', active: true }]);
    expect(combat.createEmbeddedDocuments).toHaveBeenCalledWith(
      'Combatant',
      [
        { tokenId: 'h', sceneId: 'scene', actorId: 'actor-h', hidden: false },
        { tokenId: 'seen', sceneId: 'scene', actorId: 'actor-seen', hidden: false },
      ],
      { [MODULE_ID]: { hiddenAsked: true } }
    );
    expect(combat.rollInitiative).toHaveBeenCalledWith(['cb1']);
  });

  it('uses an empty encounter that is there, and keeps a hidden one hidden', async () => {
    g.game.combats = { combats: [combat], viewed: combat };
    await setUpFight({ sceneName: 's', blocked: null, rows: [row('lurker', { hidden: true })] });
    expect(created).toEqual([]);
    expect(combat.createEmbeddedDocuments.mock.calls[0][1][0].hidden).toBe(true);
  });

  it('refuses when blocked or with nothing ticked', async () => {
    expect(await setUpFight({ sceneName: 's', blocked: 'busy', rows: [row('h')] })).toBe(false);
    expect(
      await setUpFight({
        sceneName: 's',
        blocked: null,
        rows: [row('h', { checked: false }), row('seen', { inFight: true })],
      })
    ).toBe(false);
    expect(created).toEqual([]);
  });
});

describe('the token HUD button', () => {
  let world: TestWorld;
  let restore: () => void;

  beforeEach(() => {
    world = createTestWorld({ foundryVersion: '14.370', currentUser: { isGM: true } });
    restore = world.install();
    world.settings.set(`${MODULE_ID}.${GM_WINDOWS_SETTING}`, true);
  });

  afterEach(() => {
    restore();
    vi.restoreAllMocks();
  });

  /** Just enough of an element for the button: the module's tests run without a DOM. */
  const hud = (): any => {
    const added: any[] = [];
    const swords = {
      after: (el: any): void => {
        added.push(el);
      },
    };
    return {
      added,
      ownerDocument: {
        createElement: () => ({ dataset: {}, setAttribute: vi.fn(), addEventListener: vi.fn() }),
      },
      querySelector: (selector: string) =>
        selector === '[data-action="combat"]'
          ? swords
          : (added.find(el => selector === `[data-action="${el.dataset.action}"]`) ?? null),
    };
  };

  it('goes right after the crossed swords, once', () => {
    const el = hud();
    addFightHereButton(el);
    addFightHereButton(el);
    expect(el.added).toHaveLength(1);
    expect(el.added[0].dataset).toMatchObject({ action: 'fmbFightHere', tooltip: 'Fight here' });
  });

  it('is left off when the GM windows are switched off', () => {
    world.settings.set(`${MODULE_ID}.${GM_WINDOWS_SETTING}`, false);
    const el = hud();
    addFightHereButton(el);
    expect(el.added).toHaveLength(0);
  });
});
