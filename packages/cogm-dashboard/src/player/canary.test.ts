/**
 * The M2 proof (campaign plan in the private vault, feature 2): GM state is seeded
 * with unique canary strings, and none of them may appear in anything a player
 * can fetch or stream: `/api/player/state`, the player stream, the player role
 * on the GM `/api/state` and `/api/stream`, `/player` and `player.js`,
 * whatever credential is presented. As a control, the GM endpoint does show
 * them (so the seeding is real). Runs the real Express app against a fake
 * bridge.
 */
import type { AddressInfo } from 'net';
import type { Server } from 'http';

import type { PlayerVisibility } from '@gnuminator/shared';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { createDashboard, type Dashboard } from '../app.js';
import { config, type Config } from '../config.js';
import type { CombatState, SessionEvent } from '../feed/types.js';
import { Logger } from '../logger.js';

const GM_TOKEN = 'gm-token-for-the-canary-suite';

/** Unique strings standing for GM secrets; none may reach a player. */
const CANARY = {
  trueName: 'CANARY-TRUE-NAME-sorvan',
  hiddenToken: 'CANARY-HIDDEN-TOKEN',
  hiddenCombatant: 'CANARY-HIDDEN-COMBATANT',
  blindRoll: 'CANARY-BLIND-ROLL',
  rollTarget: 'CANARY-ROLL-TARGET-AC',
  effect: 'CANARY-CUSTOM-EFFECT',
  sceneTrueName: 'CANARY-SCENE-TRUE-NAME',
  gmChange: 'CANARY-GM-CHANGE',
  oldModule: 'CANARY-OLD-MODULE-EVENT',
  unseenNpc: 'CANARY-UNSEEN-NPC',
  nameHidden: 'CANARY-NAME-DISPLAY-OFF',
  npcHp: 'CANARY-NPC-HP-7331',
  diag: 'CANARY-DIAGNOSTIC',
  worldId: 'CANARY-WORLD-ID',
  gmName: 'CANARY-GM-NAME',
  secretSection: 'CANARY-SECRET-SECTION',
  script: 'CANARY-SCRIPT',
  unrevealedLink: 'CANARY-UNREVEALED-LINK',
  inlineRoll: 'CANARY-INLINE-ROLL',
  tarokka: 'CANARY-TAROKKA-CARD',
  /** Actor id of every non-PC combatant: only player characters may carry one to a player. */
  npcActor: 'CANARY-NPC-ACTOR-ID',
  /** A scene mood preset name or free text the module must never forward as time of day or weather. */
  moodName: 'CANARY-SCENE-MOOD-NAME',
  /** I-111: the session marker carries more than players get (names, notes); only open/ended pass. */
  sessionNote: 'CANARY-SESSION-MARKER-NOTE',
  /** A GM-only section inside a revealed recap page. */
  recapSecret: 'CANARY-RECAP-GM-SECRET',
} as const;

const REVEALED = 'JournalEntry.aaaaaaaaaaaaaaaa.JournalEntryPage.bbbbbbbbbbbbbbbb';
const UNREVEALED = 'JournalEntry.cccccccccccccccc.JournalEntryPage.dddddddddddddddd';

const visibility: PlayerVisibility = {
  schema: 1,
  computedAt: 0,
  pcActorIds: ['a-pc'],
  scene: {
    id: 's1',
    name: 'Village square',
    environment: { timeOfDay: CANARY.moodName, weather: `${CANARY.moodName} Rain` },
  },
  tokens: [
    { tokenId: 't-npc', actorId: CANARY.npcActor, name: 'Hooded figure', pc: false },
    { tokenId: 't-pc', actorId: 'a-pc', name: 'Ilvara', pc: true },
  ],
};

const fakeClient = {
  isConnected: true,
  listTools: (): Promise<unknown[]> => Promise.resolve([]),
  callTool: <T>(name: string, _args: Record<string, unknown> = {}): Promise<T> => {
    const answers: Record<string, unknown> = {
      'get-world-info': {
        id: CANARY.worldId,
        title: 'Maravia',
        system: { id: 'dnd5e', version: '6.0.5' },
        foundry: { version: '14.368' },
        activeUsers: [{ name: CANARY.gmName, isGM: true }],
      },
      'get-player-visibility': visibility,
      'get-play-session': {
        open: false,
        startedAt: '2026-09-28T18:00:00.000Z',
        endedAt: '2026-09-28T22:00:00.000Z',
        note: CANARY.sessionNote,
        gmName: CANARY.gmName,
      },
      'get-player-handouts': {
        revealedUuids: [REVEALED],
        handouts: [
          {
            id: 'cccccccccccccccc',
            uuid: REVEALED,
            title: 'Recap',
            revealedAt: '2026-09-28T22:05:00.000Z',
            html:
              '<p>The party crossed the bridge.</p>' +
              `<section class="secret"><p>${CANARY.recapSecret}</p></section>`,
          },
          {
            id: 'bbbbbbbbbbbbbbbb',
            uuid: REVEALED,
            title: 'A letter',
            revealedAt: '2026-09-28T20:00:00.000Z',
            html:
              `<p>Dear friends, see @UUID[${REVEALED}]{the map}.</p>` +
              `<section class="secret"><p>${CANARY.secretSection}</p></section>` +
              `<script>${CANARY.script}</script>` +
              `<p>@UUID[${UNREVEALED}]{${CANARY.unrevealedLink}} [[/r 1d20 # ${CANARY.inlineRoll}]]</p>`,
          },
        ],
      },
    };
    return name in answers
      ? Promise.resolve(answers[name] as T)
      : Promise.reject(new Error(`unknown tool ${name}`));
  },
};

function event(id: string, over: Partial<SessionEvent>): SessionEvent {
  return {
    id,
    timestamp: '2026-09-28T20:00:00.000Z',
    timestampMs: 1000,
    eventType: 'damage',
    actorName: null,
    actorId: null,
    description: '',
    details: {},
    ...over,
  };
}

const pcSeen = { subject: 'pc', tokenVisible: true, playerName: 'Ilvara' } as const;
const npcSeen = { subject: 'npc', tokenVisible: true, playerName: 'Hooded figure' } as const;

const events: SessionEvent[] = [
  event('gm-change', {
    eventType: 'gm-change',
    description: `Applied: ${CANARY.gmChange}`,
    details: { note: CANARY.gmChange },
    visibility: { subject: null, tokenVisible: false, playerName: null },
  }),
  event('blind', {
    eventType: 'gm-roll',
    description: `${CANARY.trueName}, Bite attack ${CANARY.blindRoll}`,
    details: { breakdown: CANARY.blindRoll },
    visibility: npcSeen,
  }),
  event('public-roll', {
    eventType: 'roll',
    actorName: 'Hooded figure',
    description: 'Hooded figure, Bite attack: 1d20 (15) +4 modifier = 19',
    details: { breakdown: `vs AC 12: hit ${CANARY.rollTarget}` },
    visibility: npcSeen,
  }),
  // Foundry's chat alias is the true name here (found live in M2).
  event('sheet-roll', {
    eventType: 'roll',
    actorName: CANARY.trueName,
    description: `${CANARY.trueName}, Initiative: 1d20 (12) +2 DEX = 14`,
    visibility: npcSeen,
  }),
  event('nameless-roll', {
    eventType: 'damage-roll',
    actorName: CANARY.nameHidden,
    description: `${CANARY.nameHidden}, Bite damage: 2d4 (3, 2) +2 = 7 piercing`,
    visibility: { subject: 'npc', tokenVisible: true, playerName: null },
  }),
  event('npc-hit', {
    actorName: CANARY.trueName,
    description: `${CANARY.trueName} took ${CANARY.npcHp} damage`,
    details: { amount: 7331, from: 20, to: 13, source: CANARY.trueName },
    visibility: npcSeen,
  }),
  event('unseen', {
    actorName: CANARY.unseenNpc,
    description: `${CANARY.unseenNpc} took 3 damage`,
    visibility: { subject: 'npc', tokenVisible: false, playerName: null },
  }),
  event('effect', {
    eventType: 'condition-applied',
    actorName: 'Ilvara',
    description: `Ilvara gained "${CANARY.effect}"`,
    details: { effectName: CANARY.effect },
    visibility: { ...pcSeen, statuses: [CANARY.effect] },
  }),
  event('scene', {
    eventType: 'scene-change',
    description: `Scene changed to "${CANARY.sceneTrueName}"`,
    details: { sceneName: CANARY.sceneTrueName },
    visibility: {
      subject: null,
      tokenVisible: false,
      playerName: null,
      sceneName: 'Village square',
    },
  }),
  event('old-module', {
    description: `Ilvara took 2 damage ${CANARY.oldModule}`,
    details: { note: CANARY.oldModule },
  }),
  event('pc-hit', {
    actorName: 'Ilvara',
    description: 'Ilvara took 4 damage',
    details: { amount: 4 },
    visibility: pcSeen,
  }),
];

const combat: CombatState = {
  active: true,
  round: 2,
  turn: 0,
  current: null,
  combatants: [
    {
      id: 'c-npc',
      name: CANARY.trueName,
      initiative: 17,
      isCurrentTurn: true,
      actedThisRound: false,
      hp: { value: 7331, max: 9000, temp: 0 },
      conditions: [CANARY.effect],
      isPC: false,
      category: 'enemy',
      defeated: false,
      deathSaves: null,
      tokenId: 't-npc',
      actorId: CANARY.npcActor,
      statuses: ['prone', CANARY.effect],
    },
    {
      id: 'c-hidden-token',
      name: CANARY.hiddenToken,
      initiative: 15,
      isCurrentTurn: false,
      actedThisRound: false,
      hp: { value: 5, max: 5, temp: 0 },
      conditions: [],
      isPC: false,
      category: 'enemy',
      defeated: false,
      deathSaves: null,
      tokenId: 't-not-visible',
      actorId: CANARY.npcActor,
    },
    {
      id: 'c-hidden',
      name: CANARY.hiddenCombatant,
      initiative: 14,
      isCurrentTurn: false,
      actedThisRound: false,
      hp: { value: 5, max: 5, temp: 0 },
      conditions: [],
      isPC: false,
      category: 'enemy',
      defeated: false,
      deathSaves: null,
      hidden: true,
      tokenId: 't-npc',
      actorId: CANARY.npcActor,
    },
  ],
};

let dashboard: Dashboard;
let server: Server;
let base = '';

async function get(
  path: string,
  token?: string
): Promise<{ status: number; text: string; headers: Headers }> {
  const res = await fetch(`${base}${path}`, token ? { headers: { 'X-CoGM-Token': token } } : {});
  return { status: res.status, text: await res.text(), headers: res.headers };
}

/** Resolves once the stream's headers are in (the server has registered the client). */
async function openStream(
  path: string,
  ms: number,
  token?: string
): Promise<{ text: Promise<string> }> {
  const controller = new AbortController();
  const res = await fetch(`${base}${path}`, {
    signal: controller.signal,
    ...(token ? { headers: { 'X-CoGM-Token': token } } : {}),
  });
  return { text: readBody(res, controller, ms) };
}

/** Everything a stream sends in `ms`, as text. */
async function readBody(res: Response, controller: AbortController, ms: number): Promise<string> {
  const reader = res.body?.getReader();
  const decoder = new TextDecoder();
  let text = '';
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    for (;;) {
      const chunk = await reader?.read();
      if (!chunk || chunk.done) break;
      text += decoder.decode(chunk.value);
    }
  } catch {
    // aborted: the read window is over
  } finally {
    clearTimeout(timer);
  }
  return text;
}

function leaks(text: string): string[] {
  return Object.values(CANARY).filter(canary => text.includes(canary));
}

beforeAll(async () => {
  const logger = new Logger('error', 'canary');
  const testConfig: Config = {
    ...config,
    auth: { ...config.auth, splitEnabled: true, gmToken: GM_TOKEN, playerToken: '' },
    playerView: { showEnemyConditions: true, showEnemyHpBands: true },
  };
  dashboard = createDashboard({
    config: testConfig,
    logger,
    client: fakeClient,
  });
  server = dashboard.app.listen(0, '127.0.0.1');
  await new Promise<void>(resolve => server.once('listening', () => resolve()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  dashboard.handlers.onStatus({
    controlChannel: 'connected',
    foundry: 'reachable',
    lastError: null,
    lastPollAt: null,
    foundryDownSince: null,
  });
  dashboard.handlers.onEvents(events, { initial: true });
  dashboard.handlers.onCombat(combat);
  dashboard.handlers.onErrors(
    [
      {
        id: 'd1',
        timestamp: '2026-09-28T20:00:00.000Z',
        timestampMs: 1000,
        level: 'error',
        message: CANARY.diag,
        stack: null,
        module: null,
      },
    ],
    { initial: true }
  );
  // World info and the player view context (what the players may see) arrive asynchronously:
  // ready once the player state has the world and the projected events.
  await vi.waitFor(
    async () => {
      const res = await get('/api/player/state', GM_TOKEN);
      const state = JSON.parse(res.text) as { world?: unknown; events?: unknown[] };
      expect(state.world).toBeTruthy();
      expect(state.events?.length ?? 0).toBeGreaterThan(0);
    },
    { timeout: 5000 }
  );
});

afterAll(async () => {
  dashboard.close();
  await new Promise<void>(resolve => server.close(() => resolve()));
});

describe('canary suite: nothing GM-only reaches a player', () => {
  it('control: the GM endpoint does carry the seeded secrets', async () => {
    const gm = await get('/api/state', GM_TOKEN);
    expect(gm.status).toBe(200);
    for (const canary of [
      CANARY.trueName,
      CANARY.gmChange,
      CANARY.diag,
      CANARY.worldId,
      CANARY.blindRoll,
      CANARY.nameHidden,
    ]) {
      expect(gm.text).toContain(canary);
    }
  });

  it('/api/player/state leaks nothing, with or without a GM token', async () => {
    for (const token of [undefined, GM_TOKEN]) {
      const res = await get('/api/player/state', token);
      expect(res.status).toBe(200);
      expect(leaks(res.text)).toEqual([]);
      const state = JSON.parse(res.text) as {
        events: Array<{ id: string; text: string }>;
        combat: { combatants: Array<{ name: string }> };
      };
      // It still shows what players may see.
      expect(state.events.map(e => e.id)).toEqual([
        'public-roll',
        'sheet-roll',
        'npc-hit',
        'scene',
        'pc-hit',
      ]);
      expect(state.events.find(e => e.id === 'npc-hit')?.text).toBe('Hooded figure was hit.');
      expect(state.events.find(e => e.id === 'sheet-roll')?.text).toBe(
        'Hooded figure, Initiative: 1d20 (12) +2 DEX = 14'
      );
      expect(state.combat.combatants.map(c => c.name)).toEqual(['Hooded figure']);
      expect(res.text).toContain('the map'); // a link to a revealed page keeps its label
      // I-111: the session flag is the open bit and the end time, nothing else of the marker.
      const session = (JSON.parse(res.text) as { session: unknown }).session;
      expect(session).toEqual({ open: false, endedAt: '2026-09-28T22:00:00.000Z' });
      expect(res.text).toContain('The party crossed the bridge.');
    }
  });

  it('the GM /api/state gives the player role the same projection', async () => {
    const res = await get('/api/state');
    expect(res.status).toBe(200);
    expect(leaks(res.text)).toEqual([]);
    expect(res.text).not.toContain('"errors"');
    expect(res.text).not.toContain('"settings"');
  });

  it('no player stream frame leaks, including later broadcasts', async () => {
    const opened = await Promise.all([
      openStream('/api/player/stream', 800),
      openStream('/api/player/stream', 800, GM_TOKEN),
      openStream('/api/stream', 800), // the player role on the GM stream
    ]);
    const reading = Promise.all(opened.map(o => o.text));
    dashboard.handlers.onEvents(
      [
        event('late-blind', {
          eventType: 'gm-roll',
          description: CANARY.blindRoll,
          visibility: npcSeen,
        }),
        event('late-pc', { description: 'x', details: { amount: 1 }, visibility: pcSeen }),
      ],
      { initial: false }
    );
    dashboard.handlers.onCombat({ ...combat, round: 3 });
    for (const text of await reading) {
      expect(text).toContain('event: state');
      expect(leaks(text)).toEqual([]);
    }
  });

  it('the player page and script carry no GM data, and the page has a strict CSP', async () => {
    for (const path of ['/player', '/player.html', '/player.js', '/player-session.js']) {
      const res = await get(path);
      expect(res.status).toBe(200);
      expect(leaks(res.text)).toEqual([]);
    }
    const page = await get('/player');
    expect(page.headers.get('content-security-policy')).toContain("script-src 'self'");
  });
});

// --- My character: a player's private link, the stash, the party sheets and the party print ---

const P1 = 'player0000000001';
const P2 = 'tamsin0000000002';

/** Player 2's private sheet fields: none may reach player 1, or anyone without the GM token. */
const P2_PRIVATE = {
  bio: 'CANARY-P2-BIOGRAPHY',
  notes: 'CANARY-P2-PRIVATE-NOTES',
  secretItem: 'CANARY-P2-SECRET-ITEM',
  unidentifiedItem: 'CANARY-P2-UNIDENTIFIED-ITEM',
  itemText: 'CANARY-P2-ITEM-DESCRIPTION',
} as const;

function p2Leaks(text: string): string[] {
  return Object.values(P2_PRIVATE).filter(s => text.includes(s));
}

/** The bridge answers `character_sheet` per user: only the characters that user owns. */
function sheetOf(userId: string): unknown {
  if (userId === P1) {
    return {
      userId,
      sheets: [
        {
          id: 'sheet-p1',
          name: 'Brenna',
          currency: { gp: 12 },
          inventory: [{ id: 'i1', name: 'Rope', type: 'loot', quantity: 2 }],
        },
      ],
      rollRequests: [],
    };
  }
  return {
    userId,
    sheets: [
      {
        id: 'sheet-p2',
        name: 'Tamsin Vale',
        biography: P2_PRIVATE.bio,
        gmNote: CANARY.gmChange,
        notes: P2_PRIVATE.notes,
        currency: { gp: 30 },
        inventory: [
          { id: 'i2', name: P2_PRIVATE.secretItem, type: 'equipment', quantity: 1, secret: true },
          {
            id: 'i3',
            name: P2_PRIVATE.unidentifiedItem,
            type: 'weapon',
            quantity: 1,
            identified: false,
            description: P2_PRIVATE.itemText,
          },
        ],
      },
    ],
    rollRequests: [],
  };
}

describe('canary suite: My character, the stash, party sheets and party print', () => {
  let meDashboard: Dashboard;
  let meServer: Server;
  let meBase = '';
  let keyP1 = '';
  let keyP2 = '';

  const keyOf = (link: string): string => new URL(link, 'http://x').searchParams.get('k') ?? '';
  const getAs = async (
    path: string,
    headers: Record<string, string>
  ): Promise<{ status: number; text: string }> => {
    const res = await fetch(`${meBase}${path}`, { headers });
    return { status: res.status, text: await res.text() };
  };
  const asP1 = { 'X-CoGM-Me': '' };

  beforeAll(async () => {
    const client = {
      ...fakeClient,
      callTool: <T>(name: string, args: Record<string, unknown> = {}): Promise<T> =>
        name === 'get-world-info'
          ? fakeClient.callTool<T>(name, args).then(
              world =>
                ({
                  ...(world as object),
                  playerUsers: [
                    { id: P1, name: 'Brenna player', isGM: false },
                    { id: P2, name: 'Tamsin player', isGM: false },
                  ],
                }) as T
            )
          : fakeClient.callTool<T>(name, args),
      characterSheet: (userId: string): Promise<unknown> => Promise.resolve(sheetOf(userId)),
    };
    const cfg: Config = {
      ...config,
      stateDir: undefined,
      auth: { ...config.auth, splitEnabled: true, gmToken: GM_TOKEN, playerToken: '' },
    };
    meDashboard = createDashboard({
      config: cfg,
      logger: new Logger('error', 'canary-me'),
      client,
    });
    meServer = meDashboard.app.listen(0, '127.0.0.1');
    await new Promise<void>(resolve => meServer.once('listening', () => resolve()));
    meBase = `http://127.0.0.1:${(meServer.address() as AddressInfo).port}`;
    meDashboard.handlers.onStatus({
      controlChannel: 'connected',
      foundry: 'reachable',
      lastError: null,
      lastPollAt: null,
      foundryDownSince: null,
    });
    await vi.waitFor(
      async () => {
        const res = await fetch(`${meBase}/api/state`, { headers: { 'X-CoGM-Token': GM_TOKEN } });
        const state = (await res.json()) as { world: { id: string } | null };
        expect(state.world?.id).toBe(CANARY.worldId);
      },
      { timeout: 5000 }
    );
    const make = async (userId: string): Promise<string> => {
      const res = await fetch(`${meBase}/api/player-links/${userId}`, {
        method: 'POST',
        headers: { 'X-CoGM-Token': GM_TOKEN },
      });
      expect(res.status).toBe(200);
      return ((await res.json()) as { link: string }).link;
    };
    keyP1 = keyOf(await make(P1));
    keyP2 = keyOf(await make(P2));
    asP1['X-CoGM-Me'] = keyP1;
  });

  afterAll(async () => {
    meDashboard.close();
    await new Promise<void>(resolve => meServer.close(() => resolve()));
  });

  it('control: the GM party print answer does carry player 2 private fields', async () => {
    const res = await getAs('/api/party-sheets', { 'X-CoGM-Token': GM_TOKEN });
    expect(res.status).toBe(200);
    expect(res.text).toContain(P2_PRIVATE.bio);
    expect(res.text).toContain(P2_PRIVATE.secretItem);
  });

  it('/api/me as player 1 carries no GM secret and nothing of player 2', async () => {
    const res = await getAs('/api/me', asP1);
    expect(res.status).toBe(200);
    expect(res.text).toContain('Brenna');
    expect(leaks(res.text)).toEqual([]);
    expect(p2Leaks(res.text)).toEqual([]);
    expect(res.text).not.toContain('Tamsin');
  });

  it('/api/me/stash as player 1 shows the party but hides secret and unidentified items', async () => {
    const res = await getAs('/api/me/stash', asP1);
    expect(res.status).toBe(200);
    expect(res.text).toContain('Tamsin Vale'); // the stash is party-wide by design
    expect(res.text).toContain('Unidentified item');
    expect(leaks(res.text)).toEqual([]);
    expect(p2Leaks(res.text)).toEqual([]);
  });

  it('/api/party-sheets and the party print page give a player nothing', async () => {
    for (const headers of [{}, asP1, { 'X-CoGM-Me': keyP2 }]) {
      const res = await getAs('/api/party-sheets', headers);
      expect([401, 403]).toContain(res.status);
      expect(leaks(res.text)).toEqual([]);
      expect(p2Leaks(res.text)).toEqual([]);
      expect(res.text).not.toContain('Brenna');
    }
    for (const path of ['/party-print.html', '/party-print.js']) {
      const res = await getAs(path, asP1);
      expect(res.status).toBe(200);
      expect(res.text.length).toBeGreaterThan(0);
      expect(leaks(res.text)).toEqual([]);
      expect(p2Leaks(res.text)).toEqual([]);
    }
  });

  it("player 2 cannot ask for player 1's link", async () => {
    const asP2 = { 'X-CoGM-Me': keyP2 };
    const list = await getAs('/api/player-links', asP2);
    expect([401, 403]).toContain(list.status);
    expect(list.text).not.toContain(keyP1);
    const make = await fetch(`${meBase}/api/player-links/${P1}`, { method: 'POST', headers: asP2 });
    expect([401, 403]).toContain(make.status);
    expect(await make.text()).not.toContain(keyP1);
    // The key is still player 1's: player 2's own key opens only player 2's sheet.
    const mine = await getAs('/api/me', asP2);
    expect(mine.text).toContain('Tamsin Vale');
    expect(mine.text).not.toContain('Brenna');
    // Player 1's key was not replaced by the refused POST, and the two keys differ.
    expect(keyP1).not.toBe(keyP2);
    expect((await getAs('/api/me', asP1)).status).toBe(200);
  });
});
