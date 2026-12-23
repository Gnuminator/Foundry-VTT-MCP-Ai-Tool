import { z } from 'zod';
import { AT_THE_TABLE, toolRef } from '@gnuminator/shared';
import { FoundryClient } from '../foundry-client.js';
import { Logger } from '../logger.js';
import type { EffectsReply, EffectsToolDefinition } from './types/effects-types.js';

interface EffectsToolsOptions {
  foundryClient: FoundryClient;
  logger: Logger;
}

/**
 * 3D: Condition / status effect management (read + clear).
 */
export class EffectsTools {
  private foundryClient: FoundryClient;
  private logger: Logger;

  constructor(options: EffectsToolsOptions) {
    this.foundryClient = options.foundryClient;
    this.logger = options.logger.child({ component: 'EffectsTools' });
  }

  getToolDefinitions(): EffectsToolDefinition[] {
    return [
      {
        name: 'get-active-effects',
        description:
          'Active effects on an actor: name, icon, condition or buff/debuff, remaining duration where tracked, what it modifies and by how much, and whether it needs concentration.',
        inputSchema: {
          type: 'object',
          properties: {
            actor: {
              type: 'string',
              description:
                'Actor or token name or ID. A token on the current scene is read; a name that fits several is refused with their IDs.',
              ...toolRef('actor', 'id', { filter: AT_THE_TABLE }),
            },
          },
          required: ['actor'],
        },
      },
    ];
  }

  async handleGetActiveEffects(args: unknown): Promise<EffectsReply | undefined> {
    const schema = z.object({ actor: z.string() });
    try {
      const params = schema.parse(args ?? {});
      const response = (await this.foundryClient.query('foundry-mcp-bridge.getActiveEffects', {
        identifier: params.actor,
      })) as EffectsReply | undefined;
      if (response?.success === false) {
        throw new Error(response.error || 'Failed to get active effects');
      }
      return response;
    } catch (error) {
      this.logger.error('Error getting active effects', error);
      throw error;
    }
  }
}
