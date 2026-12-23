import {
  errorMessage,
  PLAYER_VIEW_QUERIES,
  toolRef,
  UNKNOWN_SCENE,
  unwrapBridgeReply,
} from '@gnuminator/shared';
import { z } from 'zod';
import { FoundryClient } from '../foundry-client.js';
import { Logger } from '../logger.js';
import type {
  ActiveSceneData,
  SceneNoteData,
  SceneTokenData,
  SceneUserLike,
  TokenSummary,
  WorldInfoData,
} from './types/scene-types.js';

export interface SceneToolsOptions {
  foundryClient: FoundryClient;
  logger: Logger;
}

type WorldUserLike = SceneUserLike;

/** Non-GM users (not the TV's Table user) of a world-info answer as `{ id, name, active }`. */
function playerUsersOf(worldData: unknown): { id: string; name: string; active: boolean }[] {
  const users = (worldData as { users?: unknown } | null)?.users;
  if (!Array.isArray(users)) return [];
  return (users as WorldUserLike[])
    .filter(
      u =>
        u &&
        u.isGM !== true &&
        u.tableViewer !== true &&
        typeof u.id === 'string' &&
        typeof u.name === 'string'
    )
    .map(u => ({ id: u.id as string, name: u.name as string, active: u.active === true }));
}

export class SceneTools {
  private foundryClient: FoundryClient;
  private logger: Logger;

  constructor({ foundryClient, logger }: SceneToolsOptions) {
    this.foundryClient = foundryClient;
    this.logger = logger.child({ component: 'SceneTools' });
  }

  /**
   * Tool definitions for scene operations
   */
  getToolDefinitions(): { name: string; description: string; inputSchema: unknown }[] {
    return [
      {
        name: 'get-current-scene',
        description:
          'Get information about the currently active scene, including tokens and layout',
        inputSchema: {
          type: 'object',
          properties: {
            includeTokens: {
              type: 'boolean',
              description: 'Whether to include detailed token information (default: true)',
              default: true,
            },
            includeHidden: {
              type: 'boolean',
              description: 'Whether to include hidden tokens and elements (default: false)',
              default: false,
            },
          },
        },
      },
      {
        name: 'get-world-info',
        description: 'Get basic information about the Foundry world and system',
        inputSchema: {
          type: 'object',
          properties: {},
        },
      },
      {
        name: 'list-scenes',
        description: 'List all available Foundry VTT scenes with their details',
        inputSchema: {
          type: 'object',
          properties: {
            filter: {
              type: 'string',
              description: 'Optional filter to search scene names (case-insensitive)',
              default: '',
            },
            activeOnly: {
              type: 'boolean',
              description: 'Only return the currently active scene',
              default: false,
            },
          },
        },
      },
      {
        name: 'switch-scene',
        description: 'Direct write. Switch to a different Foundry VTT scene by name or ID',
        inputSchema: {
          type: 'object',
          properties: {
            scene: {
              type: 'string',
              description: 'Scene name or ID to switch to',
              ...toolRef('scene', 'id'),
            },
            optimize_view: {
              type: 'boolean',
              description: 'Automatically optimize the view for the scene',
              default: true,
            },
          },
          required: ['scene'],
        },
      },
    ];
  }

  async listScenes(input: unknown): Promise<unknown> {
    const safeInput = (input ?? {}) as Record<string, unknown>;
    let reply: unknown;
    try {
      const params = {
        filter: typeof safeInput.filter === 'string' ? safeInput.filter : undefined,
        include_active_only: Boolean(safeInput.activeOnly),
      };
      reply = await this.foundryClient.query('foundry-mcp-bridge.list-scenes', params);
    } catch (error: unknown) {
      this.logger.error('List scenes failed', { error, input: safeInput });
      throw new Error(`Failed to list scenes: ${errorMessage(error)}`, { cause: error });
    }
    return unwrapBridgeReply(reply, 'Failed to list scenes');
  }

  async switchScene(input: unknown): Promise<unknown> {
    const safeInput = (input ?? {}) as Record<string, unknown>;
    const scene = safeInput.scene;
    if (typeof scene !== 'string' || !scene.trim()) {
      throw new Error('scene is required: give a scene name or id');
    }
    let reply: unknown;
    try {
      const params = {
        scene_identifier: scene,
        optimize_view: safeInput.optimize_view !== false,
      };

      reply = await this.foundryClient.query('foundry-mcp-bridge.switch-scene', params);
    } catch (error: unknown) {
      this.logger.error('Switch scene failed', { error, input: safeInput });
      throw new Error(`Failed to switch scene: ${errorMessage(error)}`, { cause: error });
    }
    const switched = unwrapBridgeReply(reply as Record<string, unknown>, 'Failed to switch scene');
    const warning = await this.navigationNameWarning(switched);
    return warning ? { ...switched, warning } : switched;
  }

  /**
   * A scene without a Navigation Name shows its real name to players. Asks what players see now
   * (their scene name is the generic label then); a failed look never fails the switch.
   */
  private async navigationNameWarning(switched: unknown): Promise<string | null> {
    const sceneId = (switched as { sceneId?: unknown } | null)?.sceneId;
    if (typeof sceneId !== 'string') return null;
    try {
      const seen: unknown = await this.foundryClient.query(
        `foundry-mcp-bridge.${PLAYER_VIEW_QUERIES.visibility}`,
        {}
      );
      const visibility = unwrapBridgeReply(
        seen as { scene?: { id?: unknown; name?: unknown } | null },
        'Failed to read what players see'
      );
      if (visibility?.scene?.id !== sceneId || visibility.scene.name !== UNKNOWN_SCENE) return null;
    } catch (error: unknown) {
      this.logger.warn('Could not check the scene for a Navigation Name', {
        error: errorMessage(error),
      });
      return null;
    }
    return 'This scene has no Navigation Name, so players see its real name in the navigation and loading bars. Set one in the scene settings.';
  }

  async handleGetCurrentScene(args: unknown): Promise<Record<string, unknown>> {
    const schema = z.object({
      includeTokens: z.boolean().default(true),
      includeHidden: z.boolean().default(false),
    });

    const { includeTokens, includeHidden } = schema.parse(args);

    this.logger.info('Getting current scene information', { includeTokens, includeHidden });

    try {
      const sceneData = (await this.foundryClient.query(
        'foundry-mcp-bridge.getActiveScene'
      )) as ActiveSceneData;

      this.logger.debug('Successfully retrieved scene data', {
        sceneId: sceneData.id,
        sceneName: sceneData.name,
        tokenCount: sceneData.tokens?.length || 0,
      });

      return this.formatSceneResponse(sceneData, includeTokens, includeHidden);
    } catch (error) {
      this.logger.error('Failed to get current scene', error);
      throw new Error(
        `Failed to get current scene: ${error instanceof Error ? error.message : 'Unknown error'}`,
        { cause: error }
      );
    }
  }

  async handleGetWorldInfo(_args?: unknown): Promise<Record<string, unknown>> {
    this.logger.info('Getting world information');

    try {
      const worldData = (await this.foundryClient.query(
        'foundry-mcp-bridge.getWorldInfo'
      )) as WorldInfoData;

      this.logger.debug('Successfully retrieved world data', {
        worldId: worldData.id,
        system: worldData.system,
      });

      return this.formatWorldResponse(worldData);
    } catch (error) {
      this.logger.error('Failed to get world information', error);
      throw new Error(
        `Failed to get world information: ${error instanceof Error ? error.message : 'Unknown error'}`,
        { cause: error }
      );
    }
  }

  private formatSceneResponse(
    sceneData: ActiveSceneData,
    includeTokens: boolean,
    includeHidden: boolean
  ): Record<string, unknown> {
    const response: Record<string, unknown> = {
      id: sceneData.id,
      name: sceneData.name,
      active: sceneData.active,
      dimensions: {
        width: sceneData.width,
        height: sceneData.height,
        padding: sceneData.padding,
      },
      hasBackground: !!sceneData.background,
      navigation: sceneData.navigation,
      elements: {
        walls: sceneData.walls || 0,
        lights: sceneData.lights || 0,
        sounds: sceneData.sounds || 0,
        notes: sceneData.notes?.length || 0,
      },
    };

    if (includeTokens && sceneData.tokens) {
      response.tokens = this.formatTokens(sceneData.tokens, includeHidden);
      response.tokenSummary = this.createTokenSummary(sceneData.tokens, includeHidden);
    }

    if (sceneData.notes && sceneData.notes.length > 0) {
      response.notes = sceneData.notes.map((note: SceneNoteData) => ({
        id: note.id,
        text: this.truncateText(note.text, 100),
        position: { x: note.x, y: note.y },
      }));
    }

    return response;
  }

  private formatTokens(
    tokens: SceneTokenData[],
    includeHidden: boolean
  ): Record<string, unknown>[] {
    return tokens
      .filter(token => includeHidden || !token.hidden)
      .map(token => ({
        id: token.id,
        name: token.name,
        position: {
          x: token.x,
          y: token.y,
        },
        size: {
          width: token.width,
          height: token.height,
        },
        actorId: token.actorId,
        disposition: this.getDispositionName(token.disposition),
        hidden: token.hidden,
        hasImage: !!token.img,
      }));
  }

  private createTokenSummary(tokens: SceneTokenData[], includeHidden: boolean): TokenSummary {
    const visibleTokens = includeHidden ? tokens : tokens.filter(t => !t.hidden);

    const summary: TokenSummary = {
      total: visibleTokens.length,
      byDisposition: {
        friendly: 0,
        neutral: 0,
        hostile: 0,
        secret: 0,
        unknown: 0,
      },
      hasActors: 0,
      withoutActors: 0,
    };

    visibleTokens.forEach(token => {
      // Count by disposition
      const disposition = this.getDispositionName(token.disposition);
      if (disposition in summary.byDisposition) {
        summary.byDisposition[disposition as keyof typeof summary.byDisposition]++;
      } else {
        summary.byDisposition.unknown++;
      }

      // Count actor association
      if (token.actorId) {
        summary.hasActors++;
      } else {
        summary.withoutActors++;
      }
    });

    return summary;
  }

  private formatWorldResponse(worldData: WorldInfoData): Record<string, unknown> {
    return {
      id: worldData.id,
      title: worldData.title,
      system: {
        id: worldData.system,
        version: worldData.systemVersion,
      },
      foundry: {
        version: worldData.foundryVersion,
      },
      users: {
        total: worldData.users?.length || 0,
        active: worldData.users?.filter((u: WorldUserLike) => u.active).length || 0,
        gms: worldData.users?.filter((u: WorldUserLike) => u.isGM).length || 0,
        // The TV's Table user is a screen, not a player.
        players:
          worldData.users?.filter((u: WorldUserLike) => !u.isGM && !u.tableViewer).length || 0,
      },
      activeUsers:
        worldData.users
          ?.filter((u: WorldUserLike) => u.active)
          .map((u: WorldUserLike) => ({
            id: u.id,
            name: u.name,
            isGM: u.isGM,
          })) ?? [],
      // Every non-GM user, online or not (the player page's one-time name pick, I-084).
      playerUsers: playerUsersOf(worldData),
    };
  }

  private getDispositionName(disposition: number | undefined): string {
    switch (disposition) {
      case -2:
        return 'secret';
      case -1:
        return 'hostile';
      case 0:
        return 'neutral';
      case 1:
        return 'friendly';
      default:
        return 'unknown';
    }
  }

  private truncateText(text: string | undefined, maxLength: number): string | undefined {
    if (!text || text.length <= maxLength) {
      return text;
    }
    return `${text.substring(0, maxLength - 3)}...`;
  }
}
