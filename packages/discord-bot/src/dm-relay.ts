import { memoSenderAllowed } from './memo.js';

/** What the bot needs to know about a direct message to decide where it goes. */
interface DmFacts {
  authorId: string;
  authorIsBot: boolean;
  inGuild: boolean;
  /** False when the message has no audio, so it is not a memo. */
  hasAudio?: boolean;
}

type DmRoute = 'ignore' | 'memo' | 'relay';

/**
 * Where a direct message goes: bots and server messages are ignored; the voice-memo senders keep
 * the memo path for audio (and the owner for everything); everyone else, and a memo sender's text,
 * is relayed to the owner (only when an owner is known).
 */
export function routeDirectMessage(
  dm: DmFacts,
  memoUserIds: readonly string[],
  ownerId: string | undefined,
  /** True while this sender has pressed "Noget er forkert" and writes the correction (recap-buttons.ts). */
  correcting = false
): DmRoute {
  if (dm.authorIsBot || dm.inGuild) return 'ignore';
  // His text answers the recap, even when he may also send memos.
  if (correcting && ownerId !== undefined) return 'relay';
  // A typed answer from a memo sender (the GM's "ok" to a recap) must reach the owner.
  if (dm.hasAudio === false && ownerId !== undefined && dm.authorId !== ownerId) return 'relay';
  if (dm.authorId === ownerId || memoSenderAllowed(dm.authorId, memoUserIds, ownerId)) {
    return 'memo';
  }
  return ownerId === undefined ? 'ignore' : 'relay';
}

export const RELAY_WINDOW_MS = 60 * 60 * 1000;

/** At most one auto-reply per sender per window. Remembers a sender only after `take` says yes. */
export class ReplyLimiter {
  private readonly last = new Map<string, number>();

  constructor(private readonly windowMs: number = RELAY_WINDOW_MS) {}

  take(senderId: string, now: number): boolean {
    const prev = this.last.get(senderId);
    if (prev !== undefined && now - prev < this.windowMs) return false;
    this.last.set(senderId, now);
    // keep the map small: drop entries older than the window
    for (const [id, at] of this.last) if (now - at >= this.windowMs) this.last.delete(id);
    return true;
  }
}

/** The one short reply to the sender (Danish, no em dashes). */
export const RELAY_REPLY =
  'Hej! Jeg er Søren, en bot, så jeg kan ikke svare selv. Din besked er givet videre til Christian.';

interface RelayMessage {
  senderName: string;
  senderUsername: string;
  at: Date;
  text: string;
  attachmentNames: readonly string[];
  /** Replaces the usual head line, for example which recap a correction answers. */
  about?: string;
}

const pad = (n: number): string => String(n).padStart(2, '0');

/** `2026-12-01 14:05` in the bot's local time. */
export function relayTime(at: Date): string {
  return `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())} ${pad(at.getHours())}:${pad(at.getMinutes())}`;
}

/** Discord allows 2000 characters; stay under it. */
const MAX_FORWARD = 1900;

/** `text` in pieces Discord accepts, cut at a line break or space where there is one. */
export function splitForward(text: string): string[] {
  const out: string[] = [];
  let rest = text;
  while (rest.length > MAX_FORWARD) {
    const head = rest.slice(0, MAX_FORWARD + 1);
    let cut = Math.max(head.lastIndexOf('\n'), head.lastIndexOf(' '));
    if (cut < MAX_FORWARD / 2) cut = MAX_FORWARD;
    out.push(rest.slice(0, cut));
    rest = rest.slice(cut).replace(/^[ \n]/, '');
  }
  out.push(rest);
  return out;
}

/** The DM to the owner: who, when, the text and attachment names. */
export function forwardText(msg: RelayMessage): string {
  const who =
    msg.senderName === msg.senderUsername
      ? msg.senderName
      : `${msg.senderName} (${msg.senderUsername})`;
  const head = `DM til Søren fra ${who}, ${relayTime(msg.at)}:`;
  const parts = [msg.about ?? head, msg.text.trim() === '' ? '(ingen tekst)' : msg.text.trim()];
  if (msg.attachmentNames.length > 0) {
    parts.push(`Vedhæftet: ${msg.attachmentNames.join(', ')}`);
  }
  return parts.join('\n');
}

interface RelayDeps {
  limiter: ReplyLimiter;
  now: number;
  senderId: string;
  message: () => RelayMessage;
  forward: (text: string) => Promise<void>;
  reply: (text: string) => Promise<void>;
  log: (line: string, err?: unknown) => void;
  /** Said to the sender instead of RELAY_REPLY. */
  replyText?: string;
}

/**
 * Forward to the owner, then reply to the sender once an hour. Never throws: a failed forward sends
 * no reply, and a failed reply is only logged (a stranger must never get the memo failure text).
 */
export async function relayToOwner(d: RelayDeps): Promise<void> {
  try {
    for (const part of splitForward(forwardText(d.message()))) await d.forward(part);
  } catch (err) {
    d.log('DM relay: the forward to the owner failed', err);
    return;
  }
  if (!d.limiter.take(d.senderId, d.now)) return;
  try {
    await d.reply(d.replyText ?? RELAY_REPLY);
  } catch (err) {
    d.log('DM relay: the reply failed', err);
  }
}
