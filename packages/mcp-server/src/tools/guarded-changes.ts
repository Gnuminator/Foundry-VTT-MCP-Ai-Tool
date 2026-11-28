import { toolRef } from '@gnuminator/shared';
import { z } from 'zod';

import type { FoundryClient } from '../foundry-client.js';
import type {
  AppliedChange,
  GuardedWriteService,
  PlanView,
  RecentChange,
} from '../guarded-write/service.js';
import type { Logger } from '../logger.js';

interface ToolDefinition {
  name: string;
  description: string;
  inputSchema: {
    type: 'object';
    properties: Record<string, unknown>;
    required?: string[];
  };
}

interface GuardedChangeToolsOptions {
  guardedWrites: Pick<
    GuardedWriteService,
    'getPlan' | 'listPlans' | 'applyPlan' | 'undo' | 'listRecentChanges'
  >;
  foundryClient: Pick<FoundryClient, 'query'>;
  logger: Logger;
}

/**
 * Guarded-write tools (plan step 0.2): the one generic way new features change
 * game state. Features add read-only `plan-*` tools that return a `planId`;
 * these tools show a plan, apply it after explicit confirmation, list what was
 * applied, and undo it. `open-in-foundry` opens a linked document on the GM's
 * own Foundry screen (secrets stay in the vault; links still work).
 */
export class GuardedChangeTools {
  private readonly guardedWrites: GuardedChangeToolsOptions['guardedWrites'];
  private readonly foundryClient: GuardedChangeToolsOptions['foundryClient'];
  private readonly logger: Logger;

  constructor(options: GuardedChangeToolsOptions) {
    this.guardedWrites = options.guardedWrites;
    this.foundryClient = options.foundryClient;
    this.logger = options.logger.child({ component: 'GuardedChangeTools' });
  }

  getToolDefinitions(): ToolDefinition[] {
    return [
      {
        name: 'get-planned-change',
        description:
          'Show a pending planned change (from a plan-* tool): what it will change as a readable diff, its risk ("write" or "destructive") and when it expires (15 minutes). Without planId, lists all pending plans. Read-only.',
        inputSchema: {
          type: 'object',
          properties: {
            planId: {
              type: 'string',
              description: 'The planId returned by a plan-* tool.',
              ...toolRef('plan', 'id'),
            },
          },
        },
      },
      {
        name: 'apply-planned-change',
        description:
          'Apply a pending planned change only after the GM has seen the plan and said yes to it: asking for a change is not a yes, so after a plan-* tool show its summary, ask whether to apply it, and stop; call this in a later turn, not right after the plan, unless the exception below applies. Needs confirm: true, plus confirmDestructive: true for a "destructive" plan (it deletes, reveals Tarokka cards or undoes a whole span). Only if the plan says autoApply: true, or the GM said "go ahead" or "apply it" in the message that asked for the change, apply a "write" plan in the same turn; a "destructive" plan waits for the GM to say yes to that plan. Writes nothing if the documents changed since the plan, or "Allow Write Operations" or the feature is switched off. A showNow popup shows shown: { ok } or { ok: false, error }, and undo does not recall it. A handout reveal also posts a chat notice (noticed: { ok }); undo keeps it.',
        inputSchema: {
          type: 'object',
          properties: {
            planId: {
              type: 'string',
              description: 'The planId to apply.',
              ...toolRef('plan', 'id'),
            },
            confirm: {
              type: 'boolean',
              description: 'Must be true: the GM confirmed this change.',
            },
            confirmDestructive: {
              type: 'boolean',
              description: 'Must be true for a destructive plan: the GM confirmed the deletion.',
            },
          },
          required: ['planId', 'confirm'],
        },
      },
      {
        name: 'list-recent-changes',
        description:
          'Applied plans only, newest first: summary, diff, when, still undoable. Use this to find one for undo-change; for direct writes and changes by players or the GM use list-changes. Read-only.',
        inputSchema: {
          type: 'object',
          properties: {
            limit: {
              type: 'integer',
              description: 'Maximum number of changes to return (default 20, max 500).',
              default: 20,
            },
          },
        },
      },
      {
        name: 'undo-change',
        description:
          'Use this to undo an applied plan (changeId from list-recent-changes), restoring the previous values; for a direct write or a change by a player or the GM use plan-undo-changes. Needs confirm: true. Refuses if the documents were edited since.',
        inputSchema: {
          type: 'object',
          properties: {
            changeId: {
              type: 'string',
              description: 'The changeId to undo.',
              ...toolRef('change', 'id', { filter: { undoable: true } }),
            },
            confirm: {
              type: 'boolean',
              description: 'Must be true: the GM confirmed the undo.',
            },
          },
          required: ['changeId', 'confirm'],
        },
      },
      {
        name: 'open-in-foundry',
        description:
          "Open a document (journal page, scene, actor, item) on a GM's Foundry screen, by uuid. Only the GM sees it; nothing is changed. Opening on another GM's client needs Foundry 14.352 or newer.",
        inputSchema: {
          type: 'object',
          properties: {
            uuid: {
              type: 'string',
              description: 'Document uuid, e.g. JournalEntry.abc.JournalEntryPage.def',
              ...toolRef('document', 'uuid'),
            },
            userId: {
              type: 'string',
              description: "The GM user whose screen to use (default: the bridge's own client).",
              ...toolRef('user', 'id', { filter: { role: 'gm' } }),
            },
            pan: {
              type: 'boolean',
              description:
                "With a token uuid (Scene.x.Token.y): pan the GM's Foundry view to that token and select it instead of opening its sheet. Only that GM's screen moves, not the players'.",
            },
          },
          required: ['uuid'],
        },
      },
    ];
  }

  handleGetPlannedChange(args: unknown): Promise<PlanView | { plans: PlanView[] }> {
    const { planId } = z.object({ planId: z.string().min(1).optional() }).parse(args ?? {});
    if (planId) return Promise.resolve(this.guardedWrites.getPlan(planId));
    return Promise.resolve({ plans: this.guardedWrites.listPlans() });
  }

  /** `requestedBy`: who asked, from a GM's window in Foundry; absent for the control channel (Claude or the dashboard). */
  async handleApplyPlannedChange(
    args: unknown,
    requestedBy?: string,
    viaConnector = false
  ): Promise<AppliedChange> {
    const params = z
      .object({
        planId: z.string().min(1),
        confirm: z.boolean().optional(),
        confirmDestructive: z.boolean().optional(),
      })
      .parse(args ?? {});
    try {
      return await this.guardedWrites.applyPlan(
        params.planId,
        {
          ...(params.confirm !== undefined ? { confirm: params.confirm } : {}),
          ...(params.confirmDestructive !== undefined
            ? { confirmDestructive: params.confirmDestructive }
            : {}),
          ...(viaConnector ? { viaConnector: true } : {}),
        },
        requestedBy
      );
    } catch (error) {
      this.logger.warn('Planned change not applied', {
        planId: params.planId,
        error: error instanceof Error ? error.message : String(error),
      });
      throw error;
    }
  }

  async handleListRecentChanges(args: unknown): Promise<{ changes: RecentChange[] }> {
    const { limit } = z
      .object({ limit: z.number().int().min(1).max(500).optional() })
      .parse(args ?? {});
    return {
      changes: await this.guardedWrites.listRecentChanges(limit ?? 20, { noteParts: true }),
    };
  }

  /** `requestedBy`: who asked, from a GM's window in Foundry; absent for the control channel (Claude or the dashboard). */
  async handleUndoChange(args: unknown, requestedBy?: string): Promise<AppliedChange> {
    const params = z
      .object({ changeId: z.string().min(1), confirm: z.boolean().optional() })
      .parse(args ?? {});
    try {
      return await this.guardedWrites.undo(
        params.changeId,
        params.confirm !== undefined ? { confirm: params.confirm } : {},
        requestedBy
      );
    } catch (error) {
      this.logger.warn('Change not undone', {
        changeId: params.changeId,
        error: error instanceof Error ? error.message : String(error),
      });
      throw error;
    }
  }

  async handleOpenInFoundry(args: unknown): Promise<unknown> {
    const params = z
      .object({
        uuid: z.string().min(1).max(500),
        userId: z.string().min(1).optional(),
        pan: z.boolean().optional(),
      })
      .parse(args ?? {});
    const response = (await this.foundryClient.query(
      'foundry-mcp-bridge.openDocumentForGm',
      params
    )) as { success?: boolean; error?: string } | undefined;
    if (response?.success === false) {
      throw new Error(response.error ? response.error : 'Failed to open the document in Foundry');
    }
    return response;
  }
}
