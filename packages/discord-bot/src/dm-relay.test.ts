import { describe, expect, it } from 'vitest';

import {
  RELAY_REPLY,
  RELAY_WINDOW_MS,
  ReplyLimiter,
  forwardText,
  relayTime,
  relayToOwner,
  routeDirectMessage,
  splitForward,
} from './dm-relay.js';

const dm = { authorId: 'u1', authorIsBot: false, inGuild: false };

describe('routeDirectMessage', () => {
  it('ignores bots and server messages', () => {
    expect(routeDirectMessage({ ...dm, authorIsBot: true }, [], 'owner')).toBe('ignore');
    expect(routeDirectMessage({ ...dm, inGuild: true }, [], 'owner')).toBe('ignore');
  });
  it('keeps the memo path for the owner and the listed memo senders', () => {
    expect(routeDirectMessage({ ...dm, authorId: 'owner' }, [], 'owner')).toBe('memo');
    expect(routeDirectMessage(dm, ['u1'], 'owner')).toBe('memo');
  });
  it('relays everyone else, never the owner to themselves', () => {
    expect(routeDirectMessage(dm, [], 'owner')).toBe('relay');
    expect(routeDirectMessage({ ...dm, authorId: 'owner' }, ['other'], 'owner')).toBe('memo');
  });
  it('ignores when no owner is known', () => {
    expect(routeDirectMessage(dm, [], undefined)).toBe('ignore');
  });
});

describe('ReplyLimiter', () => {
  it('allows one reply per sender per hour', () => {
    const l = new ReplyLimiter();
    expect(l.take('a', 0)).toBe(true);
    expect(l.take('a', 1000)).toBe(false);
    expect(l.take('b', 1000)).toBe(true);
    expect(l.take('a', RELAY_WINDOW_MS - 1)).toBe(false);
    expect(l.take('a', RELAY_WINDOW_MS)).toBe(true);
  });
});

describe('forward text', () => {
  const at = new Date(2026, 11, 1, 9, 5);
  it('formats the time', () => {
    expect(relayTime(at)).toBe('2026-12-01 09:05');
  });
  it('names sender, time, text and attachments', () => {
    const t = forwardText({
      senderName: 'Danni',
      senderUsername: 'danni42',
      at,
      text: 'Tak for opsummeringen!',
      attachmentNames: ['a.png', 'b.pdf'],
    });
    expect(t).toBe(
      'DM til Søren fra Danni (danni42), 2026-12-01 09:05:\nTak for opsummeringen!\nVedhæftet: a.png, b.pdf'
    );
  });
  it('handles attachment-only messages and equal names', () => {
    const t = forwardText({
      senderName: 'x',
      senderUsername: 'x',
      at,
      text: '  ',
      attachmentNames: ['a.png'],
    });
    expect(t).toContain('fra x, ');
    expect(t).toContain('(ingen tekst)');
  });
  it('splits very long text under the Discord limit', () => {
    const t = forwardText({
      senderName: 'x',
      senderUsername: 'x',
      at,
      text: 'a'.repeat(5000),
      attachmentNames: [],
    });
    const parts = splitForward(t);
    expect(parts.length).toBe(3);
    expect(parts.every(p => p.length <= 1900)).toBe(true);
    expect(parts.join('').replace(/\n/g, '')).toBe(t.replace(/\n/g, ''));
  });
});

describe('relayToOwner', () => {
  const base = (): { calls: string[]; deps: Parameters<typeof relayToOwner>[0] } => {
    const calls: string[] = [];
    return {
      calls,
      deps: {
        limiter: new ReplyLimiter(),
        now: 0,
        senderId: 'a',
        message: (): {
          senderName: string;
          senderUsername: string;
          at: Date;
          text: string;
          attachmentNames: string[];
        } => ({
          senderName: 'a',
          senderUsername: 'a',
          at: new Date(2026, 11, 1),
          text: 'hej',
          attachmentNames: [],
        }),
        forward: async (t: string): Promise<void> => {
          calls.push(`forward:${t.includes('hej')}`);
        },
        reply: async (): Promise<void> => {
          calls.push('reply');
        },
        log: (): void => undefined,
      },
    };
  };
  it('forwards then replies once per window', async () => {
    const { calls, deps } = base();
    await relayToOwner(deps);
    await relayToOwner({ ...deps, now: 1000 });
    expect(calls).toEqual(['forward:true', 'reply', 'forward:true']);
  });
  it('sends no reply when the forward fails, and does not throw', async () => {
    const { calls, deps } = base();
    await relayToOwner({
      ...deps,
      forward: async () => {
        throw new Error('dm closed');
      },
    });
    expect(calls).toEqual([]);
    // the limiter slot is still free, so the next message gets its reply
    await relayToOwner(deps);
    expect(calls).toEqual(['forward:true', 'reply']);
  });
  it('does not throw when the reply fails', async () => {
    const { deps } = base();
    await expect(
      relayToOwner({
        ...deps,
        reply: async () => {
          throw new Error('rate limit');
        },
      })
    ).resolves.toBeUndefined();
  });
});

describe('reply text', () => {
  it('is short, Danish and has no em dash', () => {
    expect(RELAY_REPLY).toContain('Søren');
    expect(RELAY_REPLY).toContain('Christian');
    expect(RELAY_REPLY).not.toContain(String.fromCharCode(0x2014));
    expect(RELAY_REPLY.length).toBeLessThan(200);
  });
});
