import { Logger } from '../logger.js';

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
