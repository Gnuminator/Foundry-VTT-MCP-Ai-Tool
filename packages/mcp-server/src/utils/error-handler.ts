import { isBridgeRefusal } from '@gnuminator/shared';

import { Logger } from '../logger.js';

/**
 * Throw on a refusal the module sends as a reply (`{ success: false, error: '...' }`, such as the
 * GM gate's "Access denied"), so the reason reaches Claude instead of a crash on the missing data.
 * A reply that reports partial failure lists `errors` and has no `error` text: it passes through.
 */
export function throwIfRefused<T>(reply: T): T {
  if (isBridgeRefusal(reply) && typeof (reply as { error?: unknown }).error === 'string') {
    throw new Error(`Foundry refused: ${(reply as { error: string }).error}`);
  }
  return reply;
}

/**
 * The one catch block the create, quest and journal tools share. It passes the real reason on
 * (not connected, writes are off, feature already exists, actor not found) so Claude can act on
 * it. It does not sort errors into canned categories: that hid every reason behind a generic text.
 */
export class ErrorHandler {
  private logger: Logger;

  constructor(logger: Logger) {
    this.logger = logger.child({ component: 'ErrorHandler' });
  }

  /** Log the failure and rethrow it with its own text; the original stays as `cause`. */
  handleToolError(error: unknown, toolName: string, context: string = ''): never {
    const message = error instanceof Error ? error.message : String(error);
    this.logger.error('Tool failed', { toolName, context, error: message });
    throw new Error(message, { cause: error });
  }
}
