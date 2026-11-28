import { promises as fsp } from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { VaultStore } from '../vault/store.js';

import { createGmPrivate } from './wiring.js';

const JORR = 'jjjjjjjjjjjjjjjj';
let dataDir: string;

beforeEach(async () => {
  dataDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'wiring-'));
});
afterEach(async () => {
  await fsp.rm(dataDir, { recursive: true, force: true });
});

function build(query: () => Promise<unknown>): ReturnType<typeof createGmPrivate> {
  return createGmPrivate(
    new VaultStore({ dataDir }),
    { current: async (): Promise<string> => 'curse-of-strahd' },
    { findSecretTerms: async (): Promise<string[]> => [] },
    { query } as never
  );
}

async function whisper(gm: ReturnType<typeof createGmPrivate>): Promise<unknown> {
  return gm.control('whisper', 1, { userId: JORR, name: 'Jorr', text: 'Psst.' });
}

describe('the whisper to Foundry', () => {
  it('says the whisper may be in chat when the answer is lost, and records nothing', async () => {
    const gm = build(async () => {
      throw new Error('Query timeout: foundry-mcp-bridge.sendChatMessage');
    });
    const reply = (await whisper(gm)) as { error?: { message: string } };
    expect(reply.error?.message).toMatch(/may be in chat/);
    expect(await gm.stores.ledger.list()).toEqual([]);
  });

  it('refuses when Foundry says it failed or the name matched no user', async () => {
    const failed = (await whisper(build(async () => ({ success: false, error: 'No' })))) as {
      error?: { message: string };
    };
    expect(failed.error?.message).toBe('No');
    const warned = (await whisper(build(async () => ({ success: true, warning: 'no user' })))) as {
      error?: { message: string };
    };
    expect(warned.error?.message).toMatch(/Not delivered/);
  });

  it('records a delivered whisper', async () => {
    const gm = build(async () => ({ success: true }));
    const reply = (await whisper(gm)) as { result?: { foundry: boolean } };
    expect(reply.result?.foundry).toBe(true);
    expect(await gm.stores.ledger.list()).toHaveLength(1);
  });
});
