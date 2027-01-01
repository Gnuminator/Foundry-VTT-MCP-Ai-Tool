/**
 * Backend side of the "Changes" window inside Foundry (I-108): what answers a
 * `module-request` frame, and what tells the module a change was recorded.
 *
 * Kept out of `backend.ts` so both can be tested without starting the backend.
 */
import {
  errorMessage,
  MODULE_CAPABILITY_AI_CHANGES_SIGNAL,
  MODULE_REQUEST_TOOLS,
  type ModuleRequestData,
  unknownToolMessage,
} from '@gnuminator/shared';
import type { GuardedWriteService } from './guarded-write/service.js';
import { UNDO_FEATURE } from './guarded-write/undo-planner.js';
import { HANDOUTS_FEATURE } from './handouts/service.js';
import type { ModuleRequestHandler } from './foundry-connector.js';
import type { Logger } from './logger.js';
import { TAROKKA_FEATURE } from './tarokka/service.js';
import type { RepeatGuard } from './repeat-guard.js';
import type { ToolHandler } from './tool-router.js';
import type { GuardedChangeTools } from './tools/guarded-changes.js';

/** The module query that makes every GM client's "AI changes" window fetch the list again. */
export const AI_CHANGES_UPDATED_QUERY = 'foundry-mcp-bridge.aiChangesUpdated';

/** How long the announce may take; it is a fire-and-forget nudge. */
const ANNOUNCE_TIMEOUT_MS = 5_000;

/** The GM's name for the audit entry (the Foundry user that clicked, not the browser that holds the link). */
export function requesterLabel(requestedBy: ModuleRequestData['requestedBy']): string {
  return requestedBy.userName || requestedBy.userId;
}

/**
 * The planners a module request may run, with what each is allowed to do. A plan only
 * changes the game once it is applied, and a module request may apply only a plan one
 * of these planners made (see {@link createModuleRequestHandler}). A planner with no
 * `actions` has no action argument to narrow (the Tarokka reveal is one write).
 */
export const MODULE_PLANNERS: Readonly<
  Record<string, { feature: string; actions?: readonly string[] }>
> = {
  // Reveal the next queued handout, or take one off the queue. "reveal", "hide" and "queue"
  // stay with Claude and the dashboard.
  'plan-page-reveal': { feature: HANDOUTS_FEATURE, actions: ['reveal-next', 'unqueue'] },
  // Reveal one Tarokka position with the text the GM typed. Linking, dealing and importing
  // stay with Claude and the dashboard.
  'plan-tarokka-reveal': { feature: TAROKKA_FEATURE },
  // Plan undoing (or redoing) a change from the Changes window, in any scope. The planner takes
  // only id, scope and rewindTable, and the apply is confirmed in the window first.
  'plan-undo-changes': { feature: UNDO_FEATURE },
};

/** The arguments of `apply-planned-change` a module request passes on (nothing else). */
const APPLY_ARGS = ['planId', 'confirm', 'confirmDestructive'] as const;

/** How many plan ids made through module requests are remembered. */
const MAX_REMEMBERED_PLANS = 200;

export interface ModuleRequestDeps {
  toolRouter: Record<string, ToolHandler>;
  guardedChangeTools: Pick<GuardedChangeTools, 'handleUndoChange' | 'handleApplyPlannedChange'>;
  guardedWrites: Pick<GuardedWriteService, 'getPlan'>;
  /**
   * Whether the Tarokka position is already revealed in the current reading. A module request
   * may not plan it again (the window never offers it); Claude and the dashboard still can.
   */
  tarokkaPositionRevealed: (position: string) => Promise<boolean>;
  /**
   * The bridge's repeat guard (repeat-guard.ts): a double click on Undo or on a reveal's Apply in
   * a Foundry window answers with the first result. Shared with the control channel's call_tool.
   */
  repeatGuard?: RepeatGuard;
  /** The Notice spots (I-231) in the bridge's GM vault, for `notice-spots`. */
  notice?: { handle(args: unknown): Promise<unknown> };
}

/**
 * Dispatch for `module-request` frames: the same in-process tools the control
 * channel runs. The connector already checks the allowlist; it is checked again
 * here so a later caller of `setModuleRequestHandler` cannot reach a write tool.
 * Writes are narrow: a planner only for the actions in {@link MODULE_PLANNERS}, an
 * apply only for a plan such a planner made through a module request (and whose
 * feature still matches), an undo for any change. Apply and undo carry who asked
 * into the audit entry.
 */
export function createModuleRequestHandler(deps: ModuleRequestDeps): ModuleRequestHandler {
  const plannedHere = new Set<string>();
  const remember = (plan: unknown): void => {
    const planId = (plan as { planId?: unknown } | null)?.planId;
    if (typeof planId !== 'string' || planId === '') return;
    plannedHere.add(planId);
    if (plannedHere.size > MAX_REMEMBERED_PLANS) {
      const oldest = plannedHere.values().next().value;
      if (oldest !== undefined) plannedHere.delete(oldest);
    }
  };

  const dispatch: ModuleRequestHandler = async (tool, args, requestedBy) => {
    if (!(MODULE_REQUEST_TOOLS as readonly string[]).includes(tool)) {
      throw new Error(`Tool not allowed for module requests: ${tool}`);
    }
    if (tool === 'notice-spots') {
      if (!deps.notice) throw new Error(unknownToolMessage(tool));
      return deps.notice.handle(args);
    }
    if (tool === 'undo-change') {
      return deps.guardedChangeTools.handleUndoChange(args, requesterLabel(requestedBy));
    }
    if (tool === 'mark-play-session') {
      // The Session window starts or ends the play session: only the action and a short note.
      if (args.action !== 'start' && args.action !== 'end') {
        throw new Error('mark-play-session from the Foundry window needs action "start" or "end"');
      }
      const route = deps.toolRouter[tool];
      if (!route) throw new Error(unknownToolMessage(tool));
      // The marker line records who clicked: the GM's name when the window sent no note.
      const note =
        typeof args.note === 'string' && args.note.trim() !== ''
          ? args.note
          : `Marked in Foundry by ${requesterLabel(requestedBy)}`.slice(0, 200);
      const result: unknown = await route({ action: args.action, note });
      return result;
    }
    const planner = Object.hasOwn(MODULE_PLANNERS, tool) ? MODULE_PLANNERS[tool] : undefined;
    if (planner) {
      if (
        planner.actions &&
        !(typeof args.action === 'string' && planner.actions.includes(args.action))
      ) {
        throw new Error(
          `A request from the Foundry window can only run ${tool} with action ${planner.actions
            .map(a => `"${a}"`)
            .join(' or ')}`
        );
      }
      if (
        tool === 'plan-tarokka-reveal' &&
        typeof args.position === 'string' &&
        (await deps.tarokkaPositionRevealed(args.position))
      ) {
        throw new Error(
          'This Tarokka position is already revealed; change it from the dashboard or with Claude'
        );
      }
      const route = deps.toolRouter[tool];
      if (!route) throw new Error(unknownToolMessage(tool));
      const result: unknown = await route(args);
      remember(result);
      return result;
    }
    if (tool === 'apply-planned-change') {
      const planId = args.planId;
      if (typeof planId !== 'string' || planId === '') {
        throw new Error('apply-planned-change needs a planId');
      }
      const plan = deps.guardedWrites.getPlan(planId);
      const features = Object.values(MODULE_PLANNERS).map(p => p.feature);
      if (!plannedHere.has(planId) || !features.includes(plan.feature)) {
        throw new Error(
          'A request from the Foundry window can only apply a plan it made itself with a reveal planner'
        );
      }
      const safe: Record<string, unknown> = {};
      for (const key of APPLY_ARGS) if (key in args) safe[key] = args[key];
      return deps.guardedChangeTools.handleApplyPlannedChange(safe, requesterLabel(requestedBy));
    }
    const route = deps.toolRouter[tool];
    if (!route) throw new Error(unknownToolMessage(tool));
    return route(args);
  };
  const guard = deps.repeatGuard;
  if (!guard) return dispatch;
  return (tool, args, requestedBy) =>
    guard.run(tool, args, requesterLabel(requestedBy), () => dispatch(tool, args, requestedBy));
}

/**
 * A listener that tells the module (and so every GM client with an "AI changes",
 * Handouts or Tarokka window open) to fetch again. It serves as the recorded-change
 * listener and the Handouts queue-changed listener alike. It never waits for the
 * module and never fails the change: Foundry may be disconnected, and a module that does
 * not list {@link MODULE_CAPABILITY_AI_CHANGES_SIGNAL} (older than I-108) is not asked, so it
 * does not log one failed query per change.
 */
export function createAiChangesAnnouncer(
  foundry: {
    query(method: string, data?: unknown, options?: { timeoutMs?: number }): Promise<unknown>;
    activeModuleHasCapability(capability: string): boolean;
  },
  logger: Pick<Logger, 'debug'>
): (...args: unknown[]) => void {
  return () => {
    if (!foundry.activeModuleHasCapability(MODULE_CAPABILITY_AI_CHANGES_SIGNAL)) return;
    foundry.query(AI_CHANGES_UPDATED_QUERY, {}, { timeoutMs: ANNOUNCE_TIMEOUT_MS }).catch(error => {
      logger.debug('Could not announce the recorded change to the module', {
        error: errorMessage(error),
      });
    });
  };
}
