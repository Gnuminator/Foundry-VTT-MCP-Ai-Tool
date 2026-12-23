import { freeText, toolRef } from '@gnuminator/shared';
import { z } from 'zod';
import { FoundryClient } from '../foundry-client.js';
import { Logger } from '../logger.js';
import { ErrorHandler, throwIfRefused } from '../utils/error-handler.js';
import type {
  ActorCreationResponse,
  CreateActorBridgeReply,
} from './types/actor-creation-types.js';

export interface ActorCreationToolsOptions {
  foundryClient: FoundryClient;
  logger: Logger;
}

export class ActorCreationTools {
  private foundryClient: FoundryClient;
  private logger: Logger;
  private errorHandler: ErrorHandler;

  constructor({ foundryClient, logger }: ActorCreationToolsOptions) {
    this.foundryClient = foundryClient;
    this.logger = logger.child({ component: 'ActorCreationTools' });
    this.errorHandler = new ErrorHandler(this.logger);
  }

  /**
   * Tool definitions for actor creation operations
   */
  getToolDefinitions(): Array<{ name: string; description: string; inputSchema: unknown }> {
    return [
      {
        name: 'create-actor-from-compendium',
        description:
          'Direct write. Create one or more actors from a specific compendium entry with custom names. Use search-compendium first to find the exact creature you want, then use this tool with the packId and itemId from the search results.',
        inputSchema: {
          type: 'object',
          properties: {
            packId: {
              type: 'string',
              description:
                'ID of the compendium pack containing the creature (e.g., "dnd5e.monsters")',
              ...toolRef('compendium-pack', 'id', { filter: { documentName: 'Actor' } }),
            },
            itemId: {
              type: 'string',
              description:
                'ID of the specific creature entry within the pack (get this from search-compendium results)',
              ...toolRef('compendium-entry', 'id', {
                parent: 'packId',
                filter: { documentName: 'Actor', types: ['character', 'npc'] },
              }),
            },
            names: {
              type: 'array',
              items: { type: 'string' },
              description:
                'Custom names for the created actors (e.g., ["Flameheart", "Sneak", "Peek"])',
              minItems: 1,
              ...freeText('Names for the new actors, not existing documents'),
            },
            quantity: {
              type: 'number',
              description:
                'Number of actors to create (default: based on names array length); limited to 1 to 50 actors per request',
              minimum: 1,
              maximum: 50,
            },
            addToScene: {
              type: 'boolean',
              description: 'Whether to add created actors to the current scene as tokens',
              default: false,
            },
            placement: {
              type: 'object',
              description: 'Token placement options (only used when addToScene is true)',
              properties: {
                type: {
                  type: 'string',
                  enum: ['random', 'grid', 'center', 'coordinates'],
                  description: 'Placement strategy',
                  default: 'grid',
                },
                coordinates: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      x: { type: 'number', description: 'X coordinate in pixels' },
                      y: { type: 'number', description: 'Y coordinate in pixels' },
                    },
                    required: ['x', 'y'],
                  },
                  description:
                    'Specific coordinates for each token (required when type is "coordinates")',
                },
              },
              required: ['type'],
            },
          },
          required: ['packId', 'itemId', 'names'],
        },
      },
    ];
  }

  /**
   * Handle actor creation from specific compendium entry
   */
  async handleCreateActorFromCompendium(args: unknown): Promise<ActorCreationResponse> {
    const schema = z.object({
      packId: z.string().min(1, 'Pack ID cannot be empty'),
      itemId: z.string().min(1, 'Item ID cannot be empty'),
      names: z.array(z.string().min(1)).min(1, 'At least one name is required'),
      quantity: z.number().min(1).max(50).optional(),
      addToScene: z.boolean().default(false),
      placement: z
        .object({
          type: z.enum(['random', 'grid', 'center', 'coordinates']).default('grid'),
          coordinates: z
            .array(
              z.object({
                x: z.number(),
                y: z.number(),
              })
            )
            .optional(),
        })
        .optional(),
    });

    const { packId, itemId, names, quantity, addToScene, placement } = schema.parse(args);
    const finalQuantity = quantity || names.length;

    this.logger.info('Creating actors from specific compendium entry', {
      packId,
      itemId,
      names,
      quantity: finalQuantity,
      addToScene,
    });

    try {
      // Ensure we have enough names for the quantity
      const customNames = [...names];
      while (customNames.length < finalQuantity) {
        const baseName = names[0] || 'Unnamed';
        customNames.push(`${baseName} ${customNames.length + 1}`);
      }

      // Create the actors via Foundry module using exact pack/item IDs
      const result = throwIfRefused(
        (await this.foundryClient.query('foundry-mcp-bridge.createActorFromCompendium', {
          packId,
          itemId,
          customNames: customNames.slice(0, finalQuantity),
          quantity: finalQuantity,
          addToScene,
          placement: placement
            ? {
                type: placement.type,
                coordinates: placement.coordinates,
              }
            : undefined,
        })) as CreateActorBridgeReply
      );

      this.logger.info('Actor creation completed', {
        totalCreated: result.totalCreated,
        totalRequested: result.totalRequested,
        tokensPlaced: result.tokensPlaced || 0,
        hasErrors: !!result.errors,
      });

      // Format response for Claude
      return this.formatSimpleActorCreationResponse(
        result,
        packId,
        itemId,
        customNames.slice(0, finalQuantity)
      );
    } catch (error) {
      this.errorHandler.handleToolError(error, 'create-actor-from-compendium', 'actor creation');
    }
  }

  /**
   * Format simplified actor creation response
   */
  private formatSimpleActorCreationResponse(
    result: CreateActorBridgeReply,
    packId: string,
    itemId: string,
    _customNames: string[]
  ): ActorCreationResponse {
    const summary = `✅ Created ${String(result.totalCreated)} of ${String(result.totalRequested)} requested actors`;

    const details = result.actors
      .map(actor => `• **${String(actor.name)}** (from ${packId})`)
      .join('\n');

    const sceneInfo =
      (result.tokensPlaced ?? 0) > 0
        ? `\n🎯 Added ${result.tokensPlaced} tokens to the current scene`
        : '';

    const errorInfo =
      result.errors && result.errors.length > 0 ? `\n⚠️ Issues: ${result.errors.join(', ')}` : '';

    return {
      summary,
      success: result.success,
      details: {
        actors: result.actors,
        sourceEntry: {
          packId,
          itemId,
        },
        tokensPlaced: result.tokensPlaced || 0,
        errors: result.errors,
      },
      message: `${summary}\n\n${details}${sceneInfo}${errorInfo}`,
    };
  }
}
