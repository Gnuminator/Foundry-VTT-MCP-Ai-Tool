/** The wiring (I-208): who is told, who sees a note, and what the GM saves. */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const recordClientHealth = vi.fn();
vi.mock('./play-recorder.js', () => ({ playRecorder: { recordClientHealth } }));

interface TestUser {
  id: string;
  name: string;
  isGM: boolean;
  active: boolean;
}

const emit = vi.fn();
let viewer = '';
let noCanvas = false;
let me = 'p1';
const users = new Map<string, TestUser>();

function addUser(id: string, isGM = false, active = true): void {
  users.set(id, { id, name: id, isGM, active });
}

/** A stand-in for the Players list: rows with at most one note each. */
class Note {
  className = '';
  textContent = '';
  row: Row | null = null;
  remove(): void {
    if (this.row) this.row.note = null;
  }
}
class Row {
  note: Note | null = null;
  dataset: { userId: string };
  constructor(userId: string) {
    this.dataset = { userId };
  }
  querySelector(): Note | null {
    return this.note;
  }
  append(note: Note): void {
    note.row = this;
    this.note = note;
  }
}
let rows: Row[] = [];

function install(): void {
  rows = [new Row('p1'), new Row('p2')];
  const list = {
    get: (id: string): TestUser | undefined => users.get(id),
    [Symbol.iterator]: (): MapIterator<TestUser> => users.values(),
  };
  Object.assign(globalThis, {
    game: {
      get user(): TestUser | undefined {
        return users.get(me);
      },
      users: list,
      socket: { emit },
      settings: { get: (scope: string) => (scope === 'core' ? noCanvas : viewer) },
      time: { averageLatency: 40 },
    },
    canvas: { ready: false },
    ui: { players: { element: { querySelectorAll: () => rows } } },
    document: {
      hidden: false,
      createElement: () => new Note(),
    },
  });
}

async function load(): Promise<typeof import('./player-health.js')> {
  vi.resetModules();
  return import('./player-health.js');
}

const SLOW = { slowMapFps: 14, slowDelayMs: null };
const slowReport = {
  type: 'playerHealth',
  t: 1,
  hidden: false,
  status: SLOW,
  summary: { fps: 14, hiddenSec: 0, seconds: 60 },
};

beforeEach(() => {
  emit.mockReset();
  recordClientHealth.mockReset();
  users.clear();
  addUser('gm', true);
  addUser('watcher');
  addUser('p1');
  addUser('p2');
  viewer = 'watcher';
  noCanvas = false;
  me = 'p1';
  install();
});

const notes = (): string[] => rows.flatMap(r => (r.note ? [r.note.textContent] : []));

describe('player health wiring', () => {
  it('sends a slow player to the chosen user and the GMs only', async () => {
    const health = await load();
    let now = 1000;
    health.tick(now);
    for (let i = 0; i < 20; i++) {
      now += 5000;
      health.tick(now);
    }
    expect(emit).toHaveBeenCalled();
    const [channel, , options] = emit.mock.calls.at(-1)!;
    expect(channel).toBe('module.foundry-mcp-bridge');
    expect((options as { recipients: string[] }).recipients.sort()).toEqual(['gm', 'watcher']);
    expect(notes()).toEqual([]);
  });

  it('shows the note to the chosen user, on the sender’s row only', async () => {
    me = 'watcher';
    const health = await load();
    health.receivePlayerHealth(slowReport, 'p2');
    expect(notes()).toEqual(['slow map, 14 fps']);
    expect(rows[1].note?.textContent).toBe('slow map, 14 fps');
    expect(recordClientHealth).not.toHaveBeenCalled();
  });

  it('shows a GM who is not chosen nothing, but saves the minute', async () => {
    me = 'gm';
    const health = await load();
    health.receivePlayerHealth(slowReport, 'p2');
    expect(notes()).toEqual([]);
    expect(recordClientHealth).toHaveBeenCalledWith(
      'p2',
      expect.objectContaining({ fps: 14, hiddenSec: 0 })
    );
  });

  it('drops the note once the player recovers or leaves', async () => {
    me = 'watcher';
    const health = await load();
    health.receivePlayerHealth(slowReport, 'p2');
    health.receivePlayerHealth(
      { ...slowReport, status: { slowMapFps: null, slowDelayMs: null } },
      'p2'
    );
    expect(notes()).toEqual([]);
    health.receivePlayerHealth(slowReport, 'p2');
    users.get('p2')!.active = false;
    health.paint();
    expect(notes()).toEqual([]);
  });

  it('saves no rows for a GM browser with no map, but still saves the players', async () => {
    me = 'gm';
    noCanvas = true;
    const health = await load();
    for (let now = 1000; now <= 121_000; now += 5000) health.tick(now);
    expect(recordClientHealth).not.toHaveBeenCalled();
    health.receivePlayerHealth(slowReport, 'p2');
    expect(recordClientHealth).toHaveBeenCalledTimes(1);
  });

  it('still says no answer after this tab was hidden and its timers throttled', async () => {
    me = 'watcher';
    vi.useFakeTimers({ now: 1000 });
    try {
      const health = await load();
      health.receivePlayerHealth(slowReport, 'p2');
      health.tick(1000);
      (document as { hidden: boolean }).hidden = true;
      health.onVisibility();
      vi.setSystemTime(201_000);
      (document as { hidden: boolean }).hidden = false;
      health.onVisibility();
      health.tick(206_000);
      health.paint();
      expect(rows[1].note?.textContent).toBe('no answer');
    } finally {
      vi.useRealTimers();
    }
  });

  it('ignores an unknown sender', async () => {
    me = 'watcher';
    const health = await load();
    health.receivePlayerHealth(slowReport, 'nobody');
    health.receivePlayerHealth(slowReport, undefined);
    expect(notes()).toEqual([]);
  });
});
