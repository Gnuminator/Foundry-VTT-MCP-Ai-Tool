import fs from 'node:fs';
import path from 'node:path';

/**
 * The gate checkout: `<main checkout>/.aux/gate` (inside the project folder, gitignored); the old
 * sibling `<main checkout>-gate` while that one still exists and the new one does not (not moved
 * yet). A fresh install gets the new place.
 * @param {string} repo the main checkout
 * @param {(p: string) => boolean} [exists]
 */
export function defaultGateCheckout(repo, exists = fs.existsSync) {
  const next = path.join(repo, '.aux', 'gate');
  const old = `${repo}-gate`;
  return !exists(next) && exists(old) ? old : next;
}
