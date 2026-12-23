import { toolRef } from '@gnuminator/shared';
import { z } from 'zod';
import { FoundryClient } from '../foundry-client.js';
import { Logger } from '../logger.js';
import type {
  CombatBridgeReply,
  CombatToolDefinition,
  CombatToolResult,
} from './types/combat-types.js';

/** Said with every set-initiative answer: Foundry re-sorts the order but keeps the turn where it was. */
export const SET_INITIATIVE_NOTE =
  'The initiative changed, but the turn did not move: whoever was up is still up.';

interface CombatToolsOptions {
  foundryClient: FoundryClient;
  logger: Logger;
}

/**
 * 3E: Initiative and turn tracker (read + manage).
 */
export class CombatTools {
  private foundryClient: FoundryClient;
  private logger: Logger;

  constructor(options: CombatToolsOptions) {
    this.foundryClient = options.foundryClient;
    this.logger = options.logger.child({ component: 'CombatTools' });
  }

  getToolDefinitions(): CombatToolDefinition[] {
    return [
      {
        name: 'get-combat-state',
        description:
          'Get the full current combat state: whether combat is active, the round number, whose turn it is (with their initiative, HP, and conditions), and the complete initiative order. For each combatant: name, initiative, current/max HP, conditions, whether they are a player character or NPC/enemy, and whether they have acted this round. Combatants at 0 HP include their death save status.',
        inputSchema: { type: 'object', properties: {} },
      },
      {
        name: 'advance-combat-turn',
        description:
          "Direct write. Advance combat to the next combatant's turn. Optionally jump directly to a specific combatant with skipTo (their name, combatant ID, token ID or actor ID). A name several combatants share is refused with their IDs.",
        inputSchema: {
          type: 'object',
          properties: {
            skipTo: {
              type: 'string',
              description: 'Optional combatant name or ID to jump to.',
              ...toolRef('combatant', 'name'),
            },
          },
        },
      },
      {
        name: 'set-initiative',
        description:
          "Direct write. Set or override a combatant's initiative value in the active combat. The order changes but the turn does not move: whoever is up stays up until the next turn. In a fight started by plan-combat-change where nobody has advanced yet, the top of the order is up.",
        inputSchema: {
          type: 'object',
          properties: {
            combatantName: {
              type: 'string',
              description:
                'Combatant or actor name, or a combatant or token ID. A name several combatants share is refused with their IDs.',
              ...toolRef('combatant', 'name'),
            },
            initiative: { type: 'number', description: 'New initiative value.' },
          },
          required: ['combatantName', 'initiative'],
        },
      },
      {
        name: 'roll-initiative-for-npcs',
        description:
          'Direct write. Roll initiative for combatants in the active combat and populate the tracker. scope "npcs" (default) rolls for non-player combatants, "all" rolls for everyone, "missing" only rolls for combatants without an initiative value. Pass combatantIds to roll separate initiative for exactly those combatants (overrides scope). Use this for "roll initiative for the monsters" (the enemies, the goblins; Danish "monstrene"): those words mean the NPC combatants, not a name.',
        inputSchema: {
          type: 'object',
          properties: {
            scope: {
              type: 'string',
              enum: ['npcs', 'all', 'missing'],
              description: 'Which combatants to roll for (default "npcs").',
            },
            combatantIds: {
              type: 'array',
              items: { type: 'string' },
              description:
                'Optional: roll separate initiative for exactly these combatant ids (overrides scope).',
              ...toolRef('combatant', 'id'),
            },
          },
        },
      },
    ];
  }

  async handleGetCombatState(_args?: unknown): Promise<CombatToolResult> {
    try {
      const response = (await this.foundryClient.query('foundry-mcp-bridge.getCombatState')) as
        | CombatBridgeReply
        | undefined;
      if (response?.success === false) {
        throw new Error(response.error || 'Failed to get combat state');
      }
      return response;
    } catch (error: unknown) {
      this.logger.error('Error getting combat state', error);
      throw error;
    }
  }

  async handleAdvanceCombatTurn(args: unknown): Promise<CombatToolResult> {
    const schema = z.object({ skipTo: z.string().optional() });
    try {
      const params = schema.parse(args ?? {});
      const response = (await this.foundryClient.query(
        'foundry-mcp-bridge.advanceCombatTurn',
        params
      )) as CombatBridgeReply | undefined;
      if (response?.success === false) {
        throw new Error(response.error || 'Failed to advance combat turn');
      }
      return response;
    } catch (error: unknown) {
      this.logger.error('Error advancing combat turn', error);
      throw error;
    }
  }

  async handleSetInitiative(args: unknown): Promise<CombatToolResult> {
    const schema = z.object({
      combatantName: z.string(),
      initiative: z.number(),
    });
    try {
      const params = schema.parse(args ?? {});
      const response = (await this.foundryClient.query(
        'foundry-mcp-bridge.setInitiative',
        params
      )) as CombatBridgeReply | undefined;
      if (response?.success === false) {
        throw new Error(response.error || 'Failed to set initiative');
      }
      if (!response) return response;
      const up = (response as { firstTurn?: string }).firstTurn;
      return {
        ...response,
        note: up
          ? `Nobody has had a turn yet: ${up} is up, top of the order.`
          : SET_INITIATIVE_NOTE,
      };
    } catch (error: unknown) {
      this.logger.error('Error setting initiative', error);
      if (error instanceof z.ZodError) {
        throw new Error(`Parameter error: ${error.issues.map(e => e.message).join(', ')}`, {
          cause: error,
        });
      }
      throw error;
    }
  }

  async handleRollInitiativeForNpcs(args: unknown): Promise<CombatToolResult> {
    const schema = z.object({
      scope: z.enum(['npcs', 'all', 'missing']).optional(),
      combatantIds: z.array(z.string()).optional(),
    });
    try {
      const params = schema.parse(args ?? {});
      const response = (await this.foundryClient.query(
        'foundry-mcp-bridge.rollInitiativeForNpcs',
        params
      )) as CombatBridgeReply | undefined;
      if (response?.success === false) {
        throw new Error(response.error || 'Failed to roll initiative');
      }
      return response;
    } catch (error: unknown) {
      this.logger.error('Error rolling initiative for NPCs', error);
      throw error;
    }
  }
}
