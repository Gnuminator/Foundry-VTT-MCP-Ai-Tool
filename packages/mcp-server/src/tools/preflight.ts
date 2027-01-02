import {
  PREFLIGHT_QUERY,
  TESTED_DND5E_VERSION,
  TESTED_FOUNDRY_BUILD,
  TOOL_VERSION,
  type GuardedFeatureState,
  type PreflightCharacterBuilding,
  type PreflightCheck,
  type PreflightChecksResult,
  type PreflightScan,
  type PreflightScanResult,
  type PreflightUnnamedScene,
} from '@gnuminator/shared';
import { z } from 'zod';

import { SESSION_GAP_MS } from '../event-pump.js';
import type { FoundryClient } from '../foundry-client.js';
import type { Logger } from '../logger.js';
import { clockWithDay, type PumpHealthSnapshot } from '../pump-health.js';
import type { ExportHealth } from '../obsidian/auto-render.js';
import type { MirrorStatus } from '../obsidian/mirror-common.js';
import type { SecretTermsService } from '../secret-terms.js';
import type { WorldIdResolver } from '../vault/world-id.js';
import { isOlderVersion, isOtherBuild, type WrapperStatus } from '../wrapper-version.js';
import type { PlaySessionTools, UnsyncedPaperNight } from './play-session.js';

/** A mirror that has not finished a cycle for this long, while Foundry is connected, is stale. */
const MIRROR_STALE_MS = 10 * 60_000;

interface ToolDefinition {
  name: string;
  description: string;
  inputSchema: {
    type: 'object';
    properties: Record<string, unknown>;
    required?: string[];
  };
}

export interface PreflightToolsOptions {
  foundryClient: Pick<FoundryClient, 'query' | 'isConnected' | 'getConnectionInfo'>;
  secretTerms: Pick<SecretTermsService, 'findSecretTermsInMany'>;
  worldIds: Pick<WorldIdResolver, 'current'>;
  playSession: Pick<PlaySessionTools, 'handleGetPlaySession' | 'unsyncedPaperNights'>;
  /** FOUNDRY_AI_OBSIDIAN_DIR is set (Obsidian notes render). */
  obsidianVaultDirSet: boolean;
  logger: Logger;
  /** Health of the vault pumps (session events, play log); absent when none runs. */
  pumpHealth?: () => PumpHealthSnapshot[];
  /** The Foundry mirror's live status (age of its last cycle, last error); null when no pump runs. */
  mirrorStatus?: () => Pick<MirrorStatus, 'enabled' | 'lastCycleAt' | 'lastError'> | null;
  /** How the last render of the session and change notes went; absent when none runs. */
  exportStatus?: (() => ExportHealth | null) | undefined;
  /** Tests only: the clock (default Date.now). */
  now?: () => number;
  /** The stdio wrappers connected to this backend and their versions. */
  wrapperStatus?: () => WrapperStatus;
  /** Tests only: the bridge's version (default: the shared TOOL_VERSION). */
  bridgeVersion?: string;
}

function unwrap<T>(response: unknown, what: string): T {
  const r = response as { success?: unknown; error?: unknown } | null | undefined;
  if (r && typeof r === 'object' && r.success === false) {
    throw new Error(`${what}: ${typeof r.error === 'string' ? r.error : 'refused by Foundry'}`);
  }
  return response as T;
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** Names listed in the warning before it only counts the rest. */
const UNNAMED_SCENES_LISTED = 5;

/**
 * What to tell the GM about scenes without a Navigation Name: players see the real name in the
 * navigation and loading bars. Null when every scene has one.
 */
function unnamedSceneNote(scenes: readonly PreflightUnnamedScene[]): string | null {
  if (scenes.length === 0) return null;
  const shown = scenes.filter(s => s.shown);
  const later = scenes.length - shown.length;
  const parts: string[] = [];
  if (shown.length > 0) {
    const listed = shown.slice(0, UNNAMED_SCENES_LISTED).map(s => `"${s.name}"`);
    const more = shown.length - listed.length;
    parts.push(
      `No Navigation Name, so players see the real name now: ${listed.join(', ')}${more > 0 ? ` and ${more} more` : ''}.`
    );
  }
  if (later > 0) {
    parts.push(
      `${plural(later, shown.length > 0 ? 'other scene' : 'scene')} without a Navigation Name ${later === 1 ? 'shows its' : 'show their'} real name to players once activated or added to their navigation.`
    );
  }
  parts.push('Set a Navigation Name in the scene settings.');
  return parts.join(' ');
}

/**
 * `get-preflight` (I-068 with I-067 and I-076): the checks before a session.
 * Read-only: it reads the Foundry link, the module's switches and the
 * pre-flight scan (secret-looking world settings, names players can see,
 * module conflicts), and runs the secret terms over those names.
 */
export class PreflightTools {
  private readonly options: PreflightToolsOptions;
  private readonly logger: Logger;
  private readonly bridgeVersion: string;

  constructor(options: PreflightToolsOptions) {
    this.options = options;
    this.logger = options.logger.child({ component: 'PreflightTools' });
    this.bridgeVersion = options.bridgeVersion ?? TOOL_VERSION;
  }

  getToolDefinitions(): ToolDefinition[] {
    return [
      {
        name: 'get-preflight',
        description:
          'GM ONLY. Pre-flight check before a session. action "checks" (default): one checklist with ok, warn, fail or info per item: Foundry link, module and bridge versions match, Claude Desktop connector versions, "Allow Write Operations" and the feature switches, secrets in world settings (every player can read those), names players can see that match a secret term (playlists, sounds, scenes, tokens, journals, actors), module conflicts, whether players can build and level characters in Actor Studio (only when it is active), Obsidian notes, play session (with a warning for a paper night that has no paper sync yet); ready is true when nothing failed. action "scan": the findings behind those items. Secret values are masked, never returned. Read-only.',
        inputSchema: {
          type: 'object',
          properties: {
            action: {
              type: 'string',
              enum: ['checks', 'scan', 'pumps'],
              description:
                '"checks" (default) the checklist, "scan" findings only, "pumps" log recording health only.',
            },
          },
        },
      },
    ];
  }

  async handleGetPreflight(
    args: unknown
  ): Promise<PreflightChecksResult | PreflightScanResult | { pumps: PumpHealthSnapshot[] }> {
    const { action } = z
      .object({ action: z.enum(['checks', 'scan', 'pumps']).default('checks') })
      .parse(args ?? {});
    if (action === 'pumps') return { pumps: this.options.pumpHealth?.() ?? [] };
    if (action === 'scan') return this.scan();
    return this.checks();
  }

  /** The module scan plus the secret-term match over the names players can see. */
  async scan(): Promise<PreflightScanResult> {
    const raw = unwrap<PreflightScan>(
      await this.options.foundryClient.query(`foundry-mcp-bridge.${PREFLIGHT_QUERY}`, {}),
      'Pre-flight scan refused'
    );
    const names = Array.isArray(raw?.names) ? raw.names : [];
    const worldId = await this.options.worldIds.current();
    const matches = await this.options.secretTerms.findSecretTermsInMany(
      worldId,
      names.map(n => n.name)
    );
    return {
      computedAt: typeof raw?.computedAt === 'number' ? raw.computedAt : Date.now(),
      settingsChecked: typeof raw?.settingsChecked === 'number' ? raw.settingsChecked : 0,
      settings: Array.isArray(raw?.settings) ? raw.settings : [],
      namesChecked: names.length,
      names: names.flatMap((name, i) => {
        const terms = [...new Set((matches[i] ?? []).map(m => m.term))];
        return terms.length > 0 ? [{ ...name, terms }] : [];
      }),
      ...(Array.isArray(raw?.scenesWithoutNavName)
        ? { scenesWithoutNavName: raw.scenesWithoutNavName }
        : {}),
      modules: Array.isArray(raw?.modules) ? raw.modules : [],
      characterBuilding: raw?.characterBuilding ?? null,
    };
  }

  async checks(): Promise<PreflightChecksResult> {
    const client = this.options.foundryClient;
    const connected = client.isConnected();
    const info = (client.getConnectionInfo() ?? {}) as {
      moduleVersion?: unknown;
      userName?: unknown;
    };
    const moduleVersion =
      typeof info.moduleVersion === 'string' && info.moduleVersion !== 'unknown'
        ? info.moduleVersion
        : null;
    const checks: PreflightCheck[] = [];

    checks.push(
      connected
        ? {
            id: 'foundry-link',
            label: 'Foundry connected',
            status: 'ok',
            detail:
              typeof info.userName === 'string' && info.userName
                ? `Connected through ${info.userName}.`
                : 'Connected.',
          }
        : {
            id: 'foundry-link',
            label: 'Foundry connected',
            status: 'fail',
            detail:
              'Foundry is not connected. Open the world in your browser and join as your GM user, then wait for "AI Tool connected".',
          }
    );
    checks.push(this.versionCheck(connected, moduleVersion));
    checks.push(await this.testedVersionsCheck(connected));
    checks.push(this.wrapperCheck());

    let scan: PreflightScanResult | null = null;
    if (connected) {
      const [features, scanned] = await Promise.allSettled([
        client.query('foundry-mcp-bridge.listGuardedFeatures'),
        this.scan(),
      ]);
      checks.push(this.switchesCheck(features));
      if (scanned.status === 'fulfilled') {
        scan = scanned.value;
        checks.push(...this.scanChecks(scan));
      } else {
        this.logger.warn('Pre-flight scan failed', { error: message(scanned.reason) });
        const detail = `The scan did not run: ${message(scanned.reason)}`;
        checks.push(
          {
            id: 'world-settings',
            label: 'No secrets in world settings',
            status: 'unknown',
            detail,
          },
          {
            id: 'visible-names',
            label: 'No spoilers in names players see',
            status: 'unknown',
            detail,
          },
          { id: 'modules', label: 'No module conflicts', status: 'unknown', detail }
        );
      }
    } else {
      const detail = 'Needs the Foundry link.';
      checks.push(
        { id: 'write-switches', label: 'Write switches', status: 'unknown', detail },
        { id: 'world-settings', label: 'No secrets in world settings', status: 'unknown', detail },
        {
          id: 'visible-names',
          label: 'No spoilers in names players see',
          status: 'unknown',
          detail,
        },
        { id: 'modules', label: 'No module conflicts', status: 'unknown', detail }
      );
    }

    checks.push(this.obsidianCheck(connected));
    checks.push(await this.playSessionCheck());
    checks.push(this.recordingCheck());

    return {
      ready: !checks.some(c => c.status === 'fail'),
      checks,
      scan,
      bridgeVersion: this.bridgeVersion,
      moduleVersion,
    };
  }

  /**
   * The Obsidian folder is set and, when the Foundry mirror runs, whether it is current: nobody
   * opens `_status.md`, so a mirror that stopped cycling or keeps failing would look current.
   */
  private obsidianCheck(connected: boolean): PreflightCheck {
    const label = 'Obsidian notes';
    if (!this.options.obsidianVaultDirSet) {
      return {
        id: 'obsidian',
        label,
        status: 'info',
        detail:
          'No Obsidian folder is set, so no notes are written. Fine if you do not use Obsidian.',
      };
    }
    const exported = this.options.exportStatus?.() ?? null;
    if (exported?.lastError) {
      const now = (this.options.now ?? Date.now)();
      const since = exported.lastSuccessAt
        ? `last complete write ${clockWithDay(Date.parse(exported.lastSuccessAt), now)}`
        : 'no complete write since the backend started';
      const count = exported.failedNotes > 0 ? `${exported.failedNotes} note(s), ` : '';
      return {
        id: 'obsidian',
        label,
        status: 'warn',
        detail: `The session and change notes are not being written (${count}${since}): ${exported.lastError}`,
      };
    }
    const mirror = this.options.mirrorStatus?.() ?? null;
    if (mirror && !mirror.enabled && mirror.lastError) {
      // Off because it failed (unreadable settings, a refused folder): not the same as switched off.
      return {
        id: 'obsidian',
        label,
        status: 'warn',
        detail: `The Foundry mirror is not running: ${mirror.lastError}. AI Tool/Foundry/_status.md in the vault may show more.`,
      };
    }
    if (!mirror?.enabled) {
      return {
        id: 'obsidian',
        label,
        status: 'ok',
        detail: 'The Obsidian folder is set; notes render after changes.',
      };
    }
    const now = (this.options.now ?? Date.now)();
    const last = mirror.lastCycleAt ? Date.parse(mirror.lastCycleAt) : NaN;
    const problems: string[] = [];
    if (mirror.lastError) problems.push(`the last mirror cycle failed: ${mirror.lastError}`);
    if (connected) {
      if (Number.isNaN(last)) {
        problems.push('the Foundry mirror has not finished a cycle since the backend started');
      } else if (now - last > MIRROR_STALE_MS) {
        problems.push(
          `the Foundry mirror last updated the notes at ${clockWithDay(last, now)}, so they may be out of date`
        );
      }
    }
    if (problems.length > 0) {
      const text = problems.join('; ');
      return {
        id: 'obsidian',
        label,
        status: 'warn',
        detail: `${text.charAt(0).toUpperCase()}${text.slice(1)}. AI Tool/Foundry/_status.md in the vault shows what it did last.`,
      };
    }
    return {
      id: 'obsidian',
      label,
      status: 'ok',
      detail: Number.isNaN(last)
        ? 'The Obsidian folder is set; notes render after changes.'
        : `The Foundry mirror last updated the notes at ${clockWithDay(last, now)}.`,
    };
  }

  /** Whether the pumps that write the session and play logs are recording, and what they lost. */
  private recordingCheck(): PreflightCheck {
    const label = 'Session and play log recording';
    const pumps = this.options.pumpHealth?.() ?? [];
    if (pumps.length === 0) {
      return {
        id: 'recording',
        label,
        status: 'info',
        detail: 'No session or play log recording is running, so nothing is being recorded.',
      };
    }
    const problems: string[] = [];
    let unknown = false;
    let recentGap = false;
    const at = (iso: string): string => clockWithDay(Date.parse(iso));
    for (const p of pumps) {
      if (p.notRecordingSince) {
        problems.push(
          `${p.pump}: not recording since ${at(p.notRecordingSince)} (no link to Foundry)`
        );
      } else if (p.lastSuccessAt === null) {
        unknown = true;
      }
      if (p.lastError) {
        problems.push(`${p.pump}: last error at ${at(p.lastError.at)}: ${p.lastError.message}`);
      }
      // Only a recent gap is worth a warning; an old one is in the session log and must not keep
      // the line amber for the weeks the backend runs.
      if (p.gapCount > 0 && p.lastGap && Date.now() - Date.parse(p.lastGap.at) < SESSION_GAP_MS) {
        const lost = p.lostCount > 0 ? `, ${plural(p.lostCount, 'record')} lost` : '';
        recentGap = true;
        problems.push(
          `${p.pump}: ${plural(p.gapCount, 'gap')} since the backend started (last ${p.lastGap.reason} at ${at(p.lastGap.at)})${lost}`
        );
      }
    }
    if (problems.length > 0) {
      return {
        id: 'recording',
        label,
        status: 'warn',
        detail: `${problems.join('; ')}.${recentGap ? ' A gap marker is in the session log.' : ''}`,
      };
    }
    if (unknown) {
      return {
        id: 'recording',
        label,
        status: 'unknown',
        detail: 'Nothing has been read from Foundry yet since the backend started.',
      };
    }
    const last = pumps
      .map(p => p.lastSuccessAt ?? '')
      .sort()
      .at(-1);
    return {
      id: 'recording',
      label,
      status: 'ok',
      detail: `Recording; last read ${last ? at(last) : 'never'}. No recent gaps.`,
    };
  }

  private versionCheck(connected: boolean, moduleVersion: string | null): PreflightCheck {
    const label = 'Module and bridge versions match';
    if (!connected || moduleVersion === null) {
      return {
        id: 'versions',
        label,
        status: 'unknown',
        detail: connected
          ? `The module did not report its version (bridge ${this.bridgeVersion}).`
          : `Needs the Foundry link (bridge ${this.bridgeVersion}).`,
      };
    }
    if (moduleVersion === this.bridgeVersion) {
      return { id: 'versions', label, status: 'ok', detail: `Both are ${moduleVersion}.` };
    }
    return {
      id: 'versions',
      label,
      status: 'fail',
      detail: `The Foundry module is ${moduleVersion} but the bridge is ${this.bridgeVersion}. Update the older one (Foundry's Add-on Modules tab, or the installer) so both match.`,
    };
  }

  /**
   * Foundry's build and the dnd5e version against the pair this release was tested on. One line;
   * a difference is a "to fix" so nobody plays on an untested pair by accident. A world that did not
   * report its versions is "unknown", never a failure.
   */
  private async testedVersionsCheck(connected: boolean): Promise<PreflightCheck> {
    const label = 'Tested Foundry and dnd5e versions';
    const tested = `Foundry ${TESTED_FOUNDRY_BUILD} with dnd5e ${TESTED_DND5E_VERSION}`;
    if (!connected) {
      return { id: 'tested-versions', label, status: 'unknown', detail: 'Needs the Foundry link.' };
    }
    try {
      const info = unwrap<{
        foundryVersion?: unknown;
        systemVersion?: unknown;
        system?: unknown;
      } | null>(
        await this.options.foundryClient.query('foundry-mcp-bridge.getWorldInfo'),
        'World info refused'
      );
      const foundry = typeof info?.foundryVersion === 'string' ? info.foundryVersion.trim() : '';
      const system = info?.system === 'dnd5e' && typeof info.systemVersion === 'string';
      const dnd5e = system ? (info?.systemVersion as string).trim() : '';
      if (!foundry || !dnd5e) {
        return {
          id: 'tested-versions',
          label,
          status: 'unknown',
          detail: `The world did not report Foundry and dnd5e versions. This release was tested on ${tested}.`,
        };
      }
      const differs: string[] = [];
      if (foundry !== TESTED_FOUNDRY_BUILD) differs.push(`Foundry ${foundry}`);
      if (dnd5e !== TESTED_DND5E_VERSION) differs.push(`dnd5e ${dnd5e}`);
      if (differs.length === 0) {
        return {
          id: 'tested-versions',
          label,
          status: 'ok',
          detail: `Foundry ${foundry} with dnd5e ${dnd5e}, the pair this release was tested on.`,
        };
      }
      return {
        id: 'tested-versions',
        label,
        status: 'fail',
        detail: `This world runs ${differs.join(' and ')}, but this release was tested on ${tested}. Switch to the tested pair, or update the tool, before playing.`,
      };
    } catch (error) {
      return { id: 'tested-versions', label, status: 'unknown', detail: message(error) };
    }
  }

  private wrapperCheck(): PreflightCheck {
    const label = 'Claude Desktop connectors are up to date';
    const status = this.options.wrapperStatus?.();
    if (!status || status.wrappers.length === 0) {
      return {
        id: 'wrapper',
        label,
        status: 'info',
        detail: 'No Claude Desktop connector is connected right now.',
      };
    }
    if (!status.behind) {
      return {
        id: 'wrapper',
        label,
        status: 'ok',
        detail: `No connector is older than the bridge (${status.current}).`,
      };
    }
    const old = status.wrappers.filter(
      w => w.version === null || isOlderVersion(w.version, status.current)
    ).length;
    if (old === 0) {
      // Same version, another build: its tool sets may not list the tools this bridge has.
      const other = status.wrappers.filter(w =>
        isOtherBuild(w, status.current, status.build)
      ).length;
      const who = other === 1 ? 'A connector runs' : `${other} connectors run`;
      return {
        id: 'wrapper',
        label,
        status: 'warn',
        detail: `${who} the bridge's version (${status.current}) from a different build, so its tool lists may not match the bridge's. Run the installer again, then restart Claude Desktop.`,
      };
    }
    const who = old === 1 ? 'A connector runs' : `${old} connectors run`;
    return {
      id: 'wrapper',
      label,
      status: 'warn',
      detail: `${who} an older version than the bridge (${status.current}), so Claude may be missing newer tools. Run the installer again, then restart Claude Desktop.`,
    };
  }

  private switchesCheck(result: PromiseSettledResult<unknown>): PreflightCheck {
    const label = 'Write switches';
    if (result.status === 'rejected') {
      return {
        id: 'write-switches',
        label,
        status: 'unknown',
        detail: `Could not read the switches: ${message(result.reason)}`,
      };
    }
    let features: GuardedFeatureState[];
    try {
      features = unwrap<GuardedFeatureState[]>(result.value, 'Feature list refused');
    } catch (error) {
      return { id: 'write-switches', label, status: 'unknown', detail: message(error) };
    }
    const list = Array.isArray(features) ? features : [];
    const writesOff = list.some(f => f.writesAllowed === false);
    const on = list.filter(f => f.enabled === true && f.readOnly !== true).map(f => f.name);
    const switchedOn =
      on.length > 0 ? `Feature switches on: ${on.join(', ')}.` : 'No feature switch is on.';
    return {
      id: 'write-switches',
      label,
      status: 'info',
      detail: writesOff
        ? `"Allow Write Operations" is off, so neither Claude nor the dashboard can change anything. ${switchedOn}`
        : `"Allow Write Operations" is on. ${switchedOn} Switch on only what you use tonight.`,
    };
  }

  private scanChecks(scan: PreflightScanResult): PreflightCheck[] {
    const failing = scan.settings.filter(s => s.severity === 'fail');
    const warning = scan.settings.filter(s => s.severity === 'warn');
    const settingsList = (list: typeof scan.settings): string =>
      list.map(s => s.setting).join(', ');
    const settings: PreflightCheck =
      failing.length > 0
        ? {
            id: 'world-settings',
            label: 'No secrets in world settings',
            status: 'fail',
            detail: `${plural(failing.length, 'world setting')} every player can read ${failing.length === 1 ? 'holds' : 'hold'} a secret: ${settingsList(failing)}. See the scan for what to do.`,
          }
        : warning.length > 0
          ? {
              id: 'world-settings',
              label: 'No secrets in world settings',
              status: 'warn',
              detail: `${plural(warning.length, 'world setting')} ${warning.length === 1 ? 'looks' : 'look'} like a secret: ${settingsList(warning)}.`,
            }
          : {
              id: 'world-settings',
              label: 'No secrets in world settings',
              status: 'ok',
              detail: `Checked ${plural(scan.settingsChecked, 'world setting')}.`,
            };

    const unnamed = unnamedSceneNote(scan.scenesWithoutNavName ?? []);
    const names: PreflightCheck =
      scan.names.length > 0
        ? {
            id: 'visible-names',
            label: 'No spoilers in names players see',
            status: 'fail',
            detail: `Players can see ${plural(scan.names.length, 'name')} with a secret term: ${scan.names
              .map(n => `${n.kind} "${n.name}"`)
              .join(
                ', '
              )}. Rename them, give the scene a navigation name, or hide them.${unnamed ? ` ${unnamed}` : ''}`,
          }
        : {
            id: 'visible-names',
            label: 'No spoilers in names players see',
            status: unnamed ? 'warn' : 'ok',
            detail: `Checked ${plural(scan.namesChecked, 'name')} players can see.${unnamed ? ` ${unnamed}` : ''}`,
          };

    const warnModules = scan.modules.filter(m => m.severity !== 'info');
    const modules: PreflightCheck =
      scan.modules.length === 0
        ? {
            id: 'modules',
            label: 'No module conflicts',
            status: 'ok',
            detail: 'No known conflicts.',
          }
        : {
            id: 'modules',
            label: 'No module conflicts',
            status: warnModules.length > 0 ? 'warn' : 'info',
            detail: scan.modules.map(m => `${m.title}: ${m.reason}`).join(' '),
          };
    const building = this.characterBuildingCheck(scan.characterBuilding);
    return building ? [settings, names, modules, building] : [settings, names, modules];
  }

  /** One line on whether players can build and level; no row when Actor Studio is off. */
  private characterBuildingCheck(
    building: PreflightCharacterBuilding | null | undefined
  ): PreflightCheck | null {
    if (!building) return null;
    const label = 'Players can build and level characters';
    const problems: string[] = [];
    if (!building.playerCanCreateActors) {
      problems.push(
        'The Player role cannot create actors, so Actor Studio builds nothing for players (Configure Permissions: Create New Actors)'
      );
    }
    if (!building.levelUpEnabled) {
      problems.push("Actor Studio's Level Up is off, so players cannot level up there");
    }
    if (problems.length > 0) {
      return { id: 'character-building', label, status: 'warn', detail: `${problems.join('. ')}.` };
    }
    return {
      id: 'character-building',
      label,
      status: 'ok',
      detail: building.milestoneLeveling
        ? 'Players can build characters and level up; milestone levelling is on, so levels do not need XP.'
        : 'Players can build characters and level up; milestone levelling is off, so a level needs the XP.',
    };
  }

  private async playSessionCheck(): Promise<PreflightCheck> {
    const label = 'Play session';
    let check: PreflightCheck;
    try {
      const session = await this.options.playSession.handleGetPlaySession({});
      check = session.open
        ? {
            id: 'play-session',
            label,
            status: 'ok',
            detail: session.startedAt ? `Started ${session.startedAt}.` : 'Started.',
          }
        : {
            id: 'play-session',
            label,
            status: 'info',
            detail:
              'Not started yet. Click Start session in the dashboard header when play begins.',
          };
    } catch (error) {
      return { id: 'play-session', label, status: 'unknown', detail: message(error) };
    }
    return this.withUnsyncedPaperNights(check);
  }

  /**
   * A paper night with no paper sync after it: the sheets in Foundry are from before the night.
   * Shown on the play-session line as a warning; it clears once a sync has run or the night is
   * marked done (`mark-play-session`, mode paper, synced true).
   */
  private async withUnsyncedPaperNights(check: PreflightCheck): Promise<PreflightCheck> {
    let nights: UnsyncedPaperNight[];
    try {
      nights = await this.options.playSession.unsyncedPaperNights();
    } catch (error) {
      this.logger.warn('Pre-flight could not look for unsynced paper nights', {
        error: message(error),
      });
      return check;
    }
    if (nights.length === 0) return check;
    const dates = nights.map(n => n.date).join(', ');
    const warning =
      nights.length === 1
        ? `The paper night on ${dates} has no paper sync yet, so the sheets in Foundry are from before it.`
        : `The paper nights on ${dates} have no paper sync yet, so the sheets in Foundry are from before them.`;
    return {
      ...check,
      status: 'warn',
      detail: `${check.detail} ${warning} Sync the sheets, or mark the night done with mark-play-session (mode paper, synced true).`,
    };
  }
}
