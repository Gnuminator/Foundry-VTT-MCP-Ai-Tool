import {
  freeText,
  isBridgeRefusal,
  toolRef,
  type BridgeReply,
  type BridgeRequest,
} from '@gnuminator/shared';
import { z } from 'zod';
import { FoundryClient } from '../foundry-client.js';
import { Logger } from '../logger.js';
import type {
  CombatResolutionMethod,
  CombatResolutionToolDefinition,
  CombatResolutionToolResult,
} from './types/combat-resolution-types.js';

interface CombatResolutionToolsOptions {
  foundryClient: FoundryClient;
  logger: Logger;
}

/**
 * D&D 5e combat-resolution tools: apply damage/healing, roll NPC saves/checks,
 * use an NPC attack/activity, and run rests. These let the AI co-GM actually
 * resolve a combat round rather than only observe it. dnd5e only.
 */
export class CombatResolutionTools {
  private foundryClient: FoundryClient;
  private logger: Logger;

  constructor(options: CombatResolutionToolsOptions) {
    this.foundryClient = options.foundryClient;
    this.logger = options.logger.child({ component: 'CombatResolutionTools' });
  }

  getToolDefinitions(): CombatResolutionToolDefinition[] {
    return [
      {
        name: 'roll-saving-throws',
        description:
          'Direct write. Roll saving throws (or ability checks / skill checks) for one or more NPC actors using dnd5e system rules, optionally against a DC, reporting each total and pass/fail. Use for "all the goblins roll a DEX save vs DC 15". D&D 5e only.',
        inputSchema: {
          type: 'object',
          properties: {
            targets: {
              type: 'array',
              items: { type: 'string' },
              description:
                'Token names (preferred) or actor names/IDs to roll for. A name that fits several tokens is refused with the IDs to use.',
              ...toolRef(['token', 'actor'], 'id'),
            },
            rollType: { type: 'string', enum: ['save', 'check', 'skill'] },
            ability: {
              type: 'string',
              enum: ['str', 'dex', 'con', 'int', 'wis', 'cha'],
              description: 'Ability key for save/check.',
              ...toolRef('ability', 'id'),
            },
            skill: {
              type: 'string',
              enum: [
                'acr',
                'ani',
                'arc',
                'ath',
                'dec',
                'his',
                'ins',
                'itm',
                'inv',
                'med',
                'nat',
                'prc',
                'prf',
                'per',
                'rel',
                'slt',
                'ste',
                'sur',
              ],
              description:
                'dnd5e skill key for skill rolls (e.g. "ste" for Stealth, "prc" for Perception).',
              ...toolRef('skill', 'id'),
            },
            dc: { type: 'integer', description: 'Optional difficulty class to test against.' },
            isPublic: {
              type: 'boolean',
              description:
                'Public roll (true) or whispered to the GM only (false or omitted, the default).',
            },
          },
          required: ['targets', 'rollType'],
        },
      },
      {
        name: 'use-npc-activity',
        description:
          "Direct write. Trigger an NPC's attack (or other item activity) and report the attack roll total, hit/miss vs an AC, critical, and damage. A limited attack spends its use, recharge or spell slot (do not spend it again). Use for running the monster side of combat. D&D 5e only.",
        inputSchema: {
          type: 'object',
          properties: {
            actor: {
              type: 'string',
              description:
                'NPC actor name or ID. A token on the current scene with this name or ID (or the only token made from this actor) is used first, so an unlinked token spends its own uses. A name that fits several tokens is refused with the IDs to use.',
              ...toolRef('actor', 'id', { filter: { types: ['npc'] } }),
            },
            itemName: {
              type: 'string',
              description: 'Name of the weapon/feature/spell to use (e.g. "Scimitar").',
              ...toolRef('actor-item', 'id', { parent: 'actor' }),
            },
            activity: {
              type: 'string',
              description:
                'Activity to run (name, id or type); a non-attack one is used (spends its cost) and its damage rolled.',
              ...freeText('An activity name'),
            },
            targetAC: {
              type: 'integer',
              description: 'Optional target AC to compute hit/miss against.',
            },
            isPublic: {
              type: 'boolean',
              description:
                'Public roll (true or omitted, the default) or whispered to the GM only (false).',
            },
          },
          required: ['actor', 'itemName'],
        },
      },
      {
        name: 'manage-rest',
        description:
          'Direct write. Run a short or long rest for one or more characters, restoring HP, hit dice, spell slots, and limited-use features per 5e rules, without opening dialogs. D&D 5e only.',
        inputSchema: {
          type: 'object',
          properties: {
            targets: {
              type: 'array',
              items: { type: 'string' },
              description:
                'Character names or IDs to rest. A name that fits several tokens is refused with the IDs to use.',
              ...toolRef('actor', 'id', { filter: { types: ['character'] } }),
            },
            restType: { type: 'string', enum: ['short', 'long'] },
            newDay: {
              type: 'boolean',
              description:
                'Whether this rest starts a new day (resets daily uses). Defaults true for long rests.',
            },
          },
          required: ['targets', 'restType'],
        },
      },
    ];
  }

  private async query<M extends CombatResolutionMethod>(
    method: M,
    params: BridgeRequest<M>,
    failMsg: string
  ): Promise<BridgeReply<M>> {
    const response = await this.foundryClient.query(method, params);
    if (isBridgeRefusal(response)) {
      throw new Error(response.error || failMsg);
    }
    return response;
  }

  async handleRollSavingThrows(args: unknown): Promise<CombatResolutionToolResult> {
    const schema = z.object({
      targets: z.array(z.string()).min(1),
      rollType: z.enum(['save', 'check', 'skill']),
      ability: z.string().optional(),
      skill: z.string().optional(),
      dc: z.number().int().optional(),
      isPublic: z.boolean().optional(),
    });
    try {
      return await this.query(
        'foundry-mcp-bridge.rollSavingThrows',
        schema.parse(args),
        'Failed to roll saving throws'
      );
    } catch (error: unknown) {
      this.logger.error('Error rolling saving throws', error);
      if (error instanceof z.ZodError) {
        throw new Error(`Parameter error: ${error.issues.map(e => e.message).join(', ')}`, {
          cause: error,
        });
      }
      throw error;
    }
  }

  async handleUseNpcActivity(args: unknown): Promise<CombatResolutionToolResult> {
    const schema = z.object({
      actor: z.string(),
      itemName: z.string(),
      activity: z.string().optional(),
      targetAC: z.number().int().optional(),
      isPublic: z.boolean().optional(),
    });
    try {
      const params = schema.parse(args);
      const { actor, ...rest } = params;
      const result = await this.query(
        'foundry-mcp-bridge.useNpcActivity',
        { actorName: actor, ...rest },
        'Failed to use NPC activity'
      );
      // An older module ignores `activity` and answers without it: it ran the item's attack.
      if (params.activity && result && typeof result === 'object' && !('activity' in result)) {
        throw new Error(
          `The Foundry module is older than this server and ignored the activity "${params.activity}": it rolled the item's attack instead (already in the chat). Update the module and reload Foundry.`
        );
      }
      return result;
    } catch (error: unknown) {
      this.logger.error('Error using NPC activity', error);
      if (error instanceof z.ZodError) {
        throw new Error(`Parameter error: ${error.issues.map(e => e.message).join(', ')}`, {
          cause: error,
        });
      }
      throw error;
    }
  }

  async handleManageRest(args: unknown): Promise<CombatResolutionToolResult> {
    const schema = z.object({
      targets: z.array(z.string()).min(1),
      restType: z.enum(['short', 'long']),
      newDay: z.boolean().optional(),
    });
    try {
      return await this.query(
        'foundry-mcp-bridge.manageRest',
        schema.parse(args),
        'Failed to manage rest'
      );
    } catch (error: unknown) {
      this.logger.error('Error managing rest', error);
      if (error instanceof z.ZodError) {
        throw new Error(`Parameter error: ${error.issues.map(e => e.message).join(', ')}`, {
          cause: error,
        });
      }
      throw error;
    }
  }
}
