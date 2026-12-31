import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { routeDirectMessage, forwardText, splitForward } from './dm-relay.js';
import {
  ANSWERS_DIR,
  correctionFor,
  NOT_YOURS,
  onRecapButton,
  parseButtonId,
  WRONG_QUESTION,
  type ButtonPress,
} from './recap-buttons.js';

const GM = '111111111111111111';
const SESSION = '2027-01-03_1930-discord';
const id = (answer: 'y' | 'w', rev = 'abc'): string => `rc:${answer}:${SESSION}:${rev}:${GM}`;
const NOW = new Date('2027-01-04T20:05:00Z');

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'recap-'));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

function press(
  customId: string,
  over: Partial<ButtonPress> & { later?: unknown[] } = {}
): ButtonPress {
  const { later = [], ...rest } = over;
  return {
    customId,
    user: { id: GM },
    inGuild: (): boolean => false,
    message: { id: '900', content: 'Må den deles med spillerne?' },
    channel: {
      messages: {
        fetch: (): Promise<Map<string, unknown>> =>
          Promise.resolve(new Map(later.map((m, n) => [String(n), m]))),
      },
    },
    reply: vi.fn(() => Promise.resolve()),
    update: vi.fn(() => Promise.resolve()),
    deferUpdate: vi.fn(() => Promise.resolve()),
    ...rest,
  };
}

const deps = (): Parameters<typeof onRecapButton>[1] => ({
  sessionsDir: dir,
  now: (): Date => NOW,
  tellOwner: vi.fn(() => Promise.resolve()),
  log: vi.fn(),
});

const answer = (rev = 'abc'): string => join(dir, ANSWERS_DIR, `${SESSION}.${rev}.json`);

describe('recap buttons', () => {
  it('saves a yes, changes the message and tells the owner', async () => {
    const p = press(id('y'));
    const d = deps();
    expect(await onRecapButton(p, d)).toBe(true);
    expect(JSON.parse(readFileSync(answer(), 'utf8'))).toMatchObject({
      answer: 'yes',
      session: SESSION,
      userId: GM,
      at: NOW.toISOString(),
    });
    expect(p.update).toHaveBeenCalledWith(
      expect.objectContaining({ components: [], content: expect.stringContaining('ja') })
    );
    expect(d.tellOwner).toHaveBeenCalledWith(expect.stringContaining(SESSION));
    expect(correctionFor(dir, GM, NOW.getTime())).toBeNull();
  });

  it('asks what is wrong and remembers that the next text is the correction', async () => {
    const p = press(id('w'));
    await onRecapButton(p, deps());
    expect(p.reply).toHaveBeenCalledWith({ content: WRONG_QUESTION });
    expect(correctionFor(dir, GM, NOW.getTime() + 1000)).toBe(SESSION);
    expect(correctionFor(dir, GM, NOW.getTime() + 25 * 3600 * 1000)).toBeNull();
    const d = deps();
    const second = press(id('w'));
    await onRecapButton(second, d);
    expect(second.deferUpdate).toHaveBeenCalled();
    expect(second.reply).not.toHaveBeenCalled();
    expect(d.tellOwner).not.toHaveBeenCalled();
    // A later yes ends the waiting.
    await onRecapButton(press(id('y')), deps());
    expect(correctionFor(dir, GM, NOW.getTime() + 1000)).toBeNull();
  });

  it('asks again when a resent recap is wrong too', async () => {
    await onRecapButton(press(id('w')), deps());
    const p = press(id('w', 'def'));
    await onRecapButton(p, deps());
    expect(p.reply).toHaveBeenCalledWith({ content: WRONG_QUESTION });
  });

  it('refuses another account and a press in a server', async () => {
    for (const over of [{ user: { id: '222222222222222222' } }, { inGuild: (): boolean => true }]) {
      const p = press(id('y'), over);
      await onRecapButton(p, deps());
      expect(p.reply).toHaveBeenCalledWith({ content: NOT_YOURS, ephemeral: true });
      expect(existsSync(answer())).toBe(false);
    }
  });

  it('does nothing for a replaced recap', async () => {
    const newer = { components: [{ components: [{ customId: id('y', 'def') }] }] };
    const p = press(id('y'), { later: [newer] });
    const d = deps();
    await onRecapButton(p, d);
    expect(existsSync(answer())).toBe(false);
    expect(p.update).toHaveBeenCalledWith(expect.objectContaining({ components: [] }));
    expect(d.tellOwner).not.toHaveBeenCalled();
  });

  it('ignores buttons of another session when looking for a newer one', async () => {
    const other = { components: [{ components: [{ customId: `rc:y:other:def:${GM}` }] }] };
    await onRecapButton(press(id('y'), { later: [other] }), deps());
    expect(existsSync(answer())).toBe(true);
  });

  it('leaves other buttons alone and rejects path tricks', async () => {
    expect(await onRecapButton(press('other:thing'), deps())).toBe(false);
    expect(parseButtonId(`rc:y:../x:abc:${GM}`)).toBeNull();
  });

  it("relays a memo sender's text but keeps their audio as a memo", () => {
    const dm = { authorId: GM, authorIsBot: false, inGuild: false };
    expect(routeDirectMessage({ ...dm, hasAudio: false }, [GM], 'owner')).toBe('relay');
    expect(routeDirectMessage({ ...dm, hasAudio: true }, [GM], 'owner')).toBe('memo');
    expect(routeDirectMessage({ ...dm, authorId: 'owner', hasAudio: false }, [], 'owner')).toBe(
      'memo'
    );
  });

  it('splits a long correction and loses nothing', () => {
    const words = 'ord '.repeat(1200).trim();
    const parts = splitForward(words);
    expect(parts.every(p => p.length <= 1900)).toBe(true);
    expect(parts.join(' ')).toBe(words);
  });

  it('routes a correction to the owner even from a memo sender', () => {
    const dm = { authorId: GM, authorIsBot: false, inGuild: false };
    expect(routeDirectMessage(dm, [GM], 'owner', false)).toBe('memo');
    expect(routeDirectMessage(dm, [GM], 'owner', true)).toBe('relay');
    const text = forwardText({
      senderName: 'Danni',
      senderUsername: 'danni',
      at: NOW,
      text: 'Ebbe fandt ikke nøglen',
      attachmentNames: [],
      about: 'Svar på recap x:',
    });
    expect(text).toBe('Svar på recap x:\nEbbe fandt ikke nøglen');
  });
});
