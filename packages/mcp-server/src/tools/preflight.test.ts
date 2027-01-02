import {
  TESTED_DND5E_VERSION,
  TESTED_FOUNDRY_BUILD,
  type PreflightChecksResult,
  type PreflightModuleFinding,
  type PreflightScan,
  type PreflightScanResult,
  type PreflightSettingFinding,
} from '@gnuminator/shared';
import { describe, expect, it, vi, type Mock } from 'vitest';

import { SecretTermsService } from '../secret-terms.js';
import { BUILD_ID } from '../build-id.js';
import type { PumpHealthSnapshot } from '../pump-health.js';
import { makeLogger } from '../test-support/stub-tool-deps.js';
import { WrapperRegistry } from '../wrapper-registry.js';
import { PreflightTools, type PreflightToolsOptions } from './preflight.js';

const SCAN: PreflightScan = {
  schema: 1,
  computedAt: 1000,
  settingsChecked: 42,
  settings: [],
  names: [
    { kind: 'playlist', id: 'p1', name: 'Tavern Music' },
    { kind: 'scene', id: 's1', name: 'Where the Sunsword lies' },
  ],
  modules: [],
};

interface Setup {
  connected?: boolean;
  moduleVersion?: string | null;
  scan?: PreflightScan | Error;
  features?: unknown;
  worldInfo?: unknown;
  terms?: string[];
  open?: boolean;
  vaultDirSet?: boolean;
  paperNights?: Array<{ date: string; startedAt: string }>;
  paperNightsError?: string;
  wrappers?: Array<{ version: string | null; build?: string; sets: string }>;
  pumps?: PumpHealthSnapshot[];
  exported?: { lastSuccessAt: string | null; lastError: string | null; failedNotes: number };
  mirror?: { enabled: boolean; lastCycleAt: string | null; lastError: string | null };
}

const MIRROR_NOW = Date.parse('2026-11-16T20:00:00.000Z');

function tools(setup: Setup = {}): { tools: PreflightTools; query: Mock } {
  const query = vi.fn((method: string): Promise<unknown> => {
    if (method === 'foundry-mcp-bridge.getPreflightScan') {
      if (setup.scan instanceof Error) return Promise.reject(setup.scan);
      return Promise.resolve(setup.scan ?? SCAN);
    }
    if (method === 'foundry-mcp-bridge.listGuardedFeatures') {
      return Promise.resolve(
        setup.features ?? [
          { id: 'tarokka', name: 'Tarokka', hint: '', enabled: true, writesAllowed: true },
          { id: 'handouts', name: 'Handouts', hint: '', enabled: false, writesAllowed: true },
        ]
      );
    }
    if (method === 'foundry-mcp-bridge.getWorldInfo') {
      return Promise.resolve(
        setup.worldInfo ?? {
          system: 'dnd5e',
          systemVersion: TESTED_DND5E_VERSION,
          foundryVersion: TESTED_FOUNDRY_BUILD,
        }
      );
    }
    return Promise.reject(new Error(`unexpected ${method}`));
  });
  const options: PreflightToolsOptions = {
    foundryClient: {
      query,
      isConnected: () => setup.connected ?? true,
      getConnectionInfo: () => ({
        userName: 'Claude',
        moduleVersion: setup.moduleVersion === undefined ? '1.2.3' : setup.moduleVersion,
      }),
    },
    secretTerms: new SecretTermsService({
      store: {} as never,
      sources: [{ category: 'tarokka-card', terms: () => Promise.resolve(setup.terms ?? []) }],
    }),
    worldIds: { current: () => Promise.resolve('world') },
    playSession: {
      handleGetPlaySession: () =>
        Promise.resolve({
          success: true,
          worldId: 'world',
          open: setup.open ?? false,
          startedAt: setup.open ? '2026-09-30T19:00:00.000Z' : null,
          lastEventAt: null,
        }) as never,
      unsyncedPaperNights: () => {
        if (setup.paperNightsError) return Promise.reject(new Error(setup.paperNightsError));
        return Promise.resolve(setup.paperNights ?? []);
      },
    },
    obsidianVaultDirSet: setup.vaultDirSet ?? true,
    ...(setup.mirror ? { mirrorStatus: () => setup.mirror ?? null, now: () => MIRROR_NOW } : {}),
    ...(setup.pumps ? { pumpHealth: () => setup.pumps ?? [] } : {}),
    ...(setup.exported
      ? { exportStatus: () => setup.exported ?? null, now: () => MIRROR_NOW }
      : {}),
    logger: makeLogger(),
    bridgeVersion: '1.2.3',
    wrapperStatus: () => {
      const registry = new WrapperRegistry('1.2.3');
      (setup.wrappers ?? []).forEach((w, i) => {
        if (w.version === null) registry.toolCallWithoutRequester(i);
        else registry.hello(i, w);
      });
      return registry.status();
    },
  };
  return { tools: new PreflightTools(options), query };
}

function byId(result: PreflightChecksResult): Record<string, { status: string; detail: string }> {
  return Object.fromEntries(result.checks.map(c => [c.id, c]));
}

const PUMP_OK: PumpHealthSnapshot = {
  pump: 'play',
  lastSuccessAt: '2026-11-05T20:00:00.000Z',
  lastError: null,
  lostCount: 0,
  gapCount: 0,
  lastGap: null,
  notRecordingSince: null,
};

describe('the session and change notes export', () => {
  const check = async (exported: {
    lastSuccessAt: string | null;
    lastError: string | null;
    failedNotes: number;
  }): Promise<string | undefined> => {
    const result = (await tools({ exported }).tools.handleGetPreflight(
      {}
    )) as PreflightChecksResult;
    const found = result.checks.find(c => c.id === 'obsidian');
    return found?.status === 'warn' ? found.detail : found?.status;
  };

  it('warns when the export fails, with the last complete write', async () => {
    expect(
      await check({ lastSuccessAt: null, lastError: 'EACCES: Sessions', failedNotes: 2 })
    ).toContain('2 note(s), no complete write since the backend started): EACCES: Sessions');
  });

  it('is quiet when the last export wrote everything', async () => {
    expect(
      await check({ lastSuccessAt: '2026-10-01T10:00:00.000Z', lastError: null, failedNotes: 0 })
    ).toBe('ok');
  });
});

describe('get-preflight Obsidian mirror staleness', () => {
  const obsidian = async (
    mirror: NonNullable<Setup['mirror']>,
    connected = true
  ): Promise<{ status: string; detail: string } | undefined> =>
    byId((await tools({ mirror, connected }).tools.handleGetPreflight({})) as PreflightChecksResult)
      .obsidian;

  it('is ok for a mirror that cycled a minute ago', async () => {
    const check = await obsidian({
      enabled: true,
      lastCycleAt: '2026-11-16T19:59:00.000Z',
      lastError: null,
    });
    expect(check?.status).toBe('ok');
  });

  it('warns when the last cycle is older than ten minutes', async () => {
    const check = await obsidian({
      enabled: true,
      lastCycleAt: '2026-11-16T19:30:00.000Z',
      lastError: null,
    });
    expect(check?.status).toBe('warn');
    expect(check?.detail).toContain('may be out of date');
  });

  it('warns when no cycle finished yet, or the last one failed', async () => {
    expect((await obsidian({ enabled: true, lastCycleAt: null, lastError: null }))?.status).toBe(
      'warn'
    );
    const failed = await obsidian({
      enabled: true,
      lastCycleAt: '2026-11-16T19:59:00.000Z',
      lastError: 'disk full',
    });
    expect(failed).toMatchObject({ status: 'warn' });
    expect(failed?.detail).toContain('disk full');
  });

  it('warns for a mirror that is off because it failed', async () => {
    const check = await obsidian({
      enabled: false,
      lastCycleAt: null,
      lastError: 'Mirror settings unreadable, mirror off',
    });
    expect(check).toMatchObject({ status: 'warn' });
    expect(check?.detail).toContain('unreadable');
  });

  it('does not call it stale while Foundry is not connected, and ignores a mirror that is off', async () => {
    expect(
      (
        await obsidian(
          { enabled: true, lastCycleAt: '2026-11-16T10:00:00.000Z', lastError: null },
          false
        )
      )?.status
    ).toBe('ok');
    expect((await obsidian({ enabled: false, lastCycleAt: null, lastError: null }))?.status).toBe(
      'ok'
    );
  });
});

describe('get-preflight recording check', () => {
  it('is info with no pumps, unknown before the first read, ok when clean', async () => {
    const get = async (pumps?: PumpHealthSnapshot[]): Promise<{ status: string } | undefined> =>
      byId(
        (await tools(pumps ? { pumps } : {}).tools.handleGetPreflight({})) as PreflightChecksResult
      ).recording;
    expect((await get())?.status).toBe('info');
    expect((await get([{ ...PUMP_OK, lastSuccessAt: null }]))?.status).toBe('unknown');
    expect((await get([PUMP_OK]))?.status).toBe('ok');
  });

  it('action "pumps" returns just the pump snapshots, nothing else', async () => {
    const result = await tools({ pumps: [PUMP_OK] }).tools.handleGetPreflight({ action: 'pumps' });
    expect(result).toEqual({ pumps: [PUMP_OK] });
    expect(await tools().tools.handleGetPreflight({ action: 'pumps' })).toEqual({ pumps: [] });
  });

  it('does not stay amber for an old gap', async () => {
    const result = (await tools({
      pumps: [
        {
          ...PUMP_OK,
          lostCount: 3,
          gapCount: 1,
          lastGap: {
            reason: 'foundry-reload',
            at: new Date(Date.now() - 24 * 3_600_000).toISOString(),
            fromMs: 1,
            toMs: 2,
          },
        },
      ],
    }).tools.handleGetPreflight({})) as PreflightChecksResult;
    expect(byId(result).recording?.status).toBe('ok');
  });

  it('warns, in plain words, about an outage, an error and lost records', async () => {
    const result = (await tools({
      pumps: [
        {
          ...PUMP_OK,
          notRecordingSince: '2026-11-05T20:05:00.000Z',
          lastError: { message: 'disk full', at: '2026-11-05T20:04:00.000Z' },
          lostCount: 7,
          gapCount: 2,
          lastGap: {
            reason: 'ring-wrap',
            at: new Date().toISOString(),
            fromMs: 1,
            toMs: 2,
          },
        },
      ],
    }).tools.handleGetPreflight({})) as PreflightChecksResult;
    const rec = byId(result).recording;
    expect(rec?.status).toBe('warn');
    const clockOf = (iso: string): string => {
      const d = new Date(iso);
      return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    };
    const dateOf = (iso: string): string => {
      const d = new Date(iso);
      const p = (n: number): string => String(n).padStart(2, '0');
      return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
    };
    // Not today: the date is in front of the time; the ISO form never shows.
    expect(rec?.detail).toContain(
      `not recording since ${dateOf('2026-11-05T20:05:00.000Z')} ${clockOf('2026-11-05T20:05:00.000Z')}`
    );
    expect(rec?.detail).not.toContain('2026-11-05T');
    expect(rec?.detail).toContain('disk full');
    expect(rec?.detail).toContain('7 records lost');
    expect(rec?.detail).toContain('A gap marker is in the session log.');
    expect(result.ready).toBe(true);
  });

  it('does not mention a gap marker when only an outage or error is listed', async () => {
    const result = (await tools({
      pumps: [{ ...PUMP_OK, notRecordingSince: '2026-11-05T20:05:00.000Z' }],
    }).tools.handleGetPreflight({})) as PreflightChecksResult;
    const rec = byId(result).recording;
    expect(rec?.status).toBe('warn');
    expect(rec?.detail).not.toContain('gap marker');
  });

  it('words the no-pump case neutrally', async () => {
    const result = (await tools().tools.handleGetPreflight({})) as PreflightChecksResult;
    expect(byId(result).recording?.detail).not.toContain('switched off');
  });
});

describe('get-preflight', () => {
  it('is one read tool with an action parameter', () => {
    const defs = tools().tools.getToolDefinitions();
    expect(defs.map(d => d.name)).toEqual(['get-preflight']);
    expect(defs[0]?.inputSchema.properties).toHaveProperty('action');
  });

  it('checks: all clear is ready, with every check in a fixed order', async () => {
    const result = (await tools().tools.handleGetPreflight({})) as PreflightChecksResult;
    expect(result.ready).toBe(true);
    expect(result.checks.map(c => c.id)).toEqual([
      'foundry-link',
      'versions',
      'tested-versions',
      'wrapper',
      'write-switches',
      'world-settings',
      'visible-names',
      'modules',
      'obsidian',
      'play-session',
      'recording',
    ]);
    const c = byId(result);
    expect(c['foundry-link']?.status).toBe('ok');
    expect(c.versions?.status).toBe('ok');
    expect(c['write-switches']).toMatchObject({ status: 'info' });
    expect(c['write-switches']?.detail).toContain('Tarokka');
    expect(c['world-settings']?.detail).toContain('42 world settings');
    expect(c['play-session']?.status).toBe('info');
    expect(result.moduleVersion).toBe('1.2.3');
    expect(result.bridgeVersion).toBe('1.2.3');
  });

  it('warns on the play-session line about a paper night with no paper sync', async () => {
    const night = { date: '2026-11-29', startedAt: '2026-11-29T11:00:00.000Z' };
    const result = (await tools({ paperNights: [night] }).tools.handleGetPreflight(
      {}
    )) as PreflightChecksResult;
    expect(result.ready).toBe(true);
    expect(byId(result)['play-session']).toMatchObject({ status: 'warn' });
    expect(byId(result)['play-session']?.detail).toContain(
      'The paper night on 2026-11-29 has no paper sync yet'
    );
    expect(result.checks.map(c => c.id).filter(id => id === 'play-session')).toHaveLength(1);
  });

  it('names every unsynced paper night and keeps an open session in the detail', async () => {
    const result = (await tools({
      open: true,
      paperNights: [
        { date: '2026-11-29', startedAt: '2026-11-29T11:00:00.000Z' },
        { date: '2026-12-06', startedAt: '2026-12-06T11:00:00.000Z' },
      ],
    }).tools.handleGetPreflight({})) as PreflightChecksResult;
    const check = byId(result)['play-session'];
    expect(check?.status).toBe('warn');
    expect(check?.detail).toContain('Started 2026-09-30T19:00:00.000Z.');
    expect(check?.detail).toContain(
      'The paper nights on 2026-11-29, 2026-12-06 have no paper sync yet'
    );
  });

  it('keeps the play-session line as it was when the paper nights cannot be read', async () => {
    const result = (await tools({ paperNightsError: 'boom' }).tools.handleGetPreflight(
      {}
    )) as PreflightChecksResult;
    expect(byId(result)['play-session']?.status).toBe('info');
  });

  it('warns when a Claude Desktop connector is older or sends no version', async () => {
    const ok = (await tools({
      wrappers: [{ version: '1.2.3', sets: 'core' }],
    }).tools.handleGetPreflight({})) as PreflightChecksResult;
    expect(byId(ok).wrapper?.status).toBe('ok');
    const old = (await tools({
      wrappers: [
        { version: '1.2.3', sets: 'core' },
        { version: null, sets: 'unknown' },
      ],
    }).tools.handleGetPreflight({})) as PreflightChecksResult;
    expect(byId(old).wrapper).toMatchObject({ status: 'warn' });
    expect(byId(old).wrapper?.detail).toContain('installer');
    expect(old.ready).toBe(true);
  });

  it('warns when a connector runs the same version from another build, not without a build id', async () => {
    const other = (await tools({
      wrappers: [{ version: '1.2.3', build: 'not-this-one', sets: 'core' }],
    }).tools.handleGetPreflight({})) as PreflightChecksResult;
    expect(byId(other).wrapper).toMatchObject({ status: 'warn' });
    expect(byId(other).wrapper?.detail).toContain('different build');
    const same = (await tools({
      wrappers: [{ version: '1.2.3', build: BUILD_ID, sets: 'core' }],
    }).tools.handleGetPreflight({})) as PreflightChecksResult;
    expect(byId(same).wrapper?.status).toBe('ok');
  });

  it('fails on a version mismatch and names both versions', async () => {
    const result = (await tools({ moduleVersion: '1.2.0' }).tools.handleGetPreflight(
      {}
    )) as PreflightChecksResult;
    expect(result.ready).toBe(false);
    expect(byId(result).versions).toMatchObject({ status: 'fail' });
    expect(byId(result).versions?.detail).toContain('1.2.0');
    expect(byId(result).versions?.detail).toContain('1.2.3');
  });

  describe('tested Foundry and dnd5e versions', () => {
    const run = async (worldInfo: unknown): Promise<PreflightChecksResult> =>
      (await tools({ worldInfo }).tools.handleGetPreflight({})) as PreflightChecksResult;

    it('is ok on the tested pair', async () => {
      expect(byId(await run(undefined))['tested-versions']?.status).toBe('ok');
    });

    it('gives one to-fix line naming a different Foundry build', async () => {
      const result = await run({
        system: 'dnd5e',
        systemVersion: TESTED_DND5E_VERSION,
        foundryVersion: '14.999',
      });
      const lines = result.checks.filter(c => c.id === 'tested-versions');
      expect(lines).toHaveLength(1);
      expect(lines[0]?.status).toBe('fail');
      expect(lines[0]?.detail).toContain('Foundry 14.999');
      expect(lines[0]?.detail).toContain('This world runs Foundry 14.999, but');
      expect(result.ready).toBe(false);
    });

    it('names a different dnd5e version, and both when both differ', async () => {
      const one = await run({
        system: 'dnd5e',
        systemVersion: '6.0.6',
        foundryVersion: TESTED_FOUNDRY_BUILD,
      });
      expect(byId(one)['tested-versions']).toMatchObject({ status: 'fail' });
      expect(byId(one)['tested-versions']?.detail).toContain('dnd5e 6.0.6');
      const both = await run({ system: 'dnd5e', systemVersion: '6.0.6', foundryVersion: '14.999' });
      expect(byId(both)['tested-versions']?.detail).toContain('Foundry 14.999 and dnd5e 6.0.6');
    });

    it('is unknown for a world that is not dnd5e', async () => {
      const result = await run({
        system: 'pf2e',
        systemVersion: '1.0.0',
        foundryVersion: TESTED_FOUNDRY_BUILD,
      });
      expect(byId(result)['tested-versions']?.status).toBe('unknown');
    });

    it('is unknown, not a failure, when the world reports no versions or refuses', async () => {
      expect(byId(await run({ system: 'dnd5e' }))['tested-versions']?.status).toBe('unknown');
      expect(byId(await run({ success: false, error: 'no' }))['tested-versions']?.status).toBe(
        'unknown'
      );
    });
  });

  it('without Foundry: fails the link, leaves the module checks unknown and does not query', async () => {
    const { tools: t, query } = tools({ connected: false });
    const result = (await t.handleGetPreflight({ action: 'checks' })) as PreflightChecksResult;
    expect(result.ready).toBe(false);
    const c = byId(result);
    expect(c['foundry-link']?.status).toBe('fail');
    expect(c.versions?.status).toBe('unknown');
    expect(c['world-settings']?.status).toBe('unknown');
    expect(result.scan).toBeNull();
    expect(query).not.toHaveBeenCalled();
  });

  it('adds no character-building row without Actor Studio, and says one line with it', async () => {
    const quiet = (await tools().tools.handleGetPreflight({})) as PreflightChecksResult;
    expect(byId(quiet)['character-building']).toBeUndefined();

    const withStudio = (building: PreflightScan['characterBuilding']): Setup => ({
      scan: { ...SCAN, characterBuilding: building } as PreflightScan,
    });
    const ok = (await tools(
      withStudio({ playerCanCreateActors: true, levelUpEnabled: true, milestoneLeveling: true })
    ).tools.handleGetPreflight({})) as PreflightChecksResult;
    expect(byId(ok)['character-building']).toMatchObject({ status: 'ok' });
    expect(byId(ok)['character-building']?.detail).toContain('milestone levelling is on');

    const bad = (await tools(
      withStudio({ playerCanCreateActors: false, levelUpEnabled: false, milestoneLeveling: false })
    ).tools.handleGetPreflight({})) as PreflightChecksResult;
    expect(byId(bad)['character-building']).toMatchObject({ status: 'warn' });
    expect(byId(bad)['character-building']?.detail).toContain('cannot create actors');
    expect(byId(bad)['character-building']?.detail).toContain('Level Up is off');
    expect(bad.ready).toBe(true);
  });

  it('fails when a name players can see matches a secret term', async () => {
    const result = (await tools({ terms: ['Sunsword'] }).tools.handleGetPreflight(
      {}
    )) as PreflightChecksResult;
    expect(result.ready).toBe(false);
    expect(byId(result)['visible-names']).toMatchObject({ status: 'fail' });
    expect(result.scan?.names).toEqual([
      { kind: 'scene', id: 's1', name: 'Where the Sunsword lies', terms: ['Sunsword'] },
    ]);
  });

  it('warns about scenes without a Navigation Name, the ones players see first', async () => {
    const result = (await tools({
      scan: {
        ...SCAN,
        scenesWithoutNavName: [
          { id: 's2', name: 'Death House', shown: true },
          { id: 's3', name: 'Crypt', shown: false },
          { id: 's4', name: 'Tower', shown: false },
        ],
      },
    }).tools.handleGetPreflight({})) as PreflightChecksResult;
    expect(result.ready).toBe(true);
    const check = byId(result)['visible-names'];
    expect(check).toMatchObject({ status: 'warn' });
    expect(check?.detail).toContain('"Death House"');
    expect(check?.detail).toContain('2 other scenes without a Navigation Name');
    expect(check?.detail).not.toContain('Crypt');
    expect(result.scan?.scenesWithoutNavName).toHaveLength(3);
  });

  it('stays ok when every scene has a Navigation Name, or the module does not say', async () => {
    for (const scan of [SCAN, { ...SCAN, scenesWithoutNavName: [] }]) {
      const result = (await tools({ scan }).tools.handleGetPreflight({})) as PreflightChecksResult;
      expect(byId(result)['visible-names']).toMatchObject({ status: 'ok' });
    }
  });

  it('fails on a secret in world settings and warns on a possible one', async () => {
    const setting = (severity: 'fail' | 'warn', key: string): PreflightSettingFinding => ({
      setting: key,
      namespace: 'x',
      rule: 'r',
      severity,
      reason: 'why',
      masked: '… (20 characters)',
    });
    const fail = (await tools({
      scan: { ...SCAN, settings: [setting('fail', 'x.hook'), setting('warn', 'x.apiToken')] },
    }).tools.handleGetPreflight({})) as PreflightChecksResult;
    expect(byId(fail)['world-settings']).toMatchObject({ status: 'fail' });
    const warn = (await tools({
      scan: { ...SCAN, settings: [setting('warn', 'x.apiToken')] },
    }).tools.handleGetPreflight({})) as PreflightChecksResult;
    expect(warn.ready).toBe(true);
    expect(byId(warn)['world-settings']).toMatchObject({ status: 'warn' });
  });

  it('warns on module conflicts, and only informs about a missing recommended module', async () => {
    const module = (severity: 'warn' | 'info'): PreflightModuleFinding => ({
      moduleId: 'm',
      title: 'Mod',
      rule: 'r',
      severity,
      reason: 'because.',
    });
    const warn = (await tools({
      scan: { ...SCAN, modules: [module('warn')] },
    }).tools.handleGetPreflight({})) as PreflightChecksResult;
    expect(byId(warn).modules?.status).toBe('warn');
    const info = (await tools({
      scan: { ...SCAN, modules: [module('info')] },
    }).tools.handleGetPreflight({})) as PreflightChecksResult;
    expect(byId(info).modules?.status).toBe('info');
  });

  it('a failed scan leaves its three checks unknown instead of failing the whole call', async () => {
    const result = (await tools({ scan: new Error('boom') }).tools.handleGetPreflight(
      {}
    )) as PreflightChecksResult;
    const c = byId(result);
    expect(c['world-settings']?.status).toBe('unknown');
    expect(c['world-settings']?.detail).toContain('boom');
    expect(c['write-switches']?.status).toBe('info');
    expect(result.scan).toBeNull();
  });

  it('reports "Allow Write Operations" off', async () => {
    const result = (await tools({
      features: [{ id: 'tarokka', name: 'Tarokka', hint: '', enabled: true, writesAllowed: false }],
    }).tools.handleGetPreflight({})) as PreflightChecksResult;
    expect(byId(result)['write-switches']?.detail).toContain('is off');
  });

  it('play session open and Obsidian unset', async () => {
    const result = (await tools({ open: true, vaultDirSet: false }).tools.handleGetPreflight(
      {}
    )) as PreflightChecksResult;
    expect(byId(result)['play-session']).toMatchObject({ status: 'ok' });
    expect(byId(result).obsidian).toMatchObject({ status: 'info' });
  });

  it('scan: returns the findings and only the names that match', async () => {
    const result = (await tools({ terms: ['Tavern'] }).tools.handleGetPreflight({
      action: 'scan',
    })) as PreflightScanResult;
    expect(result.namesChecked).toBe(2);
    expect(result.settingsChecked).toBe(42);
    expect(result.names.map(n => n.name)).toEqual(['Tavern Music']);
  });

  it('rejects an unknown action', async () => {
    await expect(tools().tools.handleGetPreflight({ action: 'fix' })).rejects.toThrow();
  });
});
