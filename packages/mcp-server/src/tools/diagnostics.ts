import { toolRef } from '@gnuminator/shared';
import { z } from 'zod';
import { FoundryClient } from '../foundry-client.js';
import { Logger } from '../logger.js';
import type {
  DiagnosticsBridgeReply,
  DiagnosticsManifestResult,
  DiagnosticsToolDefinition,
} from './types/diagnostics-types.js';

/** Whose browser the errors are from (an older module does not name its user). */
function coverageNote(reply: DiagnosticsBridgeReply): string {
  const name = (reply.capturedBy as { userName?: unknown } | undefined)?.userName;
  const who = typeof name === 'string' && name !== '' ? `, logged in as "${name}"` : '';
  return `Only errors from the browser that holds the bridge link${who}. Other browsers (other screens of the GM or the players) are not covered.`;
}

interface DiagnosticsToolsOptions {
  foundryClient: FoundryClient;
  logger: Logger;
}

/**
 * Diagnostics tools for troubleshooting Foundry modules: an inventory of
 * installed modules (versions, dependencies, compatibility) and the captured
 * runtime error/warning buffer (console errors, uncaught errors, unhandled
 * rejections) attributed to the offending module.
 */
export class DiagnosticsTools {
  private foundryClient: FoundryClient;
  private logger: Logger;

  constructor(options: DiagnosticsToolsOptions) {
    this.foundryClient = options.foundryClient;
    this.logger = options.logger.child({ component: 'DiagnosticsTools' });
  }

  getToolDefinitions(): DiagnosticsToolDefinition[] {
    return [
      {
        name: 'get-modules',
        description:
          'List installed Foundry modules with version, active state, declared compatibility (min/verified/max core), and required-dependency satisfaction, plus the core Foundry and game-system versions. Each module includes an `issues` list (missing/inactive dependencies, version-out-of-range). Use to spot version/dependency/compatibility conflicts.',
        inputSchema: {
          type: 'object',
          properties: {
            activeOnly: { type: 'boolean', description: 'Only return active modules.' },
            withIssuesOnly: {
              type: 'boolean',
              description: 'Only return modules that have detected issues.',
            },
            includeManifest: {
              type: 'boolean',
              description:
                "Include each module's manifest url (long; off by default to keep the answer small).",
            },
          },
        },
      },
      {
        name: 'get-module-errors',
        description:
          'Return runtime errors/warnings (console.error/warn, uncaught errors, unhandled promise rejections) captured by the one browser that holds the bridge link; the reply names its user. Other screens are not covered, so an empty list says nothing about them. Each entry has its stack and module, with counts by module. Use this when a module misbehaves; filter by module or time.',
        inputSchema: {
          type: 'object',
          properties: {
            level: { type: 'string', enum: ['error', 'warn'], description: 'Filter by severity.' },
            moduleId: {
              type: 'string',
              description: 'Filter to a module/system id (partial match), e.g. "lib-wrapper".',
              // Errors are also attributed to the system ('system:dnd5e').
              ...toolRef('module', 'id', { filter: { includeSystem: true } }),
            },
            sinceTimestamp: { type: 'string', description: 'ISO timestamp; only newer entries.' },
            limit: { type: 'integer', description: 'Max entries (default 100, max 500).' },
          },
        },
      },
      {
        name: 'clear-module-errors',
        description:
          'Direct write. Clear the captured diagnostics buffer (e.g. before reproducing an issue so only fresh errors remain).',
        inputSchema: { type: 'object', properties: {} },
      },
      {
        name: 'get-module-manifest',
        description:
          "Return a single module's full manifest (version, compatibility, relationships/dependencies, authors, url) for deeper inspection.",
        inputSchema: {
          type: 'object',
          properties: {
            moduleId: { type: 'string', description: 'The module id.', ...toolRef('module', 'id') },
          },
          required: ['moduleId'],
        },
      },
    ];
  }

  private async run(
    method: string,
    params: unknown,
    failMsg: string
  ): Promise<DiagnosticsBridgeReply | undefined> {
    const response = (await this.foundryClient.query(`foundry-mcp-bridge.${method}`, params)) as
      | DiagnosticsBridgeReply
      | undefined;
    if (response?.success === false) {
      throw new Error(response.error || failMsg);
    }
    return response;
  }

  async handleGetModules(args: unknown): Promise<DiagnosticsBridgeReply | undefined> {
    const schema = z.object({
      activeOnly: z.boolean().optional(),
      withIssuesOnly: z.boolean().optional(),
      includeManifest: z.boolean().optional(),
    });
    try {
      return await this.run('getModules', schema.parse(args ?? {}), 'Failed to get modules');
    } catch (error) {
      this.logger.error('Error getting modules', error);
      throw error;
    }
  }

  async handleGetModuleErrors(args: unknown): Promise<DiagnosticsBridgeReply | undefined> {
    const schema = z.object({
      level: z.enum(['error', 'warn']).optional(),
      moduleId: z.string().optional(),
      sinceTimestamp: z.string().optional(),
      limit: z.number().int().min(1).max(500).optional(),
    });
    try {
      const reply = await this.run(
        'getModuleErrors',
        schema.parse(args ?? {}),
        'Failed to get module errors'
      );
      return reply && { ...reply, coverage: coverageNote(reply) };
    } catch (error) {
      this.logger.error('Error getting module errors', error);
      throw error;
    }
  }

  async handleClearModuleErrors(_args?: unknown): Promise<DiagnosticsBridgeReply | undefined> {
    try {
      return await this.run('clearModuleErrors', {}, 'Failed to clear module errors');
    } catch (error) {
      this.logger.error('Error clearing module errors', error);
      throw error;
    }
  }

  async handleGetModuleManifest(args: unknown): Promise<DiagnosticsManifestResult> {
    const schema = z.object({ moduleId: z.string() });
    try {
      return await this.run(
        'getModuleManifest',
        schema.parse(args),
        'Failed to get module manifest'
      );
    } catch (error) {
      this.logger.error('Error getting module manifest', error);
      if (error instanceof z.ZodError) {
        throw new Error(`Parameter error: ${error.issues.map(e => e.message).join(', ')}`, {
          cause: error,
        });
      }
      throw error;
    }
  }
}
