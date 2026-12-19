/**
 * Keeps the newest report folders of a kit home and removes older ones (the same 40 the runs note
 * keeps). Only folders named like `newRunDir` makes them (`<YYYYMMDD-HHMMSS>-<size>[-n]`) are
 * considered, and only those with at least `keep` newer folders are removed.
 */
import { readdirSync, rmSync } from 'node:fs';
import path from 'node:path';

export const KEEP_REPORTS = 40;

/**
 * @param {string} kitHome
 * @param {number} [keep]
 * @returns {string[]} the names removed
 */
export function pruneReports(kitHome, keep = KEEP_REPORTS) {
  const root = path.join(kitHome, 'reports');
  let entries;
  try {
    entries = readdirSync(root, { withFileTypes: true });
  } catch {
    return [];
  }
  const names = entries
    .filter(e => e.isDirectory() && /^\d{8}-\d{6}-[^\\/]+$/.test(e.name))
    .map(e => e.name)
    .sort()
    .reverse();
  const old = names.slice(Math.max(1, keep));
  for (const name of old) rmSync(path.join(root, name), { recursive: true, force: true });
  return old;
}
