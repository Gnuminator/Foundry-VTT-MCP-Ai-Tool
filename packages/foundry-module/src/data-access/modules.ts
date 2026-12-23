import * as shared from './shared.js';
import { diagnostics, type DiagnosticEntry } from '../diagnostics.js';

// ---------------------------------------------------------------------------
// Internal types
// ---------------------------------------------------------------------------

/** Resolved state of a single required dependency. */
interface RequiredDep {
  id: string;
  installed: boolean;
  /** `null` when not installed; `true` when the dep id matches the active system. */
  active: boolean | null;
  version: string | null;
}

/** A single module's data as surfaced to tool consumers. */
interface ModuleSummary {
  id: string;
  title: string;
  version: string;
  active: boolean;
  /** The manifest url the module installs from; only with `includeManifest` (the version tracker asks), else null. */
  manifest: string | null;
  compatibility: { minimum: string | null; verified: string | null; maximum: string | null };
  requires: RequiredDep[];
  issues: string[];
}

/** The one `foundry.utils` member read here; optional because the test harness omits it. */
interface FoundryVersionUtils {
  isNewerVersion?: (a: unknown, b: unknown) => boolean;
}

/** Result of `getModules`. */
interface ModulesResult {
  success: true;
  foundryVersion: string;
  system: { id: string | null; version: string | null };
  moduleCount: number;
  activeCount: number;
  modulesWithIssues: number;
  modules: ModuleSummary[];
}

/** Result of `getModuleErrors`. */
interface ModuleErrorsResult {
  success: true;
  /** The user of this browser: the buffer holds only what this browser saw. */
  capturedBy: { userName: string; isGM: boolean };
  count: number;
  summary: ReturnType<typeof diagnostics.summary>;
  errors: DiagnosticEntry[];
}

/** Result of `getModuleManifest`. */
interface ModuleManifestResult {
  success: true;
  manifest: {
    id: string;
    title: string;
    version: string;
    active: boolean;
    compatibility: unknown;
    relationships: unknown;
    authors: unknown;
    description: unknown;
    url: unknown;
    flags: unknown;
  };
}

/** Manifest members the Foundry declaration does not list yet (`FoundryPackage`). */
interface ModuleManifestFields extends FoundryModule {
  readonly manifest?: unknown;
  readonly authors?: unknown;
  readonly description?: unknown;
  readonly url?: unknown;
}

/**
 * A module's manifest url for the tool output, or null. Only plain https urls without a user,
 * password, query string or #fragment: private or paid modules often carry a token there, and this output
 * reaches Claude and its transcripts.
 */
function publicManifestUrl(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 500) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:') return null;
    if (url.username || url.password || url.search) return null;
    url.hash = '';
    return url.href;
  } catch {
    return null;
  }
}

/** The `compatibility` block of a package as the declaration types it. */
type ModuleCompatibility = NonNullable<FoundryModule['compatibility']>;

// ---------------------------------------------------------------------------
// Module inspection / diagnostics domain
// ---------------------------------------------------------------------------

/**
 * `ModulesDataAccess`: module inventory, compatibility analysis, and runtime
 * diagnostics for the Foundry bridge.
 *
 * Four responsibilities, each a public method:
 *   - `getModules`       : full inventory with dep-resolution + compat issues
 *   - `getModuleErrors`  : filtered view of the diagnostics ring-buffer
 *   - `clearModuleErrors`: drain the diagnostics buffer
 *   - `getModuleManifest`: sanitized full manifest for a single module
 */
export class ModulesDataAccess {
  // =========================================================================
  // Public API
  // =========================================================================

  /**
   * Inventory of all installed modules.
   *
   * For each module we compute:
   *   - Dependency resolution: each `relationships.requires` entry is looked up
   *     in `game.modules` or, when the dep id equals `game.system.id`, treated
   *     as the active system (always installed + active). Missing deps push a
   *     "missing required dependency" issue; installed-but-inactive deps push a
   *     "required dependency inactive" issue.
   *   - Compatibility issues: if `foundry.utils.isNewerVersion` is available
   *     and the running core version exceeds the module's declared maximum, or
   *     falls below its declared minimum, a "may be incompatible" issue is
   *     pushed. When `isNewerVersion` is absent (e.g. the test harness default)
   *     the branches are silently skipped.
   *
   * Counts (`activeCount`, `modulesWithIssues`) always reflect the FULL set of
   * installed modules, even when `activeOnly` or `withIssuesOnly` narrow the
   * returned `modules` array. `moduleCount` reflects the filtered list length.
   */
  async getModules(data: {
    activeOnly?: boolean;
    withIssuesOnly?: boolean;
    includeManifest?: boolean;
  }): Promise<ModulesResult> {
    shared.validateFoundryState();

    const coreVer = game.version;
    const sys = game.system;

    // Wrap `foundry.utils.isNewerVersion` so any absence or exception is
    // absorbed: returns false rather than throwing.
    const isNewer = this.buildIsNewerVersion();

    // Build the full (unfiltered) inventory.
    const all: ModuleSummary[] = Array.from(game.modules.values()).map(m =>
      this.summarizeModule(m, sys, coreVer, isNewer, data.includeManifest === true)
    );

    // Apply optional filters to the returned list only.
    let modules: ModuleSummary[] = all;
    if (data.activeOnly) modules = modules.filter(m => m.active);
    if (data.withIssuesOnly) modules = modules.filter(m => m.issues.length > 0);

    return {
      success: true,
      foundryVersion: coreVer,
      system: { id: sys?.id ?? null, version: sys?.version ?? null },
      // moduleCount tracks the *filtered* list; the two aggregate counts always use `all`.
      moduleCount: modules.length,
      activeCount: all.filter(m => m.active).length,
      modulesWithIssues: all.filter(m => m.issues.length > 0).length,
      modules,
    };
  }

  /**
   * Captured runtime errors/warnings from the diagnostics ring-buffer, with
   * optional filtering.
   *
   * Only filter keys whose values are not `undefined` are forwarded to
   * `diagnostics.getErrors()`: the diagnostics API treats a missing key
   * differently from an explicit `undefined`, so we must omit rather than
   * assign undefined.
   */
  async getModuleErrors(data: {
    level?: 'error' | 'warn';
    moduleId?: string;
    sinceTimestamp?: string;
    limit?: number;
  }): Promise<ModuleErrorsResult> {
    shared.validateFoundryState();

    const filters = this.buildErrorFilters(data);
    const errors = diagnostics.getErrors(filters);

    return {
      success: true,
      capturedBy: { userName: game.user?.name ?? 'unknown', isGM: game.user?.isGM === true },
      count: errors.length,
      summary: diagnostics.summary(),
      errors,
    };
  }

  /** Drain the diagnostics buffer and report how many entries were cleared. */
  async clearModuleErrors(): Promise<{ success: true; cleared: number }> {
    shared.validateFoundryState();
    return { success: true, cleared: diagnostics.clear() };
  }

  /**
   * Full sanitized manifest for a single installed module.
   *
   * Throws `Module not found: <id>` when the module id is not in `game.modules`.
   * The compatibility, relationships, authors, and flags fields are passed
   * through `shared.sanitizeData` to strip internal/sensitive fields and ensure
   * the value is a plain JSON-safe object. `authors` and the `relationships` lists
   * are `Set`s on a real package (v11+, incl. v14), so they become arrays first.
   */
  async getModuleManifest(data: { moduleId: string }): Promise<ModuleManifestResult> {
    shared.validateFoundryState();

    const m = game.modules.get(data.moduleId) as ModuleManifestFields | undefined;
    if (!m) throw new Error(`Module not found: ${data.moduleId}`);

    return {
      success: true,
      manifest: {
        id: m.id,
        title: m.title,
        version: m.version,
        active: m.active,
        compatibility: shared.sanitizeData(m.compatibility),
        relationships: shared.sanitizeData(this.setsToArrays(m.relationships)),
        authors: shared.sanitizeData(this.setsToArrays(m.authors)),
        description: m.description,
        url: m.url,
        flags: shared.sanitizeData(m.flags),
      },
    };
  }

  // =========================================================================
  // Private helpers
  // =========================================================================

  /**
   * Turn a `Set` (or the `Set` members of a plain object, one level deep) into arrays. Foundry
   * stores `authors` and `relationships.{systems,requires,recommends,conflicts}` as `Set`s, which
   * `sanitizeData` (Object.keys + JSON) would flatten to `{}`, losing every entry.
   */
  private setsToArrays(value: unknown): unknown {
    if (value instanceof Set) return Array.from(value as Set<unknown>);
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      const out: Record<string, unknown> = {};
      for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
        out[key] = entry instanceof Set ? Array.from(entry as Set<unknown>) : entry;
      }
      return out;
    }
    return value;
  }

  /**
   * Build a safe `isNewerVersion` wrapper that absorbs missing globals and
   * thrown errors, returning `false` as a conservative default.
   *
   * The function returned mirrors `foundry.utils.isNewerVersion(a, b)`:
   * returns `true` when version string `a` is strictly newer than `b`.
   */
  private buildIsNewerVersion(): (a: unknown, b: unknown) => boolean {
    const fu = (globalThis as unknown as { foundry?: { utils?: FoundryVersionUtils } }).foundry
      ?.utils;
    return (a: unknown, b: unknown): boolean => {
      try {
        return !!(a && b && fu?.isNewerVersion?.(a, b));
      } catch {
        return false;
      }
    };
  }

  /**
   * Build a complete `ModuleSummary` for one module, dependency resolution
   * and compat-issue collection included.
   */
  private summarizeModule(
    m: FoundryModule,
    sys: FoundrySystem,
    coreVer: string,
    isNewer: (a: unknown, b: unknown) => boolean,
    includeManifest: boolean
  ): ModuleSummary {
    const issues: string[] = [];
    const requires = this.resolveRequires(m, sys, issues);

    this.collectCompatIssues(m.compatibility, coreVer, isNewer, issues);

    const comp: ModuleCompatibility = m.compatibility ?? {};
    const manifest = (m as ModuleManifestFields).manifest;
    return {
      id: m.id,
      title: m.title,
      version: m.version,
      active: m.active,
      manifest: includeManifest ? publicManifestUrl(manifest) : null,
      compatibility: {
        minimum: comp.minimum ?? null,
        verified: comp.verified ?? null,
        maximum: comp.maximum ?? null,
      },
      requires,
      issues,
    };
  }

  /**
   * Resolve the `relationships.requires` list for a module.
   *
   * Each entry is looked up by id in `game.modules`. When the dep id equals the
   * active system id, the system object is used instead (it is always treated as
   * installed and active). Unresolved deps are flagged as missing; resolved but
   * inactive deps are flagged as inactive. Both conditions push to `issues`.
   */
  private resolveRequires(m: FoundryModule, sys: FoundrySystem, issues: string[]): RequiredDep[] {
    const rel = m.relationships ?? {};
    const requiresRaw: unknown[] = Array.from((rel['requires'] ?? []) as Iterable<unknown>);

    return requiresRaw.map(r => {
      const idField = typeof r === 'object' && r !== null ? (r as { id?: unknown }).id : undefined;
      const depId = (idField ?? r) as string;

      // The system itself can appear as a dependency; resolve it specially.
      const isSystemDep = depId === sys?.id;
      const dep: FoundryPackage | null = game.modules.get(depId) ?? (isSystemDep ? sys : null);

      const installed = !!dep;
      // System deps are always considered active; otherwise read the dep's flag.
      const active: boolean | null = dep ? (isSystemDep ? true : (dep.active ?? null)) : null;

      if (!installed) {
        issues.push(`missing required dependency: ${depId}`);
      } else if (active === false) {
        issues.push(`required dependency inactive: ${depId}`);
      }

      return { id: depId, installed, active, version: dep?.version ?? null };
    });
  }

  /**
   * Push compatibility warnings onto `issues` when the running core version
   * falls outside the module's declared minimum/maximum range.
   *
   * Skipped entirely when `foundry.utils.isNewerVersion` is absent, the
   * `isNewer` wrapper returns `false` for any missing utility, so no issues
   * are generated in that environment.
   */
  private collectCompatIssues(
    compatibility: ModuleCompatibility | undefined,
    coreVer: string,
    isNewer: (a: unknown, b: unknown) => boolean,
    issues: string[]
  ): void {
    const comp: ModuleCompatibility = compatibility ?? {};

    // Core is NEWER than the declared maximum → likely incompatible. A bare
    // generation ("14") means every 14.x build, as Foundry itself reads it.
    const rawMax: unknown = comp.maximum;
    const max = typeof rawMax === 'string' || typeof rawMax === 'number' ? String(rawMax) : '';
    const exceedsMax = /^\d+$/.test(max)
      ? Number.parseInt(String(coreVer).split('.')[0] ?? '', 10) > Number(max)
      : max !== '' && isNewer(coreVer, max);
    if (exceedsMax) {
      issues.push(`may be incompatible: declares max core ${max}, running ${coreVer}`);
    }

    // Declared minimum is NEWER than the running core → requires a later core.
    if (comp.minimum && isNewer(comp.minimum, coreVer)) {
      issues.push(`may be incompatible: declares min core ${comp.minimum}, running ${coreVer}`);
    }
  }

  /**
   * Build the filters object passed to `diagnostics.getErrors()`.
   *
   * Keys whose values are `undefined` are intentionally omitted, the
   * diagnostics API distinguishes between "filter not set" and an explicit
   * `undefined`, so we must not include the key at all when no value was
   * provided.
   */
  private buildErrorFilters(data: {
    level?: 'error' | 'warn';
    moduleId?: string;
    sinceTimestamp?: string;
    limit?: number;
  }): {
    level?: 'error' | 'warn';
    moduleId?: string;
    sinceTimestamp?: string;
    limit?: number;
  } {
    const filters: {
      level?: 'error' | 'warn';
      moduleId?: string;
      sinceTimestamp?: string;
      limit?: number;
    } = {};

    if (data.level !== undefined) filters.level = data.level;
    if (data.moduleId !== undefined) filters.moduleId = data.moduleId;
    if (data.sinceTimestamp !== undefined) filters.sinceTimestamp = data.sinceTimestamp;
    if (data.limit !== undefined) filters.limit = data.limit;

    return filters;
  }
}
