/**
 * The two buttons under the recap message to the GM (I-224). The PC sends the message
 * (tools/session-notes `gm-recap send`); this file handles the presses.
 *
 * A button's custom id is `rc:<y|w>:<session>:<rev>:<userId>`: yes or wrong, the session folder,
 * the revision of this message and the only Discord account that may press. Only the bot itself
 * posts these, so the id can be trusted.
 *
 * Answers are files in `<sessions>/.recap-answers/`: `<session>.<rev>.json` for the PC to read
 * (`gm-recap` marks the session approved on a yes), and `waiting-<userId>.json` while the GM has
 * pressed "Noget er forkert" and the next text he writes goes to the owner.
 */

import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const PREFIX = 'rc:';
export const ANSWERS_DIR = '.recap-answers';
/** How long after "Noget er forkert" his text is still taken as the correction. */
const CORRECTION_WINDOW_MS = 24 * 60 * 60 * 1000;

export const WRONG_QUESTION = 'Hvad er forkert? Skriv det her.';
const REPLACED_NOTE = 'Den her recap er erstattet af en nyere. Brug knapperne under den nye.';
export const NOT_YOURS = 'Kun GM kan svare på den her.';
export const CORRECTION_REPLY = 'Tak. Jeg har sendt det videre.';
const SAVE_FAILED = 'Jeg kunne ikke gemme dit svar. Prøv igen om lidt.';

const MONTHS = [
  'januar',
  'februar',
  'marts',
  'april',
  'maj',
  'juni',
  'juli',
  'august',
  'september',
  'oktober',
  'november',
  'december',
];

/** `4. januar kl. 20:05`, in the bot's local time. */
function danishTime(at: Date): string {
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${at.getDate()}. ${MONTHS[at.getMonth()] ?? ''} kl. ${pad(at.getHours())}:${pad(at.getMinutes())}`;
}

interface ButtonId {
  answer: 'yes' | 'wrong';
  session: string;
  rev: string;
  userId: string;
}

export function parseButtonId(customId: string): ButtonId | null {
  const m = /^rc:([yw]):([A-Za-z0-9][A-Za-z0-9_-]*):([a-z0-9]{1,16}):(\d{5,25})$/.exec(customId);
  if (!m) return null;
  return {
    answer: m[1] === 'y' ? 'yes' : 'wrong',
    session: m[2] ?? '',
    rev: m[3] ?? '',
    userId: m[4] ?? '',
  };
}

function writeJson(dir: string, name: string, data: unknown): void {
  mkdirSync(dir, { recursive: true });
  const path = join(dir, name);
  writeFileSync(`${path}.tmp`, `${JSON.stringify(data)}\n`, 'utf8');
  renameSync(`${path}.tmp`, path);
}

/** The session and message revision the GM is writing a correction for, or null. */
function waiting(
  sessionsDir: string,
  userId: string,
  now: number
): { session: string; rev: string } | null {
  try {
    const raw = JSON.parse(
      readFileSync(join(sessionsDir, ANSWERS_DIR, `waiting-${userId}.json`), 'utf8')
    ) as { session?: unknown; rev?: unknown; at?: unknown };
    if (typeof raw.session !== 'string' || typeof raw.at !== 'string') return null;
    const age = now - Date.parse(raw.at);
    if (age < 0 || age >= CORRECTION_WINDOW_MS) return null;
    return { session: raw.session, rev: typeof raw.rev === 'string' ? raw.rev : '' };
  } catch {
    return null;
  }
}

/** The session the GM is writing a correction for, or null. */
export function correctionFor(sessionsDir: string, userId: string, now: number): string | null {
  return waiting(sessionsDir, userId, now)?.session ?? null;
}

/** The line the owner reads above a forwarded correction. */
export function correctionHeader(session: string): string {
  return `Danni om recap ${session} (noget er forkert):`;
}

/** What a button press needs from discord.js (a `ButtonInteraction` fits). */
export interface ButtonPress {
  customId: string;
  user: { id: string };
  inGuild(): boolean;
  message: { id: string; content: string };
  channel: unknown;
  reply(options: { content: string; ephemeral?: boolean }): Promise<unknown>;
  update(options: { content: string; components: [] }): Promise<unknown>;
  /** Acknowledge without saying or changing anything. */
  deferUpdate(): Promise<unknown>;
}

interface ButtonDeps {
  sessionsDir: string;
  now: () => Date;
  /** DM to the owner; a failed one is only logged (the answer file is what counts). */
  tellOwner: (text: string) => Promise<unknown>;
  log: (line: string, err?: unknown) => void;
}

interface FetchedMessage {
  components?: unknown;
}

/** The custom ids of every component of one message (any nesting). */
function customIds(node: unknown, out: string[] = []): string[] {
  if (Array.isArray(node)) for (const n of node) customIds(n, out);
  else if (node && typeof node === 'object') {
    const o = node as { customId?: unknown; custom_id?: unknown; components?: unknown };
    const id = o.customId ?? o.custom_id;
    if (typeof id === 'string') out.push(id);
    customIds(o.components, out);
  }
  return out;
}

/** True when a later message in the DM carries buttons for the same session (the old one is replaced). */
async function replaced(press: ButtonPress, session: string): Promise<boolean> {
  const channel = press.channel as {
    messages?: { fetch(o: { after: string; limit: number }): Promise<unknown> };
  } | null;
  if (!channel?.messages) return false;
  const later = (await channel.messages.fetch({ after: press.message.id, limit: 100 })) as {
    values(): IterableIterator<FetchedMessage>;
  };
  for (const m of later.values()) {
    if (customIds(m.components).some(id => parseButtonId(id)?.session === session)) return true;
  }
  return false;
}

/** Handle one press. Returns false when the button is not a recap button. */
export async function onRecapButton(press: ButtonPress, deps: ButtonDeps): Promise<boolean> {
  if (!press.customId.startsWith(PREFIX)) return false;
  const id = parseButtonId(press.customId);
  if (!id) return false;
  if (press.inGuild() || press.user.id !== id.userId) {
    await press.reply({ content: NOT_YOURS, ephemeral: true });
    return true;
  }
  const dir = join(deps.sessionsDir, ANSWERS_DIR);
  const at = deps.now();
  let stale = false;
  try {
    stale = await replaced(press, id.session);
  } catch (err) {
    // The PC only reads the answer of the newest revision, so a missed check changes nothing.
    deps.log('Recap buttons: could not look for a newer recap message', err);
  }
  if (stale) {
    await press.update({ content: `${press.message.content}\n\n${REPLACED_NOTE}`, components: [] });
    return true;
  }
  // A second press on the same message while he is writing stays silent; a resent recap asks again.
  const open = waiting(deps.sessionsDir, press.user.id, at.getTime());
  if (id.answer === 'wrong' && open?.session === id.session && open.rev === id.rev) {
    await press.deferUpdate();
    return true;
  }
  try {
    writeJson(dir, `${id.session}.${id.rev}.json`, {
      session: id.session,
      rev: id.rev,
      answer: id.answer,
      at: at.toISOString(),
      userId: press.user.id,
    });
    if (id.answer === 'wrong') {
      writeJson(dir, `waiting-${press.user.id}.json`, {
        session: id.session,
        rev: id.rev,
        at: at.toISOString(),
      });
    } else {
      rmSync(join(dir, `waiting-${press.user.id}.json`), { force: true });
    }
  } catch (err) {
    deps.log(`Recap buttons: could not save the answer for ${id.session}`, err);
    await press.reply({ content: SAVE_FAILED });
    return true;
  }
  if (id.answer === 'yes') {
    await press.update({
      content: `${press.message.content}\n\n✅ Du har sagt ja, den må deles (${danishTime(at)}).`,
      components: [],
    });
  } else {
    await press.reply({ content: WRONG_QUESTION });
  }
  if (id.answer === 'wrong') return true; // the owner gets his text when he writes it
  try {
    await deps.tellOwner(
      `Danni sagde ja til recap ${id.session}. PC'en markerer sessionen godkendt ved næste kørsel.`
    );
  } catch (err) {
    deps.log('Recap buttons: the DM to the owner failed', err);
  }
  return true;
}
