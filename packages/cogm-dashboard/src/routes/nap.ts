import type { Express } from 'express';

import type { Nap } from '../nap.js';

/**
 * Tells the nap (nap.ts) about use: any request but the health ping, which the game-night watch
 * polls with nobody there. Mounted before every route.
 */
export function mountNapUse(app: Express, nap: Nap): void {
  app.use((req, _res, next) => {
    if (req.path !== '/api/health') nap.use();
    next();
  });
}
