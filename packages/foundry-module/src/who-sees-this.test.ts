import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  answerWhoSees,
  askPlayer,
  noteVisibleToken,
  renderFaces,
  resetWhoSeesForTests,
  tablePlayers,
  WHO_SEES_QUERY,
} from './who-sees-this.js';

const g = globalThis as any;
const SCENE = 'aaaaaaaaaaaaaaaa';
const TOKEN = 'bbbbbbbbbbbbbbbb';
const ask = { sceneId: SCENE, tokenId: TOKEN };

let store: Map<string, string>;
let token: { id: string; visible: boolean; document: unknown };

beforeEach(() => {
  resetWhoSeesForTests();
  store = new Map();
  g.sessionStorage = {
    getItem: (k: string): string | null => store.get(k) ?? null,
    setItem: (k: string, v: string): void => void store.set(k, v),
  };
  g.document = { hidden: false };
  token = { id: TOKEN, visible: false, document: { id: TOKEN, parent: { id: SCENE } } };
  g.game = { user: { id: 'u1', isGM: false }, world: { id: 'w' } };
  g.canvas = {
    ready: true,
    scene: { id: SCENE },
    tokens: { get: (): typeof token => token },
    app: { ticker: { addOnce: (fn: () => void): void => fn() } },
  };
});

afterEach(() => {
  delete g.document;
  delete g.sessionStorage;
  delete g.canvas;
  delete g.game;
});

describe('answerWhoSees', () => {
  it('says never, then now, then earlier', async () => {
    expect(await answerWhoSees(ask)).toBe('never');
    token.visible = true;
    expect(await answerWhoSees(ask)).toBe('now');
    token.visible = false;
    expect(await answerWhoSees(ask)).toBe('earlier');
  });

  it('keeps what was seen across a reload (session storage), per user', async () => {
    token.visible = true;
    noteVisibleToken(token);
    token.visible = false;
    resetWhoSeesForTests();
    expect(await answerWhoSees(ask)).toBe('earlier');
    g.game.user.id = 'u2';
    expect(await answerWhoSees(ask)).toBe('never');
  });

  it('does not note anything on a GM client or for a drag preview', () => {
    token.visible = true;
    g.game.user.isGM = true;
    noteVisibleToken(token);
    g.game.user.isGM = false;
    noteVisibleToken({ ...token, isPreview: true });
    expect(store.size).toBe(0);
  });

  it('gives no answer from a tab in the background, another scene, or an unready canvas', async () => {
    token.visible = true;
    g.document.hidden = true;
    expect(await answerWhoSees(ask)).toBe('unknown');
    g.document.hidden = false;
    g.canvas.scene.id = 'cccccccccccccccc';
    expect(await answerWhoSees(ask)).toBe('unknown');
    g.canvas.scene.id = SCENE;
    g.canvas.ready = false;
    expect(await answerWhoSees(ask)).toBe('unknown');
  });

  it('reads the token only after Foundry has ticked twice', async () => {
    const queue: (() => void)[] = [];
    g.canvas.app.ticker.addOnce = (fn: () => void): void => void queue.push(fn);
    // As PIXI does: a listener added while a tick runs is run in that same tick.
    const tick = async (): Promise<void> => {
      while (queue.length) queue.shift()?.();
      await new Promise(resolve => setTimeout(resolve, 0));
    };
    const answer = answerWhoSees(ask);
    await tick();
    token.visible = true;
    await tick();
    expect(await answer).toBe('now');
  });

  it('gives no answer when Foundry stops drawing', async () => {
    vi.useFakeTimers();
    g.canvas.app.ticker.addOnce = (): void => undefined;
    const answer = answerWhoSees(ask);
    await vi.advanceTimersByTimeAsync(1600);
    expect(await answer).toBe('unknown');
    vi.useRealTimers();
  });

  it('refuses a bad payload', async () => {
    await expect(answerWhoSees({ sceneId: SCENE })).rejects.toThrow(/Invalid payload/);
  });
});

describe('askPlayer', () => {
  const user = (over: object): any => ({
    id: 'p',
    name: 'P',
    isGM: false,
    active: true,
    query: vi.fn(),
    ...over,
  });

  it('does not ask an offline player', async () => {
    const u = user({ active: false });
    expect(await askPlayer(u, ask)).toBe('unknown');
    expect(u.query).not.toHaveBeenCalled();
  });

  it('takes only known answers; a timeout or odd reply is no answer', async () => {
    const u = user({ query: vi.fn().mockResolvedValue('earlier') });
    expect(await askPlayer(u, ask)).toBe('earlier');
    expect(u.query).toHaveBeenCalledWith(WHO_SEES_QUERY, ask, { timeout: 2000 });
    expect(await askPlayer(user({ query: vi.fn().mockRejectedValue(new Error('t')) }), ask)).toBe(
      'unknown'
    );
    expect(await askPlayer(user({ query: vi.fn().mockResolvedValue('yes') }), ask)).toBe('unknown');
  });
});

describe('tablePlayers', () => {
  it('takes players with a character and leaves out GMs and the TV user', () => {
    const users = [
      { id: 'g', name: 'GM', isGM: true },
      {
        id: 'tv',
        name: 'Table',
        isGM: false,
        flags: { 'foundry-mcp-bridge': { tableViewer: true } },
      },
      { id: 'a', name: 'Anna', isGM: false, character: { name: 'Jorr', img: 'j.png' } },
      { id: 'b', name: 'Bo', isGM: false, avatar: 'b.png' },
    ];
    g.game.users = { filter: (f: (u: any) => boolean): object[] => users.filter(f) };
    g.game.actors = { filter: (): object[] => [] };
    expect(tablePlayers().map(p => [p.name, p.img])).toEqual([['Jorr (Anna)', 'j.png']]);
    users.splice(2, 1);
    expect(tablePlayers().map(p => [p.name, p.img])).toEqual([['Bo', 'b.png']]);
  });
});

describe('renderFaces', () => {
  it('writes every state out, marks a hidden creature and escapes names', () => {
    const html = renderFaces(
      [
        { userId: '1', name: '<b>', img: 'a', answer: 'now' },
        { userId: '2', name: 'B', img: 'b', answer: 'earlier' },
        { userId: '3', name: 'C', img: 'c', answer: 'never' },
        { userId: '4', name: 'D', img: 'd', answer: 'unknown' },
      ],
      true
    );
    for (const text of [
      'Sees it now',
      'Saw it earlier',
      'Has not seen it',
      'No answer',
      'Hidden',
    ]) {
      expect(html).toContain(text);
    }
    expect(html).toContain('&lt;b&gt;');
    expect(renderFaces([], false)).not.toContain('Hidden');
  });
});
