import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Logger } from '../logger.js';
import { ChannelError, type McpControlClient, ToolError } from './mcp-control-client.js';
import { PollingGameFeed } from './polling-feed.js';
import type { BridgeStatus, GameFeedHandlers } from './types.js';

/** A stand-in control client: connected, and every tool call answers as `behaviour` says. */
class FakeClient extends EventEmitter {
  isConnected = true;
  behaviour: 'ok' | 'module-down' | 'channel-down' = 'ok';
  start(): void {}
  close(): void {}
  callTool(tool: string): Promise<unknown> {
    if (this.behaviour === 'module-down') {
      return Promise.reject(new ToolError('Foundry module not connected', tool));
    }
    if (this.behaviour === 'channel-down') {
      return Promise.reject(new ChannelError('channel closed'));
    }
    return Promise.resolve({ success: true, events: [], errors: [], active: false });
  }
}

function setup(): { client: FakeClient; statuses: BridgeStatus[]; feed: PollingGameFeed } {
  const client = new FakeClient();
  const statuses: BridgeStatus[] = [];
  const handlers: GameFeedHandlers = {
    onEvents: () => {},
    onCombat: () => {},
    onErrors: () => {},
    onStatus: s => statuses.push(s),
  };
  const feed = new PollingGameFeed(client as unknown as McpControlClient, handlers, {
    pollIntervalMs: 1000,
    combatPollIntervalMs: 1000,
    errorPollIntervalMs: 1000,
    logger: new Logger('error'),
  });
  return { client, statuses, feed };
}

const last = (list: BridgeStatus[]): BridgeStatus => list[list.length - 1];

describe('PollingGameFeed lastPollAt', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-09-30T10:00:00.000Z'));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('is handed on after every successful poll, though the status itself did not change', async () => {
    const client = new FakeClient();
    const statuses: BridgeStatus[] = [];
    const polls: string[] = [];
    const handlers: GameFeedHandlers = {
      onEvents: (): void => {},
      onCombat: (): void => {},
      onErrors: (): void => {},
      onStatus: (s): void => void statuses.push(s),
      onPoll: (at): void => void polls.push(at),
    };
    const feed = new PollingGameFeed(client as unknown as McpControlClient, handlers, {
      pollIntervalMs: 1000,
      combatPollIntervalMs: 1000,
      errorPollIntervalMs: 1000,
      logger: new Logger('error'),
    });
    feed.start();
    await vi.advanceTimersByTimeAsync(1100);
    const afterFirst = polls.length;
    const statusCount = statuses.length;
    expect(afterFirst).toBeGreaterThan(0);
    await vi.advanceTimersByTimeAsync(5000);
    feed.stop();
    // Nothing changed, so no new status was published, yet the poll time kept moving.
    expect(statuses.length).toBe(statusCount);
    expect(polls.length).toBeGreaterThan(afterFirst);
    expect(Date.parse(polls[polls.length - 1])).toBeGreaterThan(Date.parse(polls[0]));
  });
});

describe('PollingGameFeed foundryDownSince', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-09-30T10:00:00.000Z'));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('is null while Foundry is reachable', async () => {
    const { feed, statuses } = setup();
    feed.start();
    await vi.advanceTimersByTimeAsync(1100);
    expect(last(statuses).foundry).toBe('reachable');
    expect(last(statuses).foundryDownSince).toBeNull();
    feed.stop();
  });

  it('is set when Foundry first becomes unreachable and stays fixed while it is', async () => {
    const { feed, client, statuses } = setup();
    feed.start();
    await vi.advanceTimersByTimeAsync(1100);
    client.behaviour = 'module-down';
    await vi.advanceTimersByTimeAsync(1000);
    const first = last(statuses);
    expect(first.foundry).toBe('unreachable');
    expect(Date.parse(first.foundryDownSince as string)).toBeGreaterThanOrEqual(
      Date.parse('2026-09-30T10:00:01.100Z')
    );
    expect(Date.parse(first.foundryDownSince as string)).toBeLessThanOrEqual(
      Date.parse('2026-09-30T10:00:02.100Z')
    );

    await vi.advanceTimersByTimeAsync(60_000);
    expect(last(statuses).foundryDownSince).toBe(first.foundryDownSince);
    feed.stop();
  });

  it('clears again when Foundry is reachable, and restarts from the next outage', async () => {
    const { feed, client, statuses } = setup();
    feed.start();
    client.behaviour = 'module-down';
    await vi.advanceTimersByTimeAsync(1100);
    expect(last(statuses).foundryDownSince).not.toBeNull();

    client.behaviour = 'ok';
    await vi.advanceTimersByTimeAsync(1000);
    expect(last(statuses).foundry).toBe('reachable');
    expect(last(statuses).foundryDownSince).toBeNull();

    client.behaviour = 'module-down';
    await vi.advanceTimersByTimeAsync(1000);
    const again = last(statuses).foundryDownSince;
    expect(again).not.toBeNull();
    expect(Date.parse(again as string)).toBeGreaterThan(Date.parse('2026-09-30T10:00:02.000Z'));
    feed.stop();
  });

  it('is cleared by an unknown verdict (the control channel is the problem)', async () => {
    const { feed, client, statuses } = setup();
    feed.start();
    client.behaviour = 'module-down';
    await vi.advanceTimersByTimeAsync(1100);
    expect(last(statuses).foundryDownSince).not.toBeNull();

    client.behaviour = 'channel-down';
    await vi.advanceTimersByTimeAsync(1000);
    expect(last(statuses).foundry).toBe('unknown');
    expect(last(statuses).foundryDownSince).toBeNull();
    feed.stop();
  });
});

/** A client whose get-recent-events answers from a list of events, as the module does. */
class EventsClient extends FakeClient {
  log: Array<{ id: string; timestamp: string; timestampMs: number }> = [];
  clockMs = Date.parse('2026-09-30T10:00:00.000Z');
  calls: Array<Record<string, unknown>> = [];
  callTool(tool: string, args: Record<string, unknown> = {}): Promise<unknown> {
    if (tool !== 'get-recent-events') return super.callTool(tool);
    this.calls.push(args);
    const since = typeof args.sinceTimestamp === 'string' ? Date.parse(args.sinceTimestamp) : null;
    const limit = typeof args.limit === 'number' ? args.limit : 100;
    const events = this.log.filter(e => since === null || e.timestampMs > since).slice(-limit);
    const latest =
      events.length > 0 ? events[events.length - 1].timestamp : (args.sinceTimestamp ?? null);
    return Promise.resolve({
      success: true,
      events,
      latestTimestamp: latest,
      serverTime: new Date(this.clockMs).toISOString(),
    });
  }
  add(id: string, ms: number): void {
    this.log.push({ id, timestamp: new Date(ms).toISOString(), timestampMs: ms });
  }
}

describe('PollingGameFeed event cursor', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-09-30T10:00:00.000Z'));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  function eventsSetup(): { client: EventsClient; got: string[]; feed: PollingGameFeed } {
    const client = new EventsClient();
    const got: string[] = [];
    const handlers: GameFeedHandlers = {
      onEvents: events => got.push(...events.map(e => e.id)),
      onCombat: () => {},
      onErrors: () => {},
      onStatus: () => {},
    };
    const feed = new PollingGameFeed(client as unknown as McpControlClient, handlers, {
      pollIntervalMs: 1000,
      combatPollIntervalMs: 60_000,
      errorPollIntervalMs: 60_000,
      logger: new Logger('error'),
    });
    return { client, got, feed };
  }

  it('hands each event on once', async () => {
    const { client, got, feed } = eventsSetup();
    client.add('a', Date.parse('2026-09-30T09:59:00.000Z'));
    feed.start();
    await vi.advanceTimersByTimeAsync(1100);
    client.add('b', Date.parse('2026-09-30T10:00:00.500Z'));
    await vi.advanceTimersByTimeAsync(20_000);
    expect(got).toEqual(['a', 'b']);
    feed.stop();
  });

  it('finds an event stamped behind the cursor (a clock that is behind) on a later resync', async () => {
    const { client, got, feed } = eventsSetup();
    client.add('a', Date.parse('2026-09-30T10:00:00.000Z'));
    feed.start();
    await vi.advanceTimersByTimeAsync(1100);
    // The next event carries an older time than the cursor: the cursor read cannot return it.
    client.add('late', Date.parse('2026-09-30T09:59:50.000Z'));
    await vi.advanceTimersByTimeAsync(3000);
    expect(got).toEqual(['a']);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(got).toEqual(['a', 'late']);
    feed.stop();
  });

  it('starts over when the cursor is ahead of the module clock', async () => {
    const { client, got, feed } = eventsSetup();
    client.add('future', Date.parse('2026-09-30T11:00:00.000Z'));
    client.clockMs = Date.parse('2026-09-30T10:00:00.000Z');
    feed.start();
    await vi.advanceTimersByTimeAsync(1100);
    expect(got).toEqual(['future']);
    client.add('now', Date.parse('2026-09-30T10:00:05.000Z'));
    await vi.advanceTimersByTimeAsync(2100);
    expect(got).toEqual(['future', 'now']);
    feed.stop();
  });
});

describe('PollingGameFeed pollNow', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  /** A client whose get-recent-events calls wait until the test lets them answer. */
  function gated(): { feed: PollingGameFeed; calls: () => number; release: () => void } {
    const waiting: (() => void)[] = [];
    let eventCalls = 0;
    const client = new FakeClient();
    client.callTool = (tool: string): Promise<unknown> => {
      if (tool !== 'get-recent-events') {
        return Promise.resolve({ success: true, events: [], errors: [], active: false });
      }
      eventCalls++;
      return new Promise(resolve => {
        waiting.push(() => resolve({ success: true, events: [] }));
      });
    };
    const handlers: GameFeedHandlers = {
      onEvents: () => {},
      onCombat: () => {},
      onErrors: () => {},
      onStatus: () => {},
    };
    const feed = new PollingGameFeed(client as unknown as McpControlClient, handlers, {
      pollIntervalMs: 60_000,
      combatPollIntervalMs: 60_000,
      errorPollIntervalMs: 60_000,
      logger: new Logger('error'),
    });
    return { feed, calls: () => eventCalls, release: () => waiting.shift()?.() };
  }

  it('reads the events at once when no poll is running', async () => {
    const { feed, calls, release } = gated();
    feed.pollNow();
    expect(calls()).toBe(1);
    release();
    await vi.advanceTimersByTimeAsync(0);
    expect(calls()).toBe(1);
  });

  it('queues one more read behind a poll already running, however often it is called', async () => {
    const { feed, calls, release } = gated();
    feed.pollNow();
    feed.pollNow();
    feed.pollNow();
    // The running poll may have read before the new event: no second call yet.
    expect(calls()).toBe(1);
    release();
    await vi.advanceTimersByTimeAsync(0);
    expect(calls()).toBe(2);
    release();
    await vi.advanceTimersByTimeAsync(0);
    // The three calls made exactly one follow-up.
    expect(calls()).toBe(2);
  });
});

describe('PollingGameFeed resync races an in-flight poll', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('drops the answer of a poll that began before the resync and reads again', async () => {
    const waiting: Array<(events: Array<{ id: string }>) => void> = [];
    const args: Array<Record<string, unknown>> = [];
    const client = new FakeClient();
    client.callTool = (tool: string, a: Record<string, unknown> = {}): Promise<unknown> => {
      if (tool !== 'get-recent-events') {
        return Promise.resolve({ success: true, events: [], errors: [], active: false });
      }
      args.push(a);
      return new Promise(resolve => {
        waiting.push(events =>
          resolve({
            success: true,
            events,
            latestTimestamp: '2026-09-30T10:00:00.000Z',
            serverTime: '2026-09-30T10:00:01.000Z',
          })
        );
      });
    };
    const got: string[] = [];
    const feed = new PollingGameFeed(
      client as unknown as McpControlClient,
      {
        onEvents: (events): void => {
          got.push(...events.map(e => e.id));
        },
        onCombat: (): void => {},
        onErrors: (): void => {},
        onStatus: (): void => {},
      },
      {
        pollIntervalMs: 60_000,
        combatPollIntervalMs: 60_000,
        errorPollIntervalMs: 60_000,
        logger: new Logger('error'),
      }
    );
    feed.pollNow();
    expect(args).toHaveLength(1);
    feed.resync(); // the world switched while the first read was out
    waiting.shift()?.([{ id: 'old-world' }]);
    await vi.advanceTimersByTimeAsync(0);
    // The old answer is dropped (no event, no cursor), and a fresh read from the start follows.
    expect(got).toEqual([]);
    expect(args).toHaveLength(2);
    expect(args[1]).not.toHaveProperty('sinceTimestamp');
    waiting.shift()?.([{ id: 'new-world' }]);
    await vi.advanceTimersByTimeAsync(0);
    expect(got).toEqual(['new-world']);
  });

  it('reads the module errors again after a resync that came during a read', async () => {
    const waiting: Array<(errors: Array<{ id: string; timestamp: string }>) => void> = [];
    const client = new FakeClient();
    client.callTool = (tool: string): Promise<unknown> => {
      if (tool !== 'get-module-errors') {
        return Promise.resolve({ success: true, events: [], errors: [], active: false });
      }
      return new Promise(resolve => {
        waiting.push(errors => resolve({ success: true, errors }));
      });
    };
    const got: string[] = [];
    const feed = new PollingGameFeed(
      client as unknown as McpControlClient,
      {
        onEvents: (): void => {},
        onCombat: (): void => {},
        onErrors: (errors): void => {
          got.push(...errors.map(e => e.id));
        },
        onStatus: (): void => {},
      },
      {
        pollIntervalMs: 60_000,
        combatPollIntervalMs: 60_000,
        errorPollIntervalMs: 60_000,
        logger: new Logger('error'),
      }
    );
    feed.resync(); // starts the first error read
    feed.resync(); // a second world switch while it is out: its own read is dropped by the guard
    expect(waiting).toHaveLength(1);
    waiting.shift()?.([{ id: 'old', timestamp: '2026-09-30T10:00:00.000Z' }]);
    await vi.advanceTimersByTimeAsync(0);
    expect(got).toEqual([]);
    expect(waiting).toHaveLength(1); // read again at once, not after the next tick
    waiting.shift()?.([{ id: 'new', timestamp: '2026-09-30T10:00:01.000Z' }]);
    await vi.advanceTimersByTimeAsync(0);
    expect(got).toEqual(['new']);
  });

  it('reads the module errors again when the read that was out during a resync fails', async () => {
    const waiting: Array<{
      ok: (errors: Array<{ id: string; timestamp: string }>) => void;
      fail: (e: Error) => void;
    }> = [];
    const client = new FakeClient();
    client.callTool = (tool: string): Promise<unknown> => {
      if (tool !== 'get-module-errors') {
        return Promise.resolve({ success: true, events: [], errors: [], active: false });
      }
      return new Promise((resolve, reject) => {
        waiting.push({ ok: errors => resolve({ success: true, errors }), fail: reject });
      });
    };
    const got: string[] = [];
    const feed = new PollingGameFeed(
      client as unknown as McpControlClient,
      {
        onEvents: (): void => {},
        onCombat: (): void => {},
        onErrors: (errors): void => {
          got.push(...errors.map(e => e.id));
        },
        onStatus: (): void => {},
      },
      {
        pollIntervalMs: 60_000,
        combatPollIntervalMs: 60_000,
        errorPollIntervalMs: 60_000,
        logger: new Logger('error'),
      }
    );
    feed.resync(); // starts the first error read
    feed.resync(); // the world switched while it is out
    expect(waiting).toHaveLength(1);
    waiting.shift()?.fail(new Error('timed out during the world switch'));
    await vi.advanceTimersByTimeAsync(0);
    expect(waiting).toHaveLength(1); // read again at once, not after the next tick
    waiting.shift()?.ok([{ id: 'new', timestamp: '2026-09-30T10:00:01.000Z' }]);
    await vi.advanceTimersByTimeAsync(0);
    expect(got).toEqual(['new']);
  });
});

describe('PollingGameFeed while Foundry is unreachable', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-09-30T10:00:00.000Z'));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('keeps only the event poll as the probe, and reads the rest again once Foundry answers', async () => {
    const { feed, client } = setup();
    const calls: string[] = [];
    const original = client.callTool.bind(client);
    client.callTool = (tool: string): Promise<unknown> => {
      calls.push(tool);
      return original(tool);
    };
    feed.start();
    client.behaviour = 'module-down';
    await vi.advanceTimersByTimeAsync(2100);
    calls.length = 0;
    await vi.advanceTimersByTimeAsync(20_000);
    expect(calls.length).toBeGreaterThan(0);
    expect(new Set(calls)).toEqual(new Set(['get-recent-events']));

    calls.length = 0;
    client.behaviour = 'ok';
    await vi.advanceTimersByTimeAsync(1000);
    expect(calls).toContain('get-combat-state');
    expect(calls).toContain('get-module-errors');
    feed.stop();
  });
});

describe('PollingGameFeed and the nap', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('asks before each timer read, and wake reads combat, events and errors at once', async () => {
    const client = new FakeClient();
    const calls: string[] = [];
    const original = client.callTool.bind(client);
    client.callTool = (tool: string): Promise<unknown> => {
      calls.push(tool);
      return original(tool);
    };
    const asked: string[] = [];
    const feed = new PollingGameFeed(
      client as unknown as McpControlClient,
      {
        onEvents: (): void => {},
        onCombat: (): void => {},
        onErrors: (): void => {},
        onStatus: (): void => {},
      },
      {
        pollIntervalMs: 1000,
        combatPollIntervalMs: 1000,
        errorPollIntervalMs: 1000,
        logger: new Logger('error'),
        due: (key, sleeping): boolean => {
          asked.push(`${key}:${sleeping}`);
          return false;
        },
      }
    );
    feed.start();
    await vi.advanceTimersByTimeAsync(3100);
    expect(calls).toEqual([]);
    expect(new Set(asked)).toEqual(new Set(['events:60000', 'combat:600000', 'errors:600000']));

    await feed.wake();
    await vi.advanceTimersByTimeAsync(0);
    expect(calls).toEqual(
      expect.arrayContaining(['get-recent-events', 'get-combat-state', 'get-module-errors'])
    );
    feed.stop();
  });
});
