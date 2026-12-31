import type { Express } from 'express';

import type { Nap } from '../nap.js';

/**
 * What machines poll with nobody there: the game-night watch (health) and the Discord bot (the
 * player state and the omens outbox, every 2 to 3 minutes). No page asks for them on its own.
 */
const MACHINE_POLLS = new Set(['/api/health', '/api/player/state', '/api/omens/outbox']);

/**
 * Tells the nap (nap.ts) about use: any request but a machine's poll. Mounted before every route.
 */
export function mountNapUse(app: Express, nap: Nap): void {
  app.use((req, _res, next) => {
    if (!MACHINE_POLLS.has(req.path)) nap.use();
    next();
  });
}
