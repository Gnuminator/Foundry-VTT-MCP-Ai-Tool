import { describe, expect, it } from 'vitest';

import { widenHistory, type MediaHistoryEntry } from './share-media-history.js';

const entry = (optionValue: string, targetUsers: string[]): MediaHistoryEntry => ({
  id: 'x',
  settings: { mode: 'chat', optionValue, targetUsers },
});

describe('widenHistory', () => {
  it('lists every player on an entry shared to all users', () => {
    const history = { a: entry('all', []), b: entry('all', ['p1']) };
    const result = widenHistory(history, ['p1', 'p2']);
    expect(result?.a.settings?.targetUsers).toEqual(['p1', 'p2']);
    expect(result?.b.settings?.targetUsers).toEqual(['p1', 'p2']);
  });

  it('leaves entries shared to chosen users alone', () => {
    const history = { a: entry('users', ['p1']), b: entry('all', []) };
    const result = widenHistory(history, ['p1', 'p2']);
    expect(result?.a).toBe(history.a);
  });

  it('returns null when nothing changes and never changes its input', () => {
    const history = { a: entry('all', ['p1', 'p2']), b: entry('users', []) };
    expect(widenHistory(history, ['p1', 'p2'])).toBeNull();
    const open = { a: entry('all', []) };
    widenHistory(open, ['p1']);
    expect(open.a.settings?.targetUsers).toEqual([]);
  });
});
