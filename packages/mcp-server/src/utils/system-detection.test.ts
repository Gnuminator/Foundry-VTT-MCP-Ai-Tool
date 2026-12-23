import { afterEach, describe, expect, it, vi } from 'vitest';

import { makeLogger } from '../test-support/make-tool-harness.js';

import { clearSystemCache, detectGameSystem } from './system-detection.js';

afterEach(() => clearSystemCache());

describe('detectGameSystem', () => {
  it('caches a successful detection', async () => {
    const query = vi.fn().mockResolvedValue({ system: 'dnd5e' });
    const client = { query } as any;
    expect(await detectGameSystem(client)).toBe('dnd5e');
    expect(await detectGameSystem(client)).toBe('dnd5e');
    expect(query).toHaveBeenCalledTimes(1);
  });

  it('passes a failed query on and does not cache it: the next call asks again (P-060)', async () => {
    const query = vi
      .fn()
      .mockRejectedValueOnce(new Error('Foundry VTT module not connected. Tell the GM.'))
      .mockResolvedValue({ system: 'dnd5e' });
    const client = { query } as any;
    await expect(detectGameSystem(client)).rejects.toThrow(
      'Foundry VTT module not connected. Tell the GM.'
    );
    expect(await detectGameSystem(client)).toBe('dnd5e');
    expect(query).toHaveBeenCalledTimes(2);
  });

  it('passes a refusal from the GM gate on instead of calling the world "other"', async () => {
    const query = vi
      .fn()
      .mockResolvedValueOnce({ success: false, error: 'Access denied' })
      .mockResolvedValue({ system: 'dnd5e' });
    const client = { query } as any;
    await expect(detectGameSystem(client)).rejects.toThrow('Access denied');
    expect(await detectGameSystem(client)).toBe('dnd5e');
    expect(query).toHaveBeenCalledTimes(2);
  });

  it('logs a GM-gate refusal at warn, not error (it re-asks on every call)', async () => {
    const query = vi.fn().mockResolvedValue({ success: false, error: 'Access denied' });
    const logger = makeLogger();
    await expect(detectGameSystem({ query } as any, logger)).rejects.toThrow('Access denied');
    expect(logger.warn).toHaveBeenCalledWith('World info refused, game system not detected yet', {
      error: 'Access denied',
    });
    expect(logger.error).not.toHaveBeenCalled();
  });
});
