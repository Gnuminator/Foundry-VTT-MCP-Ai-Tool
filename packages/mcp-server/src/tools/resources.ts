import { z } from 'zod';
import { AT_THE_TABLE, toolRef } from '@gnuminator/shared';
import { FoundryClient } from '../foundry-client.js';
import { Logger } from '../logger.js';
import type { ResourcesReply, ResourcesToolDefinition } from './types/resources-types.js';

interface ResourceToolsOptions {
  foundryClient: FoundryClient;
  logger: Logger;
}

/**
 * 3C: Limited-use resource tracking, spell slots, class resources (Sorcery
 * Points, Ki, Rages, etc.), item charges, concentration, hit dice, death saves.
 */
export class ResourceTools {
  private foundryClient: FoundryClient;
  private logger: Logger;

  constructor(options: ResourceToolsOptions) {
    this.foundryClient = options.foundryClient;
    this.logger = options.logger.child({ component: 'ResourceTools' });
  }

  getToolDefinitions(): ResourcesToolDefinition[] {
    return [
      {
        name: 'get-character-resources',
        description:
          "A character's limited-use resources: spell slots per level, class resources (Sorcery Points, Ki, Rages, Bardic Inspiration, Channel Divinity, Superiority Dice), item charges, concentration and its spell, hit dice, and death saves at 0 HP.",
        inputSchema: {
          type: 'object',
          properties: {
            actor: {
              type: 'string',
              description:
                'Character or token name or ID. A token on the current scene is read; a name that fits several is refused with their IDs.',
              ...toolRef('actor', 'id', { filter: AT_THE_TABLE }),
            },
          },
          required: ['actor'],
        },
      },
    ];
  }

  async handleGetCharacterResources(args: unknown): Promise<ResourcesReply | undefined> {
    const schema = z.object({ actor: z.string() });
    try {
      const params = schema.parse(args ?? {});
      const response = (await this.foundryClient.query('foundry-mcp-bridge.getCharacterResources', {
        identifier: params.actor,
      })) as ResourcesReply | undefined;
      if (response?.success === false) {
        throw new Error(response.error || 'Failed to get character resources');
      }
      return response;
    } catch (error) {
      this.logger.error('Error getting character resources', error);
      throw error;
    }
  }
}
