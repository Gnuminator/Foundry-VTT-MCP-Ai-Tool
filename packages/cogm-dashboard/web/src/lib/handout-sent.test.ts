import { describe, expect, it } from 'vitest';

import { handoutSentText } from './handout-sent';

const USERS = [
  { id: 'a', name: 'Anna', detail: 'Player, online' },
  { id: 'b', name: 'Bo', detail: 'Player, offline' },
  { id: 'c', name: 'Cai', detail: 'Trusted Player, online' },
];

describe('handoutSentText', () => {
  it('names who was not connected, and the chat line when there is one', () => {
    expect(handoutSentText(USERS, [], true)).toEqual({
      text: 'Sent to Anna and Cai. Not connected: Bo. The chat line waits for them.',
      missed: true,
    });
    expect(handoutSentText(USERS, ['b'], false)).toEqual({
      text: 'No player was connected. Not connected: Bo.',
      missed: true,
    });
  });

  it('counts only the chosen players', () => {
    expect(handoutSentText(USERS, ['a'], true)).toEqual({ text: 'Sent to Anna.', missed: false });
  });
});
