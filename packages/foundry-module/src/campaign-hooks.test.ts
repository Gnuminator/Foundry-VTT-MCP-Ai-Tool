/**
 * First tests for the campaign dashboard status toggle (campaign-hooks.ts): the hooks it
 * registers, the saved status it paints on render, and the flag it writes when a GM clicks.
 *
 * The module runs in a browser with jQuery; these tests run in node, so `$` and the rendered
 * html are small stand-ins that keep only what the code calls (data, class, html, attr, find,
 * each, on).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTestWorld, type TestWorld } from './test-support/foundry-mock/index.js';

vi.mock('./usage-recorder.js', () => ({ trackUsage: vi.fn() }));

import { CampaignHooks } from './campaign-hooks.js';
import { trackUsage } from './usage-recorder.js';

class FakeToggle {
  classes = new Set<string>();
  htmlText = '';
  title = '';
  clickHandler: ((event: unknown) => void) | null = null;
  constructor(
    private readonly dataset: Record<string, string>,
    initial = 'not-started'
  ) {
    this.classes.add(initial);
  }
  data(key: string): string | undefined {
    return this.dataset[key];
  }
  hasClass(name: string): boolean {
    return this.classes.has(name);
  }
  removeClass(names: string): this {
    for (const n of names.split(' ')) this.classes.delete(n);
    return this;
  }
  addClass(name: string): this {
    this.classes.add(name);
    return this;
  }
  html(text: string): this {
    this.htmlText = text;
    return this;
  }
  attr(_name: string, value: string): this {
    this.title = value;
    return this;
  }
}

/** What `$html.find('.campaign-status-toggle')` returns: a list that can `each` and take `on`. */
function toggleList(toggles: FakeToggle[]): unknown {
  return {
    length: toggles.length,
    each: (fn: (index: number, el: FakeToggle) => void) => toggles.forEach((t, i) => fn(i, t)),
    on: (_event: string, handler: (event: unknown) => void): void => {
      for (const t of toggles) t.clickHandler = handler;
    },
  };
}

function renderedHtml(toggles: FakeToggle[]): unknown {
  return {
    jquery: 'stub',
    0: { isConnected: true },
    find: () => toggleList(toggles),
  };
}

function journal(flags: Record<string, unknown> = {}): {
  name: string;
  getFlag: ReturnType<typeof vi.fn>;
  setFlag: ReturnType<typeof vi.fn>;
} {
  return {
    name: 'Campaign Dashboard',
    getFlag: vi.fn(() => flags),
    setFlag: vi.fn(async () => undefined),
  };
}

let world: TestWorld;
let restore: () => void;
let handlers: Array<(app: unknown, html: unknown, data: unknown) => void>;
let warn: ReturnType<typeof vi.fn>;
let error: ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.useFakeTimers();
  world = createTestWorld();
  restore = world.install();
  handlers = [];
  warn = vi.fn();
  error = vi.fn();
  vi.stubGlobal('Hooks', {
    on: (_name: string, fn: (typeof handlers)[number]) => handlers.push(fn),
  });
  vi.stubGlobal('$', (el: unknown) => el);
  vi.stubGlobal('ui', { notifications: { warn, error } });
  vi.mocked(trackUsage).mockClear();
});

afterEach(() => {
  restore();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

/** Register, render once with the given toggles, and let the 50 ms render delay pass. */
async function render(entry: ReturnType<typeof journal>, toggles: FakeToggle[]): Promise<void> {
  new CampaignHooks(null).register();
  handlers[0]({ object: entry }, renderedHtml(toggles), {});
  await vi.advanceTimersByTimeAsync(60);
}

function click(toggle: FakeToggle): Promise<void> {
  const event = { preventDefault: vi.fn(), stopPropagation: vi.fn(), currentTarget: toggle };
  toggle.clickHandler!(event);
  return vi.advanceTimersByTimeAsync(0);
}

describe('CampaignHooks.register', () => {
  it('hooks the five journal render names once, however often it is called', () => {
    const hooks = new CampaignHooks(null);
    hooks.register();
    hooks.register();
    expect(handlers).toHaveLength(5);
  });
});

describe('campaign status toggle', () => {
  const dataset = { 'campaign-id': 'c1', 'part-id': 'p1' };

  it('paints the saved status on render', async () => {
    const toggle = new FakeToggle(dataset);
    await render(journal({ 'c1-p1': 'completed' }), [toggle]);
    expect(toggle.hasClass('completed')).toBe(true);
    expect(toggle.hasClass('not-started')).toBe(false);
    expect(toggle.htmlText).toContain('Completed');
  });

  it('does nothing on a journal that is not a campaign dashboard', async () => {
    const entry = journal({ 'c1-p1': 'completed' });
    entry.name = 'Chapter 1';
    const toggle = new FakeToggle(dataset);
    // No .campaign-status-toggle in the page either: the find stub is empty.
    new CampaignHooks(null).register();
    handlers[0]({ object: entry }, { ...(renderedHtml([]) as object) }, {});
    await vi.advanceTimersByTimeAsync(60);
    expect(toggle.hasClass('not-started')).toBe(true);
    expect(toggle.clickHandler).toBeNull();
  });

  it('a GM click moves to the next status and writes the flag', async () => {
    const entry = journal();
    const toggle = new FakeToggle(dataset);
    await render(entry, [toggle]);
    await click(toggle);
    expect(toggle.hasClass('in-progress')).toBe(true);
    expect(entry.setFlag).toHaveBeenCalledWith('world', 'campaignStatus', {
      'c1-p1': 'in_progress',
    });
    expect(trackUsage).toHaveBeenCalledWith('action', 'module.campaign.status-toggle');
  });

  it('cycles not started, in progress, completed, skipped, and back to not started', async () => {
    const entry = journal();
    const toggle = new FakeToggle(dataset);
    await render(entry, [toggle]);
    const seen: string[] = [];
    for (let i = 0; i < 4; i += 1) {
      await click(toggle);
      seen.push((entry.setFlag.mock.calls.at(-1)![2] as Record<string, string>)['c1-p1']);
    }
    expect(seen).toEqual(['in_progress', 'completed', 'skipped', 'not_started']);
  });

  it('a player click writes nothing and says why', async () => {
    world.options.currentUser.isGM = false;
    const entry = journal();
    const toggle = new FakeToggle(dataset);
    await render(entry, [toggle]);
    await click(toggle);
    expect(entry.setFlag).not.toHaveBeenCalled();
    expect(toggle.hasClass('not-started')).toBe(true);
    expect(warn).toHaveBeenCalledWith('Only GMs can modify campaign progress');
  });

  it('puts the old status back and tells the GM when the flag cannot be saved', async () => {
    const entry = journal();
    entry.setFlag.mockRejectedValueOnce(new Error('no permission'));
    const toggle = new FakeToggle(dataset);
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await render(entry, [toggle]);
    await click(toggle);
    log.mockRestore();
    expect(toggle.hasClass('not-started')).toBe(true);
    expect(toggle.hasClass('in-progress')).toBe(false);
    expect(error).toHaveBeenCalledTimes(1);
    expect(trackUsage).toHaveBeenCalledWith('error', 'module.error.campaign-status', {
      code: 'save-failed',
    });
  });

  it('ignores a toggle without campaign and part ids', async () => {
    const entry = journal();
    const toggle = new FakeToggle({});
    const log = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await render(entry, [toggle]);
    await click(toggle);
    log.mockRestore();
    expect(entry.setFlag).not.toHaveBeenCalled();
  });
});
