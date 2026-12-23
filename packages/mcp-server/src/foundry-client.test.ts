import { describe, expect, it } from 'vitest';

import { NOT_CONNECTED_TAIL } from '@gnuminator/shared';

import { FoundryClient } from './foundry-client.js';
import { makeLogger } from './test-support/make-tool-harness.js';

describe('FoundryClient.query with no module connected', () => {
  it('tells Claude to tell the GM and not retry', async () => {
    const client = new FoundryClient({} as any, makeLogger());

    await expect(client.query('foundry-mcp-bridge.ping')).rejects.toThrow(
      `Foundry VTT module not connected. ${NOT_CONNECTED_TAIL}`
    );
  });
});
