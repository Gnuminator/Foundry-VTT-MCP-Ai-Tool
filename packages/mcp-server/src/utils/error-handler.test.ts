import { describe, expect, it } from 'vitest';

import { makeLogger } from '../test-support/make-tool-harness.js';

import { ErrorHandler } from './error-handler.js';

describe('ErrorHandler.handleToolError', () => {
  const fail = (error: unknown): Error => {
    try {
      new ErrorHandler(makeLogger()).handleToolError(error, 'update-quest-journal');
    } catch (thrown) {
      return thrown as Error;
    }
    throw new Error('handleToolError did not throw');
  };

  it.each([
    'Query foundry-mcp-bridge.createNpcActor failed: Access denied',
    'Foundry VTT module not connected. Tell the GM.',
    'Write operations are turned off in the module settings',
    'Feature "Multiattack" already exists on "Goblin"',
    'Actor not found: Ghost',
  ])('passes the real reason on: %s', reason => {
    expect(fail(new Error(reason)).message).toBe(reason);
  });

  it('keeps the original as cause and handles a thrown string', () => {
    const original = new Error('nope');
    expect(fail(original).cause).toBe(original);
    expect(fail('plain text').message).toBe('plain text');
  });
});
