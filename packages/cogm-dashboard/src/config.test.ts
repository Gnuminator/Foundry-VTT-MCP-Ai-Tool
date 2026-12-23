import { afterEach, describe, expect, it, vi } from 'vitest';

import { resolveObsidianVaultName } from './config.js';

describe('resolveObsidianVaultName', () => {
  it('prefers an explicit vault name', () => {
    expect(resolveObsidianVaultName('My Vault', 'C:\\Users\\gm\\Documents\\Obsidian\\vault')).toBe(
      'My Vault'
    );
  });

  it('falls back to the basename of the Obsidian dir when no vault name is set', () => {
    expect(resolveObsidianVaultName('', 'C:\\Users\\gm\\Documents\\Obsidian\\vault')).toBe('vault');
  });

  it('trims a trailing separator off the Obsidian dir', () => {
    expect(resolveObsidianVaultName('', 'C:\\Users\\gm\\Documents\\Obsidian\\vault\\')).toBe(
      'vault'
    );
  });

  it('handles POSIX paths as well (the Orange Pi)', () => {
    expect(resolveObsidianVaultName('', '/var/lib/foundry-ai-tool/obsidian/gm-vault/')).toBe(
      'gm-vault'
    );
  });

  it('is off (empty) when neither is set', () => {
    expect(resolveObsidianVaultName('', '')).toBe('');
    expect(resolveObsidianVaultName('   ', '   ')).toBe('');
  });

  it('trims whitespace off an explicit vault name', () => {
    expect(resolveObsidianVaultName('  My Vault  ', '')).toBe('My Vault');
  });
});

describe('DASHBOARD_REQUIRE_SPLIT', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  /** A fresh `config` read with these values in the environment. */
  async function splitFor(env: Record<string, string>): Promise<[unknown, unknown]> {
    for (const name of ['DASHBOARD_REQUIRE_SPLIT', 'GM_DASHBOARD_TOKEN', 'GM_EMAILS']) {
      vi.stubEnv(name, env[name] ?? '');
    }
    vi.resetModules();
    const fresh = await import('./config.js');
    return [fresh.config.requireSplit, fresh.config.auth.splitEnabled];
  }

  it('is off unless set, so a local dashboard starts without a split', async () => {
    expect(await splitFor({})).toEqual([false, false]);
    expect(await splitFor({ DASHBOARD_REQUIRE_SPLIT: '0' })).toEqual([false, false]);
  });

  it('is met by the variables the Pi writes into dashboard-access.env', async () => {
    const on = { DASHBOARD_REQUIRE_SPLIT: '1' };
    expect(await splitFor({ ...on, GM_DASHBOARD_TOKEN: 'x'.repeat(32) })).toEqual([true, true]);
    expect(await splitFor({ ...on, GM_EMAILS: 'gm@example.com' })).toEqual([true, true]);
    expect(await splitFor({ ...on, GM_DASHBOARD_TOKEN: '  ', GM_EMAILS: ' , ' })).toEqual([
      true,
      false,
    ]);
  });
});

describe('DASHBOARD_ALLOWED_HOSTS', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  /** A fresh `config` read with this value in the environment. */
  async function allowedHostsFor(value: string): Promise<unknown> {
    vi.stubEnv('DASHBOARD_ALLOWED_HOSTS', value);
    vi.resetModules();
    const fresh = await import('./config.js');
    return fresh.config.allowedHosts;
  }

  it('adds nothing when unset or blank', async () => {
    expect(await allowedHostsFor('')).toEqual({ entries: [], ignored: [] });
    expect(await allowedHostsFor(' , ')).toEqual({ entries: [], ignored: [] });
  });

  it('reads comma-separated names and name:port, and counts the invalid ones', async () => {
    expect(await allowedHostsFor(' Cogm.Example.com , pi.local:3000, *.bad.example ')).toEqual({
      entries: [
        { hostname: 'cogm.example.com', port: null },
        { hostname: 'pi.local', port: 3000 },
      ],
      ignored: [3],
    });
  });
});
